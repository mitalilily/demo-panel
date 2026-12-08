import type mongoose from "mongoose";
import { Order, type IOrder } from "../models/Order.js";
import { NdrEvent, type NdrAction } from "../models/NdrEvent.js";
import { TrackingEvent } from "../models/TrackingEvent.js";
import { dispatchWebhookEvent } from "./webhook.js";
import { getProvider } from "./providers/index.js";
import { AppError } from "../utils/AppError.js";
import logger from "../config/logger.js";

const TAG = "[NdrService]";

function indiaCalendarDate(offsetDays = 0): Date {
  const indiaDate = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  const date = new Date(`${indiaDate}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + offsetDays);
  return date;
}

export class NdrError extends AppError {
  constructor(status: number, message: string) {
    super(status, message);
    this.name = "NdrError";
  }
}

/**
 * Record an NDR event (from admin or webhook).
 */
export async function recordNdr(params: {
  orderId: string;
  userId: string;
  reason: string;
  remarks?: string;
  location?: string;
  attemptDate?: string;
  nextAction?: NdrAction;
  source?: "admin" | "webhook" | "system";
}): Promise<void> {
  const order = await Order.findById(params.orderId);
  if (!order) throw new NdrError(404, "Order not found");

  // Update order
  order.status = "ndr";
  order.ndrReason = params.reason;
  order.ndrAttemptedAt = params.attemptDate ? new Date(params.attemptDate) : new Date();
  order.ndrNextAction = params.nextAction;
  await order.save();

  // Count previous NDR events
  const prevCount = await NdrEvent.countDocuments({ orderId: order._id });

  // Create NDR event
  await NdrEvent.create({
    orderId: order._id,
    userId: order.userId,
    awb: order.awb,
    status: "ndr",
    reason: params.reason,
    remarks: params.remarks,
    nextAction: params.nextAction,
    location: params.location,
    attemptDate: params.attemptDate ? new Date(params.attemptDate) : new Date(),
    attemptCount: prevCount + 1,
    source: params.source || "admin",
  });

  // Log tracking event
  await TrackingEvent.create({
    orderId: order._id,
    userId: order.userId,
    awb: order.awb,
    statusCode: "ndr",
    statusText: `NDR - ${params.reason}`,
    location: params.location,
    remarks: params.remarks,
    source: params.source || "admin",
  });

  // Dispatch webhook
  dispatchWebhookEvent(order.userId.toString(), "order.ndr", {
    order_id: order.orderId,
    awb_number: order.awb,
    status: "ndr",
    ndr_reason: params.reason,
    attempt_count: prevCount + 1,
    next_action: params.nextAction,
  });

  logger.info(`${TAG} NDR recorded for AWB=${order.awb}: ${params.reason}`);
}

/**
 * Take action on an NDR (reattempt, RTO, reschedule).
 * Calls courier API if available.
 */
export async function takeNdrAction(params: {
  orderId: string;
  action: NdrAction;
  userId?: string;
  remarks?: string;
  rescheduledDate?: string;
  updatedPhone?: string;
  updatedAddress?: string;
  instructions?: string;
  links?: string[];
}): Promise<void> {
  const order = await Order.findOne({ _id: params.orderId, ...(params.userId ? { userId: params.userId } : {}) });
  if (!order) throw new NdrError(404, "Order not found");
  if (order.isDemoData) throw new NdrError(409, "Sample shipments cannot send live courier NDR requests.");
  if (order.status !== "ndr") {
    throw new NdrError(400, `Cannot take NDR action on order in "${order.status}" status`);
  }
  if (!order.awb) throw new NdrError(400, "Shipment has no AWB");
  if (["reattempt", "reschedule"].includes(params.action)) {
    if (!params.rescheduledDate || !/^\d{4}-\d{2}-\d{2}$/.test(params.rescheduledDate)) {
      throw new NdrError(400, "A valid re-attempt date is required");
    }
    const requested = new Date(`${params.rescheduledDate}T00:00:00.000Z`);
    const earliest = indiaCalendarDate(1);
    const latest = indiaCalendarDate(7);
    if (Number.isNaN(requested.valueOf()) || requested < earliest || requested > latest) {
      throw new NdrError(400, "Re-attempt date must be within the next seven days, excluding today");
    }
  }
  if ((params.updatedAddress || params.updatedPhone) && !order.serviceProvider.startsWith("ekart") && !order.serviceProvider.startsWith("xpressbees")) {
    throw new NdrError(400, "This courier does not support address or phone updates through NDR");
  }
  if (params.action === "reschedule" && order.serviceProvider === "shipexindia") {
    throw new NdrError(400, "This courier does not support rescheduling through NDR");
  }

  // Call courier API via provider
  const provider = getProvider(order.serviceProvider);
  if (provider) {
    const result = await provider.ndrAction(order.awb, {
      action: params.action,
      rescheduledDate: params.rescheduledDate,
      updatedPhone: params.updatedPhone,
      updatedAddress: params.updatedAddress,
      instructions: params.instructions,
      links: params.links,
    });
    if (!result.success) {
      logger.warn(`${TAG} Courier NDR API failed for AWB=${order.awb}: ${result.error}`);
      throw new NdrError(502, result.error || "Courier rejected this NDR action");
    }
  } else {
    throw new NdrError(400, "No connected courier supports this action");
  }

  // Update latest NDR event with action
  await NdrEvent.findOneAndUpdate(
    { orderId: order._id },
    {
      $set: {
        actionTaken: params.action,
        actionTakenAt: new Date(),
        actionResult: params.remarks || `Action: ${params.action}`,
      },
    },
    { sort: { createdAt: -1 } },
  );

  // If RTO action, update order status
  if (params.action === "rto") {
    order.status = "rto_initiated";
    order.rtoStatus = "initiated" as any;
    order.ndrNextAction = "rto";
    await order.save();
  } else {
    // Reattempt / reschedule — status stays ndr or goes back to in_transit
    order.ndrNextAction = params.action;
    if (params.updatedAddress) {
      order.deliveryAddress.addressLine1 = params.updatedAddress.trim();
      order.deliveryAddress.addressLine2 = undefined;
    }
    if (params.updatedPhone) order.deliveryAddress.phone = params.updatedPhone;
    await order.save();
  }

  logger.info(`${TAG} NDR action "${params.action}" taken for AWB=${order.awb}`);
}

/** Reason-category regex patterns (same as sellerNdr) */
const reasonPatterns: Record<string, string> = {
  contact: "not.?contact|unreachable|not.?reachable|no.?response|phone|switched.?off",
  unavailable: "not.?available|unavailable|absent|not.?home|closed",
  address: "address|pincode|landmark|location",
  refused: "refus|reject|not.?accept|not.?want",
};

/**
 * List NDR orders for admin panel.
 * Same aggregation pipeline as client listSellerNdr — supports category, courier,
 * payment, date-range, pending filters, and returns counts + couriers list.
 */
export async function listNdrOrders(params: {
  page?: number;
  limit?: number;
  search?: string;
  category?: string;
  courier?: string;
  payment?: string;
  dateFrom?: string;
  dateTo?: string;
  pending?: string;
  userId?: string;
  scopeSellerIds?: string[] | mongoose.Types.ObjectId[];
  sort?: Record<string, 1 | -1>;
}): Promise<{ orders: IOrder[]; total: number; counts: Record<string, number>; couriers: string[] }> {
  const page = params.page ?? 1;
  const limit = params.limit ?? 20;

  const filter: Record<string, unknown> = { status: "ndr" };
  if (params.scopeSellerIds) filter.userId = { $in: params.scopeSellerIds };
  if (params.userId) filter.userId = params.userId;

  const match: Record<string, unknown> = {};
  if (params.search) {
    const regex = String(params.search)
      .slice(0, 120)
      .replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    match.$or = [
      "orderId",
      "clientOrderId",
      "awb",
      "deliveryAddress.contactName",
      "deliveryAddress.phone",
    ].map((key) => ({ [key]: { $regex: regex, $options: "i" } }));
  }
  if (params.courier) match.serviceProvider = String(params.courier);
  if (params.payment && ["cod", "prepaid"].includes(String(params.payment))) {
    match.paymentType = String(params.payment);
  }

  const computedMatch: Record<string, unknown> = {};
  const dates: Record<string, Date> = {};
  for (const key of ["dateFrom", "dateTo"] as const) {
    const value = params[key];
    if (value && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value))) {
      dates[key === "dateFrom" ? "$gte" : "$lte"] = new Date(
        `${value}T${key === "dateFrom" ? "00:00:00.000" : "23:59:59.999"}+05:30`,
      );
    }
  }
  if (Object.keys(dates).length) computedMatch.ndrLastUpdate = dates;
  if (params.pending === "true") computedMatch.ndrPending = true;

  const category = String(params.category || "all");
  const sort = params.sort ?? { ndrAttemptedAt: -1, _id: -1 };

  const resultMatch = {
    ...computedMatch,
    ...(category !== "all" ? { ndrCategory: category } : {}),
  };
  const hasResultMatch = Object.keys(resultMatch).length > 0;
  const preComputedMatch = Object.keys(match).length
    ? { $and: [filter, match] }
    : filter;

  const pipeline: any[] = [
    { $match: preComputedMatch },
    {
      $lookup: {
        from: "demo_panel_ndr_events",
        localField: "_id",
        foreignField: "orderId",
        pipeline: [{ $sort: { createdAt: -1 } }, { $limit: 1 }],
        as: "latestNdr",
      },
    },
    { $set: { latestNdr: { $arrayElemAt: ["$latestNdr", 0] } } },
    {
      $set: {
        ndrAttemptCount: "$latestNdr.attemptCount",
        ndrLastUpdate: { $ifNull: ["$ndrAttemptedAt", "$updatedAt"] },
        ndrPending: {
          $and: [
            { $eq: ["$status", "ndr"] },
            { $eq: [{ $ifNull: ["$latestNdr.actionTakenAt", null] }, null] },
          ],
        },
        ndrCategory: {
          $switch: {
            branches: [
              { case: { $ne: ["$status", "ndr"] }, then: "rto" },
              ...Object.entries(reasonPatterns).map(([key, regex]) => ({
                case: {
                  $regexMatch: {
                    input: { $ifNull: ["$ndrReason", ""] },
                    regex,
                    options: "i",
                  },
                },
                then: key,
              })),
            ],
            default: "other",
          },
        },
      },
    },
    {
      $facet: {
        couriers: [
          { $group: { _id: "$serviceProvider" } },
          { $sort: { _id: 1 } },
        ],
        counts: [
          ...(Object.keys(computedMatch).length ? [{ $match: computedMatch }] : []),
          { $group: { _id: "$ndrCategory", count: { $sum: 1 } } },
        ],
        orders: [
          ...(hasResultMatch ? [{ $match: resultMatch }] : []),
          { $sort: sort },
          { $skip: (page - 1) * limit },
          { $limit: limit },
          { $unset: "latestNdr" },
        ],
        total: [
          ...(hasResultMatch ? [{ $match: resultMatch }] : []),
          { $count: "count" },
        ],
      },
    },
  ];

  const [data] = await Order.aggregate(pipeline);
  const counts = Object.fromEntries(
    data.counts.map((item: any) => [item._id, item.count]),
  );
  counts.all = data.counts.reduce(
    (sum: number, item: any) => sum + item.count,
    0,
  );

  return {
    orders: data.orders as IOrder[],
    total: data.total[0]?.count || 0,
    counts,
    couriers: data.couriers.map((item: any) => item._id).filter(Boolean),
  };
}
