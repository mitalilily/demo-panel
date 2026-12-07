import mongoose, { Schema, type Document } from "mongoose";

export const WA_STATUSES = [
  "pickup",
  "out_for_delivery",
  "cod_reminder",
  "ndr",
  "action_required",
  "delivered",
  "rto_warning",
] as const;

export type WaStatus = (typeof WA_STATUSES)[number];

export interface IWhatsappSettings extends Document {
  _id: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  enabled: boolean;
  brandName: string;
  phoneNumberId: string;
  enabledStatuses: WaStatus[];
  pricePerMessage: number;
  activatedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const whatsappSettingsSchema = new Schema<IWhatsappSettings>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, unique: true },
    enabled: { type: Boolean, default: false },
    brandName: { type: String, trim: true, maxlength: 100 },
    phoneNumberId: { type: String, trim: true, default: "" },
    enabledStatuses: {
      type: [String],
      enum: WA_STATUSES,
      default: [...WA_STATUSES],
    },
    pricePerMessage: { type: Number, default: 0.99 },
    activatedAt: { type: Date },
  },
  { timestamps: true },
);


export const WhatsappSettings = mongoose.model<IWhatsappSettings>(
  "WhatsappSettings",
  whatsappSettingsSchema, "demo_panel_whatsapp_settings",
);
