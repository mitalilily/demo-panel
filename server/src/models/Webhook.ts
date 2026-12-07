import mongoose, { Schema, type Document } from "mongoose";

export const WEBHOOK_EVENTS = [
  "order.created",
  "order.booked",
  "order.pickup_initiated",
  "order.shipped",
  "order.in_transit",
  "order.out_for_delivery",
  "order.delivered",
  "order.ndr",
  "order.rto_initiated",
  "order.rto_in_transit",
  "order.rto_delivered",
  "order.cancelled",
  "order.lost",
] as const;

export type WebhookEventType = (typeof WEBHOOK_EVENTS)[number];

export interface IWebhook extends Document {
  _id: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  webhookNumber?: string;
  url: string;
  secret: string;
  events: WebhookEventType[];
  isActive: boolean;
  description?: string;
  createdAt: Date;
  updatedAt: Date;
}

const webhookSchema = new Schema<IWebhook>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    webhookNumber: {
      type: String,
      unique: true,
      sparse: true,
      trim: true,
      index: true,
    },
    url: {
      type: String,
      required: true,
      trim: true,
    },
    secret: {
      type: String,
      required: true,
      trim: true,
    },
    events: {
      type: [String],
      required: true,
      enum: WEBHOOK_EVENTS,
      validate: [(v: string[]) => v.length > 0, "At least one event is required"],
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    description: {
      type: String,
      trim: true,
    },
  },
  { timestamps: true },
);

webhookSchema.index({ userId: 1, isActive: 1 });
webhookSchema.index({ userId: 1, url: 1 }, { unique: true });

export const Webhook = mongoose.model<IWebhook>("Webhook", webhookSchema, "demo_panel_webhooks");
