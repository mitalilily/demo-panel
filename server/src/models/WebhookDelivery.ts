import mongoose, { Schema, type Document } from "mongoose";
import type { WebhookEventType } from "./Webhook.js";

export interface IWebhookDelivery extends Document {
  _id: mongoose.Types.ObjectId;
  webhookId: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  webhookDeliveryNumber?: string;
  event: WebhookEventType;
  url: string;
  payload: Record<string, unknown>;
  /** HTTP status code returned by the merchant endpoint */
  responseStatus?: number;
  responseBody?: string;
  /** Number of delivery attempts so far */
  attempts: number;
  /** Final delivery status */
  status: "pending" | "delivering" | "success" | "failed";
  leaseId?: string;
  leaseUntil?: Date;
  redeliveryOf?: mongoose.Types.ObjectId;
  attemptHistory: Array<{ attempt: number; at: Date; durationMs: number; status?: number; error?: string }>;
  /** When the next retry should happen (null if no retry needed) */
  nextRetryAt?: Date;
  error?: string;
  createdAt: Date;
  updatedAt: Date;
}

const webhookDeliverySchema = new Schema<IWebhookDelivery>(
  {
    webhookId: {
      type: Schema.Types.ObjectId,
      ref: "Webhook",
      required: true,
    },
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    webhookDeliveryNumber: {
      type: String,
      unique: true,
      sparse: true,
      trim: true,
      index: true,
    },
    event: {
      type: String,
      required: true,
    },
    url: {
      type: String,
      required: true,
    },
    payload: {
      type: Schema.Types.Mixed,
      required: true,
    },
    responseStatus: Number,
    responseBody: String,
    attempts: {
      type: Number,
      default: 0,
    },
    status: {
      type: String,
      enum: ["pending", "delivering", "success", "failed"],
      default: "pending",
    },
    nextRetryAt: Date,
    error: String,
    leaseId: String,
    leaseUntil: Date,
    redeliveryOf: { type: Schema.Types.ObjectId, ref: "WebhookDelivery" },
    attemptHistory: [{ _id: false, attempt: Number, at: Date, durationMs: Number, status: Number, error: String }],
  },
  { timestamps: true },
);

webhookDeliverySchema.index({ webhookId: 1, createdAt: -1 });
webhookDeliverySchema.index({ userId: 1, createdAt: -1 });
webhookDeliverySchema.index({ status: 1, nextRetryAt: 1 });
webhookDeliverySchema.index({ redeliveryOf: 1 }, { unique: true, partialFilterExpression: { redeliveryOf: { $type: "objectId" } } });

export const WebhookDelivery = mongoose.model<IWebhookDelivery>(
  "WebhookDelivery",
  webhookDeliverySchema, "demo_panel_webhook_deliveries",
);
