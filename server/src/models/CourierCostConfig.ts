import mongoose, { Schema, type Document } from "mongoose";

export const B2C_ZONES = ["WITHIN_CITY", "WITHIN_REGION", "METRO_TO_METRO", "ROI", "SPECIAL_ZONE"] as const;
export type B2CZone = (typeof B2C_ZONES)[number];

export interface ICourierCostSlab {
  maxGrams: number;
  /** When set, this slab applies only to that zone. Absent = applies to all zones (universal fallback). */
  zone?: B2CZone;
  forward: number;
  rto: number;
}

export interface ICourierCostConfig extends Document {
  _id: mongoose.Types.ObjectId;
  serviceProvider: string;
  slabs: ICourierCostSlab[];
  cod: {
    flat: number;
    percent: number;
  };
  /** GST rate (%) the courier charges us. Defaults to 18. Used in P&L to make both sides comparable. */
  gstPercent: number;
  updatedBy?: string;
  createdAt: Date;
  updatedAt: Date;
}

const slabSchema = new Schema<ICourierCostSlab>(
  {
    maxGrams: { type: Number, required: true, min: 1 },
    zone: { type: String, enum: [...B2C_ZONES], default: undefined },
    forward: { type: Number, required: true, min: 0 },
    rto: { type: Number, required: true, min: 0 },
  },
  { _id: false },
);

const schema = new Schema<ICourierCostConfig>(
  {
    serviceProvider: { type: String, required: true, lowercase: true, trim: true, unique: true },
    slabs: { type: [slabSchema], default: [] },
    cod: {
      flat: { type: Number, default: 0, min: 0 },
      percent: { type: Number, default: 0, min: 0 },
    },
    gstPercent: { type: Number, default: 18, min: 0, max: 100 },
    updatedBy: { type: String },
  },
  { timestamps: true, collection: "demo_panel_courier_cost_configs" },
);

export const CourierCostConfig = mongoose.model<ICourierCostConfig>(
  "CourierCostConfig",
  schema, "demo_panel_courier_cost_configs",
);
