import mongoose, { Schema, type Document } from "mongoose";

export interface IOtp extends Document {
  identifier: string; // normalized email or phone
  code: string;       // 6-digit plain code
  expiresAt: Date;
  attempts: number;   // failed verification attempts (max 3)
}

const otpSchema = new Schema<IOtp>({
  identifier: { type: String, required: true, index: true, lowercase: true, trim: true },
  code: { type: String, required: true },
  expiresAt: { type: Date, required: true },
  attempts: { type: Number, default: 0 },
});

// MongoDB TTL index — documents are auto-deleted after expiresAt
otpSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const Otp = mongoose.model<IOtp>("Otp", otpSchema, "demo_panel_otps");
