import mongoose, { Schema, type Document } from "mongoose";

export const AR_MATCH_STATUSES = ["matched", "unmatched", "amount_discrepancy"] as const;
export type ArMatchStatus = (typeof AR_MATCH_STATUSES)[number];

export const AR_REMITTANCE_STATUSES = ["pending", "remitted"] as const;
export type ArRemittanceStatus = (typeof AR_REMITTANCE_STATUSES)[number];

export interface ICourierArEntry extends Document {
  _id: mongoose.Types.ObjectId;
  batchId: mongoose.Types.ObjectId;
  courierSlug: string;

  // ── Raw CSV columns ──
  awbNumber: string;
  deliveryDate: Date | null;
  courierCodAmount: number;
  dueRemittanceDate: Date | null;
  actualRemittanceDate: Date | null;
  bankName: string;
  bankReferenceNo: string;
  totalBatchAmount: number;
  invoiceDate: Date | null;
  transactionMode: string;
  mpId: string;

  // ── Derived / matched fields ──
  orderId: mongoose.Types.ObjectId | null;
  ourCodAmount: number | null;
  matchStatus: ArMatchStatus;
  remittanceStatus: ArRemittanceStatus;

  // ── Resolution ──
  resolvedAt: Date | null;
  resolvedBy: mongoose.Types.ObjectId | null;
  notes: string;

  createdAt: Date;
  updatedAt: Date;
}

const schema = new Schema<ICourierArEntry>(
  {
    batchId: { type: Schema.Types.ObjectId, ref: "CourierArBatch", required: true },
    courierSlug: { type: String, required: true },

    awbNumber: { type: String, required: true, trim: true },
    deliveryDate: { type: Date, default: null },
    courierCodAmount: { type: Number, required: true },
    dueRemittanceDate: { type: Date, default: null },
    actualRemittanceDate: { type: Date, default: null },
    bankName: { type: String, default: "", trim: true },
    bankReferenceNo: { type: String, default: "", trim: true },
    totalBatchAmount: { type: Number, default: 0 },
    invoiceDate: { type: Date, default: null },
    transactionMode: { type: String, default: "", trim: true },
    mpId: { type: String, default: "", trim: true },

    orderId: { type: Schema.Types.ObjectId, ref: "Order", default: null },
    ourCodAmount: { type: Number, default: null },
    matchStatus: { type: String, enum: AR_MATCH_STATUSES, required: true },
    remittanceStatus: { type: String, enum: AR_REMITTANCE_STATUSES, required: true },

    resolvedAt: { type: Date, default: null },
    resolvedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    notes: { type: String, default: "", trim: true },
  },
  { timestamps: true },
);

schema.index({ batchId: 1, matchStatus: 1 });
schema.index({ batchId: 1, remittanceStatus: 1 });
schema.index({ awbNumber: 1 });
schema.index({ orderId: 1 }, { sparse: true });

export const CourierArEntry = mongoose.model<ICourierArEntry>(
  "CourierArEntry",
  schema, "demo_panel_courier_ar_entries",
);
