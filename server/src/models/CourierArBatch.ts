import mongoose, { Schema, type Document } from "mongoose";

export const AR_BATCH_STATUSES = ["processing", "done", "error"] as const;
export type ArBatchStatus = (typeof AR_BATCH_STATUSES)[number];

export interface ICourierArBatch extends Document {
  _id: mongoose.Types.ObjectId;
  courierSlug: string;
  /** User-supplied label, e.g. "Delhivery COD – Nov 2025" */
  batchLabel: string;
  fileName: string;
  uploadedBy: mongoose.Types.ObjectId;
  totalRows: number;
  matchedCount: number;
  unmatchedCount: number;
  discrepancyCount: number;
  /** Sum of COD_AMOUNT across all rows */
  totalCodAmount: number;
  status: ArBatchStatus;
  errorMessage?: string;
  createdAt: Date;
  updatedAt: Date;
}

const schema = new Schema<ICourierArBatch>(
  {
    courierSlug: { type: String, required: true, trim: true },
    batchLabel: { type: String, required: true, trim: true },
    fileName: { type: String, required: true },
    uploadedBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
    totalRows: { type: Number, default: 0 },
    matchedCount: { type: Number, default: 0 },
    unmatchedCount: { type: Number, default: 0 },
    discrepancyCount: { type: Number, default: 0 },
    totalCodAmount: { type: Number, default: 0 },
    status: { type: String, enum: AR_BATCH_STATUSES, default: "processing" },
    errorMessage: { type: String },
  },
  { timestamps: true },
);

schema.index({ courierSlug: 1, createdAt: -1 });
schema.index({ uploadedBy: 1 });

export const CourierArBatch = mongoose.model<ICourierArBatch>(
  "CourierArBatch",
  schema, "demo_panel_courier_ar_batches",
);
