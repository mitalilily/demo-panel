import mongoose, { Schema, type Document } from "mongoose";

export const RTO_PHASES = ["initiated", "in_transit", "delivered"] as const;
export type RtoPhase = (typeof RTO_PHASES)[number];

export interface IRtoEvent extends Document {
  _id: mongoose.Types.ObjectId;
  orderId: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  awb: string;
  status: string;
  phase: RtoPhase;
  reason?: string;
  remarks?: string;
  rtoCharges?: number;
  source: "webhook" | "admin" | "system" | "polling";
  rawPayload?: Record<string, unknown>;
  createdAt: Date;
}

const rtoEventSchema = new Schema<IRtoEvent>(
  {
    orderId: {
      type: Schema.Types.ObjectId,
      ref: "Order",
      required: true,
    },
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    awb: {
      type: String,
      required: true,
      trim: true,
    },
    status: {
      type: String,
      required: true,
      trim: true,
    },
    phase: {
      type: String,
      required: true,
      enum: RTO_PHASES,
    },
    reason: {
      type: String,
      trim: true,
    },
    remarks: {
      type: String,
      trim: true,
    },
    rtoCharges: {
      type: Number,
    },
    source: {
      type: String,
      required: true,
      enum: ["webhook", "admin", "system", "polling"],
    },
    rawPayload: {
      type: Schema.Types.Mixed,
    },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

rtoEventSchema.index({ orderId: 1, createdAt: -1 });
rtoEventSchema.index({ userId: 1, createdAt: -1 });
rtoEventSchema.index({ awb: 1 });

export const RtoEvent = mongoose.model<IRtoEvent>(
  "RtoEvent",
  rtoEventSchema, "demo_panel_rto_events",
);
