import mongoose, { Schema, type Document } from "mongoose";

export enum InvoiceStatus {
  GENERATED = "generated",
  VOID = "void",
}

export const INVOICE_STATUSES = Object.values(InvoiceStatus);

export enum InvoiceType {
  WEEKLY = "weekly",
  MONTHLY_SUMMARY = "monthly_summary",
  MANUAL = "manual",
}

/** Seller details as they were when the invoice was issued — the PDF and both dashboards read from this. */
export interface IInvoiceSeller {
  name?: string;
  businessName?: string;
  merchantId?: string;
  email?: string;
  phone?: string;
  address?: string;
  city?: string;
  state?: string;
  pincode?: string;
  gstin?: string;
  pan?: string;
  cin?: string;
}

export interface IBillingInvoice extends Document {
  _id: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  invoiceNumber: string;
  periodStart: Date;
  periodEnd: Date;
  status: InvoiceStatus;
  type: InvoiceType;
  seller?: IInvoiceSeller;

  // Amounts
  taxableValue: number;
  cgst: number;
  sgst: number;
  igst: number;
  gstRate: number;
  totalAmount: number;

  // Order count & references
  orderCount: number;
  orderNumbers: string[];

  // Documents
  pdfUrl?: string;
  csvUrl?: string;

  remarks?: string;

  createdAt: Date;
  updatedAt: Date;
}

const billingInvoiceSchema = new Schema<IBillingInvoice>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    invoiceNumber: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    periodStart: { type: Date, required: true },
    periodEnd: { type: Date, required: true },
    status: {
      type: String,
      required: true,
      enum: INVOICE_STATUSES,
      default: InvoiceStatus.GENERATED,
    },
    type: {
      type: String,
      required: true,
      enum: Object.values(InvoiceType),
      default: InvoiceType.MANUAL,
    },
    seller: {
      name: { type: String, trim: true },
      businessName: { type: String, trim: true },
      merchantId: { type: String, trim: true },
      email: { type: String, trim: true },
      phone: { type: String, trim: true },
      address: { type: String, trim: true },
      city: { type: String, trim: true },
      state: { type: String, trim: true },
      pincode: { type: String, trim: true },
      gstin: { type: String, trim: true },
      pan: { type: String, trim: true },
      cin: { type: String, trim: true },
    },

    taxableValue: { type: Number, required: true, default: 0 },
    cgst: { type: Number, required: true, default: 0 },
    sgst: { type: Number, required: true, default: 0 },
    igst: { type: Number, required: true, default: 0 },
    gstRate: { type: Number, required: true, default: 18 },
    totalAmount: { type: Number, required: true, default: 0 },

    orderCount: { type: Number, required: true, default: 0 },
    orderNumbers: { type: [String], default: [] },

    remarks: { type: String, trim: true },

    pdfUrl: { type: String, trim: true },
    csvUrl: { type: String, trim: true },
  },
  { timestamps: true },
);

billingInvoiceSchema.index({ userId: 1, createdAt: -1 });
billingInvoiceSchema.index({ userId: 1, periodEnd: -1 });
// One live invoice per seller per period — a voided one can be regenerated.
billingInvoiceSchema.index(
  { userId: 1, periodStart: 1, periodEnd: 1 },
  { unique: true, partialFilterExpression: { status: InvoiceStatus.GENERATED } },
);

export const BillingInvoice = mongoose.model<IBillingInvoice>(
  "BillingInvoice",
  billingInvoiceSchema, "demo_panel_billing_invoices",
);
