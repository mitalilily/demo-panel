import mongoose, { Schema, type Document } from "mongoose";

export interface IInvoiceCodOffset extends Document {
  _id: mongoose.Types.ObjectId;
  invoiceId: mongoose.Types.ObjectId;
  sellerId: mongoose.Types.ObjectId;
  codRemittanceId: mongoose.Types.ObjectId;
  amount: number;
  createdAt: Date;
}

const invoiceCodOffsetSchema = new Schema<IInvoiceCodOffset>(
  {
    invoiceId: {
      type: Schema.Types.ObjectId,
      ref: "BillingInvoice",
      required: true,
    },
    sellerId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    codRemittanceId: {
      type: Schema.Types.ObjectId,
      ref: "CodRemittance",
      required: true,
    },
    amount: {
      type: Number,
      required: true,
      min: 0,
    },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

invoiceCodOffsetSchema.index({ invoiceId: 1 });
invoiceCodOffsetSchema.index({ sellerId: 1 });
invoiceCodOffsetSchema.index({ codRemittanceId: 1, invoiceId: 1 }, { unique: true });

export const InvoiceCodOffset = mongoose.model<IInvoiceCodOffset>(
  "InvoiceCodOffset",
  invoiceCodOffsetSchema, "demo_panel_invoice_cod_offsets",
);
