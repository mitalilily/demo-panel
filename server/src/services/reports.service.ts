import type { Response } from "express";
import type mongoose from "mongoose";
import { once } from "events";
import { Order, ORDER_STATUSES, PAYMENT_TYPES } from "../models/Order.js";
import { NdrEvent } from "../models/NdrEvent.js";
import { RtoEvent } from "../models/RtoEvent.js";
import { TrackingEvent } from "../models/TrackingEvent.js";
import { KycDocument } from "../models/KycDocument.js";
import "../models/PickupAddress.js";
import "../models/User.js";
import logger from "../config/logger.js";

// ── Constants ──

/** Maximum date range allowed for a single report (6 months) */
export const MAX_DATE_RANGE_DAYS = 186;

/** Hard cap on rows per export to protect the server */
export const MAX_EXPORT_ROWS = 50_000;

/** Cursor batch size for streaming */
const CURSOR_BATCH_SIZE = 1_000;

/** Courier NDR codes raised at pickup, which are not customer delivery attempts */
const PICKUP_NDR_STATUSES = [
  "seller_initiated_delay",
  "seller_not_contactable",
  "pickup_not_attempted",
  "pickup_on_hold",
];

/** Statuses before the shipment leaves for the customer */
const PRE_DISPATCH_STATUSES = new Set(["created", "processing", "booked", "pickup_initiated", "cancelled"]);

// ── Field definitions ──

export interface FieldDef {
  key: string;
  label: string;
  /** Dot-path to extract from a lean order document */
  path: string;
  /** Optional formatter */
  format?: (val: unknown, doc?: Record<string, unknown>) => string;
}

const fmtDateTime = (val: unknown) =>
  val ? new Date(val as string).toISOString().replace("T", " ").replace(/\.\d+Z$/, "") : "";
const fmtCurrency = (val: unknown) =>
  val === undefined || val === null || val === ""
    ? ""
    : typeof val === "number"
      ? val.toFixed(2)
      : "0.00";
const fmtBool = (val: unknown) => (val === undefined || val === null ? "" : val ? "Yes" : "No");

const fmtCustomerAttempts = (val: unknown) => {
  if (typeof val === "number" && Number.isFinite(val)) return String(val);
  return val ? String(val) : "0";
};

const joinProductField = (val: unknown, field: "name" | "sku") =>
  Array.isArray(val)
    ? val
      .map((p) => (p as Record<string, unknown>)?.[field])
      .filter(Boolean)
      .join(" | ")
    : "";

const fmtBusinessName = (val: unknown) => {
  if (!val) return "";
  if (typeof val === "string") return val;
  if (typeof val === "object") {
    const u = val as Record<string, unknown>;
    return String(u.businessName || "");
  }
  return String(val);
};

const fmtSellerName = (val: unknown) => {
  if (!val) return "";
  if (typeof val === "string") return val;
  if (typeof val === "object") {
    const u = val as Record<string, unknown>;
    const fullName = [u.firstName, u.lastName].filter(Boolean).join(" ").trim();
    const name = u.name || fullName || u.email;
    if (name) return String(name);
    if ("_id" in u) return String(u._id);
  }
  return String(val);
};

const fmtWarehouseName = (val: unknown) => {
  if (!val) return "";
  if (typeof val === "string") return val;
  if (typeof val === "object") {
    const p = val as Record<string, unknown>;
    return String(p.nickname || p.contactName || "");
  }
  return String(val);
};

const fmtPickupAddress = (val: unknown) => {
  if (!val) return "";
  if (typeof val === "string") return val;
  if (typeof val === "object") {
    const a = val as Record<string, unknown>;
    const parts = [a.addressLine1, a.addressLine2, a.landmark, a.city, a.state].filter(Boolean);
    const addr = parts.join(", ");
    if (addr && a.pincode) return `${addr} - ${a.pincode}`;
    return addr || (a.pincode ? String(a.pincode) : "");
  }
  return String(val);
};

export const ALL_FIELDS: FieldDef[] = [
  // Order details
  { key: "orderId", label: "Order ID", path: "orderId" },
  { key: "orderDate", label: "Order Date", path: "orderDate" },
  { key: "orderType", label: "Order Type", path: "orderType" },
  { key: "paymentType", label: "Payment Type", path: "paymentType" },
  { key: "status", label: "Status", path: "status" },
  { key: "awb", label: "AWB Number", path: "awb" },
  { key: "serviceProvider", label: "Courier Partner", path: "serviceProvider" },
  { key: "productName", label: "Product Name", path: "products", format: (val) => joinProductField(val, "name") },
  { key: "sku", label: "SKU", path: "products", format: (val) => joinProductField(val, "sku") },

  // Pickup and Seller details
  { key: "businessName", label: "Business Name", path: "userId", format: fmtBusinessName },
  { key: "sellerName", label: "Seller Name", path: "userId", format: fmtSellerName },
  { key: "sellerWarehouseName", label: "Seller Warehouse Name", path: "pickupAddressId", format: fmtWarehouseName },
  { key: "pickupAddress", label: "Pickup Address", path: "pickupAddressId", format: fmtPickupAddress },
  { key: "pickupPhone", label: "Pickup Contact Number", path: "pickupAddressId.phone" },
  { key: "pickupPincode", label: "Pickup PIN Code", path: "pickupAddressId.pincode" },

  // Delivery address
  { key: "customerName", label: "Customer Name", path: "deliveryAddress.contactName" },
  { key: "customerPhone", label: "Customer Phone", path: "deliveryAddress.phone" },
  { key: "customerEmail", label: "Customer Email", path: "deliveryAddress.email" },
  { key: "deliveryCity", label: "Delivery City", path: "deliveryAddress.city" },
  { key: "deliveryState", label: "Delivery State", path: "deliveryAddress.state" },
  { key: "deliveryPincode", label: "Delivery Pincode", path: "deliveryAddress.pincode" },
  { key: "deliveryAddress1", label: "Address Line 1", path: "deliveryAddress.addressLine1" },
  { key: "deliveryAddress2", label: "Address Line 2", path: "deliveryAddress.addressLine2" },
  { key: "customerAttempts", label: "Customer Attempts", path: "customerAttempts", format: fmtCustomerAttempts },
  { key: "firstAttemptRemark", label: "First Attempt Remark", path: "attempts.0.remark" },
  { key: "firstAttemptDate", label: "First Attempt Date", path: "attempts.0.date", format: fmtDateTime },
  { key: "secondAttemptRemark", label: "Second Attempt Remark", path: "attempts.1.remark" },
  { key: "secondAttemptDate", label: "Second Attempt Date", path: "attempts.1.date", format: fmtDateTime },
  { key: "thirdAttemptRemark", label: "Third Attempt Remark", path: "attempts.2.remark" },
  { key: "thirdAttemptDate", label: "Third Attempt Date", path: "attempts.2.date", format: fmtDateTime },
  { key: "lastAttemptRemark", label: "Last Attempt Remark", path: "lastAttempt.remark" },
  { key: "lastAttemptDate", label: "Last Attempt Date", path: "lastAttempt.date", format: fmtDateTime },

  // Package
  { key: "weight", label: "Weight (g)", path: "weight" },
  { key: "length", label: "Length (cm)", path: "length" },
  { key: "breadth", label: "Breadth (cm)", path: "breadth" },
  { key: "height", label: "Height (cm)", path: "height" },
  { key: "chargeableWeight", label: "Chargeable Weight (g)", path: "chargeableWeight" },

  // Financial
  { key: "orderAmount", label: "Order Amount", path: "orderAmount", format: fmtCurrency },
  { key: "codAmount", label: "COD Amount", path: "codAmount", format: fmtCurrency },
  { key: "forwardCharge", label: "Forward Charge", path: "rate.forward", format: fmtCurrency },
  { key: "rtoCharge", label: "RTO Charge", path: "rate.rto", format: fmtCurrency },
  { key: "codCharges", label: "COD Charges", path: "rate.codCharges", format: fmtCurrency },
  { key: "freightCharge", label: "Freight Charge", path: "rate.freightCharge", format: fmtCurrency },
  { key: "otherCharges", label: "Other Charges", path: "rate.otherCharges", format: fmtCurrency },
  { key: "taxCharges", label: "Tax Charges", path: "rate.taxCharges", format: fmtCurrency },
  { key: "totalCharge", label: "Total Charge", path: "rate.totalCharge", format: fmtCurrency },
  { key: "zone", label: "Zone", path: "rate.zone" },
  { key: "sellerGst", label: "Seller GST Number", path: "sellerGst" },

  // COD tracking
  { key: "codCollected", label: "COD Collected", path: "codCollected", format: fmtBool },
  { key: "codCollectedAmount", label: "COD Collected Amount", path: "codCollectedAmount", format: fmtCurrency },

  // RTO tracking
  { key: "rtoStatus", label: "RTO Status", path: "rtoStatus" },
  { key: "rtoRemarks", label: "RTO Remarks", path: "rtoRemarks" },

  // NDR
  { key: "ndrReason", label: "NDR Reason", path: "ndrReason" },

  // Dates
  { key: "createdAt", label: "Created At", path: "createdAt", format: fmtDateTime },
  { key: "shippedAt", label: "Shipped At", path: "shippedAt", format: fmtDateTime },
  { key: "deliveredAt", label: "Delivered At", path: "deliveredAt", format: fmtDateTime },
  { key: "cancelledAt", label: "Cancelled At", path: "cancelledAt", format: fmtDateTime },
  { key: "pickupRequestedAt", label: "Pickup Requested At", path: "pickupRequestedAt", format: fmtDateTime },
  { key: "pickupDate", label: "Pickup Date", path: "pickedUpAt", format: fmtDateTime },
  { key: "expectedDeliveryDate", label: "EDD Date", path: "expectedDeliveryDate", format: fmtDateTime },
  { key: "lastScanAt", label: "Last Scan Date", path: "lastScanAt", format: fmtDateTime },
  { key: "lastAttemptedAt", label: "Last Attempted Date", path: "lastAttemptedAt", format: fmtDateTime },

  // B2B
  { key: "companyName", label: "Company Name", path: "companyName" },
  { key: "companyGst", label: "Company GST", path: "companyGst" },
];

export const FIELD_KEYS = new Set(ALL_FIELDS.map((f) => f.key));

// ── Filter shape ──

export interface ReportFilters {
  from: string; // required, ISO date
  to: string;   // required, ISO date
  status?: string[];
  paymentType?: string[];
  orderType?: string;
  courier?: string[];
  city?: string;
  state?: string;
  pincode?: string;
  weightMin?: number;
  weightMax?: number;
  amountMin?: number;
  amountMax?: number;
  /** Admin-only: scope to a specific merchant */
  userId?: string;
  /** Admin-only: restrict the report to a set of sellers (staff-admin scope). */
  scopeSellerIds?: mongoose.Types.ObjectId[] | string[];
}

// ── Helpers ──

/** Resolve a dot-path like "deliveryAddress.city" from an object */
function resolvePath(obj: Record<string, unknown>, path: string): unknown {
  return path.split(".").reduce((acc: unknown, part) => {
    if (acc && typeof acc === "object") return (acc as Record<string, unknown>)[part];
    return undefined;
  }, obj);
}

function escapeCsv(val: string): string {
  if (val.includes(",") || val.includes('"') || val.includes("\n")) {
    return `"${val.replace(/"/g, '""')}"`;
  }
  return val;
}

/**
 * Build a Mongo query from filters.
 *
 * If `userId` is provided, the query anchors on userId + createdAt so the
 * { userId: 1, createdAt: -1 } compound index is used (customer reports).
 * Pass `null` for global (admin) reports — userId is then optionally
 * supplied via `filters` for per-user filtering.
 */
export function buildOrderQuery(
  userId: string | null,
  filters: ReportFilters,
): Record<string, unknown> {
  const query: Record<string, unknown> = {};
  if (userId) query.userId = userId;
  else if (filters.userId) query.userId = filters.userId;
  else if (filters.scopeSellerIds) query.userId = { $in: filters.scopeSellerIds };

  // Date range — required, end-of-day for `to`
  const fromDate = new Date(filters.from);
  const toDate = new Date(filters.to);
  toDate.setHours(23, 59, 59, 999);
  query.createdAt = { $gte: fromDate, $lte: toDate };

  if (filters.status?.length) {
    const valid = filters.status.filter((s) => (ORDER_STATUSES as readonly string[]).includes(s));
    if (valid.length) query.status = { $in: valid };
  }

  if (filters.paymentType?.length) {
    const valid = filters.paymentType.filter((p) => (PAYMENT_TYPES as readonly string[]).includes(p));
    if (valid.length) query.paymentType = { $in: valid };
  }

  if (filters.orderType && ["B2B", "B2C"].includes(filters.orderType)) {
    query.orderType = filters.orderType;
  }

  if (filters.courier?.length) {
    query.serviceProvider = { $in: filters.courier };
  }

  // Location — anchored regex (^prefix) so it can use a prefix index if present
  if (filters.city) query["deliveryAddress.city"] = { $regex: `^${escapeRegex(filters.city)}`, $options: "i" };
  if (filters.state) query["deliveryAddress.state"] = { $regex: `^${escapeRegex(filters.state)}`, $options: "i" };
  if (filters.pincode) query["deliveryAddress.pincode"] = filters.pincode;

  if (filters.weightMin !== undefined || filters.weightMax !== undefined) {
    const wFilter: Record<string, number> = {};
    if (filters.weightMin !== undefined) wFilter.$gte = filters.weightMin;
    if (filters.weightMax !== undefined) wFilter.$lte = filters.weightMax;
    query.weight = wFilter;
  }

  if (filters.amountMin !== undefined || filters.amountMax !== undefined) {
    const aFilter: Record<string, number> = {};
    if (filters.amountMin !== undefined) aFilter.$gte = filters.amountMin;
    if (filters.amountMax !== undefined) aFilter.$lte = filters.amountMax;
    query.orderAmount = aFilter;
  }

  return query;
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Per-attempt remark/date fields, all filled by attachAttemptHistory() */
const ATTEMPT_HISTORY_FIELDS = new Set([
  "firstAttemptRemark", "firstAttemptDate",
  "secondAttemptRemark", "secondAttemptDate",
  "thirdAttemptRemark", "thirdAttemptDate",
  "lastAttemptRemark", "lastAttemptDate",
]);

/** Fields computed from other collections, not stored on the order */
const COMPUTED_FIELDS = new Set([
  "customerAttempts", "lastScanAt", "lastAttemptedAt", "sellerGst", ...ATTEMPT_HISTORY_FIELDS,
]);

/** Build a Mongo projection limited to the fields actually requested */
function buildProjection(selectedFields: FieldDef[]): Record<string, 1> {
  const projection: Record<string, 1> = {};
  for (const f of selectedFields) {
    if (COMPUTED_FIELDS.has(f.key)) continue;
    const root = f.path.split(".")[0];
    projection[root] = 1;
  }
  if (selectedFields.some((f) => f.key === "customerAttempts" || f.key === "lastAttemptedAt")) {
    projection.status = 1;
  }
  if (selectedFields.some((f) => f.key === "lastAttemptedAt")) {
    projection.deliveredAt = 1;
    projection.ndrAttemptedAt = 1;
  }
  if (selectedFields.some((f) => ATTEMPT_HISTORY_FIELDS.has(f.key))) {
    projection.status = 1;
    projection.deliveredAt = 1;
    projection.ndrAttemptedAt = 1;
    projection.ndrReason = 1;
  }
  if (selectedFields.some((f) => f.key === "sellerGst")) {
    projection.userId = 1;
    projection.pickupAddressId = 1;
  }
  return projection;
}

/** Pull the raw id out of a ref that may or may not be populated. */
const refId = (val: unknown): string =>
  val && typeof val === "object" && "_id" in val ? String((val as { _id: unknown })._id) : val ? String(val) : "";

/**
 * Set `sellerGst` on each order: the pickup warehouse's GST number, else the
 * seller's KYC GSTIN (skipped when its verification failed, as on invoices).
 * `kycCache` carries seller lookups across batches.
 */
async function attachSellerGst(
  items: Array<Record<string, unknown>>,
  kycCache: Map<string, string>,
): Promise<void> {
  const missing = [...new Set(items.map((o) => refId(o.userId)).filter((id) => id && !kycCache.has(id)))];
  if (missing.length) {
    const kycs = await KycDocument.find({ userId: { $in: missing } })
      .select("userId gstin gstVerificationStatus")
      .lean();
    for (const id of missing) kycCache.set(id, "");
    for (const k of kycs) {
      if (k.gstin && k.gstVerificationStatus !== "failed") kycCache.set(String(k.userId), k.gstin);
    }
  }
  for (const order of items) {
    const pickup = order.pickupAddressId as Record<string, unknown> | undefined;
    const warehouseGst = pickup && typeof pickup === "object" ? (pickup.gstNumber as string | undefined) : undefined;
    order.sellerGst = warehouseGst || kycCache.get(refId(order.userId)) || "";
  }
}

/** Set `lastScanAt` on each order: time of its latest courier tracking event. */
async function attachLastScan(items: Array<Record<string, unknown>>): Promise<void> {
  const orderIds = items.map((o) => o._id) as mongoose.Types.ObjectId[];
  const agg = await TrackingEvent.aggregate<{ _id: unknown; lastScanAt: Date }>([
    { $match: { orderId: { $in: orderIds }, source: { $in: ["webhook", "polling"] } } },
    { $group: { _id: "$orderId", lastScanAt: { $max: { $ifNull: ["$eventTimestamp", "$createdAt"] } } } },
  ]);
  const scanMap = new Map(agg.map((a) => [String(a._id), a.lastScanAt]));
  for (const order of items) {
    order.lastScanAt = scanMap.get(String(order._id));
  }
}

/**
 * Set `lastAttemptedAt` on each order: the latest delivery attempt at the
 * customer's door — the newest NDR attempt, or the delivery itself.
 */
async function attachLastAttempt(items: Array<Record<string, unknown>>): Promise<void> {
  const orderIds = items.map((o) => o._id) as mongoose.Types.ObjectId[];
  const agg = await NdrEvent.aggregate<{ _id: unknown; lastAttemptAt: Date }>([
    { $match: { orderId: { $in: orderIds }, status: { $nin: PICKUP_NDR_STATUSES } } },
    { $group: { _id: "$orderId", lastAttemptAt: { $max: { $ifNull: ["$attemptDate", "$createdAt"] } } } },
  ]);
  const ndrMap = new Map(agg.map((a) => [String(a._id), a.lastAttemptAt]));

  for (const order of items) {
    if (PRE_DISPATCH_STATUSES.has(String(order.status || ""))) continue;
    const candidates = [ndrMap.get(String(order._id)), order.ndrAttemptedAt, order.deliveredAt]
      .filter(Boolean)
      .map((d) => new Date(d as string | Date).getTime())
      .filter((t) => Number.isFinite(t));
    if (candidates.length) order.lastAttemptedAt = new Date(Math.max(...candidates));
  }
}

/**
 * Set `attempts` (oldest first) and `lastAttempt` on each order, one
 * `{ remark, date }` per delivery attempt at the customer's door: every NDR
 * event, then the delivery itself. An order with no NDR events falls back to
 * the NDR reason and date stored on the order.
 */
async function attachAttemptHistory(items: Array<Record<string, unknown>>): Promise<void> {
  const orderIds = items.map((o) => o._id) as mongoose.Types.ObjectId[];
  const events = await NdrEvent.find({ orderId: { $in: orderIds }, status: { $nin: PICKUP_NDR_STATUSES } })
    .select("orderId reason remarks attemptDate createdAt")
    .lean();

  const byOrder = new Map<string, Array<{ remark: string; date: Date }>>();
  for (const e of events) {
    const remark = e.remarks && e.remarks !== e.reason ? `${e.reason} - ${e.remarks}` : e.reason;
    const list = byOrder.get(String(e.orderId)) ?? [];
    list.push({ remark, date: e.attemptDate ?? e.createdAt });
    byOrder.set(String(e.orderId), list);
  }

  for (const order of items) {
    if (PRE_DISPATCH_STATUSES.has(String(order.status || ""))) continue;

    const attempts = (byOrder.get(String(order._id)) ?? [])
      .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
    if (attempts.length === 0 && order.ndrAttemptedAt) {
      attempts.push({ remark: String(order.ndrReason || "Undelivered"), date: order.ndrAttemptedAt as Date });
    }
    if (order.status === "delivered" && order.deliveredAt) {
      attempts.push({ remark: "Delivered", date: order.deliveredAt as Date });
    }

    order.attempts = attempts;
    order.lastAttempt = attempts[attempts.length - 1];
  }
}

/**
 * Set `customerAttempts` on each order: delivery attempts made at the
 * customer's door. Each NDR is one failed attempt. A delivered or
 * out-for-delivery order adds its current attempt; an NDR or RTO order with
 * no recorded NDR event counts as one attempt.
 */
async function attachCustomerAttempts(items: Array<Record<string, unknown>>): Promise<void> {
  const orderIds = items.map((o) => o._id) as mongoose.Types.ObjectId[];
  const [ndrAgg, rtoOrderIds, dispatchAgg] = await Promise.all([
    NdrEvent.aggregate<{ _id: unknown; maxAttempt: number; count: number }>([
      { $match: { orderId: { $in: orderIds }, status: { $nin: PICKUP_NDR_STATUSES } } },
      { $group: { _id: "$orderId", maxAttempt: { $max: "$attemptCount" }, count: { $sum: 1 } } },
    ]),
    RtoEvent.distinct("orderId", { orderId: { $in: orderIds } }),
    // Count UD:Dispatched events per order — Delhivery records each OFD dispatch as this
    // status code. Used as fallback attempt count for orders with no NdrEvents.
    TrackingEvent.aggregate<{ _id: unknown; count: number }>([
      { $match: { orderId: { $in: orderIds }, statusCode: "UD", statusText: "Dispatched" } },
      { $group: { _id: "$orderId", count: { $sum: 1 } } },
    ]),
  ]);

  const ndrMap = new Map<string, number>();
  for (const item of ndrAgg) {
    ndrMap.set(String(item._id), Math.max(item.maxAttempt || 0, item.count || 0));
  }
  const rtoSet = new Set(rtoOrderIds.map((id) => String(id)));
  const dispatchMap = new Map<string, number>();
  for (const item of dispatchAgg) {
    dispatchMap.set(String(item._id), item.count);
  }

  for (const order of items) {
    const status = String(order.status || "");
    if (PRE_DISPATCH_STATUSES.has(status)) {
      order.customerAttempts = 0;
      continue;
    }

    const oId = String(order._id);
    const ndrAttempts = ndrMap.get(oId) || 0;
    let attempts = ndrAttempts;
    if (status === "delivered" || status === "out_for_delivery") {
      attempts = ndrAttempts + 1;
    } else if (ndrAttempts === 0 && (status === "ndr" || status.startsWith("rto") || rtoSet.has(oId))) {
      const dispatched = dispatchMap.get(oId) || 0;
      attempts = dispatched > 0 ? dispatched : 1;
    }
    order.customerAttempts = attempts;
  }
}

/**
 * Stream matching orders to the response as CSV.
 *
 * Optimizations:
 * - Cursor-based iteration (constant memory regardless of result size)
 * - Compound index on { userId, createdAt } makes the date-anchored query fast
 * - Projection trims payload to only requested fields
 * - Backpressure-aware writes (awaits 'drain' when the socket buffer fills)
 * - Hard MAX_EXPORT_ROWS cap as a safety net
 */
export async function streamOrdersAsCsv(opts: {
  userId: string | null;
  fieldKeys: string[];
  filters: ReportFilters;
  res: Response;
}): Promise<void> {
  const { userId, fieldKeys, filters, res } = opts;

  const selectedFields = fieldKeys.map((key) => ALL_FIELDS.find((f) => f.key === key)!);
  const query = buildOrderQuery(userId, filters);
  const projection = buildProjection(selectedFields);

  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="report_${Date.now()}.csv"`);

  // BOM for Excel compatibility
  await write(res, "\uFEFF");
  await write(res, selectedFields.map((f) => escapeCsv(f.label)).join(",") + "\n");

  let queryBuilder = Order.find(query, projection).sort({ createdAt: -1 });

  if (projection.userId) {
    queryBuilder = queryBuilder.populate({
      path: "userId",
      select: "businessName name firstName lastName email phone",
    });
  }

  if (projection.pickupAddressId) {
    queryBuilder = queryBuilder.populate({
      path: "pickupAddressId",
      select: "nickname contactName phone addressLine1 addressLine2 landmark city state pincode gstNumber",
    });
  }

  const needsAttempts = selectedFields.some((f) => f.key === "customerAttempts");
  const needsLastScan = selectedFields.some((f) => f.key === "lastScanAt");
  const needsLastAttempt = selectedFields.some((f) => f.key === "lastAttemptedAt");
  const needsSellerGst = selectedFields.some((f) => f.key === "sellerGst");
  const needsAttemptHistory = selectedFields.some((f) => ATTEMPT_HISTORY_FIELDS.has(f.key));
  const needsLookups = needsAttempts || needsLastScan || needsLastAttempt || needsAttemptHistory;
  const kycCache = new Map<string, string>();
  const cursor = queryBuilder
    .lean()
    .cursor({ batchSize: CURSOR_BATCH_SIZE });

  let exported = 0;

  try {
    let buffer: Array<Record<string, unknown>> = [];

    const flushBuffer = async (items: Array<Record<string, unknown>>) => {
      if (items.length === 0) return;

      await Promise.all([
        needsAttempts ? attachCustomerAttempts(items) : undefined,
        needsLastScan ? attachLastScan(items) : undefined,
        needsLastAttempt ? attachLastAttempt(items) : undefined,
        needsSellerGst ? attachSellerGst(items, kycCache) : undefined,
        needsAttemptHistory ? attachAttemptHistory(items) : undefined,
      ]);

      for (const order of items) {
        if (exported >= MAX_EXPORT_ROWS) break;
        const row = selectedFields.map((f) => {
          const raw = resolvePath(order, f.path);
          if (f.format) return escapeCsv(f.format(raw, order));
          if (raw === undefined || raw === null) return "";
          return escapeCsv(String(raw));
        });
        await write(res, row.join(",") + "\n");
        exported++;
      }
    };

    for await (const order of cursor) {
      if (exported + buffer.length >= MAX_EXPORT_ROWS) {
        logger.warn(`[Reports] Hit MAX_EXPORT_ROWS cap (${MAX_EXPORT_ROWS}) — userId: ${userId ?? "admin"}`);
        break;
      }

      buffer.push(order as unknown as Record<string, unknown>);
      if (buffer.length >= (needsLookups ? 500 : 1000)) {
        await flushBuffer(buffer);
        buffer = [];
      }
    }

    if (buffer.length > 0 && exported < MAX_EXPORT_ROWS) {
      await flushBuffer(buffer);
    }
  } finally {
    await cursor.close().catch(() => { });
  }

  logger.info(`[Reports] CSV streamed — userId: ${userId ?? "admin"}, fields: ${fieldKeys.length}, rows: ${exported}`);
  res.end();
}

/**
 * Backpressure-aware write. If the socket buffer is full, wait for 'drain'
 * before continuing — otherwise Node will buffer the entire response in memory
 * for slow clients.
 */
async function write(res: Response, chunk: string): Promise<void> {
  if (!res.write(chunk)) {
    await once(res, "drain");
  }
}

/** Count matching orders for the preview endpoint */
export async function countMatchingOrders(
  userId: string | null,
  filters: ReportFilters,
): Promise<number> {
  const query = buildOrderQuery(userId, filters);
  return Order.countDocuments(query);
}
