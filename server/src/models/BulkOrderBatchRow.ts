import mongoose, { Schema, type Document } from "mongoose";

export type BulkBatchRowStatus = "queued" | "processing" | "success" | "failed" | "cancelled";

export interface IBulkOrderBatchRow extends Document {
  _id: mongoose.Types.ObjectId;
  batchId: string;
  rowNumber: number;
  orderData: Record<string, any>;
  status: BulkBatchRowStatus;
  orderId?: string;
  clientOrderId?: string;
  awb?: string;
  error?: string;
  /** Set when the row booked on a courier other than the one chosen. */
  note?: string;
  attempts: number;
  claimToken?: string;
  createdAt: Date;
  updatedAt: Date;
}

const bulkOrderBatchRowSchema = new Schema<IBulkOrderBatchRow>(
  {
    batchId: {
      type: String,
      required: true,
      trim: true,
    },
    rowNumber: {
      type: Number,
      required: true,
    },
    orderData: {
      type: Schema.Types.Mixed,
      required: true,
    },
    status: {
      type: String,
      enum: ["queued", "processing", "success", "failed", "cancelled"],
      default: "queued",
    },
    orderId: { type: String, trim: true },
    clientOrderId: { type: String, trim: true },
    awb: { type: String, trim: true },
    error: { type: String, trim: true },
    note: { type: String, trim: true },
    attempts: { type: Number, default: 0 },
    // Stamped when a worker claims the row, so a chunk only ever processes the
    // rows it won — two workers claiming concurrently cannot collide.
    claimToken: { type: String },
  },
  { timestamps: true },
);

// Chunk selection: the queued rows of one batch, in upload order.
bulkOrderBatchRowSchema.index({ batchId: 1, status: 1, rowNumber: 1 });

// Reading back exactly what this worker just claimed.
bulkOrderBatchRowSchema.index({ claimToken: 1 });

// One row per position per batch. Also makes the data-move script safe to re-run.
bulkOrderBatchRowSchema.index({ batchId: 1, rowNumber: 1 }, { unique: true });

export const BulkOrderBatchRow = mongoose.model<IBulkOrderBatchRow>(
  "BulkOrderBatchRow",
  bulkOrderBatchRowSchema, "demo_panel_bulk_order_batch_rows",
);
