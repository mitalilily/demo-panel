import mongoose from "mongoose";
import * as XLSX from "xlsx";
import { Order, type OrderStatus } from "../models/Order.js";
import { User } from "../models/User.js";
import {
  CourierInvoice,
  INVOICE_STATUSES,
  type InvoiceStatus,
  type ICourierInvoice,
  type TaxType,
  type IInvoiceAttachment,
} from "../models/CourierInvoice.js";
import { CourierInvoiceLine, LINE_MATCH_STATUSES, type LineMatchStatus } from "../models/CourierInvoiceLine.js";
import { AppError } from "../utils/AppError.js";
import { getCourierCost, getCourierCodCost, getCourierGstPercent, courierFamily } from "../config/courierCost.js";
import { resolvePeriod } from "./sellerPnl.js";
import { uploadDocument, downloadDocument } from "./storage.js";
import { MIME_TO_EXT } from "../config/constants.js";

/**
 * Courier Billing: records a courier partner's invoice for a period,
 * compares it against what we expect to owe (computed live from our own
 * Order records + the Courier Rate Card), and tracks it through to payment.
 *
 * "Expected" cost mirrors the forward/COD/RTO costing rules in sellerPnl.ts
 * (same rate card, same rules for when COD/RTO legs are charged), computed
 * fresh here from `rate.zone` — the field actually stored on the order —
 * rather than duplicating sellerPnl's grouping machinery. Keep the two in
 * sync if the costing rules change.
 */

const EXCLUDED_STATUSES: OrderStatus[] = ["cancelled"];
const RTO_STATUSES: OrderStatus[] = ["rto_initiated", "rto_in_transit", "rto_delivered"];

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Sum of credit notes issued against an invoice. */
const creditedAmount = (doc: Pick<ICourierInvoice, "creditNotes">) =>
  round2(doc.creditNotes.reduce((sum, c) => sum + c.amount, 0));

/** What's actually owed after credit notes — the base for outstanding and for capping payments. */
const netPayable = (doc: Pick<ICourierInvoice, "totalInvoiceAmount" | "creditNotes">) =>
  round2(doc.totalInvoiceAmount - creditedAmount(doc));

const FAMILY_EXPR = {
  $arrayElemAt: [{ $split: [{ $toLower: { $ifNull: ["$serviceProvider", "unknown"] } }, "_"] }, 0],
};

interface ExpectedCostGroupRow {
  _id: {
    provider: string;
    weight: number;
    zone: string | null;
    returned: boolean;
    rtoBilled: boolean;
    lost: boolean;
    codCharged: boolean;
    codAmount: number;
  };
  orders: number;
}

export interface ExpectedCost {
  /** All booked, non-cancelled orders on this courier family in the period */
  shipments: number;
  /** Of those, how many had every rate they needed */
  costedShipments: number;
  uncostedShipments: number;
  /** What we expect to owe the courier for the costed shipments, incl. GST */
  expectedAmount: number;
}

/**
 * Live expected cost for one courier family over a period — the same
 * question Seller P&L answers per seller, answered here per courier so it
 * can be checked against what the courier actually billed us.
 */
export async function computeExpectedCost(courierSlug: string, start: Date, end: Date): Promise<ExpectedCost> {
  const family = courierFamily(courierSlug);
  const rows = await Order.aggregate<ExpectedCostGroupRow>([
    {
      $match: {
        orderType: "B2C",
        awb: { $exists: true, $nin: [null, ""] },
        status: { $nin: EXCLUDED_STATUSES },
        createdAt: { $gte: start, $lt: end },
        $expr: { $eq: [FAMILY_EXPR, family] },
      },
    },
    {
      $group: {
        _id: {
          provider: "$serviceProvider",
          weight: "$chargeableWeight",
          zone: { $ifNull: ["$rate.zone", null] },
          returned: { $in: ["$status", RTO_STATUSES] },
          rtoBilled: { $and: ["$rtoBilled", { $gt: [{ $ifNull: ["$rtoCharges", 0] }, 0] }] },
          lost: { $eq: ["$status", "lost"] },
          codCharged: { $gt: [{ $ifNull: ["$rate.codCharges", 0] }, 0] },
          codAmount: {
            $cond: [{ $gt: [{ $ifNull: ["$rate.codCharges", 0] }, 0] }, { $ifNull: ["$codAmount", 0] }, 0],
          },
        },
        orders: { $sum: 1 },
      },
    },
  ]);

  let shipments = 0;
  let costedShipments = 0;
  let uncostedShipments = 0;
  let expectedAmount = 0;

  for (const row of rows) {
    shipments += row.orders;
    const { provider, weight, zone, returned, rtoBilled, lost, codCharged, codAmount } = row._id;

    const forward = getCourierCost(provider, weight, "forward", zone ?? undefined);
    if (forward === null) {
      uncostedShipments += row.orders;
      continue;
    }
    const rto = rtoBilled ? getCourierCost(provider, weight, "rto", zone ?? undefined) : 0;
    if (rto === null) {
      uncostedShipments += row.orders;
      continue;
    }
    // No cash is collected on a returned or lost COD order, so no COD fee
    const cod = codCharged && !returned && !lost ? getCourierCodCost(provider, codAmount) : 0;
    if (cod === null) {
      uncostedShipments += row.orders;
      continue;
    }

    const gstRate = getCourierGstPercent(provider);
    const base = (forward + rto + cod) * row.orders;
    expectedAmount += base * (1 + gstRate / 100);
    costedShipments += row.orders;
  }

  return {
    shipments,
    costedShipments,
    uncostedShipments,
    expectedAmount: round2(expectedAmount),
  };
}

// ── Billed-amount math (mirrors a real courier tax invoice: base freight
//    rate × shipments billed gives the taxable freight amount; FSC, DPH,
//    other charges and COD charges (each a flat ₹ figure from the invoice)
//    add on top to make up the total taxable amount; a discount can reduce
//    it; then either CGST+SGST (same state) or IGST (different state) on
//    the taxable-less-discount amount; a small round-off adjustment settles
//    the final total — exactly the "Tax'ble Value / CGST Amt / SGST Amt /
//    IGST Amt / Discount / Round off Amt / Total Inv. Amt" row on a
//    courier's own GST invoice.
//
//    Note: a courier invoice's printed per-unit "Price" is often rounded
//    for display, so rate × shipments can land a few rupees off the
//    invoice's own (more precise) total — enter the invoice's exact rate
//    if known, or adjust via Other Charges/Round Off to match exactly. ──

interface BilledInput {
  /** Rate per shipment (₹), as stated on the courier's invoice. */
  baseFreight: number;
  /** Shipment count the courier's invoice bills for — multiplies baseFreight into the taxable freight amount. */
  shipmentsBilled: number;
  /** FSC — Fuel Surcharge (₹), entered directly from the invoice. */
  fscAmount: number;
  /** DPH — Diesel Price Hike (₹), entered directly from the invoice. */
  dphAmount: number;
  otherCharges: number;
  codCharges: number;
  discount: number;
  taxType: TaxType;
  cgstPercent: number;
  sgstPercent: number;
  igstPercent: number;
  roundOff: number;
}

function computeBilledAmounts(input: BilledInput) {
  const taxableFreightAmount = round2(input.baseFreight * input.shipmentsBilled);
  const fscAmount = round2(input.fscAmount);
  const dphAmount = round2(input.dphAmount);
  const taxableAmount = round2(taxableFreightAmount + fscAmount + dphAmount + input.otherCharges + input.codCharges);
  const postDiscount = round2(Math.max(taxableAmount - input.discount, 0));

  const cgstPercent = input.taxType === "intra" ? input.cgstPercent : 0;
  const sgstPercent = input.taxType === "intra" ? input.sgstPercent : 0;
  const igstPercent = input.taxType === "inter" ? input.igstPercent : 0;
  const cgstAmount = round2(postDiscount * (cgstPercent / 100));
  const sgstAmount = round2(postDiscount * (sgstPercent / 100));
  const igstAmount = round2(postDiscount * (igstPercent / 100));
  const gstPercent = round2(cgstPercent + sgstPercent + igstPercent);
  const gstAmount = round2(cgstAmount + sgstAmount + igstAmount);

  const totalInvoiceAmount = round2(postDiscount + gstAmount + input.roundOff);
  return {
    taxableFreightAmount,
    fscAmount,
    dphAmount,
    taxableAmount,
    cgstPercent,
    cgstAmount,
    sgstPercent,
    sgstAmount,
    igstPercent,
    igstAmount,
    gstPercent,
    gstAmount,
    totalInvoiceAmount,
  };
}

const NONNEGATIVE_FIELDS = [
  "baseFreight",
  "fscAmount",
  "dphAmount",
  "otherCharges",
  "codCharges",
  "discount",
  "cgstPercent",
  "sgstPercent",
  "igstPercent",
] as const;
const PERCENT_FIELDS = new Set(["cgstPercent", "sgstPercent", "igstPercent"]);

function validateBilledInput(payload: Record<string, unknown>): BilledInput {
  const out = {} as Record<(typeof NONNEGATIVE_FIELDS)[number], number>;
  for (const field of NONNEGATIVE_FIELDS) {
    const v = Number(payload[field] ?? (field === "cgstPercent" || field === "sgstPercent" ? 9 : 0));
    if (!Number.isFinite(v) || v < 0) throw new AppError(400, `${field} must be a non-negative number`);
    if (PERCENT_FIELDS.has(field) && v > 100) throw new AppError(400, "Percentages cannot exceed 100");
    out[field] = v;
  }
  const shipmentsBilled = Math.max(0, Math.round(Number(payload.shipmentsBilled ?? 0)));
  if (!Number.isFinite(shipmentsBilled)) throw new AppError(400, "shipmentsBilled must be a non-negative number");
  const taxType = payload.taxType === "inter" ? "inter" : "intra";
  const roundOff = Number(payload.roundOff ?? 0);
  if (!Number.isFinite(roundOff) || Math.abs(roundOff) > 1000) {
    throw new AppError(400, "roundOff must be a small adjustment (±1000 or less)");
  }
  return { ...out, shipmentsBilled, taxType, roundOff };
}

// ── CRUD ──

export interface CreateInvoicePayload extends BilledInput {
  courierSlug: string;
  invoiceNumber: string;
  periodFrom: string;
  periodTo: string;
  notes?: string;
}

export async function createCourierInvoice(payload: CreateInvoicePayload, adminId: string) {
  const courierSlug = payload.courierSlug?.toLowerCase().trim();
  if (!courierSlug) throw new AppError(400, "Courier is required");
  const invoiceNumber = payload.invoiceNumber?.trim();
  if (!invoiceNumber) throw new AppError(400, "Invoice number is required");
  if (!payload.periodFrom || !payload.periodTo) throw new AppError(400, "Billing period is required");

  const billed = validateBilledInput(payload as unknown as Record<string, unknown>);
  if (billed.baseFreight <= 0) throw new AppError(400, "Base freight must be greater than 0");
  if (billed.shipmentsBilled <= 0) throw new AppError(400, "Shipments billed must be greater than 0");

  const existing = await CourierInvoice.findOne({ courierSlug, invoiceNumber }).lean();
  if (existing) throw new AppError(409, "An invoice with this number already exists for this courier");

  const period = resolvePeriod({ from: payload.periodFrom, to: payload.periodTo });
  if (period.end <= period.start) throw new AppError(400, "Billing period 'to' date must be on or after 'from' date");

  const expected = await computeExpectedCost(courierSlug, period.start, period.end);
  const amounts = computeBilledAmounts(billed);

  const doc = await CourierInvoice.create({
    courierSlug,
    invoiceNumber,
    periodFrom: period.start,
    periodTo: period.end,
    shipmentsBilled: billed.shipmentsBilled,
    baseFreight: round2(billed.baseFreight),
    fscAmount: amounts.fscAmount,
    dphAmount: amounts.dphAmount,
    otherCharges: round2(billed.otherCharges),
    codCharges: round2(billed.codCharges),
    taxableAmount: amounts.taxableAmount,
    discount: round2(billed.discount),
    taxType: billed.taxType,
    cgstPercent: amounts.cgstPercent,
    cgstAmount: amounts.cgstAmount,
    sgstPercent: amounts.sgstPercent,
    sgstAmount: amounts.sgstAmount,
    igstPercent: amounts.igstPercent,
    igstAmount: amounts.igstAmount,
    gstPercent: amounts.gstPercent,
    gstAmount: amounts.gstAmount,
    roundOff: round2(billed.roundOff),
    totalInvoiceAmount: amounts.totalInvoiceAmount,
    expectedShipments: expected.shipments,
    expectedCostedShipments: expected.costedShipments,
    expectedAmount: expected.expectedAmount,
    expectedComputedAt: new Date(),
    difference: round2(amounts.totalInvoiceAmount - expected.expectedAmount),
    status: "uploaded",
    notes: payload.notes?.trim() ?? "",
    createdBy: new mongoose.Types.ObjectId(adminId),
  });

  return doc;
}

export interface UpdateInvoicePayload extends Partial<BilledInput> {
  invoiceNumber?: string;
  shipmentsBilled?: number;
  notes?: string;
}

/** Only an invoice still under review (not yet approved/paid) can have its figures edited. */
const EDITABLE_STATUSES: InvoiceStatus[] = ["uploaded", "reconciled", "disputed"];

export async function updateCourierInvoice(id: string, payload: UpdateInvoicePayload) {
  const invoice = await CourierInvoice.findById(id);
  if (!invoice) throw new AppError(404, "Invoice not found");
  if (!EDITABLE_STATUSES.includes(invoice.status)) {
    throw new AppError(400, `An invoice that is "${invoice.status}" can no longer be edited`);
  }

  if (payload.invoiceNumber !== undefined) {
    const invoiceNumber = payload.invoiceNumber.trim();
    if (!invoiceNumber) throw new AppError(400, "Invoice number is required");
    const dup = await CourierInvoice.findOne({ courierSlug: invoice.courierSlug, invoiceNumber, _id: { $ne: invoice._id } }).lean();
    if (dup) throw new AppError(409, "An invoice with this number already exists for this courier");
    invoice.invoiceNumber = invoiceNumber;
  }
  if (payload.shipmentsBilled !== undefined) invoice.shipmentsBilled = Math.max(0, Math.round(payload.shipmentsBilled));
  if (payload.notes !== undefined) invoice.notes = payload.notes.trim();

  const billed = validateBilledInput({
    baseFreight: payload.baseFreight ?? invoice.baseFreight,
    shipmentsBilled: invoice.shipmentsBilled,
    fscAmount: payload.fscAmount ?? invoice.fscAmount,
    dphAmount: payload.dphAmount ?? invoice.dphAmount,
    otherCharges: payload.otherCharges ?? invoice.otherCharges,
    codCharges: payload.codCharges ?? invoice.codCharges,
    discount: payload.discount ?? invoice.discount,
    taxType: payload.taxType ?? invoice.taxType,
    cgstPercent: payload.cgstPercent ?? invoice.cgstPercent,
    sgstPercent: payload.sgstPercent ?? invoice.sgstPercent,
    igstPercent: payload.igstPercent ?? invoice.igstPercent,
    roundOff: payload.roundOff ?? invoice.roundOff,
  });
  if (billed.baseFreight <= 0) throw new AppError(400, "Base freight must be greater than 0");
  if (billed.shipmentsBilled <= 0) throw new AppError(400, "Shipments billed must be greater than 0");
  const amounts = computeBilledAmounts(billed);

  invoice.baseFreight = round2(billed.baseFreight);
  invoice.fscAmount = amounts.fscAmount;
  invoice.dphAmount = amounts.dphAmount;
  invoice.otherCharges = round2(billed.otherCharges);
  invoice.codCharges = round2(billed.codCharges);
  invoice.taxableAmount = amounts.taxableAmount;
  invoice.discount = round2(billed.discount);
  invoice.taxType = billed.taxType;
  invoice.cgstPercent = amounts.cgstPercent;
  invoice.cgstAmount = amounts.cgstAmount;
  invoice.sgstPercent = amounts.sgstPercent;
  invoice.sgstAmount = amounts.sgstAmount;
  invoice.igstPercent = amounts.igstPercent;
  invoice.igstAmount = amounts.igstAmount;
  invoice.gstPercent = amounts.gstPercent;
  invoice.gstAmount = amounts.gstAmount;
  invoice.roundOff = round2(billed.roundOff);
  invoice.totalInvoiceAmount = amounts.totalInvoiceAmount;
  invoice.difference = round2(amounts.totalInvoiceAmount - invoice.expectedAmount);

  await invoice.save();
  return invoice;
}

/** Refreshes the expected-cost side from live Order data, without touching the billed figures. */
export async function recomputeExpectedCost(id: string) {
  const invoice = await CourierInvoice.findById(id);
  if (!invoice) throw new AppError(404, "Invoice not found");

  const expected = await computeExpectedCost(invoice.courierSlug, invoice.periodFrom, invoice.periodTo);
  invoice.expectedShipments = expected.shipments;
  invoice.expectedCostedShipments = expected.costedShipments;
  invoice.expectedAmount = expected.expectedAmount;
  invoice.expectedComputedAt = new Date();
  invoice.difference = round2(invoice.totalInvoiceAmount - expected.expectedAmount);
  await invoice.save();
  return invoice;
}

/** Live preview of expected cost for a courier+period — used to pre-fill the "new invoice" form. */
export async function previewExpectedCost(courierSlug: string, from: string, to: string) {
  const period = resolvePeriod({ from, to });
  return computeExpectedCost(courierSlug.toLowerCase().trim(), period.start, period.end);
}

const STATUS_TRANSITIONS: Record<InvoiceStatus, InvoiceStatus[]> = {
  uploaded: ["reconciled", "disputed"],
  reconciled: ["disputed", "approved"],
  disputed: ["reconciled", "approved"],
  approved: ["payment_scheduled", "disputed"],
  payment_scheduled: ["approved", "disputed"],
  // "paid" is only reached through addInvoicePayment, never set directly, and is terminal.
  paid: [],
};

export async function setInvoiceStatus(
  id: string,
  nextStatus: string,
  adminId: string,
  extra: { disputeReason?: string; notes?: string } = {},
) {
  if (!INVOICE_STATUSES.includes(nextStatus as InvoiceStatus) || nextStatus === "paid") {
    throw new AppError(400, "Invalid status");
  }
  const invoice = await CourierInvoice.findById(id);
  if (!invoice) throw new AppError(404, "Invoice not found");

  const allowed = STATUS_TRANSITIONS[invoice.status];
  if (!allowed.includes(nextStatus as InvoiceStatus)) {
    throw new AppError(400, `Cannot move an invoice from "${invoice.status}" to "${nextStatus}"`);
  }

  if (nextStatus === "disputed") {
    const reason = extra.disputeReason?.trim();
    if (!reason) throw new AppError(400, "A dispute reason is required");
    invoice.disputeReason = reason;
  }
  if (nextStatus === "approved") {
    invoice.approvedBy = new mongoose.Types.ObjectId(adminId);
    invoice.approvedAt = new Date();
  }
  if (extra.notes !== undefined) invoice.notes = extra.notes.trim();

  invoice.status = nextStatus as InvoiceStatus;
  await invoice.save();
  return invoice;
}

export interface AddPaymentPayload {
  amount: number;
  date: string;
  reference?: string;
  bankName?: string;
}

export async function addInvoicePayment(id: string, payload: AddPaymentPayload, adminId: string) {
  const invoice = await CourierInvoice.findById(id);
  if (!invoice) throw new AppError(404, "Invoice not found");
  if (invoice.status === "uploaded") {
    throw new AppError(400, "Reconcile the invoice before recording a payment against it");
  }
  if (invoice.status === "disputed") {
    throw new AppError(400, "Resolve the dispute before recording a payment");
  }

  const amount = Number(payload.amount);
  if (!Number.isFinite(amount) || amount <= 0) throw new AppError(400, "Payment amount must be greater than 0");
  if (!payload.date) throw new AppError(400, "Payment date is required");
  const date = new Date(payload.date);
  if (Number.isNaN(date.getTime())) throw new AppError(400, "Invalid payment date");

  const outstanding = round2(netPayable(invoice) - invoice.paidAmount);
  if (round2(amount) - outstanding > 0.01) {
    throw new AppError(400, `Payment of ₹${round2(amount)} exceeds the outstanding ₹${outstanding}`);
  }

  invoice.payments.push({
    amount: round2(amount),
    date,
    reference: payload.reference?.trim() ?? "",
    bankName: payload.bankName?.trim() ?? "",
    recordedBy: new mongoose.Types.ObjectId(adminId),
    recordedAt: new Date(),
  });
  invoice.paidAmount = round2(invoice.paidAmount + amount);

  if (netPayable(invoice) - invoice.paidAmount <= 0.01) {
    invoice.status = "paid";
  } else if (invoice.status === "approved") {
    invoice.status = "payment_scheduled";
  }

  await invoice.save();
  return invoice;
}

/** Edits a payment entry by its 0-based index and recalculates paidAmount + status. */
export async function updateInvoicePayment(id: string, paymentIndex: number, payload: AddPaymentPayload, adminId: string) {
  const invoice = await CourierInvoice.findById(id);
  if (!invoice) throw new AppError(404, "Invoice not found");
  if (paymentIndex < 0 || paymentIndex >= invoice.payments.length) throw new AppError(400, "Payment entry not found");

  const amount = Number(payload.amount);
  if (!Number.isFinite(amount) || amount <= 0) throw new AppError(400, "Payment amount must be greater than 0");
  const date = new Date(payload.date);
  if (Number.isNaN(date.getTime())) throw new AppError(400, "Invalid payment date");

  const otherPaid = round2(invoice.payments.reduce((s, p, i) => (i === paymentIndex ? s : s + p.amount), 0));
  const maxAmount = round2(netPayable(invoice) - otherPaid);
  if (round2(amount) - maxAmount > 0.01) throw new AppError(400, `Payment of ₹${round2(amount)} exceeds maximum ₹${maxAmount}`);

  const existing = invoice.payments[paymentIndex];
  invoice.payments[paymentIndex] = {
    amount: round2(amount),
    date,
    reference: payload.reference?.trim() ?? existing.reference,
    bankName: payload.bankName?.trim() ?? existing.bankName,
    recordedBy: existing.recordedBy,
    recordedAt: existing.recordedAt,
  };
  invoice.paidAmount = round2(invoice.payments.reduce((s, p) => s + p.amount, 0));

  if (netPayable(invoice) - invoice.paidAmount <= 0.01) {
    invoice.status = "paid";
  } else if (invoice.status === "paid") {
    invoice.status = invoice.paidAmount > 0 ? "payment_scheduled" : "approved";
  }

  await invoice.save();
  return invoice;
}

/** Removes a payment entry by its 0-based index and recalculates paidAmount + status. */
export async function deleteInvoicePayment(id: string, paymentIndex: number) {
  const invoice = await CourierInvoice.findById(id);
  if (!invoice) throw new AppError(404, "Invoice not found");
  if (paymentIndex < 0 || paymentIndex >= invoice.payments.length) {
    throw new AppError(400, "Payment entry not found");
  }

  invoice.payments.splice(paymentIndex, 1);
  invoice.paidAmount = round2(invoice.payments.reduce((sum, p) => sum + p.amount, 0));

  // Revert status if no longer fully paid
  if (invoice.status === "paid" && netPayable(invoice) - invoice.paidAmount > 0.01) {
    invoice.status = invoice.paidAmount > 0 ? "payment_scheduled" : "approved";
  }

  await invoice.save();
  return invoice;
}

export interface AddCreditNotePayload {
  amount: number;
  reason: string;
  date: string;
  reference?: string;
}

/** Records a credit the courier has issued against this invoice (e.g. a resolved overbilling dispute). */
export async function addInvoiceCreditNote(id: string, payload: AddCreditNotePayload, adminId: string) {
  const invoice = await CourierInvoice.findById(id);
  if (!invoice) throw new AppError(404, "Invoice not found");
  if (invoice.status === "uploaded") {
    throw new AppError(400, "Reconcile the invoice before recording a credit note against it");
  }

  const amount = Number(payload.amount);
  if (!Number.isFinite(amount) || amount <= 0) throw new AppError(400, "Credit amount must be greater than 0");
  const reason = payload.reason?.trim();
  if (!reason) throw new AppError(400, "A reason is required for a credit note");
  if (!payload.date) throw new AppError(400, "Credit note date is required");
  const date = new Date(payload.date);
  if (Number.isNaN(date.getTime())) throw new AppError(400, "Invalid credit note date");

  // A credit note can't take the remaining payable below what's already been paid
  const remainingAfterCredit = round2(invoice.totalInvoiceAmount - creditedAmount(invoice) - amount);
  if (remainingAfterCredit < invoice.paidAmount - 0.01) {
    throw new AppError(400, `This credit would reduce the payable below the ₹${invoice.paidAmount} already paid`);
  }

  invoice.creditNotes.push({
    amount: round2(amount),
    reason,
    reference: payload.reference?.trim() ?? "",
    date,
    recordedBy: new mongoose.Types.ObjectId(adminId),
    recordedAt: new Date(),
  });

  if (netPayable(invoice) - invoice.paidAmount <= 0.01) {
    invoice.status = "paid";
  }

  await invoice.save();
  return invoice;
}

export async function deleteCourierInvoice(id: string) {
  const invoice = await CourierInvoice.findOne({ _id: id, isDeleted: { $ne: true } });
  if (!invoice) throw new AppError(404, "Invoice not found");
  invoice.isDeleted = true;
  invoice.deletedAt = new Date();
  await invoice.save();
}

// ── Courier's bill (photo / PDF) — stored as-is for manual verification, never parsed ──

/** Uploads/replaces the courier's own bill for an invoice. */
export async function attachInvoiceBill(id: string, file: Express.Multer.File) {
  const invoice = await CourierInvoice.findById(id);
  if (!invoice) throw new AppError(404, "Invoice not found");

  const ext = MIME_TO_EXT[file.mimetype] || file.originalname.split(".").pop() || "bin";
  const key = `courier-invoices/${invoice._id.toString()}/${new mongoose.Types.ObjectId().toString()}.${ext}`;
  await uploadDocument(key, file.buffer, file.mimetype);

  const attachment: IInvoiceAttachment = { url: key, name: file.originalname, contentType: file.mimetype, size: file.size };
  invoice.billAttachment = attachment;
  await invoice.save();
  return attachment;
}

/** Looks up an invoice's uploaded bill. */
export async function getInvoiceBillAttachment(id: string): Promise<IInvoiceAttachment> {
  const invoice = await CourierInvoice.findById(id).select("billAttachment").lean();
  if (!invoice) throw new AppError(404, "Invoice not found");
  if (!invoice.billAttachment) throw new AppError(404, "This invoice has no bill attached");
  return invoice.billAttachment;
}

/** Removes the uploaded bill (the invoice's own figures are unaffected). */
export async function removeInvoiceBill(id: string) {
  const invoice = await CourierInvoice.findById(id);
  if (!invoice) throw new AppError(404, "Invoice not found");
  invoice.billAttachment = null;
  await invoice.save();
}

// ── Multiple attachments (any file type) ──

/** Appends one or more supporting documents to billAttachments[]. */
export async function attachInvoiceDocuments(id: string, files: Express.Multer.File[]) {
  const invoice = await CourierInvoice.findById(id);
  if (!invoice) throw new AppError(404, "Invoice not found");

  const added: IInvoiceAttachment[] = [];
  for (const file of files) {
    const ext = file.originalname.includes(".") ? file.originalname.split(".").pop() : "bin";
    const key = `courier-invoices/${invoice._id.toString()}/attachments/${new mongoose.Types.ObjectId().toString()}.${ext}`;
    await uploadDocument(key, file.buffer, file.mimetype);
    const attachment: IInvoiceAttachment = { url: key, name: file.originalname, contentType: file.mimetype, size: file.size };
    invoice.billAttachments.push(attachment);
    added.push(attachment);
  }
  await invoice.save();
  return added;
}

/** Serves a document from billAttachments[] by index. */
export async function getInvoiceDocumentByIndex(id: string, index: number): Promise<IInvoiceAttachment> {
  const invoice = await CourierInvoice.findById(id).select("billAttachments").lean();
  if (!invoice) throw new AppError(404, "Invoice not found");
  const att = invoice.billAttachments?.[index];
  if (!att) throw new AppError(404, "Attachment not found");
  return att;
}

/** Removes a document from billAttachments[] by index. */
export async function removeInvoiceDocumentByIndex(id: string, index: number) {
  const invoice = await CourierInvoice.findById(id);
  if (!invoice) throw new AppError(404, "Invoice not found");
  if (index < 0 || index >= (invoice.billAttachments?.length ?? 0)) throw new AppError(400, "Attachment not found");
  invoice.billAttachments.splice(index, 1);
  await invoice.save();
}

// ── Listing / stats ──

export interface ListInvoicesParams {
  courierSlug?: string;
  status?: string;
  from?: string;
  to?: string;
  search?: string;
  page?: number;
  limit?: number;
}

function toListItem(doc: ICourierInvoice) {
  return {
    _id: doc._id.toString(),
    courierSlug: doc.courierSlug,
    invoiceNumber: doc.invoiceNumber,
    periodFrom: doc.periodFrom,
    periodTo: doc.periodTo,
    shipmentsBilled: doc.shipmentsBilled,
    totalInvoiceAmount: doc.totalInvoiceAmount,
    taxableAmount: doc.taxableAmount,
    discount: doc.discount,
    taxType: doc.taxType,
    cgstPercent: doc.cgstPercent,
    cgstAmount: doc.cgstAmount,
    sgstPercent: doc.sgstPercent,
    sgstAmount: doc.sgstAmount,
    igstPercent: doc.igstPercent,
    igstAmount: doc.igstAmount,
    gstAmount: doc.gstAmount,
    roundOff: doc.roundOff,
    expectedShipments: doc.expectedShipments,
    expectedAmount: doc.expectedAmount,
    difference: doc.difference,
    status: doc.status,
    paidAmount: doc.paidAmount,
    creditedAmount: creditedAmount(doc),
    netPayable: netPayable(doc),
    outstanding: round2(netPayable(doc) - doc.paidAmount),
    lineCounts: doc.lineCounts,
    linesUploadedAt: doc.linesUploadedAt,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

export async function listCourierInvoices(params: ListInvoicesParams) {
  const filter: Record<string, unknown> = { isDeleted: { $ne: true } };
  if (params.courierSlug) filter.courierSlug = params.courierSlug.toLowerCase().trim();
  if (params.status) filter.status = params.status;
  if (params.from || params.to) {
    const range: Record<string, Date> = {};
    if (params.from) range.$gte = new Date(params.from);
    if (params.to) range.$lte = new Date(`${params.to}T23:59:59.999Z`);
    filter.periodFrom = range;
  }
  if (params.search?.trim()) {
    filter.invoiceNumber = { $regex: params.search.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" };
  }

  const page = Math.max(params.page ?? 1, 1);
  const limit = Math.min(Math.max(params.limit ?? 20, 1), 100);

  const [docs, total] = await Promise.all([
    CourierInvoice.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit),
    CourierInvoice.countDocuments(filter),
  ]);

  return { invoices: docs.map(toListItem), total, page, limit };
}

export async function getCourierInvoice(id: string) {
  const invoice = await CourierInvoice.findOne({ _id: id, isDeleted: { $ne: true } }).lean();
  if (!invoice) throw new AppError(404, "Invoice not found");

  const userIds = [
    invoice.createdBy,
    invoice.approvedBy,
    ...invoice.payments.map((p) => p.recordedBy),
    ...invoice.creditNotes.map((c) => c.recordedBy),
  ].filter((v): v is mongoose.Types.ObjectId => !!v);
  const users = await User.find({ _id: { $in: userIds } }).select("name businessName").lean();
  const nameById = new Map(users.map((u) => [u._id.toString(), u.businessName || u.name || "—"]));

  return {
    ...invoice,
    _id: invoice._id.toString(),
    creditedAmount: creditedAmount(invoice),
    netPayable: netPayable(invoice),
    outstanding: round2(netPayable(invoice) - invoice.paidAmount),
    createdByName: nameById.get(invoice.createdBy?.toString() ?? "") ?? null,
    approvedByName: invoice.approvedBy ? nameById.get(invoice.approvedBy.toString()) ?? null : null,
    payments: invoice.payments.map((p) => ({ ...p, recordedByName: nameById.get(p.recordedBy?.toString() ?? "") ?? "—" })),
    creditNotes: invoice.creditNotes.map((c) => ({ ...c, recordedByName: nameById.get(c.recordedBy?.toString() ?? "") ?? "—" })),
  };
}

export async function getCourierBillingStats(params: { from?: string; to?: string } = {}) {
  const filter: Record<string, unknown> = { isDeleted: { $ne: true } };
  if (params.from || params.to) {
    const range: Record<string, Date> = {};
    if (params.from) range.$gte = new Date(params.from);
    if (params.to) range.$lte = new Date(`${params.to}T23:59:59.999Z`);
    filter.periodFrom = range;
  }

  const rows = await CourierInvoice.aggregate<{
    _id: null;
    totalBilled: number;
    totalPaid: number;
    totalCredited: number;
    totalExpected: number;
    invoiceCount: number;
    disputedAmount: number;
    disputedCount: number;
    unmatchedLines: number;
    rateMismatchLines: number;
    duplicateLines: number;
  }>([
    { $match: filter },
    {
      $group: {
        _id: null,
        totalBilled: { $sum: "$totalInvoiceAmount" },
        totalPaid: { $sum: "$paidAmount" },
        totalCredited: { $sum: { $sum: "$creditNotes.amount" } },
        totalExpected: { $sum: "$expectedAmount" },
        invoiceCount: { $sum: 1 },
        disputedAmount: { $sum: { $cond: [{ $eq: ["$status", "disputed"] }, "$totalInvoiceAmount", 0] } },
        disputedCount: { $sum: { $cond: [{ $eq: ["$status", "disputed"] }, 1, 0] } },
        unmatchedLines: { $sum: "$lineCounts.unmatched" },
        rateMismatchLines: { $sum: { $add: ["$lineCounts.rateMismatch", "$lineCounts.weightMismatch"] } },
        duplicateLines: { $sum: "$lineCounts.duplicate" },
      },
    },
  ]);

  const r = rows[0];
  const totalBilled = round2(r?.totalBilled ?? 0);
  const totalPaid = round2(r?.totalPaid ?? 0);
  const totalCredited = round2(r?.totalCredited ?? 0);
  const totalExpected = round2(r?.totalExpected ?? 0);
  return {
    totalBilled,
    totalPaid,
    totalCredited,
    totalExpected,
    billingDifference: round2(totalBilled - totalExpected),
    outstanding: round2(totalBilled - totalCredited - totalPaid),
    disputedAmount: round2(r?.disputedAmount ?? 0),
    disputedCount: r?.disputedCount ?? 0,
    invoiceCount: r?.invoiceCount ?? 0,
    /** AWB lines across all invoices still needing attention */
    unmatchedLines: r?.unmatchedLines ?? 0,
    rateMismatchLines: r?.rateMismatchLines ?? 0,
    duplicateLines: r?.duplicateLines ?? 0,
  };
}

/** CSV export of the invoice list honoring the same filters as listCourierInvoices (Billing Reports). */
export async function exportCourierInvoicesCsv(params: ListInvoicesParams): Promise<string> {
  const { invoices } = await listCourierInvoices({ ...params, page: 1, limit: 10000 });
  const header = [
    "Courier",
    "Invoice Number",
    "Period From",
    "Period To",
    "Status",
    "Taxable Amount",
    "CGST",
    "SGST",
    "IGST",
    "Total GST",
    "Total Billed",
    "Expected (from orders)",
    "Difference",
    "Credited",
    "Paid",
    "Outstanding",
  ];
  const rows = invoices.map((inv) => [
    inv.courierSlug,
    inv.invoiceNumber,
    inv.periodFrom.toISOString().slice(0, 10),
    inv.periodTo.toISOString().slice(0, 10),
    inv.status,
    inv.taxableAmount.toFixed(2),
    inv.cgstAmount.toFixed(2),
    inv.sgstAmount.toFixed(2),
    inv.igstAmount.toFixed(2),
    inv.gstAmount.toFixed(2),
    inv.totalInvoiceAmount.toFixed(2),
    inv.expectedAmount.toFixed(2),
    inv.difference.toFixed(2),
    inv.creditedAmount.toFixed(2),
    inv.paidAmount.toFixed(2),
    inv.outstanding.toFixed(2),
  ]);
  return [header, ...rows].map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\n");
}

// ── AWB-level reconciliation ("AWB Reconciliation" / "AWB Matching" / "Rate
//    Differences" / "Duplicate Billing") ──
//
// The invoice above records the courier's TOTAL for a period (what finance
// typed in from the courier's summary invoice). This section is the detail
// behind it: upload the courier's shipment-level export (one row per AWB)
// and match it against our own orders to see exactly which shipments
// disagree, and why — unmatched AWB, a duplicate charge, or a rate/weight
// that doesn't match our records.

const AMOUNT_TOLERANCE = 1; // ₹1 — floating-point / paise rounding noise, not a real discrepancy
const WEIGHT_TOLERANCE_GRAMS = 50;

interface ParsedInvoiceLine {
  awbNumber: string;
  billedAmount: number;
  billedWeight: number | null;
  billedZone: string | null;
}

function splitCsvRow(line: string): string[] {
  const result: string[] = [];
  let current = "";
  let inQuotes = false;
  for (const c of line) {
    if (c === '"') { inQuotes = !inQuotes; continue; }
    if (c === "," && !inQuotes) { result.push(current); current = ""; continue; }
    current += c;
  }
  result.push(current);
  return result;
}

function normalizeHeader(h: string): string {
  return String(h ?? "").trim().toUpperCase().replace(/\s+/g, "_");
}

function rowsFromCsv(buffer: Buffer): Record<string, string>[] {
  const text = buffer.toString("utf-8").replace(/^﻿/, "").replace(/\r/g, "");
  const lines = text.split("\n").filter((l) => l.trim());
  if (lines.length < 2) return [];
  const headers = splitCsvRow(lines[0]).map(normalizeHeader);
  return lines.slice(1).map((line) => {
    const values = splitCsvRow(line);
    const row: Record<string, string> = {};
    headers.forEach((h, i) => { row[h] = (values[i] ?? "").trim(); });
    return row;
  });
}

function rowsFromXlsx(buffer: Buffer): Record<string, string>[] {
  const wb = XLSX.read(buffer, { type: "buffer", cellDates: false });
  const sheet = wb.Sheets[wb.SheetNames[0]];
  if (!sheet) return [];
  const raw = XLSX.utils.sheet_to_json<string[]>(sheet, { header: 1, defval: "" });
  if (raw.length < 2) return [];
  const headers = (raw[0] as string[]).map(normalizeHeader);
  return (raw.slice(1) as string[][]).map((row) => {
    const record: Record<string, string> = {};
    headers.forEach((h, i) => { record[h] = String(row[i] ?? "").trim(); });
    return record;
  });
}

const AWB_HEADERS = ["AWB", "AWB_NUMBER", "AWB_NO", "WAYBILL", "WAYBILL_NUMBER", "TRACKING_NUMBER"];
const AMOUNT_HEADERS = ["AMOUNT", "BILLED_AMOUNT", "CHARGE", "CHARGES", "FREIGHT_AMOUNT", "TOTAL_AMOUNT", "INVOICE_AMOUNT"];
const WEIGHT_HEADERS = ["WEIGHT", "WEIGHT_GRAMS", "CHARGEABLE_WEIGHT", "BILLED_WEIGHT"];
const ZONE_HEADERS = ["ZONE", "BILLING_ZONE"];

function firstPresent(row: Record<string, string>, keys: string[]): string {
  for (const k of keys) {
    if (row[k] !== undefined && row[k] !== "") return row[k];
  }
  return "";
}

/**
 * Parses a courier's shipment-level export. Accepts CSV or XLSX, with any of
 * the common header spellings above (case/space-insensitive). Required: an
 * AWB column and an amount column — rows missing either are skipped.
 */
function parseInvoiceLineFile(buffer: Buffer, fileName: string): ParsedInvoiceLine[] {
  const ext = fileName.toLowerCase().split(".").pop();
  const rawRows = ext === "xlsx" || ext === "xls" ? rowsFromXlsx(buffer) : rowsFromCsv(buffer);

  const out: ParsedInvoiceLine[] = [];
  for (const row of rawRows) {
    const awbNumber = firstPresent(row, AWB_HEADERS).trim();
    const amountStr = firstPresent(row, AMOUNT_HEADERS);
    if (!awbNumber || !amountStr) continue;
    const billedAmount = Number(amountStr.replace(/[₹,\s]/g, ""));
    if (!Number.isFinite(billedAmount)) continue;

    const weightStr = firstPresent(row, WEIGHT_HEADERS);
    const billedWeight = weightStr ? Number(weightStr.replace(/[,\s]/g, "")) : null;
    const zoneStr = firstPresent(row, ZONE_HEADERS).trim().toUpperCase().replace(/\s+/g, "_");

    out.push({
      awbNumber,
      billedAmount: round2(billedAmount),
      billedWeight: billedWeight !== null && Number.isFinite(billedWeight) ? billedWeight : null,
      billedZone: zoneStr || null,
    });
  }
  return out;
}

/** Our computed cost for one specific order (incl. GST), or null when no rate is on file. */
function unitExpectedForOrder(order: {
  serviceProvider?: string;
  chargeableWeight: number;
  rate?: { zone?: string; codCharges?: number };
  status: string;
  rtoBilled?: boolean;
  rtoCharges?: number;
  codAmount?: number;
}): number | null {
  const provider = order.serviceProvider ?? undefined;
  const zone = order.rate?.zone ?? undefined;
  const forward = getCourierCost(provider, order.chargeableWeight, "forward", zone);
  if (forward === null) return null;

  const returned = RTO_STATUSES.includes(order.status as OrderStatus);
  const lost = order.status === "lost";
  const rtoBilled = !!order.rtoBilled && (order.rtoCharges ?? 0) > 0;
  const rto = rtoBilled ? getCourierCost(provider, order.chargeableWeight, "rto", zone) : 0;
  if (rto === null) return null;

  const codCharged = (order.rate?.codCharges ?? 0) > 0;
  const cod = codCharged && !returned && !lost ? getCourierCodCost(provider, order.codAmount ?? 0) : 0;
  if (cod === null) return null;

  const gstRate = getCourierGstPercent(provider);
  return round2((forward + rto + cod) * (1 + gstRate / 100));
}

function lineSummary(counts: Record<LineMatchStatus, number>) {
  return {
    matched: counts.matched ?? 0,
    rateMismatch: counts.rate_mismatch ?? 0,
    weightMismatch: counts.weight_mismatch ?? 0,
    unmatched: counts.unmatched ?? 0,
    duplicate: counts.duplicate ?? 0,
  };
}

/**
 * Uploads the courier's shipment-level file for an invoice, matches every
 * AWB against our Order records, flags discrepancies, and replaces any
 * lines from a previous upload for this same invoice.
 */
export async function uploadInvoiceLines(invoiceId: string, buffer: Buffer, fileName: string) {
  const invoice = await CourierInvoice.findById(invoiceId);
  if (!invoice) throw new AppError(404, "Invoice not found");

  const parsed = parseInvoiceLineFile(buffer, fileName);
  if (parsed.length === 0) {
    throw new AppError(400, "No usable rows found — the file needs an AWB column and an amount column");
  }

  // Duplicate billing: the same AWB billed more than once, either within this file or against an
  // AWB already recorded for this courier on a different invoice.
  const countInFile = new Map<string, number>();
  for (const r of parsed) countInFile.set(r.awbNumber, (countInFile.get(r.awbNumber) ?? 0) + 1);

  const awbNumbers = [...new Set(parsed.map((r) => r.awbNumber))];
  const [orders, existingElsewhere] = await Promise.all([
    Order.find({ awb: { $in: awbNumbers } })
      .select("orderId awb serviceProvider chargeableWeight rate status rtoBilled rtoCharges codAmount")
      .lean(),
    CourierInvoiceLine.find({ courierSlug: invoice.courierSlug, awbNumber: { $in: awbNumbers }, invoiceId: { $ne: invoice._id } })
      .select("awbNumber")
      .lean(),
  ]);
  const orderByAwb = new Map(orders.map((o) => [o.awb, o]));
  const seenElsewhere = new Set(existingElsewhere.map((e) => e.awbNumber));

  const counts: Record<LineMatchStatus, number> = { matched: 0, rate_mismatch: 0, weight_mismatch: 0, unmatched: 0, duplicate: 0 };
  let linesBilledTotal = 0;
  let linesExpectedTotal = 0;

  const docs = parsed.map((row) => {
    linesBilledTotal += row.billedAmount;

    if ((countInFile.get(row.awbNumber) ?? 0) > 1 || seenElsewhere.has(row.awbNumber)) {
      counts.duplicate += 1;
      return {
        invoiceId: invoice._id,
        courierSlug: invoice.courierSlug,
        awbNumber: row.awbNumber,
        billedAmount: row.billedAmount,
        billedWeight: row.billedWeight,
        billedZone: row.billedZone,
        orderId: null,
        orderNumber: null,
        expectedAmount: null,
        ourWeight: null,
        ourZone: null,
        matchStatus: "duplicate" as LineMatchStatus,
        discrepancyAmount: row.billedAmount,
      };
    }

    const order = orderByAwb.get(row.awbNumber);
    if (!order) {
      counts.unmatched += 1;
      return {
        invoiceId: invoice._id,
        courierSlug: invoice.courierSlug,
        awbNumber: row.awbNumber,
        billedAmount: row.billedAmount,
        billedWeight: row.billedWeight,
        billedZone: row.billedZone,
        orderId: null,
        orderNumber: null,
        expectedAmount: null,
        ourWeight: null,
        ourZone: null,
        matchStatus: "unmatched" as LineMatchStatus,
        discrepancyAmount: row.billedAmount,
      };
    }

    const expectedAmount = unitExpectedForOrder(order);
    const weightMismatch = row.billedWeight !== null && Math.abs(row.billedWeight - order.chargeableWeight) > WEIGHT_TOLERANCE_GRAMS;
    const discrepancyAmount = expectedAmount !== null ? round2(row.billedAmount - expectedAmount) : 0;
    const rateMismatch = expectedAmount !== null && Math.abs(discrepancyAmount) > AMOUNT_TOLERANCE;

    let matchStatus: LineMatchStatus;
    if (weightMismatch) matchStatus = "weight_mismatch";
    else if (rateMismatch) matchStatus = "rate_mismatch";
    else matchStatus = "matched";
    counts[matchStatus] += 1;
    if (expectedAmount !== null) linesExpectedTotal += expectedAmount;

    return {
      invoiceId: invoice._id,
      courierSlug: invoice.courierSlug,
      awbNumber: row.awbNumber,
      billedAmount: row.billedAmount,
      billedWeight: row.billedWeight,
      billedZone: row.billedZone,
      orderId: order._id,
      orderNumber: order.orderId ?? null,
      expectedAmount,
      ourWeight: order.chargeableWeight,
      ourZone: order.rate?.zone ?? null,
      matchStatus,
      discrepancyAmount,
    };
  });

  await CourierInvoiceLine.deleteMany({ invoiceId: invoice._id });
  await CourierInvoiceLine.insertMany(docs);

  invoice.linesUploadedAt = new Date();
  invoice.lineCounts = lineSummary(counts);
  invoice.linesBilledTotal = round2(linesBilledTotal);
  invoice.linesExpectedTotal = round2(linesExpectedTotal);
  await invoice.save();

  return { invoice, summary: { total: parsed.length, ...invoice.lineCounts } };
}

export interface ListInvoiceLinesParams {
  matchStatus?: string;
  resolved?: boolean;
  page?: number;
  limit?: number;
}

export async function listInvoiceLines(invoiceId: string, params: ListInvoiceLinesParams) {
  const filter: Record<string, unknown> = { invoiceId: new mongoose.Types.ObjectId(invoiceId) };
  if (params.matchStatus && LINE_MATCH_STATUSES.includes(params.matchStatus as LineMatchStatus)) {
    filter.matchStatus = params.matchStatus;
  }
  if (params.resolved !== undefined) filter.resolved = params.resolved;

  const page = Math.max(params.page ?? 1, 1);
  const limit = Math.min(Math.max(params.limit ?? 50, 1), 500);

  const [lines, total] = await Promise.all([
    CourierInvoiceLine.find(filter)
      .sort({ matchStatus: 1, createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    CourierInvoiceLine.countDocuments(filter),
  ]);

  return { lines, total, page, limit };
}

export async function resolveInvoiceLine(invoiceId: string, lineId: string, adminId: string, notes: string) {
  const line = await CourierInvoiceLine.findOne({ _id: lineId, invoiceId });
  if (!line) throw new AppError(404, "Reconciliation line not found");
  line.resolved = true;
  line.resolvedBy = new mongoose.Types.ObjectId(adminId);
  line.resolvedAt = new Date();
  if (notes) line.notes = notes.trim();
  await line.save();
  return line;
}

// ── Cross-invoice views (the "single page, every tool" dashboards) ──

export interface ListAllLinesParams {
  matchStatus?: string;
  courierSlug?: string;
  resolved?: boolean;
  page?: number;
  limit?: number;
}

/** AWB reconciliation across every invoice — company-wide, not scoped to one upload. */
export async function listAllInvoiceLines(params: ListAllLinesParams) {
  const filter: Record<string, unknown> = {};
  if (params.matchStatus && params.matchStatus !== "all") {
    if (!LINE_MATCH_STATUSES.includes(params.matchStatus as LineMatchStatus)) throw new AppError(400, "Invalid matchStatus");
    filter.matchStatus = params.matchStatus;
  }
  if (params.courierSlug) filter.courierSlug = params.courierSlug.toLowerCase().trim();
  if (params.resolved !== undefined) filter.resolved = params.resolved;

  const page = Math.max(params.page ?? 1, 1);
  const limit = Math.min(Math.max(params.limit ?? 50, 1), 200);

  const [lines, total] = await Promise.all([
    CourierInvoiceLine.find(filter).sort({ matchStatus: 1, createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    CourierInvoiceLine.countDocuments(filter),
  ]);

  const invoices = await CourierInvoice.find({ _id: { $in: lines.map((l) => l.invoiceId) } })
    .select("invoiceNumber courierSlug status")
    .lean();
  const invoiceById = new Map(invoices.map((i) => [i._id.toString(), i]));

  return {
    lines: lines.map((l) => ({
      ...l,
      _id: l._id.toString(),
      invoiceId: l.invoiceId.toString(),
      invoiceNumber: invoiceById.get(l.invoiceId.toString())?.invoiceNumber ?? null,
      invoiceStatus: invoiceById.get(l.invoiceId.toString())?.status ?? null,
    })),
    total,
    page,
    limit,
  };
}

/** The Payment Register, every courier invoice's payments in one list. */
export async function listAllPayments(params: { courierSlug?: string; from?: string; to?: string; page?: number; limit?: number }) {
  const match: Record<string, unknown> = { isDeleted: { $ne: true } };
  if (params.courierSlug) match.courierSlug = params.courierSlug.toLowerCase().trim();

  const page = Math.max(params.page ?? 1, 1);
  const limit = Math.min(Math.max(params.limit ?? 50, 1), 200);

  const pipeline: mongoose.PipelineStage[] = [
    { $match: match },
    { $unwind: "$payments" },
    ...(params.from || params.to
      ? [
          {
            $match: {
              ...(params.from ? { "payments.date": { $gte: new Date(params.from) } } : {}),
              ...(params.to ? { "payments.date": { $lte: new Date(`${params.to}T23:59:59.999Z`) } } : {}),
            },
          },
        ]
      : []),
    { $sort: { "payments.date": -1 } },
    {
      $facet: {
        rows: [
          { $skip: (page - 1) * limit },
          { $limit: limit },
          {
            $project: {
              _id: 0,
              invoiceId: "$_id",
              invoiceNumber: 1,
              courierSlug: 1,
              amount: "$payments.amount",
              date: "$payments.date",
              reference: "$payments.reference",
              bankName: "$payments.bankName",
              recordedBy: "$payments.recordedBy",
              recordedAt: "$payments.recordedAt",
            },
          },
        ],
        total: [{ $count: "count" }],
      },
    },
  ];

  const [result] = await CourierInvoice.aggregate(pipeline);
  const rows = (result?.rows ?? []) as Array<Record<string, unknown> & { recordedBy?: mongoose.Types.ObjectId }>;
  const total = result?.total?.[0]?.count ?? 0;

  const userIds = [...new Set(rows.map((r) => r.recordedBy?.toString()).filter(Boolean))] as string[];
  const users = await User.find({ _id: { $in: userIds } }).select("name businessName").lean();
  const nameById = new Map(users.map((u) => [u._id.toString(), u.businessName || u.name || "—"]));

  return {
    payments: rows.map((r) => ({ ...r, invoiceId: String(r.invoiceId), recordedByName: nameById.get(r.recordedBy?.toString() ?? "") ?? "—" })),
    total,
    page,
    limit,
  };
}

/** The Credit Notes register, every courier invoice's credit notes in one list. */
export async function listAllCreditNotes(params: { courierSlug?: string; page?: number; limit?: number }) {
  const match: Record<string, unknown> = { isDeleted: { $ne: true } };
  if (params.courierSlug) match.courierSlug = params.courierSlug.toLowerCase().trim();

  const page = Math.max(params.page ?? 1, 1);
  const limit = Math.min(Math.max(params.limit ?? 50, 1), 200);

  const pipeline: mongoose.PipelineStage[] = [
    { $match: match },
    { $unwind: "$creditNotes" },
    { $sort: { "creditNotes.date": -1 } },
    {
      $facet: {
        rows: [
          { $skip: (page - 1) * limit },
          { $limit: limit },
          {
            $project: {
              _id: 0,
              invoiceId: "$_id",
              invoiceNumber: 1,
              courierSlug: 1,
              amount: "$creditNotes.amount",
              reason: "$creditNotes.reason",
              reference: "$creditNotes.reference",
              date: "$creditNotes.date",
              recordedBy: "$creditNotes.recordedBy",
              recordedAt: "$creditNotes.recordedAt",
            },
          },
        ],
        total: [{ $count: "count" }],
      },
    },
  ];

  const [result] = await CourierInvoice.aggregate(pipeline);
  const rows = (result?.rows ?? []) as Array<Record<string, unknown> & { recordedBy?: mongoose.Types.ObjectId }>;
  const total = result?.total?.[0]?.count ?? 0;

  const userIds = [...new Set(rows.map((r) => r.recordedBy?.toString()).filter(Boolean))] as string[];
  const users = await User.find({ _id: { $in: userIds } }).select("name businessName").lean();
  const nameById = new Map(users.map((u) => [u._id.toString(), u.businessName || u.name || "—"]));

  return {
    creditNotes: rows.map((r) => ({ ...r, invoiceId: String(r.invoiceId), recordedByName: nameById.get(r.recordedBy?.toString() ?? "") ?? "—" })),
    total,
    page,
    limit,
  };
}
