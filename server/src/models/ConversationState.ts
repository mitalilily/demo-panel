import mongoose, { Schema, Document } from "mongoose";

export type ConversationStep =
  | "awaiting_address"
  | "awaiting_reschedule"
  | "awaiting_cancel_confirm";

export interface IConversationState extends Document {
  phone: string;
  orderId: string;
  orderObjectId: mongoose.Types.ObjectId;
  sellerId: mongoose.Types.ObjectId;
  step: ConversationStep;
  expiresAt: Date;
}

const schema = new Schema<IConversationState>(
  {
    phone:         { type: String, required: true },
    orderId:       { type: String, required: true },
    orderObjectId: { type: Schema.Types.ObjectId, required: true, ref: "Order" },
    sellerId:      { type: Schema.Types.ObjectId, required: true },
    step: {
      type: String,
      enum: ["awaiting_address", "awaiting_reschedule", "awaiting_cancel_confirm"],
      required: true,
    },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true },
);

// TTL — MongoDB removes state after the 24h Meta messaging window
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
// One active conversation per phone at a time
schema.index({ phone: 1 }, { unique: true });

export const ConversationState = mongoose.model<IConversationState>("ConversationState", schema, "demo_panel_conversationstates");
