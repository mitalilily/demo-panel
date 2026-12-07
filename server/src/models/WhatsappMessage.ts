import mongoose, { Schema, type Document } from "mongoose";

export type WaMessageStatus = "sent" | "delivered" | "read" | "failed";

export interface IWhatsappMessage extends Document {
  _id: mongoose.Types.ObjectId;
  sellerId: mongoose.Types.ObjectId;
  orderId: mongoose.Types.ObjectId;
  orderDisplayId: string;
  buyerPhone: string;
  buyerName: string;
  productName: string;
  templateName: string;
  status: WaMessageStatus;
  waMessageId?: string;
  errorMessage?: string;
  cost: number;
  sentAt?: Date;
  deliveredAt?: Date;
  readAt?: Date;
  failedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const whatsappMessageSchema = new Schema<IWhatsappMessage>(
  {
    sellerId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    orderId: { type: Schema.Types.ObjectId, ref: "Order", required: true },
    orderDisplayId: { type: String, required: true },
    buyerPhone: { type: String, required: true },
    buyerName: { type: String, default: "" },
    productName: { type: String, default: "" },
    templateName: { type: String, required: true },
    status: { type: String, enum: ["sent", "delivered", "read", "failed"], default: "sent" },
    waMessageId: { type: String, sparse: true, index: true },
    errorMessage: { type: String },
    cost: { type: Number, default: 0.99 },
    sentAt: { type: Date },
    deliveredAt: { type: Date },
    readAt: { type: Date },
    failedAt: { type: Date },
  },
  { timestamps: true },
);

whatsappMessageSchema.index({ sellerId: 1, createdAt: -1 });
whatsappMessageSchema.index({ waMessageId: 1 }, { sparse: true });

export const WhatsappMessage = mongoose.model<IWhatsappMessage>(
  "WhatsappMessage",
  whatsappMessageSchema, "demo_panel_whatsapp_messages",
);
