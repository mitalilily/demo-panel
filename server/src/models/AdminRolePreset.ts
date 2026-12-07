import mongoose, { Schema, type Document } from "mongoose";

/**
 * Reusable permission templates a superadmin can apply to staff admins.
 *
 * Built-in presets (`isBuiltIn=true`) are seeded on server start and cannot be
 * edited or deleted. Custom presets are created/edited/deleted by superadmins.
 *
 * Presets are pure templates: applying one to a staff admin copies its
 * permissions into the admin's `permissions` array. Editing the preset later
 * does NOT retroactively change anyone — the admin keeps the snapshot.
 */
export interface IAdminRolePreset extends Document {
  _id: mongoose.Types.ObjectId;
  name: string;
  description?: string;
  permissions: string[];
  isBuiltIn: boolean;
  createdBy?: mongoose.Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const adminRolePresetSchema = new Schema<IAdminRolePreset>(
  {
    name: { type: String, required: true, unique: true, trim: true },
    description: { type: String, trim: true },
    permissions: { type: [String], default: [] },
    isBuiltIn: { type: Boolean, default: false, index: true },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true },
);

export const AdminRolePreset = mongoose.model<IAdminRolePreset>(
  "AdminRolePreset",
  adminRolePresetSchema, "demo_panel_admin_role_presets",
);
