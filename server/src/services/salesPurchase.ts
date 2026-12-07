import mongoose from "mongoose";
import { BillingInvoice, InvoiceStatus } from "../models/BillingInvoice.js";
import { CourierInvoice, type InvoiceStatus as CourierInvoiceStatus } from "../models/CourierInvoice.js";
import { Expense } from "../models/Expense.js";
import { CreditBillingSetting, CreditStatement } from "../models/CreditBilling.js";
import { Courier } from "../models/Courier.js";
// Registers the model behind Expense.category for populate()
import "../models/ExpenseCategory.js";
import { CourierTaxProfile } from "../models/CourierTaxProfile.js";
import { courierFamily } from "../config/courierCost.js";
import { courierNoteTotals } from "./courierNote.js";
import { AppError } from "../utils/AppError.js";
import { buildFinanceWorkbook, type SheetColumn } from "../utils/excel.js";
import type { Pagination } from "../types/index.js";

// ── Helpers ──

const round2 = (n: number) => Math.round(n * 100) / 100;
const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const DAY_MS = 24 * 60 * 60 * 1000;
const TZ = "Asia/Kolkata";

/** "YYYY-MM-DD" → UTC midnight of that calendar day. */
const toDay = (ymd: string) => new Date(`${ymd.slice(0, 10)}T00:00:00.000Z`);

export interface DateRange {
  /** YYYY-MM-DD; omit both for all time */
  dateFrom?: string;
  dateTo?: string;
}

/** Inclusive day range on one date field; empty when no range is given. */
function rangeOn(field: string, r: DateRange): Record<string, unknown> {
  if (!r.dateFrom && !r.dateTo) return {};
  return {
    [field]: {
      ...(r.dateFrom ? { $gte: toDay(r.dateFrom) } : {}),
      ...(r.dateTo ? { $lt: new Date(toDay(r.dateTo).getTime() + DAY_MS) } : {}),
    },
  };
}

const pageOf = (page = 1, limit = 20, total: number): Pagination => ({
  page,
  limit,
  total,
  totalPages: Math.ceil(total / limit) || 1,
});

export type PaymentState = "paid" | "partial" | "unpaid";

/** Seller invoices are recognised by the end of their billing period; courier bills likewise. */
const SALES_DATE = "periodEnd";
const COURIER_DATE = "periodTo";

// ── Sales register (seller freight invoices) ──

export interface SalesFilters extends DateRange {
  search?: string;
  taxType?: "intra" | "inter";
  page?: number;
  limit?: number;
}

/**
 * Adds `_seller` to each invoice: name/state from its saved seller snapshot (or
 * the seller's account for older invoices saved without one), and GSTIN/PAN from
 * the seller's KYC page. Filters, totals and the GST split all use this, so they
 * always agree with the list.
 */
const RESOLVE_SELLER = [
  { $lookup: { from: "demo_panel_users", localField: "userId", foreignField: "_id", as: "_u" } },
  { $lookup: { from: "demo_panel_kyc_documents", localField: "userId", foreignField: "userId", as: "_k" } },
  {
    $addFields: {
      _u: { $arrayElemAt: ["$_u", 0] },
      _k: { $arrayElemAt: ["$_k", 0] },
      _hasSnapshot: {
        $or: [
          { $gt: [{ $strLenCP: { $ifNull: ["$seller.businessName", ""] } }, 0] },
          { $gt: [{ $strLenCP: { $ifNull: ["$seller.name", ""] } }, 0] },
        ],
      },
    },
  },
  {
    $addFields: {
      _seller: {
        name: { $cond: ["$_hasSnapshot", "$seller.name", "$_u.name"] },
        businessName: { $cond: ["$_hasSnapshot", "$seller.businessName", "$_u.businessName"] },
        merchantId: { $cond: ["$_hasSnapshot", "$seller.merchantId", "$_u.merchantId"] },
        state: { $cond: ["$_hasSnapshot", "$seller.state", "$_u.state"] },
        // GSTIN and PAN exactly as the seller entered them on their KYC page
        gstin: { $ifNull: ["$_k.gstin", ""] },
        pan: { $ifNull: ["$_k.panNumber", ""] },
      },
    },
  },
  { $project: { _u: 0, _k: 0, _hasSnapshot: 0 } },
];

/** Matches that only need the invoice itself (run before the seller lookup). */
function salesBaseMatch(f: SalesFilters) {
  const match: Record<string, unknown> = { status: InvoiceStatus.GENERATED, ...rangeOn(SALES_DATE, f) };
  if (f.taxType === "inter") match.igst = { $gt: 0 };
  if (f.taxType === "intra") match.igst = { $lte: 0 };
  return match;
}

/** Matches on the resolved seller (run after the seller lookup). */
function salesSellerMatch(f: SalesFilters) {
  const match: Record<string, unknown> = {};
  if (f.search) {
    const rx = new RegExp(escapeRegex(f.search.trim()), "i");
    match.$or = [
      { invoiceNumber: rx },
      { "_seller.businessName": rx },
      { "_seller.name": rx },
      { "_seller.merchantId": rx },
      { "_seller.gstin": rx },
    ];
  }
  return match;
}

interface SalesInvoiceDoc {
  _id: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  invoiceNumber: string;
  periodStart: Date;
  periodEnd: Date;
  type: string;
  _seller: { name?: string; businessName?: string; merchantId?: string; gstin?: string; pan?: string; state?: string };
  taxableValue: number;
  cgst: number;
  sgst: number;
  igst: number;
  gstRate: number;
  totalAmount: number;
  orderCount: number;
  createdAt: Date;
}

/** Taxable value on which no GST was charged (orders booked without tax). */
const nilRatedOf = (inv: Pick<SalesInvoiceDoc, "taxableValue" | "cgst" | "sgst" | "igst" | "gstRate">) => {
  const gst = inv.cgst + inv.sgst + inv.igst;
  const taxed = inv.gstRate > 0 ? (gst * 100) / inv.gstRate : 0;
  return round2(Math.max(inv.taxableValue - taxed, 0));
};

/**
 * Wallet sellers pay before shipping, so their invoices are paid at issue.
 * Credit-billing sellers pay later; their status follows the credit statement
 * that covers the invoice period.
 */
async function salesPaymentStates(invoices: SalesInvoiceDoc[]) {
  const userIds = [...new Set(invoices.map((i) => i.userId.toString()))].map((id) => new mongoose.Types.ObjectId(id));
  const creditSellers = new Set(
    (
      await CreditBillingSetting.find({ scope: "seller", userId: { $in: userIds }, creditLimit: { $gt: 0 } })
        .select("userId")
        .lean()
    ).map((s) => s.userId!.toString()),
  );
  const statements = creditSellers.size
    ? await CreditStatement.find({ userId: { $in: [...creditSellers].map((id) => new mongoose.Types.ObjectId(id)) } })
        .select("userId periodStart periodEnd status statementNumber")
        .lean()
    : [];

  return new Map(
    invoices.map((inv) => {
      const uid = inv.userId.toString();
      if (!creditSellers.has(uid)) return [inv._id.toString(), { paymentStatus: "paid" as PaymentState, paymentSource: "wallet", statementNumber: null }];
      const st = statements.find(
        (s) => s.userId.toString() === uid && s.periodStart <= inv.periodEnd && s.periodEnd >= inv.periodStart,
      );
      const paymentStatus: PaymentState =
        st?.status === "settled" ? "paid" : st?.status === "partially_settled" ? "partial" : "unpaid";
      return [inv._id.toString(), { paymentStatus, paymentSource: "credit", statementNumber: st?.statementNumber ?? null }];
    }),
  );
}

function salesRow(inv: SalesInvoiceDoc, pay: { paymentStatus: PaymentState; paymentSource: string; statementNumber: string | null }) {
  const gst = round2(inv.cgst + inv.sgst + inv.igst);
  const s = inv._seller ?? {};
  return {
    _id: inv._id,
    sellerId: inv.userId,
    invoiceNumber: inv.invoiceNumber,
    invoiceDate: inv.periodEnd,
    periodStart: inv.periodStart,
    periodEnd: inv.periodEnd,
    issuedAt: inv.createdAt,
    invoiceType: inv.type,
    sellerName: s.businessName || s.name || "—",
    merchantId: s.merchantId ?? "",
    sellerGstin: s.gstin ?? "",
    sellerPan: s.pan ?? "",
    sellerState: s.state ?? "",
    taxType: inv.igst > 0 ? "inter" : "intra",
    service: "Freight",
    shipmentCount: inv.orderCount,
    taxableValue: round2(inv.taxableValue),
    nilRated: nilRatedOf(inv),
    gstRate: inv.gstRate,
    cgst: round2(inv.cgst),
    sgst: round2(inv.sgst),
    igst: round2(inv.igst),
    gst,
    total: round2(inv.totalAmount),
    ...pay,
  };
}

export async function listSales(f: SalesFilters) {
  const page = f.page ?? 1;
  const limit = f.limit ?? 20;

  const [result] = await BillingInvoice.aggregate<{
    rows: SalesInvoiceDoc[];
    count: { n: number }[];
    sum: { taxable: number; gst: number; total: number; shipments: number }[];
  }>([
    { $match: salesBaseMatch(f) },
    ...RESOLVE_SELLER,
    { $match: salesSellerMatch(f) },
    {
      $facet: {
        rows: [{ $sort: { [SALES_DATE]: -1, createdAt: -1 } }, { $skip: (page - 1) * limit }, { $limit: limit }],
        count: [{ $count: "n" }],
        sum: [
          {
            $group: {
              _id: null,
              taxable: { $sum: "$taxableValue" },
              gst: { $sum: { $add: ["$cgst", "$sgst", "$igst"] } },
              total: { $sum: "$totalAmount" },
              shipments: { $sum: "$orderCount" },
            },
          },
        ],
      },
    },
  ]);

  const invoices = result.rows;
  const total = result.count[0]?.n ?? 0;
  const sum = result.sum[0];
  const pay = await salesPaymentStates(invoices);

  return {
    invoices: invoices.map((inv) => salesRow(inv, pay.get(inv._id.toString())!)),
    summary: {
      count: total,
      taxable: round2(sum?.taxable ?? 0),
      gst: round2(sum?.gst ?? 0),
      total: round2(sum?.total ?? 0),
      shipments: sum?.shipments ?? 0,
    },
    pagination: pageOf(page, limit, total),
  };
}

// ── Purchase register: courier bills ──

export type ReconciliationState = "pending" | "matched" | "disputed";

const RECONCILIATION: Record<CourierInvoiceStatus, ReconciliationState> = {
  uploaded: "pending",
  reconciled: "matched",
  approved: "matched",
  payment_scheduled: "matched",
  paid: "matched",
  disputed: "disputed",
};

const statusesFor = (r: ReconciliationState) =>
  (Object.keys(RECONCILIATION) as CourierInvoiceStatus[]).filter((s) => RECONCILIATION[s] === r);

/** Payable = billed − credit notes; compared with what has been paid. */
const courierPayable = { $subtract: ["$totalInvoiceAmount", { $sum: "$creditNotes.amount" }] };

const PAYMENT_EXPR: Record<PaymentState, unknown> = {
  paid: { $gte: ["$paidAmount", { $subtract: [courierPayable, 0.01] }] },
  partial: { $and: [{ $gt: ["$paidAmount", 0] }, { $lt: ["$paidAmount", { $subtract: [courierPayable, 0.01] }] }] },
  unpaid: { $lte: ["$paidAmount", 0] },
};

export interface CourierPurchaseFilters extends DateRange {
  search?: string;
  courierSlug?: string;
  reconciliation?: ReconciliationState;
  paymentStatus?: PaymentState;
  page?: number;
  limit?: number;
}

function courierFilter(f: CourierPurchaseFilters) {
  const filter: Record<string, unknown> = { ...rangeOn(COURIER_DATE, f) };
  if (f.courierSlug) filter.courierSlug = f.courierSlug.toLowerCase();
  if (f.reconciliation) filter.status = { $in: statusesFor(f.reconciliation) };
  if (f.paymentStatus) filter.$expr = PAYMENT_EXPR[f.paymentStatus];
  if (f.search) filter.invoiceNumber = new RegExp(escapeRegex(f.search.trim()), "i");
  return filter;
}

async function taxProfiles() {
  const profiles = await CourierTaxProfile.find().lean();
  return new Map(profiles.map((p) => [p.courierSlug, p]));
}

const titleCase = (slug: string) => slug.replace(/(^|[_-])(\w)/g, (_, sep, c) => `${sep ? " " : ""}${c.toUpperCase()}`);

export async function listCourierPurchases(f: CourierPurchaseFilters) {
  const page = f.page ?? 1;
  const limit = f.limit ?? 20;
  const filter = courierFilter(f);

  const [total, bills, [sum], profiles] = await Promise.all([
    CourierInvoice.countDocuments(filter),
    CourierInvoice.find(filter)
      .sort({ [COURIER_DATE]: -1, createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .select("-__v")
      .lean(),
    CourierInvoice.aggregate([
      { $match: filter },
      {
        $group: {
          _id: null,
          taxable: { $sum: { $subtract: ["$taxableAmount", "$discount"] } },
          gst: { $sum: "$gstAmount" },
          total: { $sum: "$totalInvoiceAmount" },
          paid: { $sum: "$paidAmount" },
          credits: { $sum: { $sum: "$creditNotes.amount" } },
        },
      },
    ]),
    taxProfiles(),
  ]);

  return {
    bills: bills.map((b) => {
      const credits = round2(b.creditNotes.reduce((s, c) => s + c.amount, 0));
      const payable = round2(b.totalInvoiceAmount - credits);
      const unpaid = round2(Math.max(payable - b.paidAmount, 0));
      const profile = profiles.get(b.courierSlug);
      return {
        _id: b._id,
        courierSlug: b.courierSlug,
        vendor: profile?.legalName || titleCase(b.courierSlug),
        vendorGstin: profile?.gstin ?? "",
        invoiceNumber: b.invoiceNumber,
        invoiceDate: b.periodTo,
        periodFrom: b.periodFrom,
        periodTo: b.periodTo,
        category: "Courier freight",
        shipments: b.shipmentsBilled,
        taxable: round2(b.taxableAmount - b.discount),
        taxType: b.taxType,
        cgst: round2(b.cgstAmount),
        sgst: round2(b.sgstAmount),
        igst: round2(b.igstAmount),
        gst: round2(b.gstAmount),
        total: round2(b.totalInvoiceAmount),
        creditNotes: credits,
        expectedAmount: round2(b.expectedAmount),
        difference: round2(b.difference),
        billStatus: b.status,
        reconciliation: RECONCILIATION[b.status],
        paid: round2(b.paidAmount),
        unpaid,
        paymentStatus: (b.paidAmount <= 0 ? "unpaid" : unpaid <= 0.01 ? "paid" : "partial") as PaymentState,
        hasBill: !!b.billAttachment,
      };
    }),
    summary: {
      count: total,
      taxable: round2(sum?.taxable ?? 0),
      gst: round2(sum?.gst ?? 0),
      total: round2(sum?.total ?? 0),
      unpaid: round2(Math.max((sum?.total ?? 0) - (sum?.credits ?? 0) - (sum?.paid ?? 0), 0)),
    },
    pagination: pageOf(page, limit, total),
  };
}

// ── Purchase register: other vendor bills (posted office expenses) ──

export interface VendorPurchaseFilters extends DateRange {
  search?: string;
  paymentStatus?: PaymentState;
  page?: number;
  limit?: number;
}

function vendorFilter(f: VendorPurchaseFilters) {
  const filter: Record<string, unknown> = { status: "posted", ...rangeOn("date", f) };
  if (f.paymentStatus) filter.paymentStatus = f.paymentStatus;
  if (f.search) {
    const rx = new RegExp(escapeRegex(f.search.trim()), "i");
    filter.$or = [{ vendor: rx }, { invoiceNumber: rx }, { vendorGstin: rx }, { expenseId: rx }];
  }
  return filter;
}

export async function listVendorPurchases(f: VendorPurchaseFilters) {
  const page = f.page ?? 1;
  const limit = f.limit ?? 20;
  const filter = vendorFilter(f);

  const [total, bills, [sum]] = await Promise.all([
    Expense.countDocuments(filter),
    Expense.find(filter)
      .sort({ date: -1, createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .populate("category", "name")
      .lean(),
    Expense.aggregate([
      { $match: filter },
      {
        $group: {
          _id: null,
          taxable: { $sum: "$amount" },
          gst: { $sum: "$gstAmount" },
          total: { $sum: "$totalAmount" },
          unpaid: { $sum: "$unpaidAmount" },
        },
      },
    ]),
  ]);

  return {
    bills: bills.map((e) => ({
      _id: e._id,
      expenseId: e.expenseId,
      vendor: e.vendor,
      vendorGstin: e.vendorGstin,
      invoiceNumber: e.invoiceNumber,
      invoiceDate: e.invoiceDate ?? e.date,
      category: (e.category as unknown as { name?: string } | null)?.name ?? "—",
      accountingType: e.accountingType,
      taxable: round2(e.amount),
      taxType: e.gstType,
      cgst: round2(e.cgst),
      sgst: round2(e.sgst),
      igst: round2(e.igst),
      gst: round2(e.gstAmount),
      total: round2(e.totalAmount),
      itcEligible: e.itcEligible,
      paid: round2(e.paidAmount),
      unpaid: round2(e.unpaidAmount),
      paymentStatus: e.paymentStatus as PaymentState,
      hasBill: !!e.attachment,
    })),
    summary: {
      count: total,
      taxable: round2(sum?.taxable ?? 0),
      gst: round2(sum?.gst ?? 0),
      total: round2(sum?.total ?? 0),
      unpaid: round2(sum?.unpaid ?? 0),
    },
    pagination: pageOf(page, limit, total),
  };
}

// ── GST: month-wise output vs input ──

interface MonthTax {
  taxable: number;
  cgst: number;
  sgst: number;
  igst: number;
  gst: number;
}

const zeroTax = (): MonthTax => ({ taxable: 0, cgst: 0, sgst: 0, igst: 0, gst: 0 });

async function salesByMonth(r: DateRange) {
  return BillingInvoice.aggregate<{
    _id: string;
    taxable: number;
    cgst: number;
    sgst: number;
    igst: number;
    nilRated: number;
    b2bTaxable: number;
    b2cTaxable: number;
    count: number;
  }>([
    { $match: salesBaseMatch(r) },
    ...RESOLVE_SELLER,
    {
      $addFields: {
        _gst: { $add: ["$cgst", "$sgst", "$igst"] },
        _b2b: { $gt: [{ $strLenCP: { $ifNull: ["$_seller.gstin", ""] } }, 0] },
      },
    },
    {
      $group: {
        _id: { $dateToString: { format: "%Y-%m", date: `$${SALES_DATE}`, timezone: TZ } },
        taxable: { $sum: "$taxableValue" },
        cgst: { $sum: "$cgst" },
        sgst: { $sum: "$sgst" },
        igst: { $sum: "$igst" },
        nilRated: {
          $sum: {
            $max: [
              0,
              {
                $subtract: [
                  "$taxableValue",
                  { $cond: [{ $gt: ["$gstRate", 0] }, { $divide: [{ $multiply: ["$_gst", 100] }, "$gstRate"] }, 0] },
                ],
              },
            ],
          },
        },
        b2bTaxable: { $sum: { $cond: ["$_b2b", "$taxableValue", 0] } },
        b2cTaxable: { $sum: { $cond: ["$_b2b", 0, "$taxableValue"] } },
        count: { $sum: 1 },
      },
    },
  ]);
}

async function courierByMonth(r: DateRange) {
  return CourierInvoice.aggregate<MonthTax & { _id: string; count: number }>([
    { $match: rangeOn(COURIER_DATE, r) },
    {
      $group: {
        _id: { $dateToString: { format: "%Y-%m", date: `$${COURIER_DATE}`, timezone: TZ } },
        taxable: { $sum: { $subtract: ["$taxableAmount", "$discount"] } },
        cgst: { $sum: "$cgstAmount" },
        sgst: { $sum: "$sgstAmount" },
        igst: { $sum: "$igstAmount" },
        gst: { $sum: "$gstAmount" },
        count: { $sum: 1 },
      },
    },
  ]);
}

async function vendorByMonth(r: DateRange) {
  return Expense.aggregate<MonthTax & { _id: string; eligible: number; count: number }>([
    { $match: { status: "posted", ...rangeOn("date", r) } },
    {
      $group: {
        _id: { $dateToString: { format: "%Y-%m", date: "$date", timezone: "UTC" } },
        taxable: { $sum: "$amount" },
        cgst: { $sum: "$cgst" },
        sgst: { $sum: "$sgst" },
        igst: { $sum: "$igst" },
        gst: { $sum: "$gstAmount" },
        eligible: { $sum: { $cond: ["$itcEligible", "$gstAmount", 0] } },
        count: { $sum: 1 },
      },
    },
  ]);
}

/**
 * Courier GST is treated as eligible ITC (freight services from registered
 * couriers); office-expense GST only when the bill is marked ITC-eligible.
 * The net figure is indicative — before ITC checks, reversals and other
 * liabilities the CA applies when filing.
 */
export async function getGstSummary(r: DateRange) {
  const [sales, couriers, vendors] = await Promise.all([salesByMonth(r), courierByMonth(r), vendorByMonth(r)]);
  const periods = [...new Set([...sales, ...couriers, ...vendors].map((x) => x._id))].sort();

  const months = periods.map((period) => {
    const s = sales.find((x) => x._id === period);
    const c = couriers.find((x) => x._id === period);
    const v = vendors.find((x) => x._id === period);
    const output = s ? { taxable: s.taxable, cgst: s.cgst, sgst: s.sgst, igst: s.igst, gst: s.cgst + s.sgst + s.igst } : zeroTax();
    const input = zeroTax();
    for (const p of [c, v]) {
      if (!p) continue;
      input.taxable += p.taxable;
      input.cgst += p.cgst;
      input.sgst += p.sgst;
      input.igst += p.igst;
      input.gst += p.gst;
    }
    const eligibleItc = (c?.gst ?? 0) + (v?.eligible ?? 0);
    const r2 = (t: MonthTax) => ({ taxable: round2(t.taxable), cgst: round2(t.cgst), sgst: round2(t.sgst), igst: round2(t.igst), gst: round2(t.gst) });
    return {
      period,
      output: r2(output),
      input: r2(input),
      courierInput: round2(c?.gst ?? 0),
      vendorInput: round2(v?.gst ?? 0),
      eligibleItc: round2(eligibleItc),
      netGst: round2(output.gst - eligibleItc),
      nilRated: round2(s?.nilRated ?? 0),
      b2bTaxable: round2(s?.b2bTaxable ?? 0),
      b2cTaxable: round2(s?.b2cTaxable ?? 0),
      salesInvoices: s?.count ?? 0,
      purchaseBills: (c?.count ?? 0) + (v?.count ?? 0),
    };
  });

  const totals = months.reduce(
    (t, m) => {
      for (const side of ["output", "input"] as const) {
        for (const k of ["taxable", "cgst", "sgst", "igst", "gst"] as const) t[side][k] = round2(t[side][k] + m[side][k]);
      }
      for (const k of ["courierInput", "vendorInput", "eligibleItc", "netGst", "nilRated", "b2bTaxable", "b2cTaxable"] as const) {
        t[k] = round2(t[k] + m[k]);
      }
      t.salesInvoices += m.salesInvoices;
      t.purchaseBills += m.purchaseBills;
      return t;
    },
    {
      output: zeroTax(),
      input: zeroTax(),
      courierInput: 0,
      vendorInput: 0,
      eligibleItc: 0,
      netGst: 0,
      nilRated: 0,
      b2bTaxable: 0,
      b2cTaxable: 0,
      salesInvoices: 0,
      purchaseBills: 0,
    },
  );

  return { range: { dateFrom: r.dateFrom ?? null, dateTo: r.dateTo ?? null }, months, totals };
}

// ── Dashboard ──

export async function getSalesPurchaseOverview(r: DateRange) {
  const [gst, unpaidCourier, unpaidVendor, missingGstin, notes] = await Promise.all([
    getGstSummary(r),
    CourierInvoice.aggregate<{ total: number; count: number }>([
      { $match: { ...rangeOn(COURIER_DATE, r), $expr: { $not: [PAYMENT_EXPR.paid] } } },
      {
        $group: {
          _id: null,
          total: { $sum: { $subtract: [courierPayable, "$paidAmount"] } },
          count: { $sum: 1 },
        },
      },
    ]),
    Expense.aggregate<{ total: number; count: number }>([
      { $match: { status: "posted", unpaidAmount: { $gt: 0 }, ...rangeOn("date", r) } },
      { $group: { _id: null, total: { $sum: "$unpaidAmount" }, count: { $sum: 1 } } },
    ]),
    missingCourierGstins(),
    courierNoteTotals(r),
  ]);
  const t = gst.totals;

  return {
    range: gst.range,
    stats: {
      taxableSales: t.output.taxable,
      salesInvoices: t.salesInvoices,
      outputGst: t.output.gst,
      nilRatedSales: t.nilRated,
      taxablePurchases: t.input.taxable,
      purchaseBills: t.purchaseBills,
      inputGst: t.input.gst,
      eligibleItc: t.eligibleItc,
      netGst: t.netGst,
      unpaidPurchases: round2((unpaidCourier[0]?.total ?? 0) + (unpaidVendor[0]?.total ?? 0)),
      unpaidPurchaseBills: (unpaidCourier[0]?.count ?? 0) + (unpaidVendor[0]?.count ?? 0),
      ...notes,
    },
    trend: gst.months.map((m) => ({
      period: m.period,
      sales: m.output.taxable,
      purchases: m.input.taxable,
      outputGst: m.output.gst,
      inputGst: m.input.gst,
    })),
    alerts: { couriersWithoutGstin: missingGstin },
  };
}

// ── CA export (styled Excel) ──

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

/** Calendar day in India as a UTC-midnight Date, so Excel shows the same date the app does. */
const excelDay = (d: Date | null | undefined) => {
  if (!d) return null;
  const ist = new Date(new Date(d).getTime() + IST_OFFSET_MS);
  return new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()));
};

const fmtDay = (ymd: string) =>
  new Date(`${ymd}T00:00:00Z`).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });

function rangeLabel(r: DateRange) {
  const span = r.dateFrom || r.dateTo ? `${r.dateFrom ? fmtDay(r.dateFrom) : "Start"} – ${r.dateTo ? fmtDay(r.dateTo) : "Today"}` : "All time";
  const generated = new Date().toLocaleString("en-IN", { timeZone: TZ, dateStyle: "medium", timeStyle: "short" });
  return `${span}  ·  Generated ${generated}`;
}

async function allPages<T>(fetch: (page: number) => Promise<{ pagination: Pagination } & Record<string, unknown>>, key: string) {
  const rows: T[] = [];
  for (let page = 1; ; page++) {
    const res = await fetch(page);
    rows.push(...(res[key] as T[]));
    if (page >= res.pagination.totalPages) break;
  }
  return rows;
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const taxLabel = (t: string) => (t === "inter" ? "IGST" : "CGST + SGST");
const sumOf = <T>(rows: T[], f: (r: T) => number) => round2(rows.reduce((s, r) => s + f(r), 0));

type SalesRow = ReturnType<typeof salesRow>;

export async function exportSalesXlsx(f: SalesFilters) {
  const rows = await allPages<SalesRow>((page) => listSales({ ...f, page, limit: 500 }), "invoices");
  const subtitle = rangeLabel(f);

  const columns: SheetColumn<SalesRow>[] = [
    { header: "Invoice no.", width: 24, value: (r) => r.invoiceNumber },
    { header: "Invoice date", width: 14, type: "date", value: (r) => excelDay(r.invoiceDate) },
    { header: "Period from", width: 14, type: "date", value: (r) => excelDay(r.periodStart) },
    { header: "Period to", width: 14, type: "date", value: (r) => excelDay(r.periodEnd) },
    { header: "Seller", width: 28, value: (r) => r.sellerName },
    { header: "Merchant ID", width: 16, value: (r) => r.merchantId },
    { header: "Seller GSTIN", width: 19, value: (r) => r.sellerGstin || "—" },
    { header: "Seller PAN", width: 13, value: (r) => r.sellerPan || "—" },
    { header: "Seller state", width: 14, value: (r) => r.sellerState || "—" },
    { header: "Tax type", width: 13, value: (r) => taxLabel(r.taxType) },
    { header: "Shipments", width: 11, type: "number", total: true, value: (r) => r.shipmentCount },
    { header: "Taxable value", width: 16, type: "money", total: true, value: (r) => r.taxableValue },
    { header: "Nil-rated value", width: 16, type: "money", total: true, value: (r) => r.nilRated },
    { header: "GST %", width: 8, type: "percent", value: (r) => r.gstRate },
    { header: "CGST", width: 13, type: "money", total: true, value: (r) => r.cgst },
    { header: "SGST", width: 13, type: "money", total: true, value: (r) => r.sgst },
    { header: "IGST", width: 13, type: "money", total: true, value: (r) => r.igst },
    { header: "Total GST", width: 14, type: "money", total: true, value: (r) => r.gst },
    { header: "Invoice total", width: 16, type: "money", total: true, value: (r) => r.total },
    { header: "Paid via", width: 11, value: (r) => cap(r.paymentSource) },
    { header: "Payment", width: 11, type: "status", value: (r) => cap(r.paymentStatus) },
    { header: "Credit statement", width: 30, value: (r) => r.statementNumber ?? "" },
  ];

  return buildFinanceWorkbook({
    title: "DEMO_PANEL — Sales Register",
    subtitle,
    summary: [
      { label: "Seller invoices", value: rows.length, type: "number" },
      { label: "Shipments billed", value: rows.reduce((s, r) => s + r.shipmentCount, 0), type: "number" },
      { label: "Taxable value", value: sumOf(rows, (r) => r.taxableValue), type: "money" },
      { label: "  of which nil-rated (no GST charged)", value: sumOf(rows, (r) => r.nilRated), type: "money" },
      { label: "CGST", value: sumOf(rows, (r) => r.cgst), type: "money" },
      { label: "SGST", value: sumOf(rows, (r) => r.sgst), type: "money" },
      { label: "IGST", value: sumOf(rows, (r) => r.igst), type: "money" },
      { label: "Output GST", value: sumOf(rows, (r) => r.gst), type: "money", highlight: true },
      { label: "Invoice total", value: sumOf(rows, (r) => r.total), type: "money", highlight: true },
      { label: "Unpaid / partly paid invoices", value: rows.filter((r) => r.paymentStatus !== "paid").length, type: "number" },
    ],
    sheets: [{ name: "Sales Register", title: "DEMO_PANEL — Sales Register", subtitle, columns, rows, emptyText: "No seller invoices in this period" }],
  });
}

type CourierRow = Awaited<ReturnType<typeof listCourierPurchases>>["bills"][number];
type VendorRow = Awaited<ReturnType<typeof listVendorPurchases>>["bills"][number];

export async function exportPurchasesXlsx(r: DateRange) {
  const [couriers, vendors] = await Promise.all([
    allPages<CourierRow>((page) => listCourierPurchases({ ...r, page, limit: 500 }), "bills"),
    allPages<VendorRow>((page) => listVendorPurchases({ ...r, page, limit: 500 }), "bills"),
  ]);
  const subtitle = rangeLabel(r);

  const courierColumns: SheetColumn<CourierRow>[] = [
    { header: "Courier", width: 26, value: (c) => c.vendor },
    { header: "Courier GSTIN", width: 19, value: (c) => c.vendorGstin || "Not saved" },
    { header: "Invoice no.", width: 22, value: (c) => c.invoiceNumber },
    { header: "Period from", width: 14, type: "date", value: (c) => excelDay(c.periodFrom) },
    { header: "Period to", width: 14, type: "date", value: (c) => excelDay(c.periodTo) },
    { header: "Shipments", width: 11, type: "number", total: true, value: (c) => c.shipments },
    { header: "Taxable", width: 15, type: "money", total: true, value: (c) => c.taxable },
    { header: "Tax type", width: 13, value: (c) => taxLabel(c.taxType) },
    { header: "CGST", width: 13, type: "money", total: true, value: (c) => c.cgst },
    { header: "SGST", width: 13, type: "money", total: true, value: (c) => c.sgst },
    { header: "IGST", width: 13, type: "money", total: true, value: (c) => c.igst },
    { header: "Total GST", width: 14, type: "money", total: true, value: (c) => c.gst },
    { header: "Invoice total", width: 16, type: "money", total: true, value: (c) => c.total },
    { header: "Credit notes", width: 14, type: "money", total: true, value: (c) => c.creditNotes },
    { header: "Expected (rate card)", width: 18, type: "money", total: true, value: (c) => c.expectedAmount },
    { header: "Difference", width: 14, type: "money", total: true, value: (c) => c.difference },
    { header: "Reconciliation", width: 14, type: "status", value: (c) => cap(c.reconciliation) },
    { header: "Paid", width: 14, type: "money", total: true, value: (c) => c.paid },
    { header: "Unpaid", width: 14, type: "money", total: true, value: (c) => c.unpaid },
    { header: "Payment", width: 11, type: "status", value: (c) => cap(c.paymentStatus) },
  ];

  const vendorColumns: SheetColumn<VendorRow>[] = [
    { header: "Vendor", width: 26, value: (v) => v.vendor },
    { header: "Vendor GSTIN", width: 19, value: (v) => v.vendorGstin || "—" },
    { header: "Invoice no.", width: 20, value: (v) => v.invoiceNumber || "—" },
    { header: "Invoice date", width: 14, type: "date", value: (v) => excelDay(v.invoiceDate) },
    { header: "Expense ID", width: 22, value: (v) => v.expenseId },
    { header: "Category", width: 20, value: (v) => v.category },
    { header: "Taxable", width: 15, type: "money", total: true, value: (v) => v.taxable },
    { header: "Tax type", width: 13, value: (v) => taxLabel(v.taxType) },
    { header: "CGST", width: 13, type: "money", total: true, value: (v) => v.cgst },
    { header: "SGST", width: 13, type: "money", total: true, value: (v) => v.sgst },
    { header: "IGST", width: 13, type: "money", total: true, value: (v) => v.igst },
    { header: "Total GST", width: 14, type: "money", total: true, value: (v) => v.gst },
    { header: "Invoice total", width: 16, type: "money", total: true, value: (v) => v.total },
    { header: "ITC eligible", width: 12, type: "status", value: (v) => (v.gst > 0 ? (v.itcEligible ? "Yes" : "No") : "—") },
    { header: "Paid", width: 14, type: "money", total: true, value: (v) => v.paid },
    { header: "Unpaid", width: 14, type: "money", total: true, value: (v) => v.unpaid },
    { header: "Payment", width: 11, type: "status", value: (v) => cap(v.paymentStatus) },
  ];

  const courierGst = sumOf(couriers, (c) => c.gst);
  const vendorGst = sumOf(vendors, (v) => v.gst);
  const vendorItc = sumOf(vendors, (v) => (v.itcEligible ? v.gst : 0));

  return buildFinanceWorkbook({
    title: "DEMO_PANEL — Purchase Register",
    subtitle,
    summary: [
      { label: "Courier bills", value: couriers.length, type: "number" },
      { label: "Other vendor bills", value: vendors.length, type: "number" },
      { label: "Taxable purchases", value: round2(sumOf(couriers, (c) => c.taxable) + sumOf(vendors, (v) => v.taxable)), type: "money" },
      { label: "  Courier freight", value: sumOf(couriers, (c) => c.taxable), type: "money" },
      { label: "  Other vendors", value: sumOf(vendors, (v) => v.taxable), type: "money" },
      { label: "Input GST", value: round2(courierGst + vendorGst), type: "money", highlight: true },
      { label: "Eligible ITC", value: round2(courierGst + vendorItc), type: "money", highlight: true },
      { label: "Invoice total", value: round2(sumOf(couriers, (c) => c.total) + sumOf(vendors, (v) => v.total)), type: "money" },
      { label: "Still unpaid", value: round2(sumOf(couriers, (c) => c.unpaid) + sumOf(vendors, (v) => v.unpaid)), type: "money", highlight: true },
      { label: "Courier bills without a saved GSTIN", value: couriers.filter((c) => !c.vendorGstin).length, type: "number" },
    ],
    sheets: [
      { name: "Courier bills", title: "DEMO_PANEL — Purchase Register · Courier bills", subtitle, columns: courierColumns, rows: couriers, emptyText: "No courier bills in this period" },
      { name: "Other vendor bills", title: "DEMO_PANEL — Purchase Register · Other vendor bills", subtitle, columns: vendorColumns, rows: vendors, emptyText: "No posted vendor bills in this period" },
    ],
  });
}

export async function exportGstSummaryXlsx(r: DateRange) {
  const { months, totals } = await getGstSummary(r);
  const subtitle = rangeLabel(r);
  type M = (typeof months)[number];

  const columns: SheetColumn<M>[] = [
    { header: "Month", width: 12, value: (m) => m.period },
    { header: "Sales invoices", width: 10, type: "number", total: true, value: (m) => m.salesInvoices },
    { header: "Taxable sales", width: 16, type: "money", total: true, value: (m) => m.output.taxable },
    { header: "Sales to GST-registered sellers", width: 18, type: "money", total: true, value: (m) => m.b2bTaxable },
    { header: "Sales to unregistered sellers", width: 18, type: "money", total: true, value: (m) => m.b2cTaxable },
    { header: "Nil-rated", width: 15, type: "money", total: true, value: (m) => m.nilRated },
    { header: "Output CGST", width: 14, type: "money", total: true, value: (m) => m.output.cgst },
    { header: "Output SGST", width: 14, type: "money", total: true, value: (m) => m.output.sgst },
    { header: "Output IGST", width: 14, type: "money", total: true, value: (m) => m.output.igst },
    { header: "Output GST", width: 15, type: "money", total: true, value: (m) => m.output.gst },
    { header: "Purchase bills", width: 10, type: "number", total: true, value: (m) => m.purchaseBills },
    { header: "Taxable purchases", width: 16, type: "money", total: true, value: (m) => m.input.taxable },
    { header: "Input GST", width: 15, type: "money", total: true, value: (m) => m.input.gst },
    { header: "Eligible ITC", width: 15, type: "money", total: true, value: (m) => m.eligibleItc },
    { header: "Net GST (output − eligible ITC)", width: 18, type: "money", total: true, value: (m) => m.netGst },
  ];

  return buildFinanceWorkbook({
    title: "DEMO_PANEL — GST Summary",
    subtitle,
    summary: [
      { label: "Taxable sales", value: totals.output.taxable, type: "money" },
      { label: "Output GST", value: totals.output.gst, type: "money", highlight: true },
      { label: "Taxable purchases", value: totals.input.taxable, type: "money" },
      { label: "Input GST", value: totals.input.gst, type: "money" },
      { label: "Eligible ITC", value: totals.eligibleItc, type: "money", highlight: true },
      { label: "Net GST (indicative)", value: totals.netGst, type: "money", highlight: true },
      { label: "Nil-rated sales (no GST charged)", value: totals.nilRated, type: "money" },
      { label: "Note", value: "Before ITC checks, reversals and other liabilities" },
    ],
    sheets: [{ name: "Month-wise", title: "DEMO_PANEL — GST Summary · Month-wise", subtitle, columns, rows: months }],
  });
}

// ── Courier GST profiles ──

/** Every courier family seen in couriers or courier bills, with its saved GST details. */
export async function listCourierTaxProfiles() {
  const [providers, billed, profiles] = await Promise.all([
    Courier.distinct("serviceProvider"),
    CourierInvoice.distinct("courierSlug"),
    CourierTaxProfile.find().lean(),
  ]);
  const slugs = new Set<string>([
    ...(providers as string[]).map((p) => courierFamily(p)),
    ...(billed as string[]),
    ...profiles.map((p) => p.courierSlug),
  ]);
  const bySlug = new Map(profiles.map((p) => [p.courierSlug, p]));

  return {
    profiles: [...slugs].sort().map((slug) => {
      const p = bySlug.get(slug);
      return {
        courierSlug: slug,
        displayName: titleCase(slug),
        legalName: p?.legalName ?? "",
        gstin: p?.gstin ?? "",
        state: p?.state ?? "",
        updatedAt: p?.updatedAt ?? null,
      };
    }),
  };
}

async function missingCourierGstins() {
  const { profiles } = await listCourierTaxProfiles();
  return profiles.filter((p) => !p.gstin).length;
}

export async function upsertCourierTaxProfile(
  slug: string,
  data: { legalName?: string; gstin?: string; state?: string },
  adminId: string,
) {
  const courierSlug = courierFamily(slug.trim().toLowerCase());
  if (!courierSlug) throw new AppError(400, "Courier is required");
  return CourierTaxProfile.findOneAndUpdate(
    { courierSlug },
    {
      $set: {
        legalName: data.legalName ?? "",
        gstin: (data.gstin ?? "").toUpperCase(),
        state: data.state ?? "",
        updatedBy: new mongoose.Types.ObjectId(adminId),
      },
    },
    { upsert: true, new: true },
  ).lean();
}
