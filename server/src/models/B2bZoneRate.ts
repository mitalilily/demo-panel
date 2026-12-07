import mongoose, { Schema, type Document } from "mongoose";

export interface IB2bZoneRate extends Document {
  _id: mongoose.Types.ObjectId;
  plan: string;
  originZone: mongoose.Types.ObjectId;
  destinationZone: mongoose.Types.ObjectId;
  courier: mongoose.Types.ObjectId;
  serviceProvider: string;
  ratePerKg: number;
  rtoRatePerKg: number;
  volumetricDivisor: number;
  effectiveFrom: Date;
  effectiveTo?: Date;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const b2bZoneRateSchema = new Schema<IB2bZoneRate>(
  {
    plan: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      default: "basic",
    },
    originZone: {
      type: Schema.Types.ObjectId,
      ref: "B2bZone",
      required: true,
    },
    destinationZone: {
      type: Schema.Types.ObjectId,
      ref: "B2bZone",
      required: true,
    },
    courier: {
      type: Schema.Types.ObjectId,
      ref: "Courier",
      required: true,
    },
    serviceProvider: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
    },
    ratePerKg: {
      type: Number,
      required: true,
      min: 0,
    },
    rtoRatePerKg: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
    },
    volumetricDivisor: {
      type: Number,
      default: 5000,
      min: 1,
    },
    effectiveFrom: {
      type: Date,
      required: true,
      default: Date.now,
    },
    effectiveTo: {
      type: Date,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  { timestamps: true },
);

b2bZoneRateSchema.index(
  { plan: 1, courier: 1, originZone: 1, destinationZone: 1 },
  { unique: true },
);
b2bZoneRateSchema.index({ isActive: 1, effectiveFrom: 1 });

export const B2bZoneRate = mongoose.model<IB2bZoneRate>(
  "B2bZoneRate",
  b2bZoneRateSchema, "demo_panel_b2b_zone_rates",
);
