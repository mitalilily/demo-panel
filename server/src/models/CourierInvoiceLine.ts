import mongoose, { Schema, type Document } from "mongoose";

/**
 * AWB-level reconciliation: one row per shipment on a courier's invoice
 * (CourierInvoice), matched against our own Order record. Uploaded from the
 * courier's shipment-level CSV/XLSX export (see courierBilling.ts
 * uploadInvoiceLines) — not the same as the invoice's aggregate totals,
 * which come from the admin-entered summary fields on CourierInvoice.
 */
export const LINE_MATCH_STATUSES = ["matched", "rate_mismatch", "weight_mismatch", "unmatched", "duplicate"] as const;
export type LineMatchStatus = (typeof LINE_MATCH_STATUSES)[number];

export interface ICourierInvoiceLine extends Document {
  _id: mongoose.Types.ObjectId;
  invoiceId: mongoose.Types.ObjectId;
  courierSlug: string;

  awbNumber: string;
  /** As stated in the courier's file */
  billedAmount: number;
  billedWeight: number | null;
  billedZone: string | null;

  /** The order we matched this AWB to, or null when no order has this AWB */
  orderId: mongoose.Types.ObjectId | null;
  orderNumber: string | null;
  /** Our computed cost for this shipment (incl. GST), or null when no rate is on file */
  expectedAmount: number | null;
  ourWeight: number | null;
  ourZone: string | null;

  matchStatus: LineMatchStatus;
  /** billedAmount - expectedAmount; 0 when expectedAmount is null */
  discrepancyAmount: number;

  resolved: boolean;
  resolvedBy: mongoose.Types.ObjectId | null;
  resolvedAt: Date | null;
  notes: string;

  createdAt: Date;
  updatedAt: Date;
}

const schema = new Schema<ICourierInvoiceLine>(
  {
    invoiceId: { type: Schema.Types.ObjectId, ref: "CourierInvoice", required: true },
    courierSlug: { type: String, required: true, lowercase: true, trim: true },

    awbNumber: { type: String, required: true, trim: true },
    billedAmount: { type: Number, required: true, min: 0 },
    billedWeight: { type: Number, default: null },
    billedZone: { type: String, default: null },

    orderId: { type: Schema.Types.ObjectId, ref: "Order", default: null },
    orderNumber: { type: String, default: null },
    expectedAmount: { type: Number, default: null },
    ourWeight: { type: Number, default: null },
    ourZone: { type: String, default: null },

    matchStatus: { type: String, enum: LINE_MATCH_STATUSES, required: true },
    discrepancyAmount: { type: Number, default: 0 },

    resolved: { type: Boolean, default: false },
    resolvedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    resolvedAt: { type: Date, default: null },
    notes: { type: String, default: "", trim: true },
  },
  { timestamps: true, collection: "demo_panel_courier_invoice_lines" },
);

schema.index({ invoiceId: 1, matchStatus: 1 });
schema.index({ courierSlug: 1, awbNumber: 1 });
schema.index({ orderId: 1 }, { sparse: true });

export const CourierInvoiceLine = mongoose.model<ICourierInvoiceLine>(
  "CourierInvoiceLine",
  schema, "demo_panel_courier_invoice_lines",
);
