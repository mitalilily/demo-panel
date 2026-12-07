import mongoose, { Schema, type Document } from "mongoose";

export interface IB2bPincodeFlags {
  isOda: boolean;
  isRemote: boolean;
  isMall: boolean;
  isSez: boolean;
  isCsd: boolean;
  isAirport: boolean;
  isHighSecurity: boolean;
}

export interface IB2bPincode extends Document {
  _id: mongoose.Types.ObjectId;
  pincode: string;
  city: string;
  state: string;
  zone: mongoose.Types.ObjectId;
  courier: mongoose.Types.ObjectId;
  serviceProvider: string;
  flags: IB2bPincodeFlags;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const b2bPincodeFlagsSchema = new Schema<IB2bPincodeFlags>(
  {
    isOda: { type: Boolean, default: false },
    isRemote: { type: Boolean, default: false },
    isMall: { type: Boolean, default: false },
    isSez: { type: Boolean, default: false },
    isCsd: { type: Boolean, default: false },
    isAirport: { type: Boolean, default: false },
    isHighSecurity: { type: Boolean, default: false },
  },
  { _id: false },
);

const b2bPincodeSchema = new Schema<IB2bPincode>(
  {
    pincode: {
      type: String,
      required: true,
      trim: true,
      match: /^\d{6}$/,
    },
    city: {
      type: String,
      required: true,
      trim: true,
    },
    state: {
      type: String,
      required: true,
      trim: true,
    },
    zone: {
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
    flags: {
      type: b2bPincodeFlagsSchema,
      default: () => ({}),
    },
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  { timestamps: true },
);

b2bPincodeSchema.index({ pincode: 1, courier: 1 }, { unique: true });
b2bPincodeSchema.index({ serviceProvider: 1 });
b2bPincodeSchema.index({ zone: 1 });

export const B2bPincode = mongoose.model<IB2bPincode>(
  "B2bPincode",
  b2bPincodeSchema, "demo_panel_b2b_pincodes",
);
