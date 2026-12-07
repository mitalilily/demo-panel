import mongoose, { Schema, type Document } from "mongoose";

// ── Interface ──

export interface ILabelSettings extends Document {
  _id: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;

  templateId: string;
  labelSize: "4x6" | "4x4" | "A4";
  a4LabelsPerPage: 2 | 4;

  // Common settings
  showLogo: boolean;
  logoUrl?: string;
  hideCustomerMobile: boolean;
  hideCustomerOrderBarcode: boolean;

  // Warehouse settings
  hideGstNumber: boolean;
  hidePickupAddress: boolean;
  hideRtoAddress: boolean;
  hideRtoName: boolean;
  hidePickupMobile: boolean;
  hideRtoMobile: boolean;
  hidePickupName: boolean;

  // Product detail settings
  hideHsn: boolean;
  hideSku: boolean;
  hideQty: boolean;
  hideTotalAmount: boolean;
  hideOrderAmount: boolean;
  hideProduct: boolean;

  createdAt: Date;
  updatedAt: Date;
}

// ── Schema ──

const labelSettingsSchema = new Schema<ILabelSettings>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      unique: true,
    },

    templateId: {
      type: String,
      enum: Array.from({ length: 31 }, (_, index) => `template-${String(index + 1).padStart(2, "0")}`),
      default: "template-01",
    },
    labelSize: {
      type: String,
      enum: ["4x6", "4x4", "A4"],
      default: "4x6",
    },
    a4LabelsPerPage: {
      type: Number,
      enum: [2, 4],
      default: 2,
    },

    // Common
    showLogo: { type: Boolean, default: true },
    logoUrl: { type: String, trim: true },
    hideCustomerMobile: { type: Boolean, default: true },
    hideCustomerOrderBarcode: { type: Boolean, default: false },

    // Warehouse
    hideGstNumber: { type: Boolean, default: false },
    hidePickupAddress: { type: Boolean, default: true },
    hideRtoAddress: { type: Boolean, default: false },
    hideRtoName: { type: Boolean, default: false },
    hidePickupMobile: { type: Boolean, default: false },
    hideRtoMobile: { type: Boolean, default: true },
    hidePickupName: { type: Boolean, default: false },

    // Product details
    hideHsn: { type: Boolean, default: false },
    hideSku: { type: Boolean, default: true },
    hideQty: { type: Boolean, default: true },
    hideTotalAmount: { type: Boolean, default: true },
    hideOrderAmount: { type: Boolean, default: true },
    hideProduct: { type: Boolean, default: false },
  },
  { timestamps: true },
);


export const LabelSettings = mongoose.model<ILabelSettings>(
  "LabelSettings",
  labelSettingsSchema, "demo_panel_label_settings",
);
