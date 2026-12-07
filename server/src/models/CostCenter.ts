import mongoose, { Schema, type Document } from "mongoose";

/** An office or unit that expenses are charged to (Surat, Noida, …). */
export interface ICostCenter extends Document {
  _id: mongoose.Types.ObjectId;
  name: string;
  /** Lower-cased name, used to keep names unique regardless of case. */
  nameKey: string;
  location: string;
  description: string;
  isActive: boolean;
  createdBy: mongoose.Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const costCenterSchema = new Schema<ICostCenter>(
  {
    name: { type: String, required: true, trim: true },
    nameKey: { type: String, required: true, lowercase: true, trim: true },
    location: { type: String, default: "", trim: true },
    description: { type: String, default: "", trim: true },
    isActive: { type: Boolean, default: true },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true },
);

costCenterSchema.index({ nameKey: 1 }, { unique: true });

export const CostCenter = mongoose.model<ICostCenter>("CostCenter", costCenterSchema, "demo_panel_cost_centers");
