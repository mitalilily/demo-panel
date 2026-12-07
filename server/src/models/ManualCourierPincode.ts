import mongoose, { Schema, type Document } from "mongoose";

export interface IManualCourierPincode extends Document {
  _id: mongoose.Types.ObjectId;
  courier: mongoose.Types.ObjectId;
  pincode: string;
  city: string;
  state: string;
  isActive: boolean;
  importBatch: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const manualCourierPincodeSchema = new Schema<IManualCourierPincode>(
  {
    courier: {
      type: Schema.Types.ObjectId,
      ref: "Courier",
      required: true,
    },
    pincode: {
      type: String,
      required: true,
      trim: true,
      match: /^\d{6}$/,
    },
    city: {
      type: String,
      default: "",
      trim: true,
    },
    state: {
      type: String,
      default: "",
      trim: true,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    importBatch: {
      type: String,
      default: null,
    },
  },
  { timestamps: true },
);

manualCourierPincodeSchema.index({ courier: 1, pincode: 1 }, { unique: true });
manualCourierPincodeSchema.index({ courier: 1, isActive: 1 });
manualCourierPincodeSchema.index({ pincode: 1, isActive: 1 });
manualCourierPincodeSchema.index({ importBatch: 1 });

export const ManualCourierPincode = mongoose.model<IManualCourierPincode>(
  "ManualCourierPincode",
  manualCourierPincodeSchema, "demo_panel_manual_courier_pincodes",
);
