import mongoose from "mongoose";
import { Order, type IOrder, type OrderStatus } from "../models/Order.js";
import { TrackingEvent } from "../models/TrackingEvent.js";
import { Wallet } from "../models/Wallet.js";
import { TransactionType } from "../models/WalletTransaction.js";
import { createWalletTransaction } from "./wallet.js";
import { dispatchWebhookEvent } from "./webhook.js";
import { getProviderForOrder } from "./providers/index.js";
import { isOrderPickedUp } from "./orderPickup.js";
import { AppError } from "../utils/AppError.js";
import { notifyShopifyOrderStatus } from "./shopifyAppWebhook.service.js";
import logger from "../config/logger.js";
import { notifyAsync } from "./notificationService.js";

const TAG = "[OrderCancellation]";
const BULK_CANCEL_CONCURRENCY = 20;
const CANCEL_ORDER_TIMEOUT_MS = 15_000;

const CANCELLABLE_STATUSES: OrderStatus[] = [
  "created",
  "processing",
  "booked",
  "pickup_initiated",
];

export type CancellationOutcome = "cancelled" | "queued";

export interface CancellationResult {
  order: IOrder;
  outcome: CancellationOutcome;
  message: string;
}

export interface BulkCancellationItem {
  orderId: string;
  awb?: string;
  outcome: CancellationOutcome | "failed";
  message: string;
}

export interface BulkCancellationResult {
  total: number;
  cancelledCount: number;
  queuedCount: number;
  failedCount: number;
  results: BulkCancellationItem[];
}

export class CancellationError extends AppError {
  constructor(status: number, message: string) {
    super(status, message);
    this.name = "CancellationError";
  }
}

/**
 * Cancel only after the courier accepts the request. Shadowfax can queue a
 * cancellation (response code 304); queued orders stay active until a courier
 * webhook confirms cancellation, so their wallet is not refunded early.
 */
export async function cancelOrder(
  orderId: string,
  userId: string,
  reason?: string,
): Promise<CancellationResult> {
  const order = await Order.findOne({
    userId,
    $or: [
      ...(mongoose.Types.ObjectId.isValid(orderId) ? [{ _id: orderId }] : []),
      { orderId },
      { clientOrderId: orderId },
      { channelOrderId: orderId },
    ],
  });
  if (!order) throw new CancellationError(404, "Order not found");
  if (order.isDemoData) throw new CancellationError(409, "Sample shipments cannot send live courier cancellation requests.");

  if (order.cancellationStatus === "pending") {
    throw new CancellationError(409, "Cancellation is already pending with the courier");
  }

  if (!CANCELLABLE_STATUSES.includes(order.status)) {
    throw new CancellationError(
      400,
      `Cannot cancel order in "${order.status}" status. Cancellable statuses: ${CANCELLABLE_STATUSES.join(", ")}`,
    );
  }


  // If order has no AWB, or if it was externally fulfilled (e.g. Shopify sync without our courier booking)
  // cancel directly without courier API
  if (!order.awb) {
    order.status = "cancelled";
    order.cancellationStatus = "confirmed";
    order.cancellationError = undefined;
    order.cancellationRequestedAt = new Date();
    order.cancellationReason = reason;
    order.cancelledAt = new Date();
    await order.save();

    await TrackingEvent.create({
      orderId: order._id,
      userId: order.userId,
      awb: order.awb || "NO-AWB",
      statusCode: "cancelled",
      statusText: "Order Cancelled",
      remarks: reason || "Externally fulfilled order cancelled locally",
      source: "system",
    });

    dispatchWebhookEvent(userId, "order.cancelled", {
      order_id: order.orderId,
      status: "cancelled",
      cancelled_at: order.cancelledAt.toISOString(),
      reason,
    });

    notifyShopifyOrderStatus(order, "cancelled").catch((err) => {
      logger.warn(`${TAG} Shopify cancellation update failed: ${err.message}`);
    });

    return { order, outcome: "cancelled", message: "Order cancelled successfully" };
  }

  const provider = getProviderForOrder(order.serviceProvider, order.orderType);
  let providerResult: { success: boolean; error?: string; pending?: boolean; message?: string };

  if (!provider) {
    // If the courier provider is not integrated in SearchCraft (e.g. Amazon Logistics for Shopify orders, or unassigned courier),
    // skip the courier cancellation API call and proceed to cancel locally in SearchCraft and in Shopify.
    if (order.channel === "shopify" || !order.serviceProvider || order.serviceProvider.toLowerCase() === "unassigned") {
      logger.warn(
        `${TAG} Courier provider "${order.serviceProvider}" is not integrated in SearchCraft. Skipping courier cancellation and proceeding with local/Shopify cancellation (orderId=${order.orderId}, AWB=${order.awb}, channel=${order.channel}).`
      );
      providerResult = {
        success: true,
        message: `Order cancelled locally (${order.serviceProvider ? `courier "${order.serviceProvider}" not integrated` : "unassigned courier"})`,
      };
    } else {
      order.cancellationStatus = "failed";
      order.cancellationRequestedAt = new Date();
      order.cancellationReason = reason;
      order.cancellationError = `Courier provider "${order.serviceProvider}" is unavailable`;
      await order.save();
      throw new CancellationError(502, order.cancellationError);
    }
  } else {
    try {
      providerResult = await provider.cancelOrder(order.awb);
    } catch (error) {
      providerResult = { success: false, error: (error as Error).message };
    }
  }

  order.cancellationRequestedAt = new Date();
  order.cancellationReason = reason;

  if (!providerResult.success) {
    const error = providerResult.error || "Courier rejected the cancellation request";
    const errorLower = error.toLowerCase();

    // If the courier has no record of the order (404/Not Found), it's safe to cancel locally.
    // This commonly happens for externally fulfilled Shopify orders synced with an AWB.
    // Also, if the order came from Shopify, we allow local cancellation to proceed even if the courier API throws other errors.
    if (
      errorLower.includes("404") ||
      errorLower.includes("not found") ||
      errorLower.includes("could not find") ||
      errorLower.includes("seller cancelled") ||
      errorLower.includes("already cancel") ||
      errorLower.includes("already been cancel") ||
      order.channel === "shopify"
    ) {
      logger.warn(`${TAG} Proceeding with local cancellation despite courier error (AWB=${order.awb}, channel=${order.channel}): ${error}`);
    } else {
      order.cancellationStatus = "failed";
      order.cancellationError = error;
      await order.save();
      logger.warn(`${TAG} Courier cancellation failed AWB=${order.awb} provider=${order.serviceProvider}: ${error}`);
      throw new CancellationError(502, error);
    }
  }


  if (providerResult.pending) {
    const message = providerResult.message || "Cancellation queued by courier";
    order.cancellationStatus = "pending";
    order.cancellationError = undefined;
    await order.save();

    await TrackingEvent.create({
      orderId: order._id,
      userId: order.userId,
      awb: order.awb,
      statusCode: "cancellation_pending",
      statusText: "Cancellation Pending",
      remarks: message,
      source: "system",
    });

    logger.info(`${TAG} Cancellation queued AWB=${order.awb} provider=${order.serviceProvider}`);
    return { order, outcome: "queued", message };
  }

  order.status = "cancelled";
  order.cancellationStatus = "confirmed";
  order.cancellationError = undefined;
  order.cancelledAt = new Date();
  await order.save();

  // Check if order was already picked up before cancellation
  const wasPickedUp = await isOrderPickedUp(order);

  if (wasPickedUp) {
    logger.info(
      `${TAG} Order ${order.orderId} AWB=${order.awb} cancelled AFTER pickup — skipping freight refund`,
    );
  } else {
    const wallet = await Wallet.findOne({ userId });
    if (wallet) {
      const refundAmount = order.rate?.totalCharge || 0;
      if (refundAmount > 0) {
        await createWalletTransaction({
          walletId: wallet._id.toString(),
          amount: refundAmount,
          type: TransactionType.CREDIT,
          reason: "Freight Refund - Order Cancelled",
          ref: order.orderId || order._id.toString(),
          meta: {
            awb: order.awb,
            orderId: order.orderId,
            courier_name: order.serviceProvider,
            refund_amount: refundAmount,
            cancel_reason: reason,
          },
        });
      }
    }
  }

  const cancelRemarks = wasPickedUp
    ? `${reason || providerResult.message || "Cancelled"} (Cancelled after pickup - freight non-refundable)`
    : (reason || providerResult.message || "Cancelled by user");

  await TrackingEvent.create({
    orderId: order._id,
    userId: order.userId,
    awb: order.awb || "NO-AWB",
    statusCode: "cancelled",
    statusText: "Order Cancelled",
    remarks: cancelRemarks,
    source: "system",
  });

  dispatchWebhookEvent(userId, "order.cancelled", {
    order_id: order.orderId,
    awb_number: order.awb,
    status: "cancelled",
    courier_partner: order.serviceProvider,
    cancelled_at: order.cancelledAt?.toISOString(),
    reason,
  });

  notifyAsync({
    userId,
    event: "order.cancelled",
    data: {
      orderId: order.orderId,
      orderObjectId: order._id.toString(),
      awb: order.awb,
      reason: reason ?? "Cancelled by user",
    },
  });

  notifyShopifyOrderStatus(order, "cancelled").catch((err) => {
    logger.warn(`${TAG} Shopify cancellation update failed: ${err.message}`);
  });

  const message = wasPickedUp
    ? `${providerResult.message || "Order cancelled"} (Shipping charge is non-refundable as shipment was already picked up)`
    : (providerResult.message || "Order cancelled");
  logger.info(`${TAG} Order ${order.orderId} AWB=${order.awb} cancelled by ${order.serviceProvider} (wasPickedUp=${wasPickedUp})`);
  return { order, outcome: "cancelled", message };
}

export async function cancelOrdersBulk(
  orderIds: string[],
  userId: string,
  reason?: string,
): Promise<BulkCancellationResult> {
  const uniqueIds = [...new Set(orderIds)];
  const results = new Array<BulkCancellationItem>(uniqueIds.length);
  let nextIndex = 0;

  async function worker(): Promise<void> {
    while (nextIndex < uniqueIds.length) {
      const index = nextIndex++;
      const orderId = uniqueIds[index];
      try {
        const timeout = new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error("Cancellation timed out")), CANCEL_ORDER_TIMEOUT_MS),
        );
        const result = await Promise.race([cancelOrder(orderId, userId, reason), timeout]);
        results[index] = {
          orderId,
          awb: result.order.awb,
          outcome: result.outcome,
          message: result.message,
        };
      } catch (error) {
        results[index] = {
          orderId,
          outcome: "failed",
          message: error instanceof Error ? error.message : "Cancellation failed",
        };
      }
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(BULK_CANCEL_CONCURRENCY, uniqueIds.length) }, () => worker()),
  );

  return {
    total: results.length,
    cancelledCount: results.filter((item) => item.outcome === "cancelled").length,
    queuedCount: results.filter((item) => item.outcome === "queued").length,
    failedCount: results.filter((item) => item.outcome === "failed").length,
    results,
  };
}
