/**
 * Shared delivery-performance definitions for the seller and admin dashboards, so both report
 * Delivery Rate / NDR Rate on the same base. Fragments are for use inside an aggregation `$group`.
 */

// ndrAttemptedAt is stamped on every failed delivery attempt and never cleared.
// Its presence is the authoritative signal that at least 1 attempt was made,
// regardless of the order's current status (in_transit, rto_*, etc.).
export const hadAttemptCond = { $eq: [{ $type: "$ndrAttemptedAt" }, "date"] };

// An order has at least 1 delivery attempt when:
//   - currently out for delivery (first attempt in progress), OR
//   - successfully delivered, OR
//   - any rto_* status (courier attempted delivery and initiated return), OR
//   - ndrAttemptedAt is set (at least 1 failed attempt on record), OR
//   - legacy NDR orders where ndrAttemptedAt was never stamped
export const attemptedCond = {
  $or: [
    { $in: ["$status", ["out_for_delivery", "delivered", "ndr", "rto_initiated", "rto_in_transit", "rto_delivered"]] },
    hadAttemptCond,
  ],
};

// Orders that hit at least one failed attempt (NDR), regardless of current status.
// "ndr" status included for legacy orders without ndrAttemptedAt.
export const everNdrCond = {
  $and: [
    attemptedCond,
    { $or: [{ $eq: ["$status", "ndr"] }, hadAttemptCond] },
  ],
};

/** `$group` accumulators: attempted-order base and ever-NDR count. */
export const attemptedKpiFields = {
  attempted: { $sum: { $cond: [attemptedCond, 1, 0] } },
  ndr: { $sum: { $cond: [everNdrCond, 1, 0] } },
};

/** Percentage of `part` over `base` (0 when there is no base). */
export const percentOf = (part: number, base: number): number => (base ? (part / base) * 100 : 0);
