import mongoose, { Schema, type Document } from "mongoose";

export const COURIER_PRIORITY_MODES = ["fastest", "economical", "custom", "manual"] as const;
export type CourierPriorityMode = (typeof COURIER_PRIORITY_MODES)[number];

export interface IManualAllocationEntry {
  courier: mongoose.Types.ObjectId;
  /** 0–100 integer. Across every switched-on B2C courier, these must sum to exactly 100. */
  percentage: number;
}

export interface ICourierPrioritySetting extends Document {
  _id: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  mode: CourierPriorityMode;
  courierOrder: mongoose.Types.ObjectId[];
  /** Couriers this seller has switched off (on top of the global Courier.isEnabled switch). */
  disabledCouriers: mongoose.Types.ObjectId[];
  /**
   * Only meaningful when mode === "manual". One entry per switched-on B2C courier,
   * percentages summing to 100 — how bulk B2C orders are split across couriers.
   */
  manualAllocation: IManualAllocationEntry[];
  createdAt: Date;
  updatedAt: Date;
}

const manualAllocationEntrySchema = new Schema<IManualAllocationEntry>(
  {
    courier: { type: Schema.Types.ObjectId, ref: "Courier", required: true },
    percentage: { type: Number, required: true, min: 0, max: 100 },
  },
  { _id: false },
);

const courierPrioritySettingSchema = new Schema<ICourierPrioritySetting>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      unique: true,
      index: true,
    },
    mode: {
      type: String,
      enum: COURIER_PRIORITY_MODES,
      default: "fastest",
      required: true,
    },
    courierOrder: [{ type: Schema.Types.ObjectId, ref: "Courier" }],
    disabledCouriers: { type: [{ type: Schema.Types.ObjectId, ref: "Courier" }], default: [] },
    manualAllocation: { type: [manualAllocationEntrySchema], default: [] },
  },
  { timestamps: true },
);

export const CourierPrioritySetting = mongoose.model<ICourierPrioritySetting>(
  "CourierPrioritySetting",
  courierPrioritySettingSchema, "demo_panel_courier_priority_settings",
);
