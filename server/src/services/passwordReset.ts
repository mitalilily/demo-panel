import crypto from "crypto";
import { User, UserRole, ADMIN_ROLES } from "../models/User.js";
import { RefreshToken } from "../models/RefreshToken.js";
import { PasswordResetOtp, type PasswordResetScope } from "../models/PasswordResetOtp.js";
import { OTP_EXPIRES_MINUTES, OTP_MAX_ATTEMPTS } from "../config/constants.js";
import logger from "../config/logger.js";
import { AuthError, hashPassword } from "./auth.js";
import { notify } from "./notificationService.js";

const TAG = "[PasswordReset]";
const RESET_TOKEN_EXPIRES_MINUTES = 10;
const INVALID_OR_EXPIRED = "Reset link is invalid or has expired. Please start again.";

export interface VerifyResetOtpResult {
  resetToken: string;
  expiresInMinutes: number;
}

export interface ResetPasswordResult {
  userId: string;
}

const sha256 = (value: string): string => crypto.createHash("sha256").update(value).digest("hex");

const safeEqual = (a: string, b: string): boolean => {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  return bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB);
};

const roleFilterFor = (scope: PasswordResetScope) =>
  scope === "admin" ? { role: { $in: ADMIN_ROLES } } : { role: UserRole.USER };

/**
 * Emails a 6-digit reset code if an active account exists for this email in the
 * given panel. Silently does nothing otherwise, so callers can't probe which emails exist.
 */
export const sendPasswordResetOtp = async (email: string, scope: PasswordResetScope): Promise<void> => {
  if (!process.env.BREVO_API_KEY && !(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS)) {
    throw new AuthError(503, "Password recovery email is not configured. Contact your workspace administrator.");
  }
  const normalizedEmail = email.toLowerCase().trim();
  const user = await User.findOne({ email: normalizedEmail, ...roleFilterFor(scope) })
    .select("_id isActive")
    .lean();
  if (!user || !user.isActive) {
    logger.warn(`${TAG} Send skipped: no active ${scope} account for email=${normalizedEmail}`);
    return;
  }

  const code = String(crypto.randomInt(100000, 1000000));
  const expiresAt = new Date(Date.now() + OTP_EXPIRES_MINUTES * 60 * 1000);

  // Replacing the record also discards any earlier code or half-finished reset
  await PasswordResetOtp.findOneAndReplace(
    { email: normalizedEmail, scope },
    { userId: user._id, email: normalizedEmail, scope, codeHash: sha256(code), attempts: 0, expiresAt },
    { upsert: true },
  );

  await notify({
    userId: user._id,
    overrideEmail: normalizedEmail,
    event: "auth.password_reset_otp",
    data: { code, expiresMinutes: OTP_EXPIRES_MINUTES },
  });

  logger.info(`${TAG} Reset code sent: userId=${user._id} scope=${scope}`);
};

/** Checks the emailed code and, if correct, returns a short-lived one-time reset token. */
export const verifyPasswordResetOtp = async (
  email: string,
  code: string,
  scope: PasswordResetScope,
): Promise<VerifyResetOtpResult> => {
  const normalizedEmail = email.toLowerCase().trim();
  const record = await PasswordResetOtp.findOne({ email: normalizedEmail, scope });

  if (!record || record.verifiedAt) {
    throw new AuthError(400, "No reset code found. Please request a new one.");
  }
  if (record.expiresAt < new Date()) {
    await record.deleteOne();
    throw new AuthError(400, "Reset code has expired. Please request a new one.");
  }
  if (record.attempts >= OTP_MAX_ATTEMPTS) {
    await record.deleteOne();
    throw new AuthError(400, "Too many failed attempts. Please request a new code.");
  }
  if (!safeEqual(record.codeHash, sha256(code))) {
    record.attempts += 1;
    await record.save();
    const remaining = OTP_MAX_ATTEMPTS - record.attempts;
    logger.warn(`${TAG} Wrong code: userId=${record.userId} scope=${scope} remaining=${remaining}`);
    throw new AuthError(400, `Invalid code. ${remaining} attempt${remaining !== 1 ? "s" : ""} remaining.`);
  }

  const resetToken = crypto.randomBytes(32).toString("hex");
  record.resetTokenHash = sha256(resetToken);
  record.verifiedAt = new Date();
  // Burn the code so it can't be verified a second time
  record.codeHash = sha256(crypto.randomBytes(16).toString("hex"));
  record.expiresAt = new Date(Date.now() + RESET_TOKEN_EXPIRES_MINUTES * 60 * 1000);
  await record.save();

  logger.info(`${TAG} Code verified: userId=${record.userId} scope=${scope}`);
  return { resetToken, expiresInMinutes: RESET_TOKEN_EXPIRES_MINUTES };
};

/**
 * Sets the new password using a verified reset token, then signs the user out of
 * every device. The token is single-use.
 */
export const resetPasswordWithToken = async (
  resetToken: string,
  newPassword: string,
  scope: PasswordResetScope,
): Promise<ResetPasswordResult> => {
  const record = await PasswordResetOtp.findOne({ resetTokenHash: sha256(resetToken), scope });
  if (!record || !record.verifiedAt || record.expiresAt < new Date()) {
    throw new AuthError(400, INVALID_OR_EXPIRED);
  }

  const user = await User.findOne({ _id: record.userId, ...roleFilterFor(scope) }).select("+passwordHash");
  if (!user || !user.isActive) {
    await record.deleteOne();
    throw new AuthError(400, INVALID_OR_EXPIRED);
  }

  user.passwordHash = await hashPassword(newPassword);
  await user.save();
  await record.deleteOne();

  // Team members' sessions are keyed by actorId; an owner's own sessions have no actorId.
  // Scoping this way keeps an owner's reset from logging out their team members.
  const sessionFilter = user.parentUserId ? { actorId: user._id } : { userId: user._id, actorId: null };
  const { deletedCount } = await RefreshToken.deleteMany(sessionFilter);

  logger.info(`${TAG} Password reset: userId=${user._id} scope=${scope} sessionsRevoked=${deletedCount}`);
  return { userId: String(user._id) };
};
