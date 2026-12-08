import mongoose from "mongoose";
import { Order, ORDER_STATUSES, type IOrder } from "../models/Order.js";
import { PickupAddress } from "../models/PickupAddress.js";
import { TrackingEvent } from "../models/TrackingEvent.js";
import { getOrderLabel, getOrderInvoice, generateManifest as generateManifestPdf } from "./documents/index.js";
import { dispatchWebhookEvent } from "./webhook.js";
import { notifyAsync } from "./notificationService.js";
import { getProvider } from "./providers/index.js";
import { AppError } from "../utils/AppError.js";
import { notifyShopifyOrderStatus, notifyShopifyShipment } from "./shopifyAppWebhook.service.js";
import logger from "../config/logger.js";

const TAG = "[ManifestService]";

export class ManifestError extends AppError {
  constructor(status: number, message: string) {
    super(status, message);
    this.name = "ManifestError";
  }
}

export interface ManifestResult {
  manifestUrl?: string;
  ordersProcessed: number;
  errors: Array<{ awb: string; error: string }>;
}

/**
 * Generate manifest for a list of orders.
 * This is THE key action after order creation — it does:
 * 1. Generate label (if missing)
 * 2. Generate invoice (if missing)
 * 3. Request pickup via courier API (if supported + not already requested)
 * 4. Update status → pickup_initiated (non-manual only)
 * 5. Generate manifest PDF
 */
export async function manifestOrders(
  orderIds: string[],
  userId: string,
): Promise<ManifestResult> {
  if (orderIds.length === 0) {
    throw new ManifestError(400, "No order IDs provided");
  }

  const validObjectIds = orderIds.filter((id) => mongoose.Types.ObjectId.isValid(id));
  const orders = await Order.find({
    userId,
    $or: [
      { _id: { $in: validObjectIds } },
      { orderId: { $in: orderIds } },
      { clientOrderId: { $in: orderIds } },
      { channelOrderId: { $in: orderIds } },
    ],
  });

  if (orders.length === 0) {
    throw new ManifestError(404, "No orders found");
  }
  if (orders.some(order => order.isDemoData)) throw new ManifestError(409, "Sample shipments cannot send live courier manifest or pickup requests. Download the sample PDF from admin documents instead.");

  const errors: Array<{ awb: string; error: string }> = [];
  let processedCount = 0;
  const pickupCounts = new Map<string, number>();
  const requestedPickupKeys = new Set<string>();

  for (const order of orders) {
    if (order.serviceProvider === "manual" || order.pickupRequestedAt) continue;
    const key = buildPickupRequestKey(order);
    const packageCount = Array.isArray(order.packages) && order.packages.length > 0 ? order.packages.length : 1;
    pickupCounts.set(key, (pickupCounts.get(key) || 0) + packageCount);
  }

  for (const order of orders) {
    if (!order.awb) {
      errors.push({ awb: order.orderId, error: "Order does not have an AWB yet" });
      continue;
    }
    try {
      await processOrderForManifest(order, pickupCounts, requestedPickupKeys);
      processedCount++;
    } catch (err) {
      errors.push({
        awb: order.awb || order.orderId,
        error: (err as Error).message,
      });
      logger.error(`${TAG} Failed to manifest AWB=${order.awb}: ${(err as Error).message}`);
    }
  }

  // Generate manifest PDF for all successfully processed orders
  let manifestUrl: string | undefined;
  try {
    const successOrderIds = orders
      .filter((o) => !errors.find((e) => e.awb === o.awb))
      .map((o) => o._id.toString());

    if (successOrderIds.length > 0) {
      const manifestResult = await generateManifestPdf(successOrderIds, userId);
      // manifestResult returns { buffer, contentType } — the URL is set inside the function
      manifestUrl = `manifest-${Date.now()}`;
    }
  } catch (err) {
    logger.error(`${TAG} Failed to generate manifest PDF: ${(err as Error).message}`);
  }

  return { manifestUrl, ordersProcessed: processedCount, errors };
}

function buildPickupRequestKey(order: IOrder): string {
  return [
    order.serviceProvider,
    order.pickupAddressId?.toString() || "",
    order.preferredPickupDate || "",
    order.preferredPickupTime || "",
  ].join("|");
}

/**
 * Process a single order for manifest:
 * 1. Generate label if missing
 * 2. Generate invoice if missing
 * 3. Request pickup if supported and not yet requested
 * 4. Update status
 */
async function processOrderForManifest(
  order: IOrder,
  pickupCounts: Map<string, number>,
  requestedPickupKeys: Set<string>,
): Promise<void> {
  if (!order.awb) throw new ManifestError(400, "Order does not have an AWB yet");
  const isManual = order.serviceProvider === "manual";
  const isTemporaryAwb = order.awb.startsWith("TEMP-") || order.awb.startsWith("SHIP-") || order.awb.startsWith("MAN");

  // 1. Generate label (skip for temp AWBs)
  if (!order.labelUrl && !isTemporaryAwb) {
    try {
      await getOrderLabel(order);
      logger.info(`${TAG} Label generated for AWB=${order.awb}`);
    } catch (err) {
      logger.warn(`${TAG} Label generation failed for AWB=${order.awb}: ${(err as Error).message}`);
    }
  }

  // 2. Generate invoice
  if (!order.invoiceUrl) {
    try {
      await getOrderInvoice(order);
      logger.info(`${TAG} Invoice generated for AWB=${order.awb}`);
    } catch (err) {
      logger.warn(`${TAG} Invoice generation failed for AWB=${order.awb}: ${(err as Error).message}`);
    }
  }

  // 3. Request pickup (if not already requested and not manual)
  if (!isManual && !order.pickupRequestedAt) {
    const provider = getProvider(order.serviceProvider);
    if (provider) {
      const pickupRequestKey = buildPickupRequestKey(order);
      if (!requestedPickupKeys.has(pickupRequestKey)) {
        const pickupAddress = await PickupAddress.findById(order.pickupAddressId).select("nickname").lean();
        const pickupLocation = pickupAddress?.nickname;
        const result = await provider.requestPickup(order.awb, {
          pickupDate: order.preferredPickupDate,
          pickupTime: order.preferredPickupTime,
          pickupLocation,
          expectedPackageCount: pickupCounts.get(pickupRequestKey) || 1,
        });
        requestedPickupKeys.add(pickupRequestKey);
        if (!result.success) {
          logger.warn(`${TAG} Pickup request failed for AWB=${order.awb}: ${result.error}`);
        }
      }
    }
  }

  // 4. Update status (only for non-manual orders that haven't progressed past booked)
  if (!isManual) {
    // Only advance to pickup_initiated if the current status is at or before it in
    // the canonical ORDER_STATUSES progression. Any status that comes after
    // (shipped, in_transit, ndr, rto_*, delivered, cancelled, lost …) must never
    // be overwritten — this is index-based so it stays correct as new statuses are added.
    const pickupIdx = ORDER_STATUSES.indexOf("pickup_initiated");
    const currentIdx = ORDER_STATUSES.indexOf(order.status as (typeof ORDER_STATUSES)[number]);
    const shouldUpdateStatus = currentIdx !== -1 && currentIdx <= pickupIdx;

    await Order.updateOne(
      { _id: order._id },
      {
        $set: {
          ...(shouldUpdateStatus && { status: "pickup_initiated" }),
          manifestUrl: `manifested-${Date.now()}`,
          pickupRequestedAt: new Date(),
        },
      },
    );

    if (shouldUpdateStatus) {
      // Log tracking event only when we actually advance the status
      await TrackingEvent.create({
        orderId: order._id,
        userId: order.userId,
        awb: order.awb,
        statusCode: "pickup_initiated",
        statusText: "Manifest Generated - Pickup Initiated",
        source: "system",
      });

      // Dispatch webhook
      dispatchWebhookEvent(order.userId.toString(), "order.pickup_initiated", {
        order_id: order.orderId,
        awb_number: order.awb,
        status: "pickup_initiated",
        courier_partner: order.serviceProvider,
        manifested_at: new Date().toISOString(),
      });

      notifyAsync({
        userId: order.userId.toString(),
        event: "order.pickup_initiated",
        data: {
          orderId: order.orderId,
          orderObjectId: order._id.toString(),
          awb: order.awb,
          courier: order.serviceProvider,
        },
      });
      notifyShopifyOrderStatus(order, "pickup_initiated").catch((err) => {
        logger.warn(`${TAG} Shopify status update failed for ${order.orderId}: ${err.message}`);
      });
      notifyShopifyShipment(order).catch((err) => {
        logger.warn(`${TAG} Shopify shipment update failed for ${order.orderId}: ${err.message}`);
      });
    } else {
      logger.info(`${TAG} AWB=${order.awb} already past pickup (status=${order.status}), skipping status update`);
    }
  }
}
