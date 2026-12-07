import mongoose, { Schema, type Document } from "mongoose";
import { UserRole, USER_ROLES } from "./User.js";

export interface IRefreshToken extends Document {
  token: string;                    // 64-char hex (32 random bytes)
  userId: mongoose.Types.ObjectId;  // effective owner scope
  /**
   * When the actor is a team member, `actorId` is their own user id and
   * `userId` above is the parent owner. For owners/admins this is undefined.
   */
  actorId?: mongoose.Types.ObjectId;
  role: UserRole;
  expiresAt: Date;
  createdAt: Date;
}

const refreshTokenSchema = new Schema<IRefreshToken>(
  {
    token: { type: String, required: true, unique: true, index: true },
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    actorId: { type: Schema.Types.ObjectId, ref: "User", default: null },
    role: { type: String, enum: USER_ROLES, required: true },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

// Auto-delete expired tokens from MongoDB
refreshTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const RefreshToken = mongoose.model<IRefreshToken>(
  "RefreshToken",
  refreshTokenSchema, "demo_panel_refresh_tokens",
);
