import mongoose, { Schema, type Document } from "mongoose";

export const PASSWORD_RESET_SCOPES = ["seller", "admin"] as const;
export type PasswordResetScope = (typeof PASSWORD_RESET_SCOPES)[number];

export interface IPasswordResetOtp extends Document {
  userId: mongoose.Types.ObjectId;
  email: string;
  /** Which panel requested the reset — seller and admin flows never share a record. */
  scope: PasswordResetScope;
  /** SHA-256 of the 6-digit code; the plain code is only ever emailed. */
  codeHash: string;
  attempts: number;
  /** SHA-256 of the one-time reset token, set once the OTP is verified. */
  resetTokenHash?: string;
  verifiedAt?: Date;
  expiresAt: Date;
  createdAt: Date;
}

const passwordResetOtpSchema = new Schema<IPasswordResetOtp>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    email: { type: String, required: true, lowercase: true, trim: true },
    scope: { type: String, enum: PASSWORD_RESET_SCOPES, required: true },
    codeHash: { type: String, required: true },
    attempts: { type: Number, default: 0 },
    resetTokenHash: { type: String },
    verifiedAt: { type: Date },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

// At most one active reset per email per panel
passwordResetOtpSchema.index({ email: 1, scope: 1 }, { unique: true });
passwordResetOtpSchema.index({ resetTokenHash: 1 }, { sparse: true });
// MongoDB TTL — records disappear once expired
passwordResetOtpSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const PasswordResetOtp = mongoose.model<IPasswordResetOtp>(
  "PasswordResetOtp",
  passwordResetOtpSchema, "demo_panel_password_reset_otps",
);
