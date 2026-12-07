import { TrackingEvent } from "../models/TrackingEvent.js";
import type { IOrder, OrderStatus } from "../models/Order.js";

/** Statuses that strictly occur after physical pickup */
export const POST_PICKUP_STATUSES: OrderStatus[] = [
  "shipped",
  "in_transit",
  "out_for_delivery",
  "delivered",
  "ndr",
  "rto_initiated",
  "rto_in_transit",
  "rto_delivered",
];

/**
 * Checks if a courier status string or remark represents completed physical pickup
 * (as opposed to scheduled, out for pickup, or pending).
 */
export function isPhysicalPickupStatus(courierStatus?: string, remark?: string): boolean {
  if (!courierStatus && !remark) return false;
  const str = `${courierStatus || ""} ${remark || ""}`.toLowerCase().trim();

  // Exclude non-pickup or in-progress pickup states
  if (
    str.includes("out for pickup") ||
    str.includes("ofp") ||
    str.includes("pickup scheduled") ||
    str.includes("pending pickup") ||
    str.includes("assigned for pickup") ||
    str.includes("not picked") ||
    str.includes("not_picked") ||
    str.includes("pickup not attempted") ||
    str.includes("pickup on hold") ||
    str.includes("pickup_pending") ||
    str.includes("pickup_initiated")
  ) {
    return false;
  }

  // Positive matches for completed physical pickup
  return (
    str.includes("picked up") ||
    str.includes("picked_up") ||
    str.includes("pickup done") ||
    str.includes("pickup_done") ||
    /\bpicked\b/.test(str) ||
    str.includes("received from client") ||
    str.includes("received_from_client") ||
    str.includes("recd at rev hub") ||
    str.includes("recd_at_rev_hub")
  );
}

/**
 * Determines whether an order has been physically picked up by the courier.
 * Returns true if:
 * 1. order.pickedUpAt or order.shippedAt is set
 * 2. order.status is in POST_PICKUP_STATUSES
 * 3. tracking events contain a physical pickup or transit record
 */
export async function isOrderPickedUp(order: {
  _id?: any;
  status?: string;
  pickedUpAt?: Date | null;
  shippedAt?: Date | null;
}): Promise<boolean> {
  if (order.pickedUpAt || order.shippedAt) {
    return true;
  }

  if (order.status && POST_PICKUP_STATUSES.includes(order.status as OrderStatus)) {
    return true;
  }

  if (order._id) {
    const hasPickupEvent = await TrackingEvent.exists({
      orderId: order._id,
      $or: [
        { statusCode: { $in: POST_PICKUP_STATUSES } },
        {
          source: { $in: ["webhook", "polling", "admin"] },
          statusText: { $regex: /picked\s*up|pickup\s*done|\bpicked\b|received\s*from\s*client/i },
        },
      ],
    });
    if (hasPickupEvent) {
      return true;
    }
  }

  return false;
}
