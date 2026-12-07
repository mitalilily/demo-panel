import mongoose, { Schema, type Document } from "mongoose";

export interface ITrackingEvent extends Document {
  _id: mongoose.Types.ObjectId;
  orderId: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  awb: string;
  statusCode: string;
  statusText: string;
  location?: string;
  remarks?: string;
  source: "webhook" | "admin" | "system" | "polling";
  rawPayload?: Record<string, unknown>;
  courierEventCode?: string;
  eventTimestamp?: Date;
  createdAt: Date;
}

const trackingEventSchema = new Schema<ITrackingEvent>(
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
    statusCode: {
      type: String,
      required: true,
      trim: true,
    },
    statusText: {
      type: String,
      required: true,
      trim: true,
    },
    location: {
      type: String,
      trim: true,
    },
    remarks: {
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
    courierEventCode: {
      type: String,
      trim: true,
    },
    eventTimestamp: {
      type: Date,
    },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

trackingEventSchema.index({ orderId: 1, createdAt: -1 });
trackingEventSchema.index({ awb: 1, createdAt: -1 });
trackingEventSchema.index({ userId: 1, createdAt: -1 });

export const TrackingEvent = mongoose.model<ITrackingEvent>(
  "TrackingEvent",
  trackingEventSchema, "demo_panel_tracking_events",
);
