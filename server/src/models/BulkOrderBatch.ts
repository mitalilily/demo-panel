import mongoose, { Schema, type Document } from "mongoose";

export type BulkBatchStatus = "queued" | "processing" | "completed" | "partial" | "failed" | "cancelled";
/** Label PDFs are built after booking finishes; absent on batches from before this was tracked. */
export type BulkBatchLabelsStatus = "pending" | "building" | "done";

export interface IBulkOrderBatch extends Document {
  _id: mongoose.Types.ObjectId;
  batchId: string;
  userId: mongoose.Types.ObjectId;
  flow: "B2C" | "B2B";
  fileName?: string;
  isReferral?: boolean;
  status: BulkBatchStatus;
  totalOrders: number;
  processedCount: number;
  successCount: number;
  failedCount: number;
  lastChunkAt?: Date;
  labelsStatus?: BulkBatchLabelsStatus;
  labelsBuilt?: number;
  labelsTotal?: number;
  createdAt: Date;
  updatedAt: Date;
}

const bulkOrderBatchSchema = new Schema<IBulkOrderBatch>(
  {
    batchId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      index: true,
    },
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    flow: {
      type: String,
      enum: ["B2C", "B2B"],
      required: true,
    },
    fileName: {
      type: String,
      trim: true,
    },
    isReferral: {
      type: Boolean,
      default: false,
    },
    status: {
      type: String,
      enum: ["queued", "processing", "completed", "partial", "failed", "cancelled"],
      default: "queued",
      index: true,
    },
    totalOrders: {
      type: Number,
      required: true,
      default: 0,
    },
    processedCount: {
      type: Number,
      default: 0,
    },
    successCount: {
      type: Number,
      default: 0,
    },
    failedCount: {
      type: Number,
      default: 0,
    },
    // Stamped each time this batch is served a chunk. Chunk selection picks the
    // least-recently-served batch so one large upload cannot starve the others.
    lastChunkAt: {
      type: Date,
    },
    labelsStatus: {
      type: String,
      enum: ["pending", "building", "done"],
    },
    labelsBuilt: {
      type: Number,
    },
    labelsTotal: {
      type: Number,
    },
  },
  { timestamps: true },
);

bulkOrderBatchSchema.index({ userId: 1, createdAt: -1 });
// Serves the round-robin chunk selection: least-recently-served active batch first.
bulkOrderBatchSchema.index({ status: 1, lastChunkAt: 1, createdAt: 1 });

export const BulkOrderBatch = mongoose.model<IBulkOrderBatch>(
  "BulkOrderBatch",
  bulkOrderBatchSchema, "demo_panel_bulk_order_batches",
);
