import mongoose, { Schema, type Document } from "mongoose";

export interface IWeightSlab {
  minWeight: number;
  maxWeight: number | null;
}

export interface ISlabRate {
  forward: number;
  rto: number;
  codCharges: number;
  codPercent: number;
  /** GST % added on top of freight + COD + other charges at booking. Fixed at 18%. */
  taxPercent: number;
}

export interface ITailRate {
  stepWeight: number;
  forward: number;
  rto: number;
}

export interface IZoneRate {
  zone: mongoose.Types.ObjectId;
  slabRates: ISlabRate[];
  tailRate?: ITailRate;
}

export interface IB2cPricing extends Document {
  _id: mongoose.Types.ObjectId;
  courier: mongoose.Types.ObjectId;
  plan: string;
  mode: "air" | "surface";
  isActive: boolean;
  otherCharges: number;
  weightSlabs: IWeightSlab[];
  zoneRates: IZoneRate[];
  createdAt: Date;
  updatedAt: Date;
}

export const weightSlabSchema = new Schema<IWeightSlab>(
  {
    minWeight: { type: Number, required: true, min: 0 },
    maxWeight: { type: Number, default: null },
  },
  { _id: false },
);

const slabRateSchema = new Schema<ISlabRate>(
  {
    forward: { type: Number, required: true, min: 0 },
    rto: { type: Number, required: true, min: 0 },
    codCharges: { type: Number, default: 0, min: 0 },
    codPercent: { type: Number, default: 0, min: 0, max: 100 },
    taxPercent: { type: Number, default: 18, set: () => 18 },
  },
  { _id: false },
);

const tailRateSchema = new Schema<ITailRate>(
  {
    stepWeight: { type: Number, default: 0, min: 0 },
    forward: { type: Number, default: 0, min: 0 },
    rto: { type: Number, default: 0, min: 0 },
  },
  { _id: false },
);

export const zoneRateSchema = new Schema<IZoneRate>(
  {
    zone: { type: Schema.Types.ObjectId, ref: "B2cZone", required: true },
    slabRates: { type: [slabRateSchema], default: [] },
    tailRate: { type: tailRateSchema, default: undefined },
  },
  { _id: false },
);

const b2cPricingSchema = new Schema<IB2cPricing>(
  {
    courier: { type: Schema.Types.ObjectId, ref: "Courier", required: true },
    plan: { type: String, required: true, trim: true, lowercase: true },
    mode: { type: String, enum: ["air", "surface"], required: true },
    isActive: { type: Boolean, default: true },
    otherCharges: { type: Number, default: 0, min: 0 },
    weightSlabs: { type: [weightSlabSchema], default: [] },
    zoneRates: { type: [zoneRateSchema], default: [] },
  },
  { timestamps: true },
);

b2cPricingSchema.index({ courier: 1, plan: 1, mode: 1 }, { unique: true });

export const B2cPricing = mongoose.model<IB2cPricing>(
  "B2cPricing",
  b2cPricingSchema, "demo_panel_b2c_pricing",
);
