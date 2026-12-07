import mongoose from "mongoose";
import { Order, type OrderStatus } from "../models/Order.js";
import { User } from "../models/User.js";
import { AppError } from "../utils/AppError.js";
import { getCourierCodCost, getCourierCost, getCourierGstPercent, missingRateHint, missingRateReason } from "../config/courierCost.js";

/** Display names for courier families; others are title-cased. */
const FAMILY_NAMES: Record<string, string> = {
  amazon: "Amazon Shipping",
  delhivery: "Delhivery",
  ekart: "Ekart",
  shadowfax: "Shadowfax",
  xpressbees: "Xpressbees",
  fship: "F_BD",
  nimbuspost: "N_XB",
};
const familyName = (family: string) =>
  FAMILY_NAMES[family] ?? (family === "unknown" ? "Unknown courier" : family.charAt(0).toUpperCase() + family.slice(1));

/**
 * Seller P&L: what each seller paid us for shipping, what the courier
 * charges us (from the confidential rates in .env, see
 * config/courierCost.ts and docs/courier-cost-setup.md), the margin between
 * them. Both sides are split into forward, COD and RTO.
 *
 * Covers booked B2C orders created in the selected IST month:
 * - Courier cost always includes the forward rate. The courier's COD and RTO
 *   costs are only counted when the seller was charged that part: a COD
 *   charge on the order (and cash was collected), or an RTO charge billed on
 *   return. Sellers on a forward-only flat rate are costed on forward only.
 * - Cancelled orders are left out entirely: they are not our margin.
 * - Lost orders are not refunded, so they count as shipped.
 * - An order missing any rate it needs is left out of cost and margin
 *   ("cost not set"), so margin is never overstated.
 *
 * Only totals leave this module; per-slab rates are never returned.
 */

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
/** Booked then cancelled: not our margin, left out of the report. */
const EXCLUDED_STATUSES: OrderStatus[] = ["cancelled"];
/** The courier charges us for the return leg once an RTO starts. */
const RTO_STATUSES: OrderStatus[] = ["rto_initiated", "rto_in_transit", "rto_delivered"];

// ── Types ──

/** Forward / COD / RTO split, used for both sides and the margin. */
export interface Split {
  forward: number;
  cod: number;
  rto: number;
  total: number;
}

export interface PnlFigures {
  /** Shipped orders (cancelled orders are left out) */
  orders: number;
  /** Shipped COD orders */
  codOrders: number;
  /** Shipped orders that went RTO */
  returnedOrders: number;
  /**
   * What the seller paid us: the order's totalCharge (incl. GST) plus any RTO
   * billed. Forward = totalCharge minus the COD charge.
   */
  sellerPaid: Split;
  /** GST included in seller paid */
  gst: number;
  /** Orders that have every rate they need */
  costedOrders: number;
  /** Why the other orders have no cost (order counts; no amounts) */
  notCosted: NotCosted;
  /** What the couriers charge us for the costed orders (incl. GST); null when none are costed */
  courierCost: Split | null;
  /** GST included in courierCost (from the per-courier rate in the rate card); null when none are costed */
  courierGst: number | null;
  /** Seller paid minus courier cost, on costed orders only; null when none are costed */
  margin: Split | null;
  /** margin.total / seller paid of the costed orders */
  marginPercent: number | null;
}

export interface NotCosted {
  /** The courier has no forward rates in .env at all */
  noCourierRate: number;
  /** Heavier than the courier's largest forward slab */
  overWeight: number;
  /** Seller billed RTO but the courier has no RTO slab for it */
  noRtoRate: number;
  /** Seller charged COD but the courier has no COD rate */
  noCodRate: number;
  /** Heaviest parcel among the overWeight orders, in grams */
  heaviestGrams: number;
  /** Couriers (serviceProvider) with no forward rates */
  couriersWithoutRates: string[];
}

const emptySplit = (): Split => ({ forward: 0, cod: 0, rto: 0, total: 0 });
const emptyNotCosted = (): NotCosted => ({
  noCourierRate: 0,
  overWeight: 0,
  noRtoRate: 0,
  noCodRate: 0,
  heaviestGrams: 0,
  couriersWithoutRates: [],
});

interface Accumulator {
  orders: number;
  codOrders: number;
  returnedOrders: number;
  sellerPaid: Split;
  gst: number;
  costedOrders: number;
  notCosted: NotCosted;
  costedPaid: Split;
  courierCost: Split;
  /** GST portion of courierCost (from the per-courier GST rate in the rate card) */
  courierGst: number;
}

interface GroupRow {
  _id: {
    key: mongoose.Types.ObjectId;
    provider: string | null;
    weight: number;
    zone: string | null;
    /** Status is an RTO status (for the count only) */
    returned: boolean;
    /** Seller was billed an RTO charge, so the courier's RTO cost applies */
    rtoBilled: boolean;
    lost: boolean;
    isCod: boolean;
    /** Seller was charged COD on this order, so the courier's COD fee applies */
    codCharged: boolean;
    /** Only set when codCharged, so other orders still group together */
    codAmount: number;
  };
  orders: number;
  freight: number;
  cod: number;
  rto: number;
  gst: number;
}

// ── Helpers ──

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Parses "YYYY-MM" (defaults to the current IST month) into the UTC bounds of that IST month. */
export function resolveMonth(month?: string): { month: string; start: Date; end: Date } {
  const ist = new Date(Date.now() + IST_OFFSET_MS);
  const [year, mon] = month ? month.split("-").map(Number) : [ist.getUTCFullYear(), ist.getUTCMonth() + 1];
  return {
    month: `${year}-${String(mon).padStart(2, "0")}`,
    start: new Date(Date.UTC(year, mon - 1, 1) - IST_OFFSET_MS),
    end: new Date(Date.UTC(year, mon, 1) - IST_OFFSET_MS),
  };
}

interface Period { label: string; start: Date; end: Date }

/**
 * Resolves a period from either a `from`/`to` date range (YYYY-MM-DD) or a
 * `month` string (YYYY-MM). Dates are treated as IST day boundaries.
 */
export function resolvePeriod(params: { month?: string; from?: string; to?: string }): Period {
  const { from, to } = params;
  if (from && to) {
    const [fy, fm, fd] = from.split("-").map(Number);
    const [ty, tm, td] = to.split("-").map(Number);
    return {
      label: `${from} to ${to}`,
      start: new Date(Date.UTC(fy, fm - 1, fd) - IST_OFFSET_MS),
      end: new Date(Date.UTC(ty, tm - 1, td + 1) - IST_OFFSET_MS),
    };
  }
  const { month: label, start, end } = resolveMonth(params.month);
  return { label, start, end };
}

const emptyAccumulator = (): Accumulator => ({
  orders: 0,
  codOrders: 0,
  returnedOrders: 0,
  sellerPaid: emptySplit(),
  gst: 0,
  costedOrders: 0,
  notCosted: emptyNotCosted(),
  costedPaid: emptySplit(),
  courierCost: emptySplit(),
  courierGst: 0,
});

function addTo(target: Split, forward: number, cod: number, rto: number) {
  target.forward += forward;
  target.cod += cod;
  target.rto += rto;
  target.total += forward + cod + rto;
}

/** Per-order courier cost of a group, or null when a needed rate is missing. */
type UnitCost = { forward: number; cod: number; rto: number } | { missing: keyof Omit<NotCosted, "heaviestGrams" | "couriersWithoutRates"> };

function unitCost(id: GroupRow["_id"]): UnitCost {
  const provider = id.provider ?? undefined;
  const zone = id.zone ?? undefined;
  const forward = getCourierCost(provider, id.weight, "forward", zone);
  if (forward === null) {
    return { missing: missingRateReason(provider) === "no_rates" ? "noCourierRate" : "overWeight" };
  }
  // COD / RTO costs only when the seller was charged for them (forward-only flat rate => forward only)
  const rto = id.rtoBilled ? getCourierCost(provider, id.weight, "rto", zone) : 0;
  if (rto === null) return { missing: "noRtoRate" };
  // No cash is collected on a returned or lost COD order, so no COD fee
  const cod = id.codCharged && !id.returned && !id.lost ? getCourierCodCost(provider, id.codAmount) : 0;
  if (cod === null) return { missing: "noCodRate" };
  return { forward, cod, rto };
}

function addRow(acc: Accumulator, row: GroupRow) {
  acc.orders += row.orders;
  if (row._id.isCod) acc.codOrders += row.orders;
  if (row._id.returned) acc.returnedOrders += row.orders;
  addTo(acc.sellerPaid, row.freight, row.cod, row.rto);
  acc.gst += row.gst;

  // Orders in a group share courier, weight, status kind and COD amount, so they share one cost
  const cost = unitCost(row._id);
  if ("missing" in cost) {
    acc.notCosted[cost.missing] += row.orders;
    if (cost.missing === "overWeight") acc.notCosted.heaviestGrams = Math.max(acc.notCosted.heaviestGrams, row._id.weight);
    if (cost.missing === "noCourierRate" && row._id.provider && !acc.notCosted.couriersWithoutRates.includes(row._id.provider)) {
      acc.notCosted.couriersWithoutRates.push(row._id.provider);
    }
  } else {
    acc.costedOrders += row.orders;
    addTo(acc.costedPaid, row.freight, row.cod, row.rto);
    const gstRate = getCourierGstPercent(row._id.provider ?? undefined);
    const gstMult = 1 + gstRate / 100;
    const fwdCost = cost.forward * row.orders;
    const codCost = cost.cod * row.orders;
    const rtoCost = cost.rto * row.orders;
    addTo(acc.courierCost, fwdCost * gstMult, codCost * gstMult, rtoCost * gstMult);
    acc.courierGst += (fwdCost + codCost + rtoCost) * gstRate / 100;
  }
}

function mergeInto(target: Accumulator, source: Accumulator) {
  target.orders += source.orders;
  target.codOrders += source.codOrders;
  target.returnedOrders += source.returnedOrders;
  target.gst += source.gst;
  target.costedOrders += source.costedOrders;
  const nc = target.notCosted;
  nc.noCourierRate += source.notCosted.noCourierRate;
  nc.overWeight += source.notCosted.overWeight;
  nc.noRtoRate += source.notCosted.noRtoRate;
  nc.noCodRate += source.notCosted.noCodRate;
  nc.heaviestGrams = Math.max(nc.heaviestGrams, source.notCosted.heaviestGrams);
  nc.couriersWithoutRates = [...new Set([...nc.couriersWithoutRates, ...source.notCosted.couriersWithoutRates])];
  target.courierGst += source.courierGst;
  for (const k of ["sellerPaid", "costedPaid", "courierCost"] as const) {
    addTo(target[k], source[k].forward, source[k].cod, source[k].rto);
  }
}

const roundSplit = (s: Split): Split => ({
  forward: round2(s.forward),
  cod: round2(s.cod),
  rto: round2(s.rto),
  total: round2(s.total),
});

function toFigures(acc: Accumulator): PnlFigures {
  const costed = acc.costedOrders > 0;
  const margin: Split = {
    forward: acc.costedPaid.forward - acc.courierCost.forward,
    cod: acc.costedPaid.cod - acc.courierCost.cod,
    rto: acc.costedPaid.rto - acc.courierCost.rto,
    total: acc.costedPaid.total - acc.courierCost.total,
  };
  return {
    orders: acc.orders,
    codOrders: acc.codOrders,
    returnedOrders: acc.returnedOrders,
    sellerPaid: roundSplit(acc.sellerPaid),
    gst: round2(acc.gst),
    costedOrders: acc.costedOrders,
    notCosted: { ...acc.notCosted, couriersWithoutRates: [...acc.notCosted.couriersWithoutRates].sort() },
    courierCost: costed ? roundSplit(acc.courierCost) : null,
    courierGst: costed ? round2(acc.courierGst) : null,
    margin: costed ? roundSplit(margin) : null,
    marginPercent: costed && acc.costedPaid.total > 0 ? round2((margin.total / acc.costedPaid.total) * 100) : null,
  };
}

/**
 * Booked B2C orders of the month matching `filter`, grouped by `groupField`
 * (seller or courier). Mongo also groups by everything the cost depends on
 * (courier, weight, status kind, COD amount), so rates are applied per group
 * here without loading each order.
 */
/** "seller" groups by userId; "courier" by courier family (ekart_1kg, ekart_surface -> ekart). */
type GroupBy = "seller" | "courier";

/** Mongo expression for the courier family: the order's serviceProvider up to the first "_". */
const FAMILY_EXPR = {
  $arrayElemAt: [{ $split: [{ $toLower: { $ifNull: ["$serviceProvider", "unknown"] } }, "_"] }, 0],
};

/** Orders in the report: booked B2C orders of the month, cancelled left out. */
const reportMatch = (period: { start: Date; end: Date }, filter: Record<string, unknown>) => ({
  ...filter,
  orderType: "B2C",
  awb: { $exists: true, $nin: [null, ""] },
  status: { $nin: EXCLUDED_STATUSES },
  createdAt: { $gte: period.start, $lt: period.end },
});

const CHARGED_COD = { $gt: [{ $ifNull: ["$rate.codCharges", 0] }, 0] };

/** Everything the courier cost depends on; orders with the same values share one cost. */
const costGroupId = (key: unknown) => ({
  key,
  provider: "$serviceProvider",
  weight: "$chargeableWeight",
  zone: { $ifNull: ["$zone", null] },
  returned: { $in: ["$status", RTO_STATUSES] },
  rtoBilled: { $and: ["$rtoBilled", { $gt: [{ $ifNull: ["$rtoCharges", 0] }, 0] }] },
  lost: { $eq: ["$status", "lost"] },
  isCod: { $eq: ["$paymentType", "cod"] },
  codCharged: CHARGED_COD,
  codAmount: { $cond: [CHARGED_COD, { $ifNull: ["$codAmount", 0] }, 0] },
});

async function computePnl(
  params: { month?: string; from?: string; to?: string },
  filter: Record<string, unknown>,
  groupBy: GroupBy,
) {
  const period = resolvePeriod(params);
  const rows = await Order.aggregate<GroupRow>([
    { $match: reportMatch(period, filter) },
    {
      $group: {
        _id: costGroupId(groupBy === "seller" ? "$userId" : FAMILY_EXPR),
        orders: { $sum: 1 },
        // Forward = the order's totalCharge (freight + other + GST) minus its COD part
        freight: {
          $sum: {
            $subtract: [
              {
                $ifNull: [
                  "$rate.totalCharge",
                  {
                    $add: [
                      { $ifNull: ["$rate.freightCharge", 0] },
                      { $ifNull: ["$rate.otherCharges", 0] },
                      { $ifNull: ["$rate.codCharges", 0] },
                      { $ifNull: ["$rate.taxCharges", 0] },
                    ],
                  },
                ],
              },
              { $ifNull: ["$rate.codCharges", 0] },
            ],
          },
        },
        cod: { $sum: { $ifNull: ["$rate.codCharges", 0] } },
        rto: { $sum: { $cond: ["$rtoBilled", { $ifNull: ["$rtoCharges", 0] }, 0] } },
        gst: { $sum: { $ifNull: ["$rate.taxCharges", 0] } },
      },
    },
  ]);

  const byKey = new Map<string, { providers: Set<string>; acc: Accumulator }>();
  const totals = emptyAccumulator();
  for (const row of rows) {
    const id = row._id.key?.toString() ?? "unknown";
    const entry = byKey.get(id) ?? { providers: new Set<string>(), acc: emptyAccumulator() };
    if (row._id.provider) entry.providers.add(row._id.provider);
    addRow(entry.acc, row);
    byKey.set(id, entry);
  }
  for (const { acc } of byKey.values()) mergeInto(totals, acc);

  return {
    period: period.label,
    groups: [...byKey].map(([id, { providers, acc }]) => ({ id, providers: [...providers].sort(), figures: toFigures(acc) })),
    totals: toFigures(totals),
  };
}

// ── Report: every seller ──

export async function getSellerPnlReport(params: { month?: string; from?: string; to?: string } = {}) {
  const { period, groups, totals } = await computePnl(params, {}, "seller");
  const resolved = period;

  const users = await User.find({ _id: { $in: groups.map((g) => g.id).filter(mongoose.isValidObjectId) } })
    .select("name businessName merchantId")
    .lean();
  const userById = new Map(users.map((u) => [u._id.toString(), u]));

  const sellers = groups
    .map(({ id, figures }) => {
      const user = userById.get(id);
      return {
        userId: id,
        name: user?.name ?? null,
        businessName: user?.businessName ?? null,
        merchantId: user?.merchantId ?? null,
        ...figures,
      };
    })
    .sort((a, b) => b.sellerPaid.total - a.sellerPaid.total);

  return { period: resolved, totals, sellers };
}

// ── Report: company-wide, split by courier (every seller combined) ──

/**
 * The "Courier-wise P&L" view: what every seller together paid us vs. what
 * each courier charges us, grouped by courier family across the whole
 * company. Same costed/not-costed rules as the per-seller report above —
 * reuses computePnl with no seller filter, which is the same codepath
 * getSellerPnlDetail uses for one seller, so the figures are guaranteed
 * consistent with Seller P&L.
 */
export async function getCourierPnlReport(params: { month?: string; from?: string; to?: string } = {}) {
  const result = await computePnl(params, {}, "courier");

  return {
    period: result.period,
    totals: result.totals,
    couriers: result.groups
      .map(({ id, providers, figures }) => ({
        /** Courier family, e.g. "ekart" */
        courier: id,
        courierName: familyName(id),
        /** serviceProvider variants in this family, e.g. ["ekart", "ekart_1kg"] */
        variants: providers,
        ...figures,
      }))
      .sort((a, b) => b.sellerPaid.total - a.sellerPaid.total),
  };
}

// ── Report: one seller, split by courier ──

export async function getSellerPnlDetail(userId: string, params: { month?: string; from?: string; to?: string } = {}) {
  const user = await User.findById(userId).select("name businessName merchantId").lean();
  if (!user) throw new AppError(404, "Seller not found");

  const result = await computePnl(params, { userId: new mongoose.Types.ObjectId(userId) }, "courier");

  return {
    period: result.period,
    seller: {
      userId,
      name: user.name ?? null,
      businessName: user.businessName ?? null,
      merchantId: user.merchantId ?? null,
    },
    totals: result.totals,
    couriers: result.groups
      .map(({ id, providers, figures }) => ({
        /** Courier family, e.g. "ekart" */
        courier: id,
        courierName: familyName(id),
        /** serviceProvider variants in this family, e.g. ["ekart", "ekart_1kg"] */
        variants: providers,
        ...figures,
      }))
      .sort((a, b) => b.sellerPaid.total - a.sellerPaid.total),
  };
}

// ── Orders with no courier cost ──

type MissingKind = keyof Omit<NotCosted, "heaviestGrams" | "couriersWithoutRates">;

const MISSING_LABELS: Record<MissingKind, string> = {
  noCourierRate: "Courier has no rates",
  overWeight: "Heavier than largest slab",
  noRtoRate: "No RTO rate for this weight",
  noCodRate: "No COD rate",
};

/** Cap on listed orders; the summary still counts all of them. */
const NOT_COSTED_LIST_LIMIT = 500;

/**
 * The orders left out of cost and margin, each with the .env variable that is
 * missing (its name only), plus a summary per missing variable.
 */
export async function getNotCostedOrders(params: { month?: string; from?: string; to?: string } = {}, userId?: string) {
  const period = resolvePeriod(params);
  const filter = userId ? { userId: new mongoose.Types.ObjectId(userId) } : {};
  const groups = await Order.aggregate<{ _id: GroupRow["_id"]; ids: mongoose.Types.ObjectId[] }>([
    { $match: reportMatch(period, filter) },
    { $group: { _id: costGroupId(null), ids: { $push: "$_id" } } },
  ]);

  const missingById = new Map<string, { reason: MissingKind; needs: string }>();
  const summary = new Map<string, { needs: string; reason: string; courier: string; orders: number }>();
  for (const { _id: id, ids } of groups) {
    const cost = unitCost(id);
    if (!("missing" in cost)) continue;
    const provider = id.provider ?? undefined;
    const kind = cost.missing === "noRtoRate" ? "rto" : cost.missing === "noCodRate" ? "cod" : "forward";
    const needs = missingRateHint(provider, id.weight, kind === "forward" && cost.missing === "noCourierRate" ? "forward" : kind);
    for (const orderId of ids) missingById.set(orderId.toString(), { reason: cost.missing, needs });
    const entry = summary.get(needs) ?? { needs, reason: MISSING_LABELS[cost.missing], courier: provider ?? "unknown", orders: 0 };
    entry.orders += ids.length;
    summary.set(needs, entry);
  }

  const orders = await Order.find({ _id: { $in: [...missingById.keys()].slice(0, NOT_COSTED_LIST_LIMIT) } })
    .select("orderId awb userId serviceProvider chargeableWeight status paymentType createdAt")
    .sort({ createdAt: -1 })
    .lean();
  const users = await User.find({ _id: { $in: [...new Set(orders.map((o) => o.userId?.toString()))] } })
    .select("name businessName merchantId")
    .lean();
  const userById = new Map(users.map((u) => [u._id.toString(), u]));

  return {
    period: period.label,
    total: missingById.size,
    /** One row per missing .env variable, most orders first */
    missing: [...summary.values()].sort((a, b) => b.orders - a.orders),
    orders: orders.map((o) => {
      const user = userById.get(o.userId?.toString() ?? "");
      const miss = missingById.get(o._id.toString())!;
      return {
        _id: o._id.toString(),
        orderId: o.orderId,
        awb: o.awb,
        seller: user?.businessName || user?.name || null,
        merchantId: user?.merchantId ?? null,
        courier: o.serviceProvider ?? null,
        weightGrams: o.chargeableWeight,
        status: o.status,
        paymentType: o.paymentType ?? null,
        createdAt: o.createdAt,
        reason: MISSING_LABELS[miss.reason],
        needs: miss.needs,
      };
    }),
  };
}
