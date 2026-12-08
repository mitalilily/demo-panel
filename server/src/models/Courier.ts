import mongoose, { Schema, type Document } from "mongoose";

export interface ICourier extends Document {
  _id: mongoose.Types.ObjectId;
  name: string;
  brandId?: mongoose.Types.ObjectId | null;
  serviceProvider: string;
  courierType: "manual" | "delivery";
  businessType: string[];
  isEnabled: boolean;
  logo: string | null;
  metaData: Record<string, unknown>;
  createdAt: Date;
  updatedAt: Date;
}

const courierSchema = new Schema<ICourier>(
  {
    brandId: { type: Schema.Types.ObjectId, ref: "CourierBrand", default: null, index: true },
    name: {
      type: String,
      required: true,
      trim: true,
    },
    serviceProvider: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
    },
    courierType: {
      type: String,
      enum: ["manual", "delivery"],
      required: true,
    },
    businessType: {
      type: [{ type: String, enum: ["b2c", "b2b"] }],
      default: ["b2c"],
    },
    isEnabled: {
      type: Boolean,
      default: true,
    },
    logo: {
      type: String,
      default: null,
    },
    metaData: {
      type: Schema.Types.Mixed,
      default: {},
    },
  },
  { timestamps: true },
);

courierSchema.index({ serviceProvider: 1 });

export const Courier = mongoose.model<ICourier>("Courier", courierSchema, "demo_panel_couriers");
