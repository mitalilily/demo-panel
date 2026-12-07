import type mongoose from "mongoose";
import { Order, type IOrder } from "../models/Order.js";
import { RtoEvent, type RtoPhase } from "../models/RtoEvent.js";
import { TrackingEvent } from "../models/TrackingEvent.js";
import { Wallet } from "../models/Wallet.js";
import { TransactionType } from "../models/WalletTransaction.js";
import { createWalletTransaction } from "./wallet.js";
import { dispatchWebhookEvent } from "./webhook.js";
import { AppError } from "../utils/AppError.js";
import logger from "../config/logger.js";

const TAG = "[RtoService]";

export class RtoError extends AppError {
  constructor(status: number, message: string) {
    super(status, message);
    this.name = "RtoError";
  }
}

/**
 * Update RTO phase for manual couriers.
 * Handles wallet debit on initiation.
 */
export async function updateManualRto(params: {
  orderId: string;
  phase: RtoPhase;
  remarks?: string;
  rtoCharges?: number;
}): Promise<void> {
  const order = await Order.findById(params.orderId);
  if (!order) throw new RtoError(404, "Order not found");

  if (params.phase === "initiated") {
    // Debit wallet for RTO charges if not already billed
    if (!order.rtoBilled) {
      const charges = params.rtoCharges || order.rate?.rto || 0;
      if (charges > 0) {
        const wallet = await Wallet.findOne({ userId: order.userId });
        if (wallet) {
          await createWalletTransaction({
            walletId: wallet._id.toString(),
            amount: charges,
            type: TransactionType.DEBIT,
            reason: "RTO Charges",
            ref: order.orderId || order._id.toString(),
            meta: {
              awb: order.awb,
              orderId: order.orderId,
              courier_name: order.serviceProvider,
              rto_charges: charges,
            },
          });
        }
      }

      order.status = "rto_initiated";
      order.rtoStatus = "initiated" as any;
      order.rtoBilled = true;
      order.rtoCharges = charges;
      order.rtoRemarks = params.remarks;
    }

    // Dispatch webhook
    dispatchWebhookEvent(order.userId.toString(), "order.rto_initiated", {
      order_id: order.orderId,
      awb_number: order.awb,
      status: "rto_initiated",
      rto_charges: order.rtoCharges,
    });
  } else if (params.phase === "in_transit") {
    order.rtoStatus = "in_transit" as any;
    order.status = "rto_in_transit";

    dispatchWebhookEvent(order.userId.toString(), "order.rto_in_transit", {
      order_id: order.orderId,
      awb_number: order.awb,
      status: "rto_in_transit",
    });
  } else if (params.phase === "delivered") {
    order.rtoStatus = "delivered" as any;
    order.status = "rto_delivered";
    order.rtoReturnedAt = new Date();
    order.rtoRemarks = params.remarks || order.rtoRemarks;

    dispatchWebhookEvent(order.userId.toString(), "order.rto_delivered", {
      order_id: order.orderId,
      awb_number: order.awb,
      status: "rto_delivered",
      returned_at: order.rtoReturnedAt?.toISOString(),
    });
  }

  await order.save();

  // Create RTO event
  await RtoEvent.create({
    orderId: order._id,
    userId: order.userId,
    awb: order.awb,
    status: `rto_${params.phase}`,
    phase: params.phase,
    remarks: params.remarks,
    rtoCharges: params.rtoCharges,
    source: "admin",
  });

  // Log tracking event
  await TrackingEvent.create({
    orderId: order._id,
    userId: order.userId,
    awb: order.awb,
    statusCode: `rto_${params.phase}`,
    statusText: `RTO ${params.phase}`,
    remarks: params.remarks,
    source: "admin",
  });

  logger.info(`${TAG} RTO phase updated to "${params.phase}" for AWB=${order.awb}`);
}

/**
 * List RTO orders for admin panel.
 */
export async function listRtoOrders(params: {
  page?: number;
  limit?: number;
  search?: string;
  rtoPhase?: RtoPhase;
  userId?: string;
  scopeSellerIds?: string[] | mongoose.Types.ObjectId[];
  sort?: Record<string, 1 | -1>;
}): Promise<{ orders: IOrder[]; total: number }> {
  const page = params.page ?? 1;
  const limit = params.limit ?? 20;
  const skip = (page - 1) * limit;

  const filter: Record<string, unknown> = {
    status: { $in: ["rto_initiated", "rto_in_transit", "rto_delivered"] },
  };
  if (params.scopeSellerIds) filter.userId = { $in: params.scopeSellerIds };
  if (params.userId) filter.userId = params.userId;
  if (params.rtoPhase) filter.rtoStatus = params.rtoPhase;
  if (params.search) {
    filter.$or = [
      { orderId: { $regex: params.search, $options: "i" } },
      { clientOrderId: { $regex: params.search, $options: "i" } },
      { awb: { $regex: params.search, $options: "i" } },
      { "deliveryAddress.contactName": { $regex: params.search, $options: "i" } },
    ];
  }

  const [orders, total] = await Promise.all([
    Order.find(filter).sort(params.sort ?? { updatedAt: -1 }).skip(skip).limit(limit).lean(),
    Order.countDocuments(filter),
  ]);

  return { orders: orders as IOrder[], total };
}
