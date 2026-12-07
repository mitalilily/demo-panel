import mongoose, { Schema, type Document } from "mongoose";

export interface ICodPayoutCycle extends Document {
  _id: mongoose.Types.ObjectId;
  name: string;
  daysAfterDelivery: number;
  description?: string;
  isCustom: boolean;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const codPayoutCycleSchema = new Schema<ICodPayoutCycle>(
  {
    name: { type: String, required: true, trim: true, unique: true },
    daysAfterDelivery: { type: Number, required: true, min: 0 },
    description: { type: String, trim: true, maxlength: 240 },
    isCustom: { type: Boolean, default: false },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true },
);

codPayoutCycleSchema.index({ isActive: 1, daysAfterDelivery: 1 });

export const CodPayoutCycle = mongoose.model<ICodPayoutCycle>(
  "CodPayoutCycle",
  codPayoutCycleSchema, "demo_panel_cod_payout_cycles",
);
