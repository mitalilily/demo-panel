import mongoose from "mongoose";
import { Order, type OrderStatus } from "../models/Order.js";
import { User } from "../models/User.js";
import { Wallet } from "../models/Wallet.js";
import { BankAdvance } from "../models/BankAdvance.js";
import { CodRemittance, CodRemittanceStatus } from "../models/CodRemittance.js";
import { resolvePeriod } from "./sellerPnl.js";
import { attemptedCond, attemptedKpiFields, hadAttemptCond, percentOf } from "./deliveryMetrics.js";

/**
 * Seller Performance: each seller's operational and financial health for a
 * period — NOT profit. Revenue, courier cost and margin are Seller P&L's job
 * (see sellerPnl.ts); this module never computes or returns them, so the two
 * pages stay distinct, as SearchCraft treats them.
 *
 * Delivery Rate / NDR Rate / RTO Rate all share one denominator — "attempted"
 * orders, i.e. ones that reached (or are at) the customer's door — using the
 * exact same definitions as the main Admin Dashboard (see deliveryMetrics.ts),
 * so this page never invents its own notion of those rates. The three are
 * mutually exclusive by the order's *current* status, so they add up to the
 * attempted total. Orders still in transit with no delivery attempt yet are
 * outside the attempted base (same convention as the Admin Dashboard).
 *
 * - Growth = shipments vs. the same-length period right before
 * - Wallet, pending COD and advance outstanding are current balances, not
 *   limited to the period
 * - Risk is a simple points score (see riskLevel)
 */

const EXCLUDED_STATUSES: OrderStatus[] = ["cancelled"];
const RTO_STATUSES: OrderStatus[] = ["rto_initiated", "rto_in_transit", "rto_delivered"];

export type RiskLevel = "low" | "moderate" | "high";

interface ShipmentCounts {
  /** All booked, non-cancelled orders in the period (same universe as Seller P&L's "orders"). */
  shipments: number;
  /** Orders that reached (or are at) the customer's door — see deliveryMetrics.ts. */
  attempted: number;
  delivered: number;
  /** Currently open/awaiting re-attempt NDR — mutually exclusive with delivered/rto. */
  ndr: number;
  rto: number;
}

const round2 = (n: number) => Math.round(n * 100) / 100;
const round1 = (n: number) => Math.round(n * 10) / 10;
/** null (shown as "—") rather than 0% when there's no attempted base to divide by. */
const ratePct = (part: number, base: number) => (base > 0 ? round1(percentOf(part, base)) : null);

async function countShipments(period: { start: Date; end: Date }) {
  const rows = await Order.aggregate<{ _id: mongoose.Types.ObjectId } & ShipmentCounts>([
    {
      $match: {
        orderType: "B2C",
        awb: { $exists: true, $nin: [null, ""] },
        status: { $nin: EXCLUDED_STATUSES },
        createdAt: { $gte: period.start, $lt: period.end },
      },
    },
    {
      $group: {
        _id: "$userId",
        shipments: { $sum: 1 },
        attempted: attemptedKpiFields.attempted,
        delivered: { $sum: { $cond: [{ $eq: ["$status", "delivered"] }, 1, 0] } },
        // Same "open NDR" definition as the Admin Dashboard's Top States: currently in ndr
        // status, or back in transit/out for delivery for a re-attempt after one already failed.
        ndr: {
          $sum: {
            $cond: [
              { $or: [{ $eq: ["$status", "ndr"] }, { $and: [{ $in: ["$status", ["in_transit", "out_for_delivery"]] }, hadAttemptCond] }] },
              1,
              0,
            ],
          },
        },
        rto: { $sum: { $cond: [{ $in: ["$status", RTO_STATUSES] }, 1, 0] } },
      },
    },
  ]);
  return new Map(rows.map((r) => [r._id?.toString() ?? "unknown", r]));
}

/**
 * 1 point each: negative wallet, negative wallet larger than pending COD,
 * advance outstanding larger than pending COD, NDR rate >= 20%, RTO rate >=
 * 25% (2 points at >= 40%). 0 = low, 1 = moderate, 2+ = high.
 */
function riskLevel(s: { walletBalance: number; pendingCod: number; advanceOutstanding: number; rtoRate: number | null; ndrRate: number | null }): RiskLevel {
  let points = 0;
  const negative = s.walletBalance < 0 ? -s.walletBalance : 0;
  if (negative > 0) points += 1;
  if (negative > 0 && negative > s.pendingCod) points += 1;
  if (s.advanceOutstanding > 0 && s.advanceOutstanding > s.pendingCod) points += 1;
  if (s.ndrRate !== null && s.ndrRate >= 20) points += 1;
  if (s.rtoRate !== null && s.rtoRate >= 40) points += 2;
  else if (s.rtoRate !== null && s.rtoRate >= 25) points += 1;
  if (points >= 2) return "high";
  if (points === 1) return "moderate";
  return "low";
}

export async function getSellerPerformanceReport(params: { month?: string; from?: string; to?: string } = {}) {
  const period = resolvePeriod(params);
  const length = period.end.getTime() - period.start.getTime();
  const previous = { start: new Date(period.start.getTime() - length), end: period.start };

  const [current, prior, wallets, advances, pendingCod] = await Promise.all([
    countShipments(period),
    countShipments(previous),
    Wallet.find({ balance: { $lt: 0 } }).select("userId balance").lean(),
    BankAdvance.aggregate<{ _id: mongoose.Types.ObjectId; outstanding: number }>([
      { $match: { status: { $ne: "recovered" } } },
      {
        $group: {
          _id: "$userId",
          outstanding: { $sum: { $max: [{ $subtract: ["$amount", { $ifNull: ["$recoveredAmount", 0] }] }, 0] } },
        },
      },
    ]),
    CodRemittance.aggregate<{ _id: mongoose.Types.ObjectId; amount: number }>([
      { $match: { status: CodRemittanceStatus.PENDING } },
      { $group: { _id: "$userId", amount: { $sum: "$remittableAmount" } } },
    ]),
  ]);

  const negativeWalletById = new Map(wallets.map((w) => [w.userId.toString(), Number(w.balance)]));
  const advanceById = new Map(advances.map((a) => [a._id.toString(), round2(a.outstanding)]));
  const codById = new Map(pendingCod.map((c) => [c._id.toString(), round2(c.amount)]));

  // Sellers with shipments this period, or money owed to us right now
  const ids = new Set<string>([...current.keys(), ...negativeWalletById.keys(), ...advanceById.keys()]);
  ids.delete("unknown");
  const validIds = [...ids].filter(mongoose.isValidObjectId);

  const [users, allWallets] = await Promise.all([
    User.find({ _id: { $in: validIds } }).select("name businessName email merchantId").lean(),
    Wallet.find({ userId: { $in: validIds } }).select("userId balance").lean(),
  ]);
  const userById = new Map(users.map((u) => [u._id.toString(), u]));
  const walletById = new Map(allWallets.map((w) => [w.userId.toString(), Number(w.balance)]));

  const EMPTY_COUNTS: ShipmentCounts = { shipments: 0, attempted: 0, delivered: 0, ndr: 0, rto: 0 };

  const sellers = validIds
    .map((id) => {
      // Normally every id resolves to a User; a missing one (e.g. a deleted account with
      // old orders still on record) still gets a row, so shipment totals never drift
      // apart from the summary cards just because the profile lookup came up empty.
      const user = userById.get(id);
      const now = current.get(id) ?? EMPTY_COUNTS;
      const before = prior.get(id) ?? EMPTY_COUNTS;
      const walletBalance = round2(walletById.get(id) ?? 0);
      const advanceOutstanding = advanceById.get(id) ?? 0;
      const sellerPendingCod = codById.get(id) ?? 0;
      const deliveryRate = ratePct(now.delivered, now.attempted);
      const ndrRate = ratePct(now.ndr, now.attempted);
      const rtoRate = ratePct(now.rto, now.attempted);
      return {
        userId: id,
        name: user?.name ?? null,
        businessName: user?.businessName ?? null,
        email: user?.email ?? null,
        merchantId: user?.merchantId ?? null,
        shipments: now.shipments,
        attempted: now.attempted,
        delivered: now.delivered,
        ndr: now.ndr,
        rto: now.rto,
        deliveryRate,
        ndrRate,
        rtoRate,
        previousShipments: before.shipments,
        /** The previous period's own attempted/delivered/ndr/rto — same definitions as above,
         * just for the equal-length window right before this one. Lets the UI compare quality,
         * not only volume, period over period. */
        previousAttempted: before.attempted,
        previousDelivered: before.delivered,
        previousNdr: before.ndr,
        previousRto: before.rto,
        previousDeliveryRate: ratePct(before.delivered, before.attempted),
        previousNdrRate: ratePct(before.ndr, before.attempted),
        previousRtoRate: ratePct(before.rto, before.attempted),
        /** null when there were no shipments in the previous period */
        growth: before.shipments > 0 ? round2(((now.shipments - before.shipments) / before.shipments) * 100) : null,
        walletBalance,
        pendingCod: sellerPendingCod,
        advanceOutstanding,
        risk: riskLevel({ walletBalance, pendingCod: sellerPendingCod, advanceOutstanding, rtoRate, ndrRate }),
      };
    })
    .sort((a, b) => b.shipments - a.shipments || a.walletBalance - b.walletBalance);

  const totalShipments = sellers.reduce((n, s) => n + s.shipments, 0);
  const totalAttempted = sellers.reduce((n, s) => n + s.attempted, 0);
  const totalDelivered = sellers.reduce((n, s) => n + s.delivered, 0);
  const totalNdr = sellers.reduce((n, s) => n + s.ndr, 0);
  const totalRto = sellers.reduce((n, s) => n + s.rto, 0);
  const riskCounts: Record<RiskLevel, number> = { low: 0, moderate: 0, high: 0 };
  for (const s of sellers) riskCounts[s.risk] += 1;

  return {
    period: period.label,
    totals: {
      sellers: sellers.length,
      activeSellers: sellers.filter((s) => s.shipments > 0).length,
      shipments: totalShipments,
      attempted: totalAttempted,
      delivered: totalDelivered,
      ndr: totalNdr,
      rto: totalRto,
      deliveryRate: ratePct(totalDelivered, totalAttempted),
      ndrRate: ratePct(totalNdr, totalAttempted),
      rtoRate: ratePct(totalRto, totalAttempted),
      negativeWalletSellers: sellers.filter((s) => s.walletBalance < 0).length,
      advanceOutstanding: round2(sellers.reduce((n, s) => n + s.advanceOutstanding, 0)),
      risk: riskCounts,
    },
    sellers,
  };
}

// ── Top-selling products ──

export interface SellerTopProduct {
  name: string;
  /** Units sold = sum of the product line's quantity across all its orders in the period. */
  quantity: number;
  /** Distinct orders that included this product (each order counts once, however many units it had). */
  orders: number;
  /**
   * Of those orders — same "attempted" base and current-status split used everywhere else on
   * this page. delivered + ndr + rto + inProgress === attempted, so the rates add up to 100%.
   */
  attempted: number;
  delivered: number;
  /** Open NDR (failed attempt, awaiting re-attempt) — same definition as the seller-level NDR. */
  ndr: number;
  rto: number;
  /** Out for its first delivery attempt right now — attempted, but no outcome yet. */
  inProgress: number;
  /** % of attempted; null when none of this product's orders have been attempted yet. */
  deliveryRate: number | null;
  ndrRate: number | null;
  rtoRate: number | null;
}

/**
 * Some product names in the catalog were saved with their UTF-8 bytes
 * mis-decoded as Latin-1 before being re-saved (e.g. the apostrophe in
 * "Women's" became "’") — this re-decodes them back to the real text.
 * Re-decoding is only attempted on strings that actually contain a byte in
 * that range, and the result is discarded (original kept) unless it comes
 * back clean, so a name that was never mis-decoded is never touched. This
 * only changes what the API *displays*; the stored document is never written.
 */
function fixMojibake(name: string): string {
  let out = name;
  if (/[\u0080-ÿ]/.test(out)) {
    const reDecoded = Buffer.from(out, "latin1").toString("utf8");
    if (!reDecoded.includes("�")) out = reDecoded;
  }
  // A lost/unencodable character (often an emoji) was saved as a literal "?"; a run of 2+ of
  // them carries no information, unlike a single legitimate "?" that's part of real text.
  return out.replace(/\?{2,}\s*/g, "").trim();
}

/**
 * A seller's best-selling products in a period, by units sold — same order
 * universe as the rest of this module (booked B2C orders, cancelled left
 * out). Product names are merged case/whitespace-insensitively (so "T-Shirt"
 * and "t-shirt " count as one line), keeping the first-seen casing to
 * display.
 */
export async function getSellerTopProducts(
  userId: string,
  params: { month?: string; from?: string; to?: string } = {},
  limit = 3,
): Promise<{ period: string; products: SellerTopProduct[] }> {
  const period = resolvePeriod(params);
  const rows = await Order.aggregate<{
    displayName: string; quantity: number; orders: number; attempted: number; delivered: number; ndr: number; rto: number;
  }>([
    {
      $match: {
        userId: new mongoose.Types.ObjectId(userId),
        orderType: "B2C",
        awb: { $exists: true, $nin: [null, ""] },
        status: { $nin: EXCLUDED_STATUSES },
        createdAt: { $gte: period.start, $lt: period.end },
      },
    },
    { $unwind: "$products" },
    // First collapse to one row per (order, product), so an order that lists the same product on
    // two lines still counts as ONE order in the attempted/delivered/ndr/rto counts below — only
    // its units add up. Status flags use the same definitions as the seller-level rates above.
    {
      $group: {
        _id: { order: "$_id", key: { $toLower: { $trim: { input: { $ifNull: ["$products.name", ""] } } } } },
        displayName: { $first: { $trim: { input: { $ifNull: ["$products.name", ""] } } } },
        quantity: { $sum: { $ifNull: ["$products.quantity", 0] } },
        attempted: { $max: { $cond: [attemptedCond, 1, 0] } },
        delivered: { $max: { $cond: [{ $eq: ["$status", "delivered"] }, 1, 0] } },
        ndr: {
          $max: {
            $cond: [
              { $or: [{ $eq: ["$status", "ndr"] }, { $and: [{ $in: ["$status", ["in_transit", "out_for_delivery"]] }, hadAttemptCond] }] },
              1,
              0,
            ],
          },
        },
        rto: { $max: { $cond: [{ $in: ["$status", RTO_STATUSES] }, 1, 0] } },
      },
    },
    { $match: { "_id.key": { $ne: "" } } },
    {
      $group: {
        _id: "$_id.key",
        displayName: { $first: "$displayName" },
        quantity: { $sum: "$quantity" },
        orders: { $sum: 1 },
        attempted: { $sum: "$attempted" },
        delivered: { $sum: "$delivered" },
        ndr: { $sum: "$ndr" },
        rto: { $sum: "$rto" },
      },
    },
    // Tie on units → more orders first, then name, so the ranking is stable between polls.
    { $sort: { quantity: -1, orders: -1, _id: 1 } },
    { $limit: limit },
  ]);

  return {
    period: period.label,
    products: rows.map((r) => ({
      name: fixMojibake(r.displayName),
      quantity: r.quantity,
      orders: r.orders,
      attempted: r.attempted,
      delivered: r.delivered,
      ndr: r.ndr,
      rto: r.rto,
      inProgress: Math.max(r.attempted - r.delivered - r.ndr - r.rto, 0),
      deliveryRate: ratePct(r.delivered, r.attempted),
      ndrRate: ratePct(r.ndr, r.attempted),
      rtoRate: ratePct(r.rto, r.attempted),
    })),
  };
}
