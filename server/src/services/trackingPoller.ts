import { Order, type OrderStatus } from "../models/Order.js";
import {
  processWebhookEvent,
  normalizeShipexTracking,
  normalizeXpressbeesTracking,
  normalizeDelhiveryTracking,
  normalizeDelhiveryB2bTracking,
  normalizeShadowfaxTracking,
  normalizeAmazonWebhook,
  type NormalizedWebhookPayload,
} from "./webhookProcessor.js";
import { getProvider, DelhiveryProvider } from "./providers/index.js";
import { isPhysicalPickupStatus } from "./orderPickup.js";
import { resolveOrderStatus } from "../config/courierStatusMap.js";
import logger from "../config/logger.js";

const TAG = "[TrackingPoller]";

/**
 * Active statuses that need tracking updates.
 * Terminal statuses (delivered, cancelled, rto_delivered, lost) are excluded
 * so we don't waste API calls (and avoid hitting rate limits) on shipments
 * that are already in a final state.
 */
const ACTIVE_STATUSES: OrderStatus[] = [
  "booked",
  "pickup_initiated",
  "shipped",
  "in_transit",
  "out_for_delivery",
  "ndr",
  "rto_initiated",
  "rto_in_transit",
];

/**
 * Provider slugs we actively poll. Each provider must have:
 *   - A `trackOrder(awb)` implementation that returns the raw tracking payload.
 *   - A normalize function that converts that payload to NormalizedWebhookPayload.
 *
 * Webhook-only providers (no polling) are intentionally absent — they update
 * via /courier-webhooks/* push handlers. Shipex is polling-only by design
 * (no webhook support); Ekart, Xpressbees, Delhivery support both, and we poll
 * as a fallback for events the courier doesn't push.
 */
export const POLL_TARGETS: Array<{
  slug: string;
  normalize: (awb: string, data: Record<string, unknown>) => NormalizedWebhookPayload | null;
}> = [
  { slug: "amazon", normalize: (awb, data) => normalizeAmazonWebhook({ ...data, trackingId: awb }) },
  { slug: "shipexindia", normalize: normalizeShipexTracking },
  { slug: "ekart", normalize: normalizeEkartPayload },
  ...["ekart_1kg", "ekart_surface", "ekart_express"].map((slug) => ({
    slug,
    normalize: (awb: string, data: Record<string, unknown>) => {
      const payload = normalizeEkartPayload(awb, data);
      if (payload) payload.provider = slug;
      return payload;
    },
  })),
  { slug: "xpressbees", normalize: normalizeXpressbeesTracking },
  ...["xpressbees_1kg", "xpressbees_surface", "xpressbees_express", "xpressbees_b2b"].map((slug) => ({
    slug,
    normalize: (awb: string, data: Record<string, unknown>) => {
      const payload = normalizeXpressbeesTracking(awb, data);
      if (payload) payload.provider = slug;
      return payload;
    },
  })),
  { slug: "delhivery", normalize: normalizeDelhiveryTracking },
  ...["delhivery_1kg", "delhivery_surface", "delhivery_express"].map((slug) => ({
    slug,
    normalize: (awb: string, data: Record<string, unknown>) => {
      const payload = normalizeDelhiveryTracking(awb, data);
      if (payload) payload.provider = slug;
      return payload;
    },
  })),
  { slug: "delhivery_b2b", normalize: normalizeDelhiveryB2bTracking },
  { slug: "shadowfax", normalize: normalizeShadowfaxTracking },
  ...["shadowfax_1kg", "shadowfax_surface", "shadowfax_express"].map((slug) => ({
    slug,
    normalize: (awb: string, data: Record<string, unknown>) => {
      const payload = normalizeShadowfaxTracking(awb, data);
      if (payload) payload.provider = slug;
      return payload;
    },
  })),
];

// Delhivery's tracking API accepts up to 50 waybills per request and rate-limits
// by request count (about 750 per 5 minutes), so polling one AWB per request
// gets throttled long before a large backlog is covered.
const DELHIVERY_BATCH_SIZE = 50;
const DELHIVERY_BATCH_DELAY_MS = 500;
const DELHIVERY_RETRY_DELAY_MS = 30_000;
// Once Delhivery starts blocking us (it answers 403), every further request
// fails too — stop for this run instead of retrying hundreds of batches.
const DELHIVERY_MAX_CONSECUTIVE_FAILURES = 3;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

interface PollStats {
  polled: number;
  updated: number;
  errors: number;
  skipped: number;
}

type PollOrder = { awb: string; status: OrderStatus; pickedUpAt?: Date | null; shippedAt?: Date | null };

// Statuses validateWebhookTransition refuses for an order with no recorded
// pickup that is still in one of PRE_PICKUP_ORDER_STATUSES.
const PRE_PICKUP_ORDER_STATUSES: OrderStatus[] = ["created", "processing", "booked", "pickup_initiated"];
const NEEDS_PICKUP_FIRST: OrderStatus[] = [
  "out_for_delivery",
  "delivered",
  "ndr",
  "rto_initiated",
  "rto_in_transit",
  "rto_delivered",
];

/**
 * When polls or webhooks miss the in-transit leg, the first Delhivery status we
 * see can already be OFD/Delivered/NDR/RTO while the order is still "booked"
 * with no pickup recorded, and the pre-pickup guard rejects it. In that case,
 * build a payload from the pickup scan in the shipment's Scans history (oldest
 * first) so it can be applied before the latest status. Returns null in every
 * other case, leaving the normal flow untouched.
 */
function delhiveryPickupPayload(
  order: PollOrder,
  item: Record<string, unknown>,
  latest: NormalizedWebhookPayload,
): NormalizedWebhookPayload | null {
  if (order.pickedUpAt || order.shippedAt) return null;
  if (!PRE_PICKUP_ORDER_STATUSES.includes(order.status)) return null;
  if (isPhysicalPickupStatus(latest.courierStatus, latest.remark)) return null;

  const latestStatus = resolveOrderStatus("delhivery", latest.courierStatus, latest.remark || "", latest.courierStatusCode);
  if (!latestStatus || !NEEDS_PICKUP_FIRST.includes(latestStatus)) return null;

  const scans = ((item.Shipment as Record<string, unknown> | undefined)?.Scans as
    | Array<{ ScanDetail?: Record<string, unknown> }>
    | undefined) ?? [];
  const forward = scans
    .map((entry) => entry.ScanDetail)
    .filter((scan): scan is Record<string, unknown> => !!scan && scan.ScanType === "UD");

  // Prefer the explicit "Shipment picked up" scan; otherwise the first forward
  // In Transit scan, which Delhivery only emits after pickup.
  const pickup =
    forward.find((scan) => isPhysicalPickupStatus(scan.Scan as string, scan.Instructions as string)) ??
    forward.find((scan) => scan.Scan === "In Transit");
  if (!pickup) return null;

  return {
    awb: order.awb,
    provider: "delhivery",
    courierStatus: (pickup.Scan as string) || "",
    courierStatusCode: "UD",
    // isPhysicalPickupStatus must match for the guard to accept this step, so
    // fall back to a pickup remark when the scan's own text doesn't say it.
    remark: isPhysicalPickupStatus(pickup.Scan as string, pickup.Instructions as string)
      ? (pickup.Instructions as string)
      : "Shipment picked up",
    location: (pickup.ScannedLocation as string) || undefined,
    eventTimestamp: (pickup.StatusDateTime as string) || (pickup.ScanDateTime as string) || undefined,
    rawPayload: { source: "delhivery_scan_history", scan: pickup },
  };
}

/**
 * RTO charges are debited on rto_initiated, so a forward order whose newest
 * Delhivery status is already further along the return leg (RT:Pending,
 * RT:Dispatched, DL:RTO) must go through rto_initiated first. Uses the first
 * RT scan in the history (the conversion event), or the latest event's
 * details when the history has none. Returns null when no step is needed.
 */
function delhiveryRtoInitiatedPayload(
  order: PollOrder,
  item: Record<string, unknown>,
  latest: NormalizedWebhookPayload,
): NormalizedWebhookPayload | null {
  if (order.status.startsWith("rto_")) return null;

  const latestStatus = resolveOrderStatus("delhivery", latest.courierStatus, latest.remark || "", latest.courierStatusCode);
  if (latestStatus !== "rto_in_transit" && latestStatus !== "rto_delivered") return null;

  const scans = ((item.Shipment as Record<string, unknown> | undefined)?.Scans as
    | Array<{ ScanDetail?: Record<string, unknown> }>
    | undefined) ?? [];
  const conversion = scans.map((entry) => entry.ScanDetail).find((scan) => scan?.ScanType === "RT");

  return {
    awb: order.awb,
    provider: "delhivery",
    // "RT:In Transit" is the composite key that maps to rto_initiated.
    courierStatus: "In Transit",
    courierStatusCode: "RT",
    remark: (conversion?.Instructions as string) || latest.remark,
    location: (conversion?.ScannedLocation as string) || latest.location,
    eventTimestamp: (conversion?.StatusDateTime as string) || (conversion?.ScanDateTime as string) || latest.eventTimestamp,
    rawPayload: conversion ? { source: "delhivery_scan_history", scan: conversion } : latest.rawPayload,
  };
}

/**
 * Poll Delhivery orders 50 waybills at a time. Each shipment in the response is
 * re-wrapped in the single-shipment shape normalizeDelhiveryTracking expects.
 */
async function pollDelhiveryBatched(
  provider: DelhiveryProvider,
  orders: PollOrder[],
  stats: PollStats,
): Promise<void> {
  let consecutiveFailures = 0;

  for (let i = 0; i < orders.length; i += DELHIVERY_BATCH_SIZE) {
    const batch = orders.slice(i, i + DELHIVERY_BATCH_SIZE);
    const waybills = batch.map((order) => order.awb);
    stats.polled += batch.length;

    let res = await provider.trackOrders({ waybills });
    if (!res.success) {
      await sleep(DELHIVERY_RETRY_DELAY_MS);
      res = await provider.trackOrders({ waybills });
    }
    if (!res.success) {
      stats.skipped += batch.length;
      logger.warn(`${TAG} delhivery batch of ${batch.length} failed (first AWB=${waybills[0]}): ${res.error}`);
      if (++consecutiveFailures >= DELHIVERY_MAX_CONSECUTIVE_FAILURES) {
        const remaining = orders.length - (i + batch.length);
        stats.polled += remaining;
        stats.skipped += remaining;
        logger.error(`${TAG} delhivery is rejecting requests — stopping this run with ${remaining} orders unpolled`);
        return;
      }
      continue;
    }
    consecutiveFailures = 0;

    const shipments =
      ((res.rawResponse as Record<string, unknown> | undefined)?.ShipmentData as
        | Array<Record<string, unknown>>
        | undefined) ?? [];
    const byAwb = new Map<string, Record<string, unknown>>();
    for (const item of shipments) {
      const awb = (item.Shipment as Record<string, unknown> | undefined)?.AWB;
      if (awb) byAwb.set(String(awb), item);
    }

    const missing: string[] = [];
    for (const order of batch) {
      const item = byAwb.get(order.awb);
      const payload = item ? normalizeDelhiveryTracking(order.awb, { ShipmentData: [item] }) : null;
      if (!payload) {
        stats.skipped++;
        missing.push(order.awb);
        continue;
      }
      try {
        const pickupPayload = delhiveryPickupPayload(order, item!, payload);
        if (pickupPayload) {
          logger.info(`${TAG} AWB=${order.awb} has no recorded pickup — applying pickup scan before "${payload.courierStatus}"`);
          await processWebhookEvent(pickupPayload, "polling");
        }
        // Without a pickup the guard would reject the RTO step anyway.
        const pickupMissing =
          !order.pickedUpAt && !order.shippedAt && PRE_PICKUP_ORDER_STATUSES.includes(order.status);
        const rtoPayload = !pickupMissing || pickupPayload ? delhiveryRtoInitiatedPayload(order, item!, payload) : null;
        if (rtoPayload) {
          logger.info(`${TAG} AWB=${order.awb} skipped RTO initiation — applying it before "${payload.courierStatusCode}:${payload.courierStatus}"`);
          await processWebhookEvent(rtoPayload, "polling");
        }
        const result = await processWebhookEvent(payload, "polling");
        if (result.newStatus && result.newStatus !== order.status) stats.updated++;
      } catch (err) {
        stats.errors++;
        logger.error(`${TAG} delhivery poll error AWB=${order.awb}: ${(err as Error).message}`);
      }
    }
    if (missing.length) {
      logger.warn(`${TAG} delhivery returned no tracking data for ${missing.length} AWB(s): ${missing.slice(0, 10).join(",")}`);
    }

    await sleep(DELHIVERY_BATCH_DELAY_MS);
  }
}

/**
 * Poll tracking updates for all configured providers.
 *
 * Per provider:
 *   1. Find every order whose `status` is in ACTIVE_STATUSES (i.e. not
 *      terminal) — terminal orders are skipped to avoid pointless API calls.
 *   2. Call provider.trackOrder(awb) for each.
 *   3. Normalize the response and feed it through processWebhookEvent, which
 *      updates Order.status (if changed) and inserts a TrackingEvent row.
 *
 * Should be called on a cron schedule (see cron/trackingCron.ts).
 */
export async function pollTrackingUpdates(): Promise<{
  polled: number;
  updated: number;
  errors: number;
}> {
  const stats: PollStats = { polled: 0, updated: 0, errors: 0, skipped: 0 };

  for (const target of POLL_TARGETS) {
    const provider = getProvider(target.slug);
    if (!provider) {
      logger.warn(`${TAG} Skipping ${target.slug} — provider not registered`);
      continue;
    }

    const orders = await Order.find({
      isDemoData: { $ne: true },
      serviceProvider: target.slug,
      status: { $in: ACTIVE_STATUSES },
    })
      .select("awb serviceProvider userId status pickedUpAt shippedAt")
      .lean();

    logger.info(`${TAG} Polling ${orders.length} ${target.slug} orders`);

    if (provider instanceof DelhiveryProvider) {
      await pollDelhiveryBatched(provider, orders, stats);
      continue;
    }

    for (const order of orders) {
      try {
        stats.polled++;
        const data = await provider.trackOrder(order.awb);
        if (!data) {
          stats.skipped++;
          logger.warn(`${TAG} ${target.slug} returned no tracking data for AWB=${order.awb}`);
          continue;
        }

        const payload = target.normalize(order.awb, data);
        if (!payload) {
          stats.skipped++;
          logger.warn(
            `${TAG} ${target.slug} tracking response for AWB=${order.awb} has no readable status — keys: ${Object.keys(data).join(",")}`,
          );
          continue;
        }

        const result = await processWebhookEvent(payload, "polling");
        if (result.newStatus && result.newStatus !== order.status) stats.updated++;
      } catch (err) {
        stats.errors++;
        logger.error(`${TAG} ${target.slug} poll error AWB=${order.awb}: ${(err as Error).message}`);
      }
    }
  }

  logger.info(
    `${TAG} Polling complete: polled=${stats.polled} updated=${stats.updated} skipped=${stats.skipped} errors=${stats.errors}`,
  );
  return { polled: stats.polled, updated: stats.updated, errors: stats.errors };
}

export async function confirmNdrDelivery(orderId: string, userId: string): Promise<void> {
  const { AppError } = await import("../utils/AppError.js");
  const { resolveOrderStatus } = await import("../config/courierStatusMap.js");
  const order = await Order.findOne({ _id: orderId, userId });
  if (!order) throw new AppError(404, "Order not found");
  if (order.status === "delivered") return;
  if (order.status !== "ndr") throw new AppError(400, "Only NDR orders can be confirmed here");
  const target = POLL_TARGETS.find((item) => item.slug === order.serviceProvider);
  const provider = getProvider(order.serviceProvider);
  if (!target || !provider) throw new AppError(400, "Delivery confirmation is unavailable for this courier");
  const data = await provider.trackOrder(order.awb);
  const payload = data && target.normalize(order.awb, data);
  if (!payload || resolveOrderStatus(order.serviceProvider, payload.courierStatus, payload.remark, payload.courierStatusCode) !== "delivered") {
    throw new AppError(409, "Courier has not confirmed delivery. Shipment status has not been changed.");
  }
  await processWebhookEvent(payload, "polling");
  const confirmed = await Order.findById(orderId).select("status");
  if (confirmed?.status !== "delivered") throw new AppError(409, "Delivery update could not be applied; please refresh tracking");
}

/**
 * Ekart's track response shape doesn't match either webhook or generic-tracking
 * normalizers, so it gets its own translator. Elite's GET /api/v1/track/{id}
 * nests the current state under `track`:
 *   { _id, track: { status, ctime, desc, location, ndrStatus, details: [...] }, edd, order_number }
 * The flat `{ status, status_code, remark, current_location, updated_at }`
 * shape is still accepted as a fallback.
 */
export function normalizeEkartPayload(
  awb: string,
  data: Record<string, unknown>,
): NormalizedWebhookPayload | null {
  const track = (data.track as Record<string, unknown> | undefined) ?? data;
  const courierStatus = (track.status as string) || (track.tracking_status as string) || "";
  if (!courierStatus) return null;

  const ctime = track.ctime as number | string | undefined;
  const eventTimestamp =
    typeof ctime === "number"
      ? new Date(ctime).toISOString()
      : (ctime as string) || (track.updated_at as string) || (track.last_update as string) || undefined;

  return {
    awb,
    provider: "ekart",
    courierStatus,
    courierStatusCode: (track.status_code as string) || undefined,
    remark: (track.desc as string) || (track.remark as string) || (track.ndrStatus as string) || undefined,
    location: (track.location as string) || (track.current_location as string) || undefined,
    eventTimestamp,
    expectedDeliveryDate: (data.edd as number | string) || (track.edd as number | string) || undefined,
    rawPayload: data,
  };
}
