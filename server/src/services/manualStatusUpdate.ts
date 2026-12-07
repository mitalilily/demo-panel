import { Order, type IOrder, type OrderStatus } from "../models/Order.js";
import type { NdrAction } from "../models/NdrEvent.js";
import { TrackingEvent } from "../models/TrackingEvent.js";
import { dispatchWebhookEvent } from "./webhook.js";
import { statusToWebhookEvent } from "../config/courierStatusMap.js";
import { recordNdr } from "./ndrService.js";
import { updateManualRto } from "./rtoService.js";
import { AppError } from "../utils/AppError.js";
import logger from "../config/logger.js";

const TAG = "[ManualStatusUpdate]";

// ── Allowed transitions ──

const ALLOWED_TRANSITIONS: Partial<Record<OrderStatus, OrderStatus[]>> = {
  created: ["booked", "cancelled"],
  processing: ["booked", "cancelled"],
  booked: ["pickup_initiated", "shipped", "in_transit", "cancelled"],
  pickup_initiated: ["shipped", "in_transit", "out_for_delivery", "ndr", "rto_initiated", "cancelled"],
  shipped: ["in_transit", "out_for_delivery", "ndr", "rto_initiated"],
  in_transit: ["out_for_delivery", "delivered", "ndr", "rto_initiated"],
  out_for_delivery: ["delivered", "ndr", "rto_initiated"],
  ndr: ["in_transit", "out_for_delivery", "delivered", "rto_initiated"],
  rto_initiated: ["rto_in_transit", "rto_delivered"],
  rto_in_transit: ["rto_delivered"],
  // Terminal statuses — no transitions allowed
  delivered: [],
  cancelled: [],
  rto_delivered: [],
  lost: [],
};

// ── Status-specific handlers ──

interface StatusHandlerContext {
  order: IOrder;
  params: ManualUpdateParams;
}

/** Returns true if it fully handled save + tracking + webhook (delegated). */
type StatusHandler = (ctx: StatusHandlerContext) => Promise<boolean>;

const statusHandlers: Partial<Record<OrderStatus, StatusHandler>> = {
  delivered: async ({ order, params }) => {
    order.deliveredAt = new Date();

    if (order.paymentType === "cod" && params.codAmount) {
      order.codCollected = true;
      order.codCollectedAmount = params.codAmount;
      order.codCollectedAt = new Date();
    }

    return false;
  },

  ndr: async ({ order, params }) => {
    // Delegates fully — recordNdr handles order update, tracking event, and webhook
    await recordNdr({
      orderId: order._id.toString(),
      userId: order.userId.toString(),
      reason: params.ndrReason || "Manual NDR",
      remarks: params.remarks,
      location: params.location,
      nextAction: params.ndrNextAction,
      source: "admin",
    });

    return true;
  },

  rto_initiated: async ({ order, params }) => {
    // Delegates fully — updateManualRto handles order update, tracking event, and webhook
    await updateManualRto({
      orderId: order._id.toString(),
      phase: "initiated",
      remarks: params.remarks,
      rtoCharges: params.rtoCharges,
    });

    return true;
  },

  cancelled: async ({ order }) => {
    order.cancelledAt = new Date();
    return false;
  },

  shipped: async ({ order }) => {
    order.shippedAt = order.shippedAt || new Date();
    order.pickedUpAt = order.pickedUpAt || new Date();
    return false;
  },

  pickup_initiated: async ({ order }) => {
    order.shippedAt = order.shippedAt || new Date();
    return false;
  },
};

// ── Public API ──

export interface ManualUpdateParams {
  orderId: string;
  status: OrderStatus;
  remarks?: string;
  location?: string;
  ndrReason?: string;
  ndrNextAction?: NdrAction;
  rtoPhase?: string;
  rtoCharges?: number;
  codAmount?: number;
}

export class ManualUpdateError extends AppError {
  constructor(status: number, message: string) {
    super(status, message);
    this.name = "ManualUpdateError";
  }
}

/**
 * Update order status manually (admin flow for manual couriers).
 * Validates transitions and handles special status logic.
 */
export async function updateOrderStatus(params: ManualUpdateParams): Promise<IOrder> {
  const order = await Order.findById(params.orderId);
  if (!order) throw new ManualUpdateError(404, "Order not found");

  // Validate transition
  const allowed = ALLOWED_TRANSITIONS[order.status] ?? [];
  if (!allowed.includes(params.status)) {
    throw new ManualUpdateError(
      400,
      `Cannot transition from "${order.status}" to "${params.status}". Allowed: ${allowed.join(", ") || "none (terminal status)"}`,
    );
  }

  // Run status-specific handler (if any)
  const handler = statusHandlers[params.status];
  const delegated = handler ? await handler({ order, params }) : false;

  // Delegated statuses (ndr, rto) handle their own save + tracking + webhook
  if (delegated) {
    const freshOrder = await Order.findById(params.orderId);
    logger.info(`${TAG} Order ${order.orderId} status manually updated to "${params.status}"`);
    return freshOrder!;
  }

  // Update status, save, log tracking, and dispatch webhook
  order.status = params.status;
  await order.save();

  await TrackingEvent.create({
    orderId: order._id,
    userId: order.userId,
    awb: order.awb,
    statusCode: params.status,
    statusText: `Status updated to ${params.status}`,
    location: params.location,
    remarks: params.remarks,
    source: "admin",
  });

  const webhookEvent = statusToWebhookEvent(params.status);
  if (webhookEvent) {
    dispatchWebhookEvent(order.userId.toString(), webhookEvent, {
      order_id: order.orderId,
      awb_number: order.awb,
      status: params.status,
      courier_partner: order.serviceProvider,
      updated_at: new Date().toISOString(),
      remarks: params.remarks,
    });
  }

  logger.info(`${TAG} Order ${order.orderId} status manually updated to "${params.status}"`);
  return order;
}

/**
 * Get valid next statuses for an order (used by admin UI dropdown).
 */
export function getValidTransitions(currentStatus: OrderStatus): OrderStatus[] {
  return ALLOWED_TRANSITIONS[currentStatus] ?? [];
}
