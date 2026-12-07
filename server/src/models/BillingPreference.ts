import mongoose, { Schema, type Document } from "mongoose";

export enum BillingFrequency {
  WEEKLY = "weekly",
  MONTHLY = "monthly",
  MANUAL = "manual",
  CUSTOM = "custom",
}

export interface IBillingPreference extends Document {
  _id: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  frequency: BillingFrequency;
  autoGenerate: boolean;
  gstInvoiceEnabled: boolean;
  customFrequencyDays?: number;
  createdAt: Date;
  updatedAt: Date;
}

const billingPreferenceSchema = new Schema<IBillingPreference>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      unique: true,
    },
    frequency: {
      type: String,
      required: true,
      enum: Object.values(BillingFrequency),
      default: BillingFrequency.WEEKLY,
    },
    autoGenerate: {
      type: Boolean,
      default: true,
    },
    gstInvoiceEnabled: {
      type: Boolean,
      default: false,
    },
    customFrequencyDays: {
      type: Number,
      min: 1,
      max: 90,
    },
  },
  { timestamps: true },
);


export const BillingPreference = mongoose.model<IBillingPreference>(
  "BillingPreference",
  billingPreferenceSchema, "demo_panel_billing_preferences",
);
