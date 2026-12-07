import mongoose, { Schema, type Document } from "mongoose";

export const NDR_ACTIONS = ["reattempt", "rto", "reschedule"] as const;
export type NdrAction = (typeof NDR_ACTIONS)[number];

export interface INdrEvent extends Document {
  _id: mongoose.Types.ObjectId;
  orderId: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  awb: string;
  status: string;
  reason: string;
  remarks?: string;
  nextAction?: NdrAction;
  location?: string;
  attemptDate?: Date;
  attemptCount: number;
  actionTaken?: NdrAction;
  actionTakenAt?: Date;
  actionResult?: string;
  source: "webhook" | "admin" | "system" | "polling";
  rawPayload?: Record<string, unknown>;
  createdAt: Date;
}

const ndrEventSchema = new Schema<INdrEvent>(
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
    reason: {
      type: String,
      required: true,
      trim: true,
    },
    remarks: {
      type: String,
      trim: true,
    },
    nextAction: {
      type: String,
      enum: NDR_ACTIONS,
    },
    location: {
      type: String,
      trim: true,
    },
    attemptDate: {
      type: Date,
    },
    attemptCount: {
      type: Number,
      default: 1,
    },
    actionTaken: {
      type: String,
      enum: NDR_ACTIONS,
    },
    actionTakenAt: {
      type: Date,
    },
    actionResult: {
      type: String,
      trim: true,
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

ndrEventSchema.index({ orderId: 1, createdAt: -1 });
ndrEventSchema.index({ userId: 1, createdAt: -1 });
ndrEventSchema.index({ awb: 1 });

export const NdrEvent = mongoose.model<INdrEvent>(
  "NdrEvent",
  ndrEventSchema, "demo_panel_ndr_events",
);
