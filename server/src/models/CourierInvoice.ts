import mongoose, { Schema, type Document } from "mongoose";

/**
 * Courier Billing: the invoice a courier partner sends us for a period, and
 * DEMO_PANEL's approval/payment workflow for it (see services/courierBilling.ts).
 *
 * Uploaded → Reconciled → Disputed (if needed) → Finance Approved →
 * Payment Scheduled → Paid. "Paid" is only reached by recording a payment
 * that covers the full invoice (see addInvoicePayment) — it is never set
 * directly, so a "Paid" invoice always has a real payment behind it.
 */
export const INVOICE_STATUSES = [
  "uploaded",
  "reconciled",
  "disputed",
  "approved",
  "payment_scheduled",
  "paid",
] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];

/** "intra" = CGST + SGST (both parties in the same state); "inter" = IGST (different states). */
export const TAX_TYPES = ["intra", "inter"] as const;
export type TaxType = (typeof TAX_TYPES)[number];

export interface IInvoicePayment {
  amount: number;
  date: Date;
  reference: string;
  bankName: string;
  recordedBy: mongoose.Types.ObjectId;
  recordedAt: Date;
}

export interface IInvoiceCreditNote {
  amount: number;
  reason: string;
  reference: string;
  date: Date;
  recordedBy: mongoose.Types.ObjectId;
  recordedAt: Date;
}

/** The courier's own bill (photo or PDF), kept as-is for later manual verification — never parsed. */
export interface IInvoiceAttachment {
  url: string;
  name: string;
  contentType: string;
  size: number;
}

export interface ICourierInvoice extends Document {
  _id: mongoose.Types.ObjectId;
  isDeleted: boolean;
  deletedAt: Date | null;
  /** Courier family slug, e.g. "delhivery" (see courierFamily() in config/courierCost.ts) */
  courierSlug: string;
  invoiceNumber: string;
  periodFrom: Date;
  periodTo: Date;

  /** Shipment count the courier's own invoice states (admin-entered). Multiplies baseFreight into the total base freight. */
  shipmentsBilled: number;

  // ── What the courier billed us (admin-entered from their invoice) ──
  /** Rate per shipment (₹); baseFreight × shipmentsBilled is the taxable freight amount that fscAmount/dphAmount and taxableAmount are built from. */
  baseFreight: number;
  /** FSC — Fuel Surcharge (₹), entered directly from the invoice. */
  fscAmount: number;
  /** DPH — Diesel Price Hike (₹), entered directly from the invoice. */
  dphAmount: number;
  otherCharges: number;
  codCharges: number;
  /** (baseFreight × shipmentsBilled) + fscAmount + dphAmount + otherCharges + codCharges, before discount */
  taxableAmount: number;
  /** Subtracted from taxableAmount before tax (0 unless the courier's invoice states one). */
  discount: number;

  /** "intra" (CGST+SGST) or "inter" (IGST) — matches the courier's own tax invoice. */
  taxType: TaxType;
  cgstPercent: number;
  cgstAmount: number;
  sgstPercent: number;
  sgstAmount: number;
  igstPercent: number;
  igstAmount: number;
  /** cgstPercent+sgstPercent+igstPercent — kept for display/back-compat; the real split is above. */
  gstPercent: number;
  /** cgstAmount+sgstAmount+igstAmount */
  gstAmount: number;

  /** Rounding adjustment from the courier's invoice (can be negative); 0 by default. */
  roundOff: number;
  /** (taxableAmount - discount) + gstAmount + roundOff — the amount the courier billed us */
  totalInvoiceAmount: number;

  // ── What we expect to owe, computed live from our own Order records and the
  //    Courier Rate Card at the time the invoice was created/recomputed ──
  expectedShipments: number;
  /** Of expectedShipments, how many could be costed (had a rate on file) */
  expectedCostedShipments: number;
  expectedAmount: number;
  expectedComputedAt: Date;

  /** totalInvoiceAmount - expectedAmount; positive = courier billed more than expected */
  difference: number;

  status: InvoiceStatus;
  disputeReason: string;
  notes: string;

  /** The courier's own bill, as uploaded — kept for manual verification, never parsed. */
  billAttachment: IInvoiceAttachment | null;

  paidAmount: number;
  payments: IInvoicePayment[];

  /** Amounts the courier has credited back (e.g. after a resolved dispute); reduces what's owed. */
  creditNotes: IInvoiceCreditNote[];

  /** Multiple supporting documents (bills, emails, etc.) attached to this invoice. */
  billAttachments: IInvoiceAttachment[];

  // ── AWB-level reconciliation summary (denormalized from CourierInvoiceLine
  //    on every upload/resolve, so the list/detail views don't re-aggregate) ──
  linesUploadedAt: Date | null;
  lineCounts: {
    matched: number;
    rateMismatch: number;
    weightMismatch: number;
    unmatched: number;
    duplicate: number;
  };
  /** Sum of CourierInvoiceLine.billedAmount for this invoice, once lines are uploaded */
  linesBilledTotal: number;
  /** Sum of CourierInvoiceLine.expectedAmount (costed lines only) */
  linesExpectedTotal: number;

  createdBy: mongoose.Types.ObjectId;
  approvedBy: mongoose.Types.ObjectId | null;
  approvedAt: Date | null;

  createdAt: Date;
  updatedAt: Date;
}

const paymentSchema = new Schema<IInvoicePayment>(
  {
    amount: { type: Number, required: true, min: 0.01 },
    date: { type: Date, required: true },
    reference: { type: String, default: "", trim: true },
    bankName: { type: String, default: "", trim: true },
    recordedBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
    recordedAt: { type: Date, required: true },
  },
  { _id: false },
);

const creditNoteSchema = new Schema<IInvoiceCreditNote>(
  {
    amount: { type: Number, required: true, min: 0.01 },
    reason: { type: String, required: true, trim: true },
    reference: { type: String, default: "", trim: true },
    date: { type: Date, required: true },
    recordedBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
    recordedAt: { type: Date, required: true },
  },
  { _id: false },
);

const attachmentSchema = new Schema<IInvoiceAttachment>(
  {
    url: { type: String, required: true },
    name: { type: String, required: true },
    contentType: { type: String, required: true },
    size: { type: Number, required: true },
  },
  { _id: false },
);

const schema = new Schema<ICourierInvoice>(
  {
    courierSlug: { type: String, required: true, lowercase: true, trim: true },
    invoiceNumber: { type: String, required: true, trim: true },
    periodFrom: { type: Date, required: true },
    periodTo: { type: Date, required: true },

    shipmentsBilled: { type: Number, default: 0, min: 0 },

    baseFreight: { type: Number, required: true, min: 0 },
    fscAmount: { type: Number, default: 0, min: 0 },
    dphAmount: { type: Number, default: 0, min: 0 },
    otherCharges: { type: Number, default: 0, min: 0 },
    codCharges: { type: Number, default: 0, min: 0 },
    taxableAmount: { type: Number, required: true, min: 0 },
    discount: { type: Number, default: 0, min: 0 },

    taxType: { type: String, enum: TAX_TYPES, default: "intra" },
    cgstPercent: { type: Number, default: 9, min: 0, max: 100 },
    cgstAmount: { type: Number, default: 0, min: 0 },
    sgstPercent: { type: Number, default: 9, min: 0, max: 100 },
    sgstAmount: { type: Number, default: 0, min: 0 },
    igstPercent: { type: Number, default: 0, min: 0, max: 100 },
    igstAmount: { type: Number, default: 0, min: 0 },
    gstPercent: { type: Number, default: 18, min: 0, max: 100 },
    gstAmount: { type: Number, default: 0, min: 0 },

    roundOff: { type: Number, default: 0 },
    totalInvoiceAmount: { type: Number, required: true, min: 0 },

    expectedShipments: { type: Number, default: 0, min: 0 },
    expectedCostedShipments: { type: Number, default: 0, min: 0 },
    expectedAmount: { type: Number, default: 0, min: 0 },
    expectedComputedAt: { type: Date, default: () => new Date() },

    difference: { type: Number, default: 0 },

    status: { type: String, enum: INVOICE_STATUSES, default: "uploaded" },
    disputeReason: { type: String, default: "", trim: true },
    notes: { type: String, default: "", trim: true },
    billAttachment: { type: attachmentSchema, default: null },

    paidAmount: { type: Number, default: 0, min: 0 },
    payments: { type: [paymentSchema], default: [] },
    creditNotes: { type: [creditNoteSchema], default: [] },
    billAttachments: { type: [attachmentSchema], default: [] },

    linesUploadedAt: { type: Date, default: null },
    lineCounts: {
      matched: { type: Number, default: 0 },
      rateMismatch: { type: Number, default: 0 },
      weightMismatch: { type: Number, default: 0 },
      unmatched: { type: Number, default: 0 },
      duplicate: { type: Number, default: 0 },
    },
    linesBilledTotal: { type: Number, default: 0 },
    linesExpectedTotal: { type: Number, default: 0 },

    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
    approvedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    approvedAt: { type: Date, default: null },

    isDeleted: { type: Boolean, default: false },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true, collection: "demo_panel_courier_invoices" },
);

schema.index({ courierSlug: 1, invoiceNumber: 1 }, { unique: true });
schema.index({ courierSlug: 1, periodFrom: -1 });
schema.index({ status: 1 });

export const CourierInvoice = mongoose.model<ICourierInvoice>(
  "CourierInvoice",
  schema, "demo_panel_courier_invoices",
);
