import mongoose from "mongoose";
import {
  BillingInvoice,
  InvoiceStatus,
  InvoiceType,
  type IBillingInvoice,
  type IInvoiceSeller,
} from "../models/BillingInvoice.js";
import { BillingPreference, BillingFrequency } from "../models/BillingPreference.js";
import { KycDocument } from "../models/KycDocument.js";
import { Order, type IOrder } from "../models/Order.js";
import { User, type IUser } from "../models/User.js";
import { generateBillingInvoicePdf, type InvoiceChargeGroup } from "./documents/billingInvoiceGenerator.js";
import { uploadDocument, downloadDocument } from "./storage.js";
import { isStorageConfigured } from "../config/storage.js";
import type { Pagination } from "../types/index.js";
import { AppError } from "../utils/AppError.js";
import logger from "../config/logger.js";
import { notifyAsync } from "./notificationService.js";
import { generateInvoiceId } from "./idGenerator.js";
import { GST_PERCENT } from "../config/constants.js";

const TAG = "[BillingInvoice]";

// ── Billable statuses — only orders past pickup_initiated are invoiced ──

const BILLABLE_STATUSES = [
  "pickup_initiated",
  "shipped",
  "in_transit",
  "out_for_delivery",
  "delivered",
  "ndr",
  "rto_initiated",
  "rto_in_transit",
  "rto_delivered",
] as const;

// ── List invoices (seller) ──

export interface ListInvoicesResult {
  invoices: IBillingInvoice[];
  pagination: Pagination;
}

export async function listInvoices(opts: {
  userId?: string;
  page?: number;
  limit?: number;
  sort?: Record<string, 1 | -1>;
}): Promise<ListInvoicesResult> {
  const page = opts.page ?? 1;
  const limit = opts.limit ?? 20;
  const skip = (page - 1) * limit;

  const filter: Record<string, unknown> = {};
  if (opts.userId) filter.userId = new mongoose.Types.ObjectId(opts.userId);

  const [total, invoices] = await Promise.all([
    BillingInvoice.countDocuments(filter),
    BillingInvoice.find(filter).sort(opts.sort ?? { createdAt: -1 }).skip(skip).limit(limit).lean(),
  ]);

  return {
    invoices: invoices as IBillingInvoice[],
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  };
}

// ── Admin list with user info ──

export async function listInvoicesWithUsers(opts: {
  search?: string;
  page?: number;
  limit?: number;
  sort?: Record<string, 1 | -1>;
  scopeSellerIds?: mongoose.Types.ObjectId[] | string[];
}) {
  const page = opts.page ?? 1;
  const limit = opts.limit ?? 20;
  const skip = (page - 1) * limit;

  const pipeline: mongoose.PipelineStage[] = [
    ...(opts.scopeSellerIds
      ? [{ $match: { userId: { $in: opts.scopeSellerIds } } } as mongoose.PipelineStage]
      : []),
    {
      $lookup: {
        from: "demo_panel_users",
        localField: "userId",
        foreignField: "_id",
        as: "user",
      },
    },
    { $unwind: "$user" },
  ];

  if (opts.search) {
    const regex = { $regex: opts.search, $options: "i" };
    pipeline.push({
      $match: {
        $or: [
          { invoiceNumber: regex },
          { "user.email": regex },
          { "user.name": regex },
          { "user.businessName": regex },
          { "user.merchantId": regex },
        ],
      },
    });
  }

  pipeline.push(
    { $sort: opts.sort ?? { createdAt: -1 as const } },
    {
      $facet: {
        data: [
          { $skip: skip },
          { $limit: limit },
          {
            $project: {
              _id: 1,
              userId: 1,
              invoiceNumber: 1,
              periodStart: 1,
              periodEnd: 1,
              status: 1,
              type: 1,
              taxableValue: 1,
              cgst: 1,
              sgst: 1,
              igst: 1,
              gstRate: 1,
              totalAmount: 1,
              orderCount: 1,
              orderNumbers: 1,
              pdfUrl: 1,
              csvUrl: 1,
              createdAt: 1,
              "user.email": 1,
              "user.name": 1,
              "user.businessName": 1,
              "user.merchantId": 1,
            },
          },
        ],
        total: [{ $count: "count" }],
      },
    },
  );

  const [result] = await BillingInvoice.aggregate(pipeline);
  const total = result.total[0]?.count ?? 0;

  return {
    invoices: result.data ?? [],
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  };
}

// ── Get invoice with its orders ──

export async function getInvoiceOrders(invoiceId: string) {
  const invoice = await BillingInvoice.findById(invoiceId).lean();
  if (!invoice) throw new AppError(404, "Invoice not found");

  let orders: IOrder[];

  if (invoice.orderNumbers && invoice.orderNumbers.length > 0) {
    orders = (await Order.find({
      userId: invoice.userId,
      orderId: { $in: invoice.orderNumbers },
    })
      .sort({ createdAt: -1 })
      .lean()) as IOrder[];
  } else {
    orders = (await Order.find({
      userId: invoice.userId,
      status: { $in: BILLABLE_STATUSES },
      createdAt: { $gte: invoice.periodStart, $lte: invoice.periodEnd },
    })
      .sort({ createdAt: -1 })
      .lean()) as IOrder[];
  }

  return { invoice, orders };
}

// ── Billing periods ──
// Periods are whole days in IST, the timezone the crons and sellers run on.

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

export interface InvoiceMonth {
  year: number;
  /** 1–12 */
  month: number;
}

/** The monthly invoice is generated at this hour (IST) on the 1st, for the month that just ended. */
export const MONTHLY_INVOICE_HOUR = 11;

/**
 * A month's invoice covers the full calendar month: 00:00 on the 1st to 23:59:59 on the last day.
 * Orders placed on the 1st of the next month — even before the 11:00 run — belong to that next month.
 */
export function getMonthPeriod({ year, month }: InvoiceMonth): { startDate: Date; endDate: Date } {
  return {
    startDate: new Date(Date.UTC(year, month - 1, 1) - IST_OFFSET_MS),
    endDate: new Date(Date.UTC(year, month, 1) - IST_OFFSET_MS - 1),
  };
}

/** Widen a picked date range to whole IST days: 00:00:00 of the first to 23:59:59 of the last. */
export function getDayRangePeriod(from: Date, to: Date): { startDate: Date; endDate: Date } {
  const istDayStart = (d: Date) => {
    const ist = new Date(d.getTime() + IST_OFFSET_MS);
    return Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()) - IST_OFFSET_MS;
  };
  return {
    startDate: new Date(istDayStart(from)),
    endDate: new Date(istDayStart(to) + 24 * 60 * 60 * 1000 - 1),
  };
}

/** The month that most recently ended (in IST) — the one the monthly run invoices. */
export function getLatestInvoiceMonth(now = new Date()): InvoiceMonth {
  const ist = new Date(now.getTime() + IST_OFFSET_MS);
  const previous = new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth() - 1, 1));
  return { year: previous.getUTCFullYear(), month: previous.getUTCMonth() + 1 };
}

function formatPeriodLabel(startDate: Date, endDate: Date): string {
  const fmt = (d: Date) =>
    d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
  return `${fmt(startDate)} – ${fmt(endDate)}`;
}

// ── Tax ──

// Env is read at call time: .env is loaded after this module is imported.

/** IGST applies when the seller is registered outside the platform's state. */
function isInterStateSupply(seller: IInvoiceSeller): boolean {
  const platformState = process.env.INVOICE_PLATFORM_STATE || "Gujarat";
  const platformStateCode =
    process.env.INVOICE_PLATFORM_STATE_CODE || (process.env.INVOICE_PLATFORM_GSTIN || "").slice(0, 2);
  const sellerStateCode = seller.gstin?.slice(0, 2);
  if (sellerStateCode && platformStateCode) return sellerStateCode !== platformStateCode;
  if (seller.state) return seller.state.trim().toLowerCase() !== platformState.trim().toLowerCase();
  return false;
}

// ── Seller details printed on the invoice (profile + KYC) ──

async function buildSellerSnapshot(user: IUser): Promise<IInvoiceSeller> {
  const sellerKyc = await KycDocument.findOne({ userId: user._id })
    .select("gstin cin panNumber gstVerificationStatus")
    .lean();
  const gstin = sellerKyc?.gstin && sellerKyc.gstVerificationStatus !== "failed" ? sellerKyc.gstin : undefined;
  return {
    name: user.name,
    businessName: user.businessName,
    merchantId: user.merchantId,
    email: user.email,
    phone: user.contactNumber || user.phone,
    address: user.address,
    city: user.city,
    state: user.state,
    pincode: user.pincode,
    gstin,
    // Characters 3–12 of a GSTIN are the holder's PAN
    pan: sellerKyc?.panNumber || (gstin ? gstin.slice(2, 12) : undefined),
    cin: sellerKyc?.cin,
  };
}

/**
 * Split orders by whether tax was added to them at booking (`rate.taxCharges > 0`).
 * Orders booked before tax was added to rates have no tax charges.
 */
function groupCharges(orders: IOrder[]): { taxed: InvoiceChargeGroup; untaxed: InvoiceChargeGroup } {
  const empty = (): InvoiceChargeGroup => ({ freight: 0, cod: 0, other: 0, orderCount: 0, codOrderCount: 0 });
  const groups = { taxed: empty(), untaxed: empty() };
  for (const order of orders) {
    const group = (order.rate.taxCharges ?? 0) > 0 ? groups.taxed : groups.untaxed;
    group.freight += order.rate.freightCharge;
    group.cod += order.rate.codCharges;
    group.other += order.rate.otherCharges || 0;
    group.orderCount += 1;
    if (order.rate.codCharges > 0) group.codOrderCount += 1;
  }
  return groups;
}

const groupTotal = (group: InvoiceChargeGroup) => group.freight + group.cod + group.other;

/**
 * Split charges into taxable value + GST, the same way for every seller.
 *
 * Taxable value is freight + COD + other charges (before tax). 18% GST applies only to
 * orders that were charged tax at booking, so the invoice total equals what was paid.
 */
function calculateTax(charges: { taxed: InvoiceChargeGroup; untaxed: InvoiceChargeGroup }, seller: IInvoiceSeller) {
  const rate = GST_PERCENT;
  const taxableValue = +(groupTotal(charges.taxed) + groupTotal(charges.untaxed)).toFixed(2);
  const totalGst = +(groupTotal(charges.taxed) * (rate / 100)).toFixed(2);

  const isInterState = isInterStateSupply(seller);
  const igst = isInterState ? totalGst : 0;
  const cgst = isInterState ? 0 : +(totalGst / 2).toFixed(2);
  const sgst = isInterState ? 0 : +(totalGst - cgst).toFixed(2);
  return {
    rate,
    taxableValue,
    cgst,
    sgst,
    igst,
    totalAmount: +(taxableValue + cgst + sgst + igst).toFixed(2),
  };
}

// ── Generate an invoice for a seller (receipt of charges already paid via wallet) ──
// The single path behind the monthly cron and the seller/admin "Generate" buttons, so
// every invoice is built the same way whoever asks for it.

export async function generateInvoiceForUser(
  userId: string,
  opts: {
    startDate: Date;
    endDate: Date;
    type?: InvoiceType;
  },
): Promise<IBillingInvoice> {
  const { startDate, endDate } = opts;
  if (startDate > endDate) {
    throw new AppError(400, "Period start must be on or before period end");
  }
  const periodLabel = formatPeriodLabel(startDate, endDate);

  const userObjectId = new mongoose.Types.ObjectId(userId);
  const user = await User.findById(userId).lean();
  if (!user) throw new AppError(404, "User not found");

  const alreadyInvoiced = await BillingInvoice.exists({
    userId: userObjectId,
    periodStart: startDate,
    periodEnd: endDate,
    status: InvoiceStatus.GENERATED,
  });
  if (alreadyInvoiced) {
    throw new AppError(409, `An invoice for ${periodLabel} already exists for this seller`);
  }

  // Fetch billable orders in the period
  const orders = (await Order.find({
    userId: userObjectId,
    status: { $in: BILLABLE_STATUSES },
    createdAt: { $gte: startDate, $lte: endDate },
  })
    .sort({ createdAt: 1 })
    .lean()) as IOrder[];

  if (orders.length === 0) {
    throw new AppError(400, `No billable orders found in ${periodLabel}`);
  }

  // Seller details are frozen onto the invoice so the seller and admin always see the same document
  const seller = await buildSellerSnapshot(user);

  // Calculate totals from order rate snapshots
  const orderNumbers = orders.map((order) => order.orderId);
  const charges = groupCharges(orders);

  // Tax calculation
  const { rate: taxRate, taxableValue, cgst, sgst, igst, totalAmount } = calculateTax(charges, seller);

  // Generate unique invoice number
  let invoiceNumber = await generateInvoiceId(endDate);
  while (await BillingInvoice.exists({ invoiceNumber })) {
    invoiceNumber = await generateInvoiceId(endDate);
  }

  // Generate CSV
  const csvBuffer = generateInvoiceCsv(orders);

  // Generate PDF
  const pdfBuffer = await generateBillingInvoicePdf({
    invoiceNumber,
    periodStart: startDate,
    periodEnd: endDate,
    seller,
    orders,
    taxableValue,
    cgst,
    sgst,
    igst,
    gstRate: taxRate,
    netPayable: totalAmount,
    charges,
  });

  // Upload to S3
  let pdfUrl: string | undefined;
  let csvUrl: string | undefined;

  if (isStorageConfigured()) {
    const pdfKey = `invoices/${invoiceNumber}.pdf`;
    const csvKey = `invoices/${invoiceNumber}.csv`;

    await Promise.all([
      uploadDocument(pdfKey, pdfBuffer, "application/pdf"),
      uploadDocument(csvKey, csvBuffer, "text/csv"),
    ]);

    pdfUrl = pdfKey;
    csvUrl = csvKey;
  }

  // Create invoice (this is a receipt — charges already deducted from wallet)
  const invoice = await BillingInvoice.create({
    userId: userObjectId,
    invoiceNumber,
    periodStart: startDate,
    periodEnd: endDate,
    status: InvoiceStatus.GENERATED,
    type: opts.type ?? InvoiceType.MANUAL,
    seller,
    taxableValue,
    cgst,
    sgst,
    igst,
    gstRate: taxRate,
    totalAmount,
    orderCount: orders.length,
    orderNumbers,
    pdfUrl,
    csvUrl,
  });

  logger.info(
    `${TAG} Generated invoice ${invoiceNumber} for userId=${userId} period=${periodLabel} orders=${orders.length} totalAmount=₹${totalAmount}`,
  );

  notifyAsync({
    userId,
    event: "invoice.generated",
    data: { invoiceNumber, amount: totalAmount, period: periodLabel },
  });

  return invoice;
}

// ── Invoice document (PDF / CSV) ──
// Served from storage when a copy was uploaded; otherwise rebuilt from the invoice record,
// so downloads keep working where storage isn't configured.

export async function getInvoiceDocument(
  invoiceId: string,
  type: "pdf" | "csv",
): Promise<{ buffer: Buffer; contentType: string }> {
  const { invoice, orders } = await getInvoiceOrders(invoiceId);

  const key = type === "pdf" ? invoice.pdfUrl : invoice.csvUrl;
  if (key && isStorageConfigured()) return downloadDocument(key);

  if (type === "csv") return { buffer: generateInvoiceCsv(orders), contentType: "text/csv" };

  let seller = invoice.seller;
  if (!seller) {
    const user = await User.findById(invoice.userId).lean();
    if (!user) throw new AppError(404, "Document not available");
    seller = await buildSellerSnapshot(user);
  }

  const charges = rebuildCharges(invoice, orders);
  const buffer = await generateBillingInvoicePdf({
    invoiceNumber: invoice.invoiceNumber,
    periodStart: invoice.periodStart,
    periodEnd: invoice.periodEnd,
    seller,
    orders,
    taxableValue: invoice.taxableValue,
    cgst: invoice.cgst,
    sgst: invoice.sgst,
    igst: invoice.igst,
    gstRate: invoice.gstRate,
    netPayable: invoice.totalAmount,
    charges,
  });
  return { buffer, contentType: "application/pdf" };
}

/**
 * Charge groups for rebuilding a saved invoice's PDF. Invoices issued under an older tax
 * rule charged GST on every order and may have a different taxable value, so the groups are
 * adjusted to the saved figures to keep the table adding up to the saved totals.
 */
function rebuildCharges(invoice: IBillingInvoice, orders: IOrder[]) {
  const charges = groupCharges(orders);
  const hasGst = invoice.cgst + invoice.sgst + invoice.igst > 0;
  if (hasGst && charges.taxed.orderCount === 0) {
    charges.taxed = charges.untaxed;
    charges.untaxed = { freight: 0, cod: 0, other: 0, orderCount: 0, codOrderCount: 0 };
  }
  const total = groupTotal(charges.taxed) + groupTotal(charges.untaxed);
  const scale = total > 0 ? invoice.taxableValue / total : 1;
  for (const group of [charges.taxed, charges.untaxed]) {
    group.freight *= scale;
    group.cod *= scale;
    group.other *= scale;
  }
  return charges;
}

// ── Void an invoice ──

export async function voidInvoice(invoiceId: string): Promise<IBillingInvoice> {
  const invoice = await BillingInvoice.findById(invoiceId);
  if (!invoice) throw new AppError(404, "Invoice not found");

  invoice.status = InvoiceStatus.VOID;
  await invoice.save();

  logger.info(`${TAG} Voided invoice ${invoice.invoiceNumber}`);
  return (await BillingInvoice.findById(invoiceId).lean()) as IBillingInvoice;
}

// ── CSV generation ──

function generateInvoiceCsv(orders: IOrder[]): Buffer {
  const headers = ["Order ID", "Order Type", "AWB", "Freight Charges", "COD Charges", "Other Charges", "Tax Charges", "Order Date"];
  const rows = orders.map((o) => [
    o.orderId,
    o.orderType,
    o.awb,
    o.rate.freightCharge.toFixed(2),
    o.rate.codCharges.toFixed(2),
    (o.rate.otherCharges || 0).toFixed(2),
    (o.rate.taxCharges ?? 0).toFixed(2),
    o.orderDate,
  ]);

  const csv = [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
  return Buffer.from(csv, "utf-8");
}

// ── Billing preferences CRUD ──

export async function getOrCreateBillingPreference(userId: string) {
  let pref = await BillingPreference.findOne({ userId: new mongoose.Types.ObjectId(userId) }).lean();
  if (!pref) {
    const created = await BillingPreference.create({
      userId: new mongoose.Types.ObjectId(userId),
      frequency: BillingFrequency.WEEKLY,
      autoGenerate: true,
      gstInvoiceEnabled: false,
    });
    pref = created.toObject();
  }
  return pref;
}

export async function updateBillingPreference(
  userId: string,
  updates: {
    frequency?: string;
    autoGenerate?: boolean;
    customFrequencyDays?: number;
    gstInvoiceEnabled?: boolean;
  },
) {
  const pref = await BillingPreference.findOneAndUpdate(
    { userId: new mongoose.Types.ObjectId(userId) },
    { $set: updates },
    { new: true, upsert: true },
  ).lean();
  return pref;
}

// ── Generate invoices for every seller with billable orders in a period (cron + admin catch-up) ──

export async function generateInvoicesForPeriod(
  opts: { startDate: Date; endDate: Date; type?: InvoiceType },
  scopeSellerIds?: mongoose.Types.ObjectId[],
): Promise<{
  invoices: IBillingInvoice[];
  skipped: number;
  errors: string[];
}> {
  const { startDate, endDate } = opts;

  const [sellerIds, invoicedIds] = await Promise.all([
    Order.distinct("userId", {
      ...(scopeSellerIds ? { userId: { $in: scopeSellerIds } } : {}),
      status: { $in: BILLABLE_STATUSES },
      createdAt: { $gte: startDate, $lte: endDate },
    }),
    BillingInvoice.distinct("userId", {
      periodStart: startDate,
      periodEnd: endDate,
      status: InvoiceStatus.GENERATED,
    }),
  ]);
  const invoiced = new Set(invoicedIds.map(String));

  const invoices: IBillingInvoice[] = [];
  let skipped = 0;
  const errors: string[] = [];

  for (const sellerId of sellerIds) {
    if (invoiced.has(String(sellerId))) {
      skipped++;
      continue;
    }
    try {
      invoices.push(await generateInvoiceForUser(String(sellerId), opts));
    } catch (err) {
      // Another instance invoiced this seller first
      if ((err as AppError).status === 409 || (err as { code?: number }).code === 11000) {
        skipped++;
        continue;
      }
      const msg = `userId=${sellerId}: ${(err as Error).message}`;
      errors.push(msg);
      logger.error(`${TAG} Bulk generation failed for ${msg}`);
    }
  }

  logger.info(
    `${TAG} Bulk generation for ${formatPeriodLabel(startDate, endDate)} complete: ${invoices.length} generated, ${skipped} skipped, ${errors.length} errors`,
  );
  return { invoices, skipped, errors };
}

/** The monthly run: one invoice per seller for the month (defaults to the latest one whose cut-off has passed). */
export async function generateMonthlyInvoices(month: InvoiceMonth = getLatestInvoiceMonth()) {
  if (getMonthPeriod(month).endDate >= new Date()) {
    throw new AppError(400, "That month has not ended yet");
  }
  return generateInvoicesForPeriod({ ...getMonthPeriod(month), type: InvoiceType.MONTHLY_SUMMARY });
}
