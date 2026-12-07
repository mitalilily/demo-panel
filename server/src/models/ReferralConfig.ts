import mongoose, { Schema, type Document } from "mongoose";

export interface ICommissionType {
  enabled: boolean;
  rate: number;
  commissionUnit: "percent" | "inr";
}

export interface IReferralConfig extends Document {
  _id: mongoose.Types.ObjectId;
  perOrderCommission: ICommissionType;
  perReferralCommission: ICommissionType;
  billingCommission: ICommissionType;
  updatedAt: Date;
}

const commissionTypeSchema = new Schema<ICommissionType>(
  {
    enabled: { type: Boolean, default: false },
    rate: { type: Number, default: 0, min: 0 },
    commissionUnit: { type: String, enum: ["percent", "inr"], default: "percent" },
  },
  { _id: false },
);

const referralConfigSchema = new Schema<IReferralConfig>(
  {
    perOrderCommission: { type: commissionTypeSchema, default: () => ({ enabled: false, rate: 0, commissionUnit: "percent" }) },
    perReferralCommission: { type: commissionTypeSchema, default: () => ({ enabled: false, rate: 0, commissionUnit: "percent" }) },
    billingCommission: { type: commissionTypeSchema, default: () => ({ enabled: false, rate: 0, commissionUnit: "percent" }) },
  },
  { timestamps: true },
);

export const ReferralConfig =
  (mongoose.models.ReferralConfig as mongoose.Model<IReferralConfig>) ||
  mongoose.model<IReferralConfig>("ReferralConfig", referralConfigSchema, "demo_panel_referralconfigs");

export default ReferralConfig;
