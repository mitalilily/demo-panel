import mongoose, { Schema, type Document } from "mongoose";

export interface IHandlingTier {
  minWeight: number;
  maxWeight: number;
  charge: number;
}

export interface IB2bAdditionalCharge extends Document {
  _id: mongoose.Types.ObjectId;
  plan: string;
  courier: mongoose.Types.ObjectId;
  serviceProvider: string;

  // AWB & Minimum
  awbCharges: number;
  minimumChargeableWeight: number;
  minimumChargeableAmount: number;

  // COD
  codChargesFlat: number;
  codPercent: number;
  codMinimum: number;

  // Fuel & Tax
  fuelSurchargePercent: number;
  greenTax: number;

  // ODA / CSD / Mall
  odaChargesFlat: number;
  odaChargesPerKg: number;
  csdCharges: number;
  mallDeliveryCharges: number;

  // Handling tiers
  handlingCharges: IHandlingTier[];

  // ROV / Insurance
  rovPercent: number;
  rovMinimum: number;

  // Demurrage
  demurrageFreeHours: number;
  demurragePerHour: number;
  demurrageMaxDays: number;

  // Special delivery
  timeSpecificDeliveryCharge: number;
  holidayPickupCharge: number;

  // Courier-specific charges that don't fit the typed columns above (DPH escalation,
  // odd-dimension surcharges, OS/OW per-piece tiers, gateway surcharges, EDL bands, etc.).
  // Stored as a Mixed JSON blob — schema is per-courier, document at the seed.
  extras: Record<string, unknown>;

  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const handlingTierSchema = new Schema<IHandlingTier>(
  {
    minWeight: { type: Number, required: true, min: 0 },
    maxWeight: { type: Number, required: true, min: 0 },
    charge: { type: Number, required: true, min: 0 },
  },
  { _id: false },
);

const b2bAdditionalChargeSchema = new Schema<IB2bAdditionalCharge>(
  {
    plan: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      default: "basic",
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

    // AWB & Minimum
    awbCharges: { type: Number, default: 0, min: 0 },
    minimumChargeableWeight: { type: Number, default: 0, min: 0 },
    minimumChargeableAmount: { type: Number, default: 0, min: 0 },

    // COD
    codChargesFlat: { type: Number, default: 0, min: 0 },
    codPercent: { type: Number, default: 0, min: 0 },
    codMinimum: { type: Number, default: 0, min: 0 },

    // Fuel & Tax
    fuelSurchargePercent: { type: Number, default: 0, min: 0 },
    greenTax: { type: Number, default: 0, min: 0 },

    // ODA / CSD / Mall
    odaChargesFlat: { type: Number, default: 0, min: 0 },
    odaChargesPerKg: { type: Number, default: 0, min: 0 },
    csdCharges: { type: Number, default: 0, min: 0 },
    mallDeliveryCharges: { type: Number, default: 0, min: 0 },

    // Handling tiers
    handlingCharges: {
      type: [handlingTierSchema],
      default: [],
    },

    // ROV / Insurance
    rovPercent: { type: Number, default: 0, min: 0 },
    rovMinimum: { type: Number, default: 0, min: 0 },

    // Demurrage
    demurrageFreeHours: { type: Number, default: 72, min: 0 },
    demurragePerHour: { type: Number, default: 0, min: 0 },
    demurrageMaxDays: { type: Number, default: 7, min: 0 },

    // Special delivery
    timeSpecificDeliveryCharge: { type: Number, default: 0, min: 0 },
    holidayPickupCharge: { type: Number, default: 0, min: 0 },

    extras: { type: Schema.Types.Mixed, default: {} },

    isActive: {
      type: Boolean,
      default: true,
    },
  },
  { timestamps: true },
);

b2bAdditionalChargeSchema.index({ plan: 1, courier: 1 }, { unique: true });

export const B2bAdditionalCharge = mongoose.model<IB2bAdditionalCharge>(
  "B2bAdditionalCharge",
  b2bAdditionalChargeSchema, "demo_panel_b2b_additional_charges",
);
