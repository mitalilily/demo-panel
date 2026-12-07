import mongoose, { Schema, type Document } from "mongoose";

/**
 * GST identity of a courier company, keyed by courier family slug ("delhivery",
 * "xpressbees") — the same slug courier invoices are filed under. One profile
 * covers every service variant (xpressbees_1kg, xpressbees_surface, …).
 */
export interface ICourierTaxProfile extends Document {
  _id: mongoose.Types.ObjectId;
  courierSlug: string;
  legalName: string;
  gstin: string;
  state: string;
  updatedBy: mongoose.Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const courierTaxProfileSchema = new Schema<ICourierTaxProfile>(
  {
    courierSlug: { type: String, required: true, unique: true, lowercase: true, trim: true },
    legalName: { type: String, default: "", trim: true },
    gstin: { type: String, default: "", trim: true, uppercase: true },
    state: { type: String, default: "", trim: true },
    updatedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true },
);

export const CourierTaxProfile = mongoose.model<ICourierTaxProfile>(
  "CourierTaxProfile",
  courierTaxProfileSchema, "demo_panel_courier_tax_profiles",
);
