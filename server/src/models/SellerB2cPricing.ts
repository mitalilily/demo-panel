import mongoose, { Schema, type Document } from "mongoose";
import {
  weightSlabSchema,
  zoneRateSchema,
  type IWeightSlab,
  type IZoneRate,
} from "./B2cPricing.js";

/**
 * Custom B2C pricing set by an admin for one seller. Same rate shape as
 * B2cPricing, but keyed by seller instead of plan. Only used while the
 * seller is on the "custom" plan.
 */
export interface ISellerB2cPricing extends Document {
  _id: mongoose.Types.ObjectId;
  user: mongoose.Types.ObjectId;
  courier: mongoose.Types.ObjectId;
  mode: "air" | "surface";
  isActive: boolean;
  otherCharges: number;
  weightSlabs: IWeightSlab[];
  zoneRates: IZoneRate[];
  createdAt: Date;
  updatedAt: Date;
}

const sellerB2cPricingSchema = new Schema<ISellerB2cPricing>(
  {
    user: { type: Schema.Types.ObjectId, ref: "User", required: true },
    courier: { type: Schema.Types.ObjectId, ref: "Courier", required: true },
    mode: { type: String, enum: ["air", "surface"], required: true },
    isActive: { type: Boolean, default: true },
    otherCharges: { type: Number, default: 0, min: 0 },
    weightSlabs: { type: [weightSlabSchema], default: [] },
    zoneRates: { type: [zoneRateSchema], default: [] },
  },
  { timestamps: true },
);

sellerB2cPricingSchema.index({ user: 1, courier: 1 }, { unique: true });

export const SellerB2cPricing = mongoose.model<ISellerB2cPricing>(
  "SellerB2cPricing",
  sellerB2cPricingSchema, "demo_panel_seller_b2c_pricing",
);
