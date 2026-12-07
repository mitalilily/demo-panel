import { Order, type IOrder, type OrderStatus } from "../models/Order.js";
import { TrackingEvent } from "../models/TrackingEvent.js";
import { NdrEvent } from "../models/NdrEvent.js";
import { RtoEvent } from "../models/RtoEvent.js";
import { Wallet } from "../models/Wallet.js";
import { TransactionType } from "../models/WalletTransaction.js";
import { createWalletTransaction } from "./wallet.js";
import { dispatchWebhookEvent } from "./webhook.js";
import { notifyAsync } from "./notificationService.js";
import { resolveOrderStatus, statusToWebhookEvent } from "../config/courierStatusMap.js";
import { createCodRemittance } from "./codRemittance.js";
import { isPhysicalPickupStatus, isOrderPickedUp } from "./orderPickup.js";
import { notifyShopifyOrderStatus } from "./shopifyAppWebhook.service.js";
import { sendWhatsappOrderNotification } from "./whatsapp.service.js";
import { emitToAdmins } from "./realtime.js";
import logger from "../config/logger.js";

const TAG = "[WebhookProcessor]";


// ── Normalized webhook payload ──

export interface NormalizedWebhookPayload {
  awb: string;
  provider: string;
  courierStatus: string;
  courierStatusCode?: string;
  remark?: string;
  location?: string;
  eventTimestamp?: string;
  chargedWeight?: number;
  /** Courier-reported physical pickup time, when the response carries one. */
  pickedUpAt?: string;
  /** Courier-promised delivery date (ISO string or ms epoch), when the payload carries one. */
  expectedDeliveryDate?: string | number;
  rawPayload: Record<string, unknown>;
}

/** Parse a courier EDD value (ISO/date string or ms epoch) into a Date. */
function parseExpectedDeliveryDate(val: unknown): Date | null {
  if (val === undefined || val === null || val === "") return null;
  const num = typeof val === "string" && /^\d{10,13}$/.test(val) ? Number(val) : val;
  if (typeof num === "number") {
    const d = new Date(num < 1e12 ? num * 1000 : num);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  if (typeof num !== "string") return null;
  const d = new Date(num);
  return Number.isNaN(d.getTime()) ? null : d;
}

// ── Status transition validation ──

export interface TransitionValidation {
  allowed: boolean;
  reason?: string;
  overrideStatus?: OrderStatus;
}

const TERMINAL_STATUSES: ReadonlySet<OrderStatus> = new Set([
  "delivered",
  "rto_delivered",
  "cancelled",
  "lost",
]);

const RTO_STATUSES: ReadonlySet<OrderStatus> = new Set([
  "rto_initiated",
  "rto_in_transit",
  "rto_delivered",
]);

// How many times an event is re-evaluated when another event changes the
// order's status between our read and our write.
const MAX_CLAIM_RETRIES = 2;

const PRE_PICKUP_STATUSES: ReadonlySet<OrderStatus> = new Set([
  "created",
  "processing",
  "booked",
  "pickup_initiated",
]);

/**
 * Validates whether an incoming webhook status can be applied to an order.
 * Prevents:
 * 1. Overwriting terminal statuses (delivered, rto_delivered, cancelled, lost).
 * 2. RTO orders reverting back to forward delivery.
 * 3. Pre-pickup orders skipping straight to NDR or RTO before physical pickup
 *    (out for delivery / delivered are allowed — they imply pickup happened).
 * 4. Backward regression (e.g. out_for_delivery moving back to in_transit on delayed scans).
 */
export function validateWebhookTransition(
  order: IOrder,
  newStatus: OrderStatus,
  payload: NormalizedWebhookPayload,
): TransitionValidation {
  const currentStatus = order.status;

  // 1. Terminal statuses cannot be changed by webhook scans
  if (TERMINAL_STATUSES.has(currentStatus)) {
    return {
      allowed: false,
      reason: `Order is already in terminal state '${currentStatus}'; cannot transition to '${newStatus}'`,
    };
  }

  // 2. RTO leg protection — an order in return journey cannot revert to forward delivery
  if (RTO_STATUSES.has(currentStatus)) {
    if (newStatus === "rto_delivered") {
      return { allowed: true };
    }
    if (newStatus === "rto_in_transit") {
      return { allowed: true };
    }
    // If courier sends 'out_for_delivery' while in rto_initiated, it means OFD back to seller
    if (newStatus === "out_for_delivery" && currentStatus === "rto_initiated") {
      return { allowed: true, overrideStatus: "rto_in_transit" };
    }
    // Delhivery uses RT:In Transit for the entire return journey (both initiation and
    // in-transit scans), so polling keeps sending rto_initiated. When the order is
    // already rto_initiated and the courier repeats it, advance to rto_in_transit.
    if (newStatus === "rto_initiated" && currentStatus === "rto_initiated") {
      return { allowed: true, overrideStatus: "rto_in_transit" };
    }
    // Reject regression to forward status
    return {
      allowed: false,
      reason: `Order is in RTO leg ('${currentStatus}'); cannot regress to forward status '${newStatus}'`,
    };
  }

  // 3. Pre-pickup protection — order has not left seller warehouse yet
  const isPhysicallyPickedUp = Boolean(order.pickedUpAt || order.shippedAt);
  if (PRE_PICKUP_STATUSES.has(currentStatus) && !isPhysicallyPickedUp) {
    // If the courier sends physical pickup status while pre-pickup, allow transition
    if (isPhysicalPickupStatus(payload.courierStatus, payload.remark)) {
      return { allowed: true };
    }

    // Out for delivery / delivered can only happen after pickup, so the
    // courier saying so is proof of pickup even if we never got that scan.
    if (newStatus === "out_for_delivery" || newStatus === "delivered") {
      return { allowed: true };
    }

    // Cannot jump straight to NDR or RTO without pickup — couriers report
    // pickup-side failures with the same words.
    if (newStatus === "ndr") {
      return {
        allowed: false,
        reason: `Order has not been picked up from warehouse yet; pickup delay cannot transition order to NDR`,
      };
    }
    if (RTO_STATUSES.has(newStatus)) {
      return {
        allowed: false,
        reason: `Order has not been picked up from warehouse yet; cannot transition to RTO`,
      };
    }
  }

  // 4. Out-of-order forward regression protection
  // If order is already out_for_delivery, delayed in_transit/shipped/booked scans should not downgrade it
  if (currentStatus === "out_for_delivery") {
    if (newStatus === "in_transit" || newStatus === "shipped" || PRE_PICKUP_STATUSES.has(newStatus)) {
      return {
        allowed: false,
        reason: `Order is already out for delivery; delayed '${newStatus}' scan ignored`,
      };
    }
  }

  // If order is in_transit or shipped, delayed pre-pickup scans should not revert it
  if (currentStatus === "in_transit" || currentStatus === "shipped") {
    if (PRE_PICKUP_STATUSES.has(newStatus)) {
      return {
        allowed: false,
        reason: `Order is already dispatched ('${currentStatus}'); delayed '${newStatus}' scan ignored`,
      };
    }
  }

  return { allowed: true };
}

// ── Main processor ──

/**
 * Process an incoming webhook/poll event from any courier.
 * This is the single entry point for all status updates.
 *
 * 1. Find order by AWB
 * 2. Resolve internal status
 * 3. Validate state transition
 * 4. Handle special statuses (delivered/NDR/RTO/cancelled/lost)
 * 5. Update order
 * 6. Log tracking event
 * 7. Dispatch outgoing webhook to merchant
 */
export async function processWebhookEvent(
  payload: NormalizedWebhookPayload,
  source: "webhook" | "polling" = "webhook",
  attempt = 0,
): Promise<{ processed: boolean; orderId?: string; newStatus?: string }> {
  const { awb, provider, courierStatus, courierStatusCode, remark, location, eventTimestamp, rawPayload } = payload;

  const startMs = Date.now();

  // 1. Find order
  const order = await Order.findOne({ awb }).lean<IOrder>();
  if (!order) {
    logger.warn(`${TAG} Order not found for AWB=${awb} provider=${provider} courierStatus="${courierStatus}" — stale webhook?`, {
      awb, provider, courierStatus, source,
    });
    return { processed: false };
  }

  const orderId = order._id.toString();
  const logCtx = { awb, orderId: order.orderId, provider, courierStatus, courierStatusCode, source };

  // Keep the courier's latest promised delivery date for reports
  const edd = parseExpectedDeliveryDate(payload.expectedDeliveryDate);
  if (edd && edd.getTime() !== order.expectedDeliveryDate?.getTime()) {
    await Order.updateOne({ _id: order._id }, { $set: { expectedDeliveryDate: edd } });
  }

  // Polling only returns the latest status, so when we never saw the pickup
  // scan the order still looks un-picked. Use the courier's own pickup time
  // when the response has one, so the pre-pickup guard sees the real state.
  // Skip on terminal orders — pickedUpAt must not be written after cancellation/delivery.
  if (!order.pickedUpAt && !order.shippedAt && payload.pickedUpAt && !TERMINAL_STATUSES.has(order.status)) {
    const pickupDate = new Date(payload.pickedUpAt);
    if (!Number.isNaN(pickupDate.getTime())) {
      await Order.updateOne({ _id: order._id }, { $set: { pickedUpAt: pickupDate, shippedAt: pickupDate } });
      (order as any).pickedUpAt = pickupDate;
      (order as any).shippedAt = pickupDate;
      logger.info(`${TAG} Recorded courier pickup time for AWB=${awb} at ${pickupDate.toISOString()}`);
    }
  }

  // 2. Resolve status — use the order's persisted serviceProvider as the
  //    authoritative key (e.g. "xpressbees_b2b" vs "xpressbees") since the
  //    same webhook URL can serve both flows. The payload.provider is only
  //    for logging context. Pass courierStatusCode so couriers like Delhivery
  //    can use composite (StatusType:Status) keys to disambiguate forward
  //    vs RTO legs that share the same Status string.
  const resolvedStatus = resolveOrderStatus(order.serviceProvider, courierStatus, remark || "", courierStatusCode);
  if (!resolvedStatus) {
    logger.info(`${TAG} Unmapped courier status — logging event only`, {
      ...logCtx, remark: remark?.slice(0, 200), location,
    });
    await logTrackingEvent(order, courierStatus, courierStatusCode, remark, location, eventTimestamp, rawPayload, source);
    return { processed: true, orderId };
  }

  // 3. Validate state transition (protects against backward regressions, terminal overwrites, and RTO regressions)
  const transition = validateWebhookTransition(order, resolvedStatus, payload);
  if (!transition.allowed) {
    logger.info(`${TAG} Transition rejected: ${order.status} → ${resolvedStatus} (${transition.reason}) — logging event only`, {
      ...logCtx, previousStatus: order.status, rejectedStatus: resolvedStatus, reason: transition.reason,
    });

    // Check if this event confirms physical pickup even if status doesn't change.
    // Skip on terminal orders — pickedUpAt must not be written after cancellation/delivery.
    if (!order.pickedUpAt && isPhysicalPickupStatus(courierStatus, remark) && !TERMINAL_STATUSES.has(order.status)) {
      const pickupDate = eventTimestamp ? new Date(eventTimestamp) : new Date();
      await Order.updateOne(
        { _id: order._id },
        { $set: { pickedUpAt: pickupDate, shippedAt: order.shippedAt || pickupDate } },
      );
      (order as any).pickedUpAt = pickupDate;
      (order as any).shippedAt = order.shippedAt || pickupDate;
      logger.info(`${TAG} Recorded physical pickup for AWB=${awb} at ${pickupDate.toISOString()}`);
    }

    await logTrackingEvent(order, courierStatus, courierStatusCode, remark, location, eventTimestamp, rawPayload, source);
    return { processed: true, orderId, newStatus: order.status };
  }

  const effectiveStatus = transition.overrideStatus || resolvedStatus;

  // 4. Duplicate check — skip if already in this status (prevent double processing)
  if (order.status === effectiveStatus) {
    // If order was in pickup_initiated (e.g. from manifest generation) and courier now confirms physical pickup:
    if (!order.pickedUpAt && isPhysicalPickupStatus(courierStatus, remark) && !TERMINAL_STATUSES.has(order.status)) {
      const pickupDate = eventTimestamp ? new Date(eventTimestamp) : new Date();
      await Order.updateOne(
        { _id: order._id },
        { $set: { pickedUpAt: pickupDate, shippedAt: order.shippedAt || pickupDate } },
      );
      (order as any).pickedUpAt = pickupDate;
      (order as any).shippedAt = order.shippedAt || pickupDate;
      logger.info(`${TAG} Recorded physical pickup for AWB=${awb} at ${pickupDate.toISOString()}`);
    }
    logger.info(`${TAG} Duplicate — AWB=${awb} already "${effectiveStatus}", event logged`, logCtx);
    await logTrackingEvent(order, courierStatus, courierStatusCode, remark, location, eventTimestamp, rawPayload, source);
    return { processed: true, orderId, newStatus: effectiveStatus };
  }

  // 5. Build update object
  const updateFields: Record<string, unknown> = {
    status: effectiveStatus,
  };

  // If this event confirms physical pickup, also record pickedUpAt and shippedAt
  if (!order.pickedUpAt && isPhysicalPickupStatus(courierStatus, remark)) {
    const pickupDate = eventTimestamp ? new Date(eventTimestamp) : new Date();
    updateFields.pickedUpAt = pickupDate;
    if (!order.shippedAt) updateFields.shippedAt = pickupDate;
  }

  // 6. Claim the transition atomically before running side effects. Couriers
  //    push scans in bursts and the poller overlaps with them, so another event
  //    may have moved the order since we read it. Without this guard a late
  //    "In Transit" scan overwrites a "Delivered" that landed in between, and
  //    concurrent duplicates both run the wallet/COD side effects. On a miss,
  //    re-evaluate the event against the fresh order.
  const claim = await Order.updateOne(
    { _id: order._id, status: order.status },
    { $set: { status: effectiveStatus } },
  );
  if (claim.matchedCount === 0) {
    if (attempt < MAX_CLAIM_RETRIES) {
      logger.info(`${TAG} AWB=${awb} changed status concurrently — re-evaluating "${courierStatus}"`, logCtx);
      return processWebhookEvent(payload, source, attempt + 1);
    }
    logger.warn(`${TAG} AWB=${awb} still contended after ${attempt + 1} attempts — logging event only`, logCtx);
    await logTrackingEvent(order, courierStatus, courierStatusCode, remark, location, eventTimestamp, rawPayload, source);
    return { processed: true, orderId };
  }

  // 7. Handle special statuses. If they fail, release the claim so the
  //    courier's retry (or the next poll) processes the event again.
  try {
    await handleSpecialStatus(order, effectiveStatus, payload, updateFields);
  } catch (err) {
    await Order.updateOne({ _id: order._id, status: effectiveStatus }, { $set: { status: order.status } });
    throw err;
  }

  // 8. Capture weight data if provided
  if (payload.chargedWeight && payload.chargedWeight > 0) {
    updateFields.chargeableWeight = payload.chargedWeight;
  }

  // 9. Update order (status was already written by the claim above)
  const { status: _claimedStatus, ...remainingFields } = updateFields;
  if (Object.keys(remainingFields).length > 0) {
    await Order.updateOne({ _id: order._id }, { $set: remainingFields });
  }

  // 10. Log tracking event
  await logTrackingEvent(order, courierStatus, courierStatusCode, remark, location, eventTimestamp, rawPayload, source);

  // 11. Dispatch outgoing webhook to merchant
  const webhookEvent = statusToWebhookEvent(effectiveStatus);
  if (webhookEvent) {
    dispatchWebhookEvent(order.userId.toString(), webhookEvent as any, {
      order_id: order.orderId,
      awb_number: order.awb,
      status: effectiveStatus,
      courier_partner: order.serviceProvider,
      courier_status: courierStatus,
      location: location || null,
      remark: remark || null,
      event_timestamp: eventTimestamp || new Date().toISOString(),
    });

    notifyAsync({
      userId: order.userId.toString(),
      event: webhookEvent,
      data: {
        orderId: order.orderId,
        orderObjectId: order._id.toString(),
        awb: order.awb,
        courier: order.serviceProvider,
        location: location ?? "",
        reason: remark ?? "",
        city: order.deliveryAddress?.city ?? "",
      },
    });
  }

  // 12. Push live update to connected admin panels
  emitToAdmins("order:status_changed", {
    orderId: order.orderId,
    awb: order.awb,
    previousStatus: order.status,
    newStatus: effectiveStatus,
    serviceProvider: order.serviceProvider,
  });

  // 13. Forward status update to Shopify App
  notifyShopifyOrderStatus(order, effectiveStatus).catch((err) => {
    logger.warn(`${TAG} Shopify status update webhook failed for ${order.orderId}: ${err.message}`);
  });

  // 14. Send WhatsApp notification to buyer (fire-and-forget)
  sendWhatsappOrderNotification(order, effectiveStatus).catch((err) => {
    logger.warn(`${TAG} WhatsApp notification failed for ${order.orderId}: ${err.message}`);
  });

  const durationMs = Date.now() - startMs;
  logger.info(`${TAG} AWB=${awb} status ${order.status} → ${effectiveStatus} (${durationMs}ms)`, {
    ...logCtx, previousStatus: order.status, newStatus: effectiveStatus,
    durationMs, remark: remark?.slice(0, 200), location,
  });
  return { processed: true, orderId, newStatus: effectiveStatus };
}

// ── Special status handlers ──

async function handleSpecialStatus(
  order: IOrder,
  newStatus: OrderStatus,
  payload: NormalizedWebhookPayload,
  updateFields: Record<string, unknown>,
): Promise<void> {
  switch (newStatus) {
    case "delivered": {
      updateFields.deliveredAt = new Date();
      // The pickup scan may never have reached us; delivery proves it happened.
      const fallbackPickup = payload.eventTimestamp ? new Date(payload.eventTimestamp) : new Date();
      updateFields.pickedUpAt = updateFields.pickedUpAt || order.pickedUpAt || fallbackPickup;
      updateFields.shippedAt = updateFields.shippedAt || order.shippedAt || fallbackPickup;
      // COD: auto-create remittance record for tracking
      if (order.paymentType === "cod" && !order.codCollected) {
        updateFields.codCollected = false; // will be set to true by admin
        try {
          await createCodRemittance({
            userId: order.userId.toString(),
            orderId: order._id.toString(),
            orderType: order.orderType,
            orderNumber: order.orderId,
            awbNumber: order.awb,
            courierPartner: order.serviceProvider,
            codAmount: order.codAmount || order.orderAmount,
          });
        } catch (err) {
          logger.error(`${TAG} Failed to create COD remittance for AWB=${order.awb}: ${(err as Error).message}`);
        }
      }
      break;
    }

    case "ndr": {
      updateFields.ndrReason = payload.remark || payload.courierStatus;
      updateFields.ndrAttemptedAt = new Date();
      const prevNdrCount = await NdrEvent.countDocuments({ orderId: order._id });
      // Create NDR event record
      await NdrEvent.create({
        orderId: order._id,
        userId: order.userId,
        awb: order.awb,
        status: payload.courierStatus,
        reason: payload.remark || payload.courierStatus || "Delivery failed",
        location: payload.location,
        attemptDate: payload.eventTimestamp ? new Date(payload.eventTimestamp) : new Date(),
        attemptCount: prevNdrCount + 1,
        source: "webhook",
        rawPayload: payload.rawPayload,
      });
      break;
    }

    case "rto_initiated":
      updateFields.rtoStatus = "initiated";
      if (!order.ndrAttemptedAt) updateFields.ndrAttemptedAt = new Date();
      // Debit wallet for RTO charges if not already billed
      if (!order.rtoBilled && order.rate?.rto > 0) {
        try {
          const wallet = await Wallet.findOne({ userId: order.userId });
          if (wallet) {
            await createWalletTransaction({
              walletId: wallet._id.toString(),
              amount: order.rate.rto,
              type: TransactionType.DEBIT,
              reason: "RTO Charges",
              ref: order.orderId || order._id.toString(),
              meta: {
                awb: order.awb,
                orderId: order.orderId,
                courier_name: order.serviceProvider,
                rto_charges: order.rate.rto,
              },
            });
            updateFields.rtoBilled = true;
            updateFields.rtoCharges = order.rate.rto;
          }
        } catch (err) {
          logger.error(`${TAG} Failed to debit RTO charges for AWB=${order.awb}: ${(err as Error).message}`);
        }
      }
      // Create RTO event
      await RtoEvent.create({
        orderId: order._id,
        userId: order.userId,
        awb: order.awb,
        status: payload.courierStatus,
        phase: "initiated",
        reason: payload.remark || "RTO initiated by courier",
        source: "webhook",
        rtoCharges: order.rate?.rto || 0,
        rawPayload: payload.rawPayload,
      });
      break;

    case "rto_in_transit":
      updateFields.rtoStatus = "in_transit";
      await RtoEvent.create({
        orderId: order._id,
        userId: order.userId,
        awb: order.awb,
        status: payload.courierStatus,
        phase: "in_transit",
        source: "webhook",
        rawPayload: payload.rawPayload,
      });
      break;

    case "rto_delivered":
      updateFields.rtoStatus = "delivered";
      updateFields.rtoReturnedAt = new Date();
      await RtoEvent.create({
        orderId: order._id,
        userId: order.userId,
        awb: order.awb,
        status: payload.courierStatus,
        phase: "delivered",
        source: "webhook",
        rawPayload: payload.rawPayload,
      });
      break;

    case "cancelled":
      updateFields.cancelledAt = new Date();
      updateFields.cancellationStatus = "confirmed";
      updateFields.cancellationError = null;

      // Refund freight only if the shipment was not physically picked up.
      // pickup_initiated means manifest generated / pickup requested — not physical pickup.
      // Physical pickup is tracked by pickedUpAt/shippedAt fields and pickup TrackingEvents.
      const wasPickedUp = await isOrderPickedUp(order);
      if (wasPickedUp) {
        logger.info(
          `${TAG} Order AWB=${order.awb} cancelled AFTER physical pickup — skipping freight refund`,
        );
      } else {
        // Refund freight to wallet (only if cancelled BEFORE pickup)
        try {
          const wallet = await Wallet.findOne({ userId: order.userId });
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
                },
              });
            }
          }
        } catch (err) {
          logger.error(`${TAG} Failed to refund freight for AWB=${order.awb}: ${(err as Error).message}`);
        }
      }
      break;

    case "lost":
      // Lost shipments are not refunded: the freight charge is not returned to the seller
      break;

    case "shipped":
      const shippedDate = payload.eventTimestamp ? new Date(payload.eventTimestamp) : new Date();
      updateFields.shippedAt = updateFields.shippedAt || shippedDate;
      updateFields.pickedUpAt = updateFields.pickedUpAt || shippedDate;
      break;

    case "pickup_initiated":
      if (isPhysicalPickupStatus(payload.courierStatus, payload.remark)) {
        const pickupDate = payload.eventTimestamp ? new Date(payload.eventTimestamp) : new Date();
        updateFields.pickedUpAt = updateFields.pickedUpAt || pickupDate;
        updateFields.shippedAt = updateFields.shippedAt || pickupDate;
      }
      break;

    case "in_transit":
    case "out_for_delivery":
      const transitDate = payload.eventTimestamp ? new Date(payload.eventTimestamp) : new Date();
      updateFields.pickedUpAt = updateFields.pickedUpAt || order.pickedUpAt || transitDate;
      updateFields.shippedAt = updateFields.shippedAt || order.shippedAt || transitDate;
      break;
  }
}

// ── Tracking event logger ──

// Courier timestamps arrive without timezone info (they're in IST). new Date()
// on a UTC server would treat them as UTC, storing them 5:30 h ahead. Append
// +05:30 for strings that have no TZ designator.
function parseEventTimestamp(ts: string): Date | undefined {
  if (!ts) return undefined;
  const hasZone = /Z$/i.test(ts) || /[+-]\d{2}:?\d{2}$/.test(ts);
  const normalized = hasZone ? ts : ts.trim().replace(" ", "T") + "+05:30";
  const d = new Date(normalized);
  return isNaN(d.getTime()) ? undefined : d;
}

async function logTrackingEvent(
  order: IOrder,
  courierStatus: string,
  courierStatusCode: string | undefined,
  remark: string | undefined,
  location: string | undefined,
  eventTimestamp: string | undefined,
  rawPayload: Record<string, unknown>,
  source: "webhook" | "polling",
): Promise<void> {
  try {
    // The poller re-reads every active order on each run, so most of what it
    // sees is the scan we already have. Only log when something changed.
    if (source === "polling") {
      const last = await TrackingEvent.findOne({ orderId: order._id })
        .sort({ createdAt: -1 })
        .select("statusText location remarks")
        .lean();
      if (
        last &&
        last.statusText === courierStatus &&
        (last.location || "") === (location || "") &&
        (last.remarks || "") === (remark || "")
      ) {
        return;
      }
    }

    await TrackingEvent.create({
      orderId: order._id,
      userId: order.userId,
      awb: order.awb,
      statusCode: courierStatusCode || courierStatus,
      statusText: courierStatus,
      location,
      remarks: remark,
      source,
      rawPayload,
      courierEventCode: courierStatusCode,
      eventTimestamp: eventTimestamp ? parseEventTimestamp(eventTimestamp) : undefined,
    });
  } catch (err) {
    logger.error(`${TAG} Failed to log tracking event for AWB=${order.awb}: ${(err as Error).message}`);
  }
}

// ── Courier-specific payload normalizers ──

/**
 * Normalize a Delhivery webhook payload.
 * Delhivery pushes: { Shipment: { Status: { Status, StatusType, StatusDateTime, StatusLocation, Instructions }, AWB, ReferenceNo } }
 */
export function normalizeDelhiveryWebhook(body: Record<string, unknown>): NormalizedWebhookPayload | null {
  const shipment = body.Shipment as Record<string, unknown> | undefined;
  if (!shipment) return null;

  const status = shipment.Status as Record<string, unknown> | undefined;
  if (!status) return null;

  return {
    awb: (shipment.AWB as string) || "",
    provider: "delhivery",
    courierStatus: (status.Status as string) || "",
    courierStatusCode: (status.StatusType as string) || undefined,
    remark: (status.Instructions as string) || undefined,
    location: (status.StatusLocation as string) || undefined,
    eventTimestamp: (status.StatusDateTime as string) || undefined,
    expectedDeliveryDate:
      (shipment.ExpectedDeliveryDate as string) || (shipment.PromisedDeliveryDate as string) || undefined,
    rawPayload: body,
  };
}

/**
 * Normalize a Delhivery B2B (LTL) shipment-status webhook payload.
 *
 * Delhivery LTL pushes status updates per the customizable schema agreed in
 * the webhook requirement document (clients can customise field names). We
 * accept the most common variants:
 *   { lrn, status, status_type, location, scan_datetime, remarks, awb, ... }
 *   { LRN, Status, StatusType, Location, EventDateTime, Remarks }
 *   { lr_number, current_status, ... }
 *
 * The AWB stored on the order may be the LR number itself, or `JOB:<jobId>`
 * if the manifest callback hasn't fired yet — the latter case is handled by
 * the dedicated manifest-callback endpoint, not this normalizer.
 */
export function normalizeDelhiveryB2bWebhook(body: Record<string, unknown>): NormalizedWebhookPayload | null {
  const lr =
    (body.lrn as string) ||
    (body.LRN as string) ||
    (body.lr_number as string) ||
    (body.lrNumber as string) ||
    (body.awb as string) ||
    (body.AWB as string);

  if (!lr) return null;

  const status =
    (body.status as string) ||
    (body.Status as string) ||
    (body.current_status as string) ||
    "";

  const statusType =
    (body.status_type as string) ||
    (body.StatusType as string) ||
    (body.statusType as string) ||
    undefined;

  return {
    awb: lr,
    provider: "delhivery_b2b",
    courierStatus: status,
    courierStatusCode: statusType,
    remark: (body.remarks as string) || (body.Remarks as string) || (body.instructions as string) || undefined,
    location: (body.location as string) || (body.Location as string) || undefined,
    eventTimestamp:
      (body.scan_datetime as string) ||
      (body.EventDateTime as string) ||
      (body.event_time as string) ||
      undefined,
    rawPayload: body,
  };
}

/**
 * Normalize an Ekart (Elite Ekart Logistics) `track_updated` webhook payload.
 *
 * Elite pushes:
 * {
 *   ctime: 1657523187604,        // event time (ms epoch)
 *   status: "Delivered",         // human-readable status string
 *   location: "",
 *   desc: "Delivered Successfully",
 *   attempts: "0",
 *   pickupTime: 1655980197000,
 *   wbn: "318019134877",         // vendor waybill
 *   id: "501346BN6838925",       // Ekart tracking id (this is what we store as order.awb)
 *   orderNumber: "41839",        // our internal orderId
 *   edd: 1657523187609
 * }
 *
 * Reference: https://app.elite.ekartlogistics.in/api/docs#operation/edit_webhook
 */
export function normalizeEkartWebhook(body: Record<string, unknown>): NormalizedWebhookPayload | null {
  // Primary AWB is Ekart's tracking `id` (matches what EkartProvider stores as order.awb).
  // Fall back to `wbn` (vendor waybill) for safety if `id` is missing.
  const trackingId = (body.id as string) || (body.wbn as string);
  if (!trackingId) return null;

  const ctime = body.ctime as number | string | undefined;
  const eventTimestamp =
    typeof ctime === "number"
      ? new Date(ctime).toISOString()
      : typeof ctime === "string" && ctime
        ? ctime
        : undefined;

  return {
    awb: String(trackingId),
    provider: "ekart",
    courierStatus: (body.status as string) || "",
    remark: (body.desc as string) || undefined,
    location: (body.location as string) || undefined,
    eventTimestamp,
    expectedDeliveryDate: (body.edd as number | string) || undefined,
    rawPayload: body,
  };
}

export function normalizeShadowfaxWebhook(body: Record<string, unknown>): NormalizedWebhookPayload | null {
  const awb =
    (body.awb_number as string) ||
    (body.awb as string) ||
    (body.tracking_id as string) ||
    (body.waybill as string) ||
    (body.wbn as string);
  if (!awb) return null;

  const event = (body.event as string) || (body.status_id as string) || (body.status_code as string) || "";
  const status = (body.status as string) || "";
  const courierStatus = event || status;
  if (!courierStatus) return null;

  return {
    awb,
    provider: "shadowfax",
    courierStatus,
    courierStatusCode: event || undefined,
    remark: (body.comments as string) || (body.remark as string) || (body.message as string) || undefined,
    location:
      (body.current_location as string) ||
      (body.location as string) ||
      (body.currentLocation as string) ||
      undefined,
    eventTimestamp:
      (body.event_timestamp as string) ||
      (body.event_time as string) ||
      (body.updated_at as string) ||
      (body.status_last_updated_at as string) ||
      undefined,
    rawPayload: body,
  };
}

export function normalizeFshipWebhook(body: Record<string, unknown>): NormalizedWebhookPayload | null {
  const awb =
    (body.waybill as string) ||
    (body.awb as string) ||
    (body.awb_number as string) ||
    (body.awbNumber as string);
  if (!awb) return null;

  const courierStatus =
    (body.status as string) ||
    (body.current_status as string) ||
    (body.message as string) ||
    "Order placed successfully";

  return {
    awb: String(awb),
    provider: "fship",
    courierStatus: String(courierStatus),
    courierStatusCode:
      (body.status_code as string) ||
      (body.statusCode as string) ||
      (body.courierid !== undefined ? String(body.courierid) : undefined),
    remark:
      (body.message as string) ||
      (body.remark as string) ||
      (body.description as string) ||
      (body.couriername ? `Courier: ${String(body.couriername)}` : undefined),
    location: (body.location as string) || (body.routecode as string) || undefined,
    eventTimestamp:
      (body.event_time as string) ||
      (body.eventTime as string) ||
      (body.updated_at as string) ||
      undefined,
    rawPayload: body,
  };
}

/**
 * Normalize a Xpressbees webhook/tracking payload.
 * Xpressbees pushes (inferred): { awb_number, status, status_code, location, event_time, message, ... }
 */
export function normalizeXpressbeesWebhook(body: Record<string, unknown>): NormalizedWebhookPayload | null {
  const awb = (body.awb_number as string) || (body.awb as string);
  if (!awb) return null;

  return {
    awb,
    provider: "xpressbees",
    courierStatus: (body.status as string) || "",
    courierStatusCode: (body.status_code as string) || undefined,
    remark: (body.message as string) || (body.remark as string) || undefined,
    location: (body.location as string) || undefined,
    eventTimestamp: (body.event_time as string) || undefined,
    rawPayload: body,
  };
}

/** Normalize Amazon Shipping tracking webhook envelopes and direct events. */
export function normalizeAmazonWebhook(body: Record<string, unknown>): NormalizedWebhookPayload | null {
  const payload = (body.payload as Record<string, unknown> | undefined) || body;
  const event = (payload.event as Record<string, unknown> | undefined) || payload;
  const awb = String(
    payload.trackingId || payload.tracking_id || payload.awb || event.trackingId || event.tracking_id || "",
  );
  const courierStatus = String(payload.status || payload.eventCode || payload.eventType || event.status || event.eventCode || "");
  if (!awb || !courierStatus) return null;
  return {
    awb,
    provider: "amazon",
    courierStatus,
    courierStatusCode: String(payload.eventCode || event.eventCode || "") || undefined,
    remark: String(payload.statusDescription || payload.description || event.description || "") || undefined,
    location: String(payload.location || event.location || "") || undefined,
    eventTimestamp: String(payload.eventTime || payload.eventTimestamp || event.eventTime || "") || undefined,
    rawPayload: body,
  };
}

/**
 * Normalize a Shipex tracking response (from polling).
 * Shipex trackOrder returns: { awb_number, status, tracking: [{ status, location, dateTime, instructions }] }
 */
export function normalizeShipexTracking(
  awb: string,
  trackingData: Record<string, unknown>,
): NormalizedWebhookPayload | null {
  const tracking = trackingData.tracking as Array<Record<string, unknown>> | undefined;
  const latestEvent = tracking?.[tracking.length - 1];

  return {
    awb,
    provider: "shipexindia",
    courierStatus: (trackingData.status as string) || (latestEvent?.status as string) || "",
    remark: (latestEvent?.instructions as string) || undefined,
    location: (latestEvent?.location as string) || undefined,
    eventTimestamp: (latestEvent?.dateTime as string) || undefined,
    rawPayload: trackingData,
  };
}

/**
 * Normalize a Xpressbees tracking response (from polling).
 * The /track_shipment endpoint returns either:
 *   { status, awb_number, current_status, history: [{ status, location, event_time, message }] }
 * or wraps the same shape under `data`. We accept both and fall back to the
 * latest history entry when the top-level status is missing.
 */
export function normalizeXpressbeesTracking(
  awb: string,
  trackingData: Record<string, unknown>,
): NormalizedWebhookPayload | null {
  const root =
    (trackingData.data as Record<string, unknown> | undefined) ??
    trackingData;

  const history =
    (root.history as Array<Record<string, unknown>> | undefined) ??
    (root.tracking as Array<Record<string, unknown>> | undefined) ??
    (root.scans as Array<Record<string, unknown>> | undefined);

  const latest = history?.[history.length - 1];

  const status =
    (root.current_status as string) ||
    (root.status as string) ||
    (latest?.status as string) ||
    "";

  if (!status) return null;

  return {
    awb,
    provider: "xpressbees",
    courierStatus: status,
    courierStatusCode: (root.status_code as string) || (latest?.status_code as string) || undefined,
    remark: (latest?.message as string) || (latest?.remark as string) || undefined,
    location: (latest?.location as string) || undefined,
    eventTimestamp:
      (latest?.event_time as string) ||
      (latest?.date_time as string) ||
      (latest?.scan_datetime as string) ||
      undefined,
    rawPayload: trackingData,
  };
}

/**
 * Pick the most recent scan from a courier's history array. Couriers don't
 * agree on ordering (oldest-first vs newest-first), so compare timestamps and
 * only fall back to the last element when none of them parse.
 */
function latestScan(
  scans: Array<Record<string, unknown>> | undefined,
  timeKeys: string[],
): Record<string, unknown> | undefined {
  if (!scans?.length) return undefined;
  let best: Record<string, unknown> | undefined;
  let bestTime = -Infinity;
  for (const scan of scans) {
    const raw = timeKeys.map((key) => scan[key]).find(Boolean);
    const time = raw ? new Date(raw as string | number).getTime() : NaN;
    if (!Number.isNaN(time) && time >= bestTime) {
      best = scan;
      bestTime = time;
    }
  }
  return best ?? scans[scans.length - 1];
}

/**
 * Normalize a Shadowfax v4 tracking response (from polling).
 * Response includes `order_details` and `tracking_details`; the latest
 * tracking detail carries `status_id`, label, location, remarks, and timestamp.
 */
export function normalizeShadowfaxTracking(
  awb: string,
  trackingData: Record<string, unknown>,
): NormalizedWebhookPayload | null {
  const root =
    (trackingData.data as Record<string, unknown> | undefined) ??
    trackingData;

  const orderDetails = root.order_details as Record<string, unknown> | undefined;
  const trackingDetails = root.tracking_details as Array<Record<string, unknown>> | undefined;
  const latest = latestScan(trackingDetails, ["created", "event_timestamp"]);

  const reverseHistory = root.pickup_request_state_histories as Array<Record<string, unknown>> | undefined;
  const latestReverse = reverseHistory?.[reverseHistory.length - 1];
  if (latestReverse || root.client_request_id || root.request_type === "pickup") {
    const reverseStatus = (latestReverse?.state as string) || (root.status as string) || "";
    if (!reverseStatus) return null;
    return {
      awb: ((root.client_request_id as string) || awb),
      provider: "shadowfax",
      courierStatus: reverseStatus,
      courierStatusCode: reverseStatus,
      remark: (latestReverse?.comment as string) || undefined,
      location: (latestReverse?.current_location as string) || undefined,
      eventTimestamp: (latestReverse?.created_at as string) || (root.status_last_updated_at as string) || undefined,
      rawPayload: trackingData,
    };
  }

  const statusId =
    (orderDetails?.status as string) ||
    (latest?.status_id as string) ||
    "";
  const statusLabel =
    (latest?.status as string) ||
    (orderDetails?.status_display as string) ||
    (orderDetails?.status as string) ||
    "";
  const courierStatus = statusId || statusLabel;
  if (!courierStatus) return null;

  // These status_ids are generic hub-scan events that appear on BOTH the forward
  // and return legs (e.g. "bag_received" fires when a bag arrives at any hub,
  // including during an RTO return).  When the current status is one of these,
  // scan the history backwards for the last *definitive* status so that an RTO
  // or NDR stage is never silently overwritten by a hub scan.
  const AMBIGUOUS_SCAN_IDS = new Set([
    "bag_received", "bag_in_transit", "bag_received_at_via", "item_manifested", "new",
  ]);

  let effectiveStatus = courierStatus;
  let effectiveEntry: Record<string, unknown> | undefined = latest ?? undefined;

  if (AMBIGUOUS_SCAN_IDS.has(effectiveStatus) && Array.isArray(trackingDetails) && trackingDetails.length > 0) {
    for (let i = trackingDetails.length - 1; i >= 0; i--) {
      const entry = trackingDetails[i];
      const sid = entry?.status_id as string | undefined;
      if (sid && !AMBIGUOUS_SCAN_IDS.has(sid)) {
        effectiveStatus = sid;
        effectiveEntry = entry;
        break;
      }
    }
  }

  return {
    awb: ((orderDetails?.awb_number as string) || awb),
    provider: "shadowfax",
    courierStatus: effectiveStatus,
    courierStatusCode: effectiveStatus,
    remark: (effectiveEntry?.remarks as string) || (effectiveEntry?.remark as string) || undefined,
    location: (effectiveEntry?.location as string) || undefined,
    eventTimestamp: (effectiveEntry?.created as string) || (effectiveEntry?.event_timestamp as string) || undefined,
    rawPayload: trackingData,
  };
}

/**
 * Normalize a Delhivery B2C tracking response (from polling).
 * The /api/v1/packages/json/ endpoint returns:
 *   { ShipmentData: [{ Shipment: { Status: { Status, StatusType, StatusDateTime, StatusLocation, Instructions }, AWB, ReferenceNo, Scans: [...] } }] }
 *
 * We pluck the first shipment and map it through the same fields the webhook
 * normalizer uses, so resolveOrderStatus can apply the composite "<type>:<status>"
 * lookup that Delhivery requires to disambiguate forward vs RTO legs.
 */
export function normalizeDelhiveryTracking(
  awb: string,
  trackingData: Record<string, unknown>,
): NormalizedWebhookPayload | null {
  const shipments = trackingData.ShipmentData as Array<Record<string, unknown>> | undefined;
  const first = shipments?.[0];
  const shipment = (first?.Shipment as Record<string, unknown> | undefined) ?? undefined;
  if (!shipment) return null;

  const status = shipment.Status as Record<string, unknown> | undefined;
  if (!status) return null;

  return {
    awb,
    provider: "delhivery",
    courierStatus: (status.Status as string) || "",
    courierStatusCode: (status.StatusType as string) || undefined,
    remark: (status.Instructions as string) || undefined,
    location: (status.StatusLocation as string) || undefined,
    eventTimestamp: (status.StatusDateTime as string) || undefined,
    pickedUpAt: (shipment.PickedupDate as string) || (shipment.PickUpDate as string) || undefined,
    expectedDeliveryDate:
      (shipment.ExpectedDeliveryDate as string) || (shipment.PromisedDeliveryDate as string) || undefined,
    rawPayload: trackingData,
  };
}

/**
 * Normalize a Delhivery B2B (LTL) tracking response (from polling).
 * The /lrn/track endpoint returns (per LTL docs):
 *   { lrn, status, status_type, current_location, last_scan_datetime, ... }
 * with optional `scans: [...]` history. Field names vary; we accept the most
 * common variants — see normalizeDelhiveryB2bWebhook for the same flexibility.
 */
export function normalizeDelhiveryB2bTracking(
  awb: string,
  trackingData: Record<string, unknown>,
): NormalizedWebhookPayload | null {
  const root =
    (trackingData.data as Record<string, unknown> | undefined) ??
    trackingData;

  const status =
    (root.status as string) ||
    (root.current_status as string) ||
    (root.Status as string) ||
    "";

  if (!status) return null;

  const statusType =
    (root.status_type as string) ||
    (root.StatusType as string) ||
    (root.statusType as string) ||
    undefined;

  const scans = root.scans as Array<Record<string, unknown>> | undefined;
  const latest = scans?.[scans.length - 1];

  return {
    awb,
    provider: "delhivery_b2b",
    courierStatus: status,
    courierStatusCode: statusType,
    remark:
      (latest?.remarks as string) ||
      (root.remarks as string) ||
      (root.instructions as string) ||
      undefined,
    location:
      (latest?.location as string) ||
      (root.current_location as string) ||
      (root.location as string) ||
      undefined,
    eventTimestamp:
      (latest?.scan_datetime as string) ||
      (root.last_scan_datetime as string) ||
      (root.scan_datetime as string) ||
      undefined,
    rawPayload: trackingData,
  };
}
