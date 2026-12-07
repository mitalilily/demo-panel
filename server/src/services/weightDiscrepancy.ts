import mongoose from "mongoose";
import { Order } from "../models/Order.js";
import {
  WeightAuditSettings,
  WeightDiscrepancy,
  type IWeightDiscrepancy,
  type WeightDiscrepancyPriority,
  type WeightDiscrepancyStatus,
} from "../models/WeightDiscrepancy.js";
import type { Pagination } from "../types/index.js";
import { AppError } from "../utils/AppError.js";
import { generateDisputeId } from "./idGenerator.js";

export interface WeightDiscrepancyFilters {
  userId?: string;
  search?: string;
  status?: WeightDiscrepancyStatus;
  hasDispute?: boolean;
  dateFrom?: string;
  dateTo?: string;
  page?: number;
  limit?: number;
  sort?: Record<string, 1 | -1>;
  scopeSellerIds?: mongoose.Types.ObjectId[] | string[];
}

export interface WeightDiscrepancyListResult {
  discrepancies: IWeightDiscrepancy[];
  pagination: Pagination;
  stats: {
    total: number;
    pending: number;
    disputed: number;
    accepted: number;
    resolved: number;
    rejected: number;
    totalExtraCharge: number;
  };
}

function buildFilter(opts: WeightDiscrepancyFilters): Record<string, unknown> {
  const filter: Record<string, unknown> = {};
  if (opts.scopeSellerIds) {
    filter.userId = {
      $in: opts.scopeSellerIds.map((id) =>
        mongoose.Types.ObjectId.isValid(id.toString()) ? new mongoose.Types.ObjectId(id.toString()) : id,
      ),
    };
  }
  if (opts.userId) {
    filter.userId = mongoose.Types.ObjectId.isValid(opts.userId)
      ? new mongoose.Types.ObjectId(opts.userId)
      : opts.userId;
  }
  if (opts.status) filter.status = opts.status;
  if (opts.hasDispute !== undefined) filter.hasDispute = opts.hasDispute;
  if (opts.dateFrom || opts.dateTo) {
    const dateFilter: Record<string, Date> = {};
    if (opts.dateFrom) dateFilter.$gte = new Date(opts.dateFrom);
    if (opts.dateTo) dateFilter.$lte = new Date(opts.dateTo);
    filter.createdAt = dateFilter;
  }
  if (opts.search) {
    filter.$or = [
      { orderNumber: { $regex: opts.search, $options: "i" } },
      { awbNumber: { $regex: opts.search, $options: "i" } },
      { courierPartner: { $regex: opts.search, $options: "i" } },
    ];
  }
  return filter;
}

export async function listWeightDiscrepancies(
  opts: WeightDiscrepancyFilters,
): Promise<WeightDiscrepancyListResult> {
  const page = opts.page ?? 1;
  const limit = opts.limit ?? 20;
  const skip = (page - 1) * limit;
  const filter = buildFilter(opts);

  const [discrepancies, total, statsResult] = await Promise.all([
    WeightDiscrepancy.find(filter)
      .sort(opts.sort ?? { createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .populate("userId", "name email businessName phone")
      .lean(),
    WeightDiscrepancy.countDocuments(filter),
    WeightDiscrepancy.aggregate([
      { $match: filter },
      {
        $group: {
          _id: null,
          total: { $sum: 1 },
          pending: { $sum: { $cond: [{ $eq: ["$status", "pending"] }, 1, 0] } },
          disputed: { $sum: { $cond: [{ $eq: ["$status", "disputed"] }, 1, 0] } },
          accepted: { $sum: { $cond: [{ $eq: ["$status", "accepted"] }, 1, 0] } },
          resolved: { $sum: { $cond: [{ $eq: ["$status", "resolved"] }, 1, 0] } },
          rejected: { $sum: { $cond: [{ $eq: ["$status", "rejected"] }, 1, 0] } },
          totalExtraCharge: { $sum: "$extraCharge" },
        },
      },
    ]),
  ]);

  const stats = statsResult[0] ?? {
    total: 0,
    pending: 0,
    disputed: 0,
    accepted: 0,
    resolved: 0,
    rejected: 0,
    totalExtraCharge: 0,
  };

  return {
    discrepancies: discrepancies as IWeightDiscrepancy[],
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    stats,
  };
}

export async function getWeightAuditSettings(userId: string) {
  return WeightAuditSettings.findOneAndUpdate(
    { userId },
    { $setOnInsert: { userId } },
    { new: true, upsert: true, setDefaultsOnInsert: true },
  ).lean();
}

export async function updateWeightAuditSettings(
  userId: string,
  patch: Partial<{
    autoAcceptEnabled: boolean;
    autoAcceptThresholdKg: number;
    notifyLargeDiscrepancies: boolean;
    largeDiscrepancyThresholdKg: number;
    dailySummary: boolean;
    weeklyReport: boolean;
  }>,
) {
  return WeightAuditSettings.findOneAndUpdate(
    { userId },
    { $set: patch, $setOnInsert: { userId } },
    { new: true, upsert: true, setDefaultsOnInsert: true },
  ).lean();
}

export async function createManualWeightDiscrepancy(input: {
  orderRef: string;
  chargedWeightKg: number;
  extraCharge: number;
  priority?: WeightDiscrepancyPriority;
  adminNotes?: string;
  adminId: string;
  scopeSellerIds?: mongoose.Types.ObjectId[] | string[];
}) {
  const orderRef = input.orderRef.trim();
  const orderLookup: Record<string, unknown>[] = [{ orderId: orderRef }, { clientOrderId: orderRef }, { awb: orderRef }];
  if (mongoose.Types.ObjectId.isValid(orderRef)) orderLookup.push({ _id: orderRef });

  const order = await Order.findOne({ $or: orderLookup }).lean();
  if (!order) throw new AppError(404, "Order not found for this order number or AWB");
  if (input.scopeSellerIds) {
    const sellerId = order.userId.toString();
    const canAccess = input.scopeSellerIds.some((id) => id.toString() === sellerId);
    if (!canAccess) throw new AppError(403, "You do not have access to this seller");
  }
  if (!order.awb) throw new AppError(400, "Order does not have an AWB yet");

  const declaredWeightKg = Math.max((Number(order.chargeableWeight) || Number(order.weight) || 0) / 1000, 0);
  if (input.chargedWeightKg <= declaredWeightKg) {
    throw new AppError(400, "Charged weight must be greater than declared chargeable weight");
  }

  const differenceKg = Number((input.chargedWeightKg - declaredWeightKg).toFixed(3));
  const settings = await getWeightAuditSettings(order.userId.toString());
  const status =
    settings?.autoAcceptEnabled && differenceKg <= settings.autoAcceptThresholdKg
      ? "accepted"
      : "pending";

  const discrepancy = await WeightDiscrepancy.create({
    userId: order.userId,
    discrepancyNumber: await generateDisputeId(),
    orderId: order._id,
    orderNumber: order.orderId,
    awbNumber: order.awb,
    courierPartner: order.serviceProvider,
    declaredWeightKg,
    chargedWeightKg: input.chargedWeightKg,
    differenceKg,
    extraCharge: input.extraCharge,
    status,
    priority: input.priority ?? (differenceKg >= 1 ? "high" : differenceKg >= 0.5 ? "medium" : "low"),
    hasDispute: false,
    adminNotes: input.adminNotes,
    source: "manual",
    createdByAdminId: input.adminId,
    acceptedAt: status === "accepted" ? new Date() : undefined,
  });

  return discrepancy;
}

export async function acceptWeightDiscrepancy(id: string, userId: string) {
  const discrepancy = await WeightDiscrepancy.findOneAndUpdate(
    { _id: id, userId, status: { $in: ["pending", "disputed"] } },
    { $set: { status: "accepted", hasDispute: false, acceptedAt: new Date() } },
    { new: true },
  );
  if (!discrepancy) throw new AppError(404, "Weight discrepancy not found or cannot be accepted");
  return discrepancy;
}

export async function disputeWeightDiscrepancy(id: string, userId: string, input: { reason: string; comment?: string }) {
  const discrepancy = await WeightDiscrepancy.findOneAndUpdate(
    { _id: id, userId, status: { $in: ["pending", "accepted"] } },
    {
      $set: {
        status: "disputed",
        hasDispute: true,
        disputeReason: input.reason,
        disputeComment: input.comment,
        disputedAt: new Date(),
      },
    },
    { new: true },
  );
  if (!discrepancy) throw new AppError(404, "Weight discrepancy not found or cannot be disputed");
  return discrepancy;
}

export async function updateWeightDiscrepancyStatus(
  id: string,
  status: Extract<WeightDiscrepancyStatus, "accepted" | "resolved" | "rejected">,
  adminNotes?: string,
) {
  const discrepancy = await WeightDiscrepancy.findByIdAndUpdate(
    id,
    {
      $set: {
        status,
        ...(status === "rejected" ? { hasDispute: false } : {}),
        ...(status === "resolved" ? { resolvedAt: new Date() } : {}),
        ...(status === "accepted" ? { acceptedAt: new Date(), hasDispute: false } : {}),
        ...(adminNotes !== undefined ? { adminNotes } : {}),
      },
    },
    { new: true },
  );
  if (!discrepancy) throw new AppError(404, "Weight discrepancy not found");
  return discrepancy;
}

export function weightDiscrepanciesToCsv(items: IWeightDiscrepancy[]): string {
  const headers = [
    "order_number",
    "awb_number",
    "courier",
    "declared_weight_kg",
    "charged_weight_kg",
    "difference_kg",
    "extra_charge",
    "status",
    "has_dispute",
    "priority",
    "created_at",
  ];
  const rows = items.map((item) =>
    [
      item.orderNumber,
      item.awbNumber,
      item.courierPartner,
      item.declaredWeightKg,
      item.chargedWeightKg,
      item.differenceKg,
      item.extraCharge,
      item.status,
      item.hasDispute ? "yes" : "no",
      item.priority,
      item.createdAt.toISOString(),
    ].map((value) => `"${String(value ?? "").replace(/"/g, '""')}"`).join(","),
  );
  return [headers.join(","), ...rows].join("\n");
}
