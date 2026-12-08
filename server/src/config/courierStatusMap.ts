import type { OrderStatus } from "../models/Order.js";
import type { WebhookEventType } from "../models/Webhook.js";

/**
 * Maps courier-specific status strings/codes → our internal OrderStatus.
 * Each courier has different status naming, so we normalize here.
 *
 * Usage: courierStatusMap[providerSlug][courierStatusString] → OrderStatus | undefined
 */
export const courierStatusMap: Record<string, Record<string, OrderStatus>> = {
  amazon: {
    ReadyForReceive: "booked",
    PreTransit: "booked",
    PickupScheduled: "booked",
    PickupDone: "pickup_initiated",
    PickedUp: "pickup_initiated",
    InTransit: "in_transit",
    "In Transit": "in_transit",
    OutForDelivery: "out_for_delivery",
    "Out For Delivery": "out_for_delivery",
    Delivered: "delivered",
    DeliveryAttempted: "ndr",
    Undeliverable: "ndr",
    Rejected: "ndr",
    ReturnInitiated: "rto_initiated",
    ReturnInTransit: "rto_in_transit",
    ReturnedToSeller: "rto_delivered",
    Cancelled: "cancelled",
    Canceled: "cancelled",
    Lost: "lost",
  },

  fship: {
    "Order placed successfully": "booked",
    "Order Placed Successfully": "booked",
    "Order placed": "booked",
    "Order Created": "booked",
    Created: "booked",
    Booked: "booked",
    Manifested: "booked",
    "Pickup Scheduled": "booked",
    "Out For Pickup": "pickup_initiated",
    "Out for Pickup": "pickup_initiated",
    "Picked Up": "pickup_initiated",
    Picked: "pickup_initiated",
    Shipped: "in_transit",
    "In Transit": "in_transit",
    "Reached at hub": "in_transit",
    "Reached at nearest hub": "in_transit",
    "Reached Destination": "in_transit",
    "Out For Delivery": "out_for_delivery",
    "Out for Delivery": "out_for_delivery",
    OFD: "out_for_delivery",
    Delivered: "delivered",
    "Delivered Successfully": "delivered",
    Undelivered: "ndr",
    "Delivery Attempted": "ndr",
    NDR: "ndr",
    RTO: "rto_initiated",
    "RTO Initiated": "rto_initiated",
    "RTO In Transit": "rto_in_transit",
    "RTO Delivered": "rto_delivered",
    Returned: "rto_delivered",
    Cancelled: "cancelled",
    Canceled: "cancelled",
    Lost: "lost",
  },

  // ─── Delhivery ──────────────────────────────────────────────
  // Delhivery's webhook pushes BOTH a StatusType code (UD, DL, RT, PP, PU, CN)
  // AND a Status string. The same Status string means different things based on
  // StatusType — e.g. "In Transit" with UD = forward in-transit, but with RT =
  // forward shipment converted to return (RTO initiated). So we key by the
  // composite "StatusType:Status" first, then fall back to the bare Status.
  //
  // Reference: https://one.delhivery.com/developer-portal/document/b2c/detail/webhook_functionality
  //
  // StatusType codes:
  //   UD = Forward, in transit / undelivered states
  //   DL = Delivered (terminal — either delivered or RTO'd to origin)
  //   RT = Return leg (forward shipment converted into return)
  //   PP = Pickup pending (reverse pickup — request lifecycle)
  //   PU = Pickup in transit (reverse pickup — physical leg)
  //   CN = Cancelled (reverse pickup cancellation)
  delhivery: {
    // ── Forward shipment (UD / DL) ─────────────────────────────
    "UD:Manifested": "booked",
    "UD:Not Picked": "booked",
    "UD:In Transit": "in_transit",
    "UD:Pending": "in_transit",            // reached destination city, awaiting OFD
    "UD:Dispatched": "out_for_delivery",
    "DL:Delivered": "delivered",

    // ── Forward → Return (RT) ──────────────────────────────────
    // The forward shipment was undelivered and is being returned to origin.
    "RT:In Transit": "rto_initiated",      // conversion event — RTO has started
    "RT:Pending": "rto_in_transit",        // reached DC near origin
    "RT:Dispatched": "rto_in_transit",     // dispatched for delivery to seller
    "DL:RTO": "rto_delivered",             // returned to origin (terminal)

    // ── Reverse pickup request (PP) ────────────────────────────
    // Reverse pickup = collecting from end customer, delivering to client.
    "PP:Open": "created",
    "PP:Scheduled": "booked",
    "PP:Dispatched": "pickup_initiated",   // FE out to collect from customer

    // ── Reverse pickup in transit (PU) ─────────────────────────
    "PU:In Transit": "in_transit",
    "PU:Pending": "in_transit",
    "PU:Dispatched": "out_for_delivery",   // dispatched to client warehouse
    "DL:DTO": "delivered",                 // delivered to client (terminal)

    // ── Cancellations (CN) ─────────────────────────────────────
    "CN:Canceled": "cancelled",
    "CN:Cancelled": "cancelled",
    "CN:Closed": "cancelled",

    // ── Bare-status fallbacks (when StatusType is missing or for legacy keys) ──
    // These only fire if the composite lookup misses. Kept for safety.
    Manifested: "booked",
    Delivered: "delivered",
    Cancelled: "cancelled",
    LOST: "lost",
    Lost: "lost",
    // NDR is detected via remark keyword matching, not a single status.
  },

  // ─── Delhivery B2B (LTL) ─────────────────────────────────────
  // Distinct from B2C — separate API, separate status taxonomy.
  // Webhook pushes uppercase status strings keyed by status type:
  //   UD = Forward undelivered/in-transit, DL = Delivered (terminal),
  //   RT = Return leg, LT = Lost
  // Reference: https://one.delhivery.com/developer-portal/document/b2b/detail/
  delhivery_b2b: {
    // ── Forward shipment ──
    MANIFESTED: "booked",
    PICKED_UP: "pickup_initiated",
    NOT_PICKED: "cancelled",
    LEFT_ORIGIN: "in_transit",
    "In Transit": "in_transit",
    REACH_DESTINATION: "in_transit",
    Pending: "in_transit",                // reached destination, awaiting OFD
    Dispatched: "out_for_delivery",
    OFD: "out_for_delivery",
    UNDEL_REATTEMPT: "ndr",
    PART_DEL: "out_for_delivery",         // partial delivery — still in flight
    DELIVERED: "delivered",
    Delivered: "delivered",

    // ── Return leg (forward shipment converted to return) ──
    RETURNED_INTRANSIT: "rto_initiated",
    RECEIVED_AT_RETURN_CENTER: "rto_in_transit",
    RETURN_OFD: "rto_in_transit",
    RETURN_DELIVERED: "rto_delivered",
    RTO: "rto_delivered",                 // forward → returned to origin (terminal)

    // ── Terminal failures ──
    LOST: "lost",
    Lost: "lost",
  },

  // ─── Xpressbees ─────────────────────────────────────────────
  // Franchise API status codes
  xpressbees: {
    Booked: "booked",
    booked: "booked",
    "Shipment Booked": "booked",
    "Order Booked": "booked",
    "Data Received": "booked",
    "Pending Pickup": "booked",
    "pending pickup": "booked",
    Manifested: "booked",
    "Out For Pickup": "pickup_initiated",
    "out for pickup": "pickup_initiated",
    "Picked Up": "pickup_initiated",
    "picked up": "pickup_initiated",
    "Pickup Done": "pickup_initiated",
    Shipped: "in_transit",
    shipped: "in_transit",
    "In Transit": "in_transit",
    "in transit": "in_transit",
    "Reached at Destination": "in_transit",
    "Reached At Destination": "in_transit",
    "Reached Destination": "in_transit",
    "Out for Delivery": "out_for_delivery",
    "Out For Delivery": "out_for_delivery",
    OFD: "out_for_delivery",
    Delivered: "delivered",
    delivered: "delivered",
    "Non Delivery": "ndr",
    "Non-Delivery": "ndr",
    NDR: "ndr",
    Exception: "ndr",
    Undelivered: "ndr",
    RTO: "rto_initiated",
    "RTO Initiated": "rto_initiated",
    "RTO In Transit": "rto_in_transit",
    "RTO Delivered": "rto_delivered",
    Cancelled: "cancelled",
    Canceled: "cancelled",
    cancelled: "cancelled",
    Lost: "lost",
    lost: "lost",
  },

  // ─── Xpressbees B2B ─────────────────────────────────────────
  // Tracking endpoint is shared with B2C (same /track_shipment), so the
  // status taxonomy is identical. Aliased to keep status resolution working
  // when an order's serviceProvider is "xpressbees_b2b".
  xpressbees_b2b: {
    "Shipment Booked": "booked",
    Manifested: "booked",
    "Picked Up": "pickup_initiated",
    "In Transit": "in_transit",
    "Reached at Destination": "in_transit",
    "Out for Delivery": "out_for_delivery",
    Delivered: "delivered",
    "Non Delivery": "ndr",
    Undelivered: "ndr",
    RTO: "rto_initiated",
    "RTO In Transit": "rto_in_transit",
    "RTO Delivered": "rto_delivered",
    Cancelled: "cancelled",
    Lost: "lost",
  },

  // ─── Ekart (Elite Ekart Logistics) ──────────────────────────
  // Webhook `track_updated` topic pushes a `status` string field.
  // Reference: https://app.elite.ekartlogistics.in/api/docs#operation/edit_webhook
  ekart: {
    Manifested: "booked",
    Booked: "booked",
    "Pickup Scheduled": "booked",
    "Picked Up": "pickup_initiated",
    "Pickup Done": "pickup_initiated",
    "In Transit": "in_transit",
    "Reached at Destination": "in_transit",
    "Out For Delivery": "out_for_delivery",
    "Out for Delivery": "out_for_delivery",
    Delivered: "delivered",
    "Delivered Successfully": "delivered",
    Undelivered: "ndr",
    "Delivery Attempted": "ndr",
    NDR: "ndr",
    RTO: "rto_initiated",
    "RTO Initiated": "rto_initiated",
    "RTO In Transit": "rto_in_transit",
    "RTO Out For Delivery": "rto_in_transit",
    "RTO Delivered": "rto_delivered",
    Returned: "rto_delivered",
    Cancelled: "cancelled",
    Lost: "lost",
  },

  // ─── Shadowfax forward APIs ───────────────────────────────────────────────
  // Shadowfax v4 tracking/push callbacks provide a machine status id (`status`
  // on order_details, `status_id` in tracking_details, or `event` in callbacks)
  // plus a human label. We map the documented marketplace and warehouse
  // forward states into SearchCraft's order lifecycle.
  shadowfax: {
    new: "booked",
    assigned: "booked",
    assigned_for_pickup: "booked",
    picked: "pickup_initiated",
    received_from_client_warehouse: "pickup_initiated",
    assigned_for_seller_pickup: "booked",
    ofp: "pickup_initiated",
    recd_at_rev_hub: "in_transit",
    received: "in_transit",
    received_at_hub: "in_transit",
    received_at_return_dc: "rto_in_transit",
    item_manifested: "in_transit",
    bag_in_transit: "in_transit",
    bag_in_transit_for_return: "rto_in_transit",
    bag_received_at_via: "in_transit",
    bag_received: "in_transit",
    recd_at_fwd_dc: "in_transit",
    recd_at_fwd_hub: "in_transit",
    assigned_for_delivery: "out_for_delivery",
    ofd: "out_for_delivery",
    delivered: "delivered",
    cid: "ndr",
    seller_initiated_delay: "pickup_initiated",
    seller_not_contactable: "pickup_initiated",
    nc: "ndr",
    na: "ndr",
    pickup_not_attempted: "pickup_initiated",
    on_hold: "in_transit",
    pickup_on_hold: "pickup_initiated",
    reopen_ndr: "ndr",
    qc_failed: "ndr",
    "qc failed": "ndr",
    cancelled_by_seller: "cancelled",
    cancelled_by_customer: "cancelled",
    rts: "rto_initiated",
    rto: "rto_initiated",
    rts_in_process: "rto_in_transit",
    rts_ofd: "rto_in_transit",
    rto_ofd: "rto_in_transit",
    in_transit_return: "rto_in_transit",
    rts_d: "rto_delivered",
    rto_d: "rto_delivered",
    rts_nd: "ndr",
    item_misrouted: "in_transit",
    pincode_updated: "in_transit",
    lost: "lost",

    New: "booked",
    Assigned: "booked",
    Picked: "pickup_initiated",
    "Assigned For Pickup": "booked",
    "Assigned For Customer Pickup": "booked",
    "Out For Pickup": "pickup_initiated",
    "Received At Reverse Hub": "in_transit",
    "Received From Client Warehouse": "pickup_initiated",
    Received: "in_transit",
    "Received at Hub": "in_transit",
    "Received at Return DC": "rto_in_transit",
    "Item added to Bag": "in_transit",
    "Bag In Transit": "in_transit",
    "Bag in transit for return": "rto_in_transit",
    "Bag Received at Via": "in_transit",
    "Bag Received": "in_transit",
    "Received at Forward DC": "in_transit",
    "Received At Forward DC": "in_transit",
    "Received At DC": "in_transit",
    "Received At Forward Hub": "in_transit",
    "Assigned For Delivery": "out_for_delivery",
    "Assigned for Customer Delivery": "out_for_delivery",
    "Out For Delivery": "out_for_delivery",
    Delivered: "delivered",
    Cid: "ndr",
    "Not Contactable": "ndr",
    "Not Attempted": "ndr",
    "On Hold": "in_transit",
    "Require Delivery - NDR": "ndr",
    "QC Failed": "ndr",
    "Cancelled By Seller": "cancelled",
    Cancelled: "cancelled",
    "Return to Seller initiated": "rto_initiated",
    "Return to origin initiated": "rto_initiated",
    "RTS In Progress": "rto_in_transit",
    "Out for Delivery for RTS": "rto_in_transit",
    "In Transit for Return": "rto_in_transit",
    "Returned To Client": "rto_delivered",
    "Returned to Client": "rto_delivered",
    Undelivered: "ndr",
    Lost: "lost",
  },

  // ─── Shipex ─────────────────────────────────────────────────
  // Shipex uses polling (no webhook), status from trackOrder response.
  // Shipex returns statuses in two flavours: titlecase ("Booked", "In Transit")
  // for human-readable events and SCREAMING_SNAKE_CASE ("BOOKED", "IN_TRANSIT")
  // for the master status enum. We map both to be safe — the API has been seen
  // returning either across endpoints.
  // Internal model has no "damaged" status, so DAMAGED variants map to "lost"
  // (closest terminal failure).
  shipexindia: {
    // titlecase variants
    new: "created",
    "Booked": "booked",
    "Ready To Ship": "booked",
    "Order Booked": "booked",
    Dispatched: "in_transit",
    "In Transit": "in_transit",
    "Out for Delivery": "out_for_delivery",
    Delivered: "delivered",
    Undelivered: "ndr",
    RTO: "rto_initiated",
    "RTO In Transit": "rto_in_transit",
    "RTO Delivered": "rto_delivered",
    Cancelled: "cancelled",

    // SCREAMING_SNAKE_CASE master enum (per Shipex /statuses API)
    NEW: "created",
    BOOKED: "booked",
    PICKUP_MANIFEST: "booked",
    READY_TO_SHIP: "booked",
    IN_TRANSIT: "in_transit",
    OUT_FOR_DELIVERY: "out_for_delivery",
    DELIVERED: "delivered",
    CANCELLED: "cancelled",
    LOST: "lost",
    DAMAGED: "lost",
    RTO_INITIATED: "rto_initiated",
    RTO_IN_TRANSIT: "rto_in_transit",
    RTO_DELIVERED: "rto_delivered",
    RTO_LOST: "lost",
    RTO_DAMAGED: "lost",
  },

  // ─── Manual ─────────────────────────────────────────────────
  manual: {
    Delivered: "delivered",
    "In Transit": "in_transit",
    "Out for Delivery": "out_for_delivery",
    RTO: "rto_initiated",
    "RTO Delivered": "rto_delivered",
    Cancelled: "cancelled",
  },
};

// Sub-provider slugs share the same status vocabulary as their base provider.
courierStatusMap.ekart_1kg = courierStatusMap.ekart;
courierStatusMap.ekart_surface = courierStatusMap.ekart;
courierStatusMap.ekart_express = courierStatusMap.ekart;
courierStatusMap.delhivery_1kg = courierStatusMap.delhivery;
courierStatusMap.delhivery_surface = courierStatusMap.delhivery;
courierStatusMap.delhivery_express = courierStatusMap.delhivery;
courierStatusMap.shadowfax_1kg = courierStatusMap.shadowfax;
courierStatusMap.shadowfax_surface = courierStatusMap.shadowfax;
courierStatusMap.shadowfax_express = courierStatusMap.shadowfax;
courierStatusMap.xpressbees_1kg = courierStatusMap.xpressbees;
courierStatusMap.xpressbees_surface = courierStatusMap.xpressbees;
courierStatusMap.xpressbees_express = courierStatusMap.xpressbees;
courierStatusMap.fship_1kg = courierStatusMap.fship;
courierStatusMap.fship_surface = courierStatusMap.fship;
courierStatusMap.fship_express = courierStatusMap.fship;
courierStatusMap.amazon_1kg = courierStatusMap.amazon;
courierStatusMap.amazon_surface = courierStatusMap.amazon;
courierStatusMap.amazon_express = courierStatusMap.amazon;

/**
 * OFD (Out for Delivery) keyword detection.
 * Some couriers embed OFD info in remarks/instructions rather than status.
 */
const OFD_KEYWORDS = [
  "out for delivery",
  "ofd",
  "dispatched for delivery",
  "out_for_delivery",
  "last mile",
  "delivery dispatched",
  "drs generated",
];

export function isOutForDelivery(status: string, remark: string): boolean {
  const combined = `${status} ${remark}`.toLowerCase();
  if (isRto(status, remark)) return false;
  return OFD_KEYWORDS.some((kw) => combined.includes(kw));
}

/**
 * Delivered keyword detection.
 * Catches delivery variations across couriers.
 */
const DELIVERED_KEYWORDS = [
  "delivered successfully",
  "shipment delivered",
  "item delivered",
  "package delivered",
  "consignee delivered",
  "pod received",
  "proof of delivery",
];

export function isDelivered(status: string, remark = ""): boolean {
  const combined = `${status} ${remark}`.toLowerCase();
  // Ensure it's not a return delivery to seller (RTO delivered) or failed delivery (NDR)
  if (
    isRto(status, remark) ||
    isNdr(status, remark) ||
    combined.includes("rto") ||
    combined.includes("rts") ||
    combined.includes("return") ||
    combined.includes("undelivered") ||
    combined.includes("not delivered") ||
    combined.includes("un-delivered")
  ) {
    return false;
  }
  // The bare word only counts in the status itself — remarks say things like
  // "will be delivered tomorrow", and delivered is terminal.
  if (status.toLowerCase().includes("delivered")) return true;
  return DELIVERED_KEYWORDS.some((kw) => combined.includes(kw));
}

/**
 * NDR keyword detection — for couriers that embed NDR in remarks.
 */
const NDR_KEYWORDS = [
  "undelivered",
  "ndr",
  "attempt failed",
  "door closed",
  "customer not available",
  "address incorrect",
  "refused",
  "phone unreachable",
  "cod not ready",
  "premises closed",
  "rejected",
  "not delivered",
  "delivery failed",
];

export function isNdr(status: string, remark: string): boolean {
  const combined = `${status} ${remark}`.toLowerCase();
  return NDR_KEYWORDS.some((kw) => combined.includes(kw));
}

/**
 * RTO keyword detection.
 */
const RTO_KEYWORDS = [
  "rto",
  "return to origin",
  "rto_in_transit",
  "rto initiated",
  "rto delivered",
  "returned",
];

export function isRto(status: string, remark: string): boolean {
  const combined = `${status} ${remark}`.toLowerCase();
  return RTO_KEYWORDS.some((kw) => combined.includes(kw));
}

/**
 * Map a courier status → our internal status.
 *
 * For couriers like Delhivery whose webhook sends BOTH a status code (e.g.
 * StatusType "UD"/"RT"/"DL") and a status string (e.g. "In Transit"), we look
 * up the composite key `"<statusCode>:<courierStatus>"` first so that the same
 * status string can resolve differently depending on the leg of the shipment.
 *
 * Falls back to bare status lookup, then to keyword detection for OFD/NDR/RTO.
 */
/**
 * Case-insensitive lookup against a courier's status map.
 * Couriers are inconsistent about casing — Xpressbees docs sample shows
 * lowercase ("in transit") while their portal often displays titlecase
 * ("In Transit"), and the same message can flip between them across
 * webhook vs polling responses. Matching exact-case first preserves
 * intentional distinctions (e.g. composite Delhivery keys like
 * "UD:In Transit"), then falls back to a case-insensitive sweep.
 */
function lookupStatus(
  map: Record<string, OrderStatus>,
  key: string,
): OrderStatus | undefined {
  if (map[key]) return map[key];
  const lower = key.toLowerCase();
  for (const k of Object.keys(map)) {
    if (k.toLowerCase() === lower) return map[k];
  }
  return undefined;
}

export function resolveOrderStatus(
  provider: string,
  courierStatus: string,
  remark = "",
  statusCode?: string,
): OrderStatus | null {
  const map = courierStatusMap[provider];
  if (map) {
    // 1. Composite key (statusCode:courierStatus) — required for Delhivery to
    //    distinguish forward "In Transit" from RTO "In Transit", etc.
    if (statusCode) {
      const composite = lookupStatus(map, `${statusCode}:${courierStatus}`);
      if (composite) return composite;
    }
    // 2. Bare status string
    const bare = lookupStatus(map, courierStatus);
    if (bare) return bare;
  }

  // 3. Keyword fallback
  if (isDelivered(courierStatus, remark)) return "delivered";
  if (isOutForDelivery(courierStatus, remark)) return "out_for_delivery";
  if (isNdr(courierStatus, remark)) return "ndr";
  if (isRto(courierStatus, remark)) return "rto_initiated";

  return null;
}

/**
 * Maps our internal OrderStatus → the webhook event type.
 */
const STATUS_TO_WEBHOOK: Partial<Record<OrderStatus, WebhookEventType>> = {
  created: "order.created",
  booked: "order.booked",
  pickup_initiated: "order.pickup_initiated",
  shipped: "order.shipped",
  in_transit: "order.in_transit",
  out_for_delivery: "order.out_for_delivery",
  delivered: "order.delivered",
  ndr: "order.ndr",
  rto_initiated: "order.rto_initiated",
  rto_in_transit: "order.rto_in_transit",
  rto_delivered: "order.rto_delivered",
  cancelled: "order.cancelled",
  lost: "order.lost",
};

export function statusToWebhookEvent(status: OrderStatus): WebhookEventType | null {
  return STATUS_TO_WEBHOOK[status] ?? null;
}
