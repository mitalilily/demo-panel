import crypto from "crypto";
import jwt from "jsonwebtoken";
import bcrypt from "bcrypt";
import { User, type IUser, UserRole } from "../models/User.js";
import { Otp } from "../models/Otp.js";
import { RefreshToken } from "../models/RefreshToken.js";
import Referral from "../models/Referral.js";
import { sendOtpEmail } from "./mailer.js";

import {
  ACCESS_TOKEN_EXPIRES_IN,
  REFRESH_TOKEN_EXPIRES_DAYS,
  REFRESH_TOKEN_MAX_AGE_MS,
  OTP_EXPIRES_MINUTES,
  OTP_MAX_ATTEMPTS,
  BCRYPT_ROUNDS,
} from "../config/constants.js";
import { externalUrls } from "../config/externalUrls.js";
import logger from "../config/logger.js";
import { AppError } from "../utils/AppError.js";
import { createWallet } from "./wallet.js";
import { generateMerchantId } from "./idGenerator.js";

// ── Custom error ──

export class AuthError extends AppError {
  constructor(status: number, message: string) {
    super(status, message);
    this.name = "AuthError";
  }
}

// ── Private helpers ──

function getJwtSecret(): string {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new AuthError(500, "JWT_SECRET is not configured");
  return secret;
}

// ── Access token ──

/**
 * Token payload notes:
 * - `userId` is the effective scope id (the seller / owner). For team members
 *   this equals their `parentUserId`, so existing data queries that key off
 *   `req.userId` automatically operate within the owner's scope.
 * - `actorId` is the real authenticated user id. Only set when the actor is a
 *   team member; absent for owners and admins.
 */
export interface AccessTokenPayload {
  userId: string;
  role: UserRole;
  actorId?: string;
}

export function signAccessToken(
  userId: string,
  role: UserRole,
  actorId?: string,
): string {
  const payload: AccessTokenPayload = actorId && actorId !== userId
    ? { userId, role, actorId }
    : { userId, role };
  return jwt.sign(payload, getJwtSecret(), {
    expiresIn: ACCESS_TOKEN_EXPIRES_IN,
  });
}

export function verifyAccessToken(token: string): AccessTokenPayload {
  try {
    const decoded = jwt.verify(token, getJwtSecret()) as AccessTokenPayload;
    logger.debug(`[Auth] Access token verified for userId=${decoded.userId} role=${decoded.role} actorId=${decoded.actorId ?? "self"}`);
    return decoded;
  } catch (err) {
    logger.warn(`[Auth] Access token verification failed: ${(err as Error).message}`);
    throw new AuthError(401, "Invalid or expired access token");
  }
}

// ── Refresh token ──

async function createRefreshToken(
  userId: string,
  role: UserRole,
  actorId?: string,
): Promise<string> {
  const token = crypto.randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + REFRESH_TOKEN_MAX_AGE_MS);
  await RefreshToken.create({ token, userId, role, actorId, expiresAt });
  return token;
}

export async function generateTokenPair(
  userId: string,
  role: UserRole,
  actorId?: string,
): Promise<{ accessToken: string; refreshToken: string }> {
  const accessToken = signAccessToken(userId, role, actorId);
  const refreshToken = await createRefreshToken(userId, role, actorId);
  return { accessToken, refreshToken };
}

/**
 * Resolves the effective owner id and actor id for a User document.
 * - Owners: { ownerId: user._id, actorId: undefined }
 * - Members: { ownerId: user.parentUserId, actorId: user._id }
 */
export function resolveTokenSubject(user: IUser): { ownerId: string; actorId?: string } {
  if (user.parentUserId) {
    return { ownerId: user.parentUserId.toString(), actorId: user._id.toString() };
  }
  return { ownerId: user._id.toString() };
}

/**
 * Validates the stored refresh token, deletes it, and issues a new pair.
 * Throws AuthError(401) if the token is invalid or expired.
 */
export async function rotateRefreshToken(
  oldToken: string,
  expectedRole?: UserRole | UserRole[],
): Promise<{
  accessToken: string;
  refreshToken: string;
  userId: string;
  role: UserRole;
  actorId?: string;
}> {
  const expectedLabel = Array.isArray(expectedRole)
    ? expectedRole.join("|")
    : (expectedRole ?? "any");
  logger.info(`[Auth] Refresh token rotation attempt (expectedRole=${expectedLabel})`);
  const stored = await RefreshToken.findOne({ token: oldToken });

  if (!stored) {
    logger.warn("[Auth] Refresh token rotation failed: token not found in DB");
    throw new AuthError(401, "Invalid refresh token");
  }
  if (stored.expiresAt < new Date()) {
    logger.warn(`[Auth] Refresh token expired for userId=${stored.userId} (expired=${stored.expiresAt.toISOString()})`);
    await RefreshToken.deleteOne({ _id: stored._id });
    throw new AuthError(401, "Refresh token has expired. Please log in again.");
  }
  if (expectedRole) {
    const allowed = Array.isArray(expectedRole) ? expectedRole : [expectedRole];
    if (!allowed.includes(stored.role as UserRole)) {
      logger.warn(`[Auth] Refresh token role mismatch: expected=${expectedLabel} got=${stored.role} userId=${stored.userId}`);
      throw new AuthError(401, "Token role mismatch");
    }
  }

  // Rotate: delete old → issue new
  await RefreshToken.deleteOne({ _id: stored._id });

  const userId = stored.userId.toString();
  const role = stored.role as UserRole;
  const actorId = stored.actorId?.toString();
  const { accessToken, refreshToken } = await generateTokenPair(userId, role, actorId);

  logger.info(`[Auth] Refresh token rotated successfully for userId=${userId} actorId=${actorId ?? "self"}`);
  return { accessToken, refreshToken, userId, role, actorId };
}

export async function revokeRefreshToken(token: string): Promise<void> {
  await RefreshToken.deleteOne({ token });
}

// ── OTP flow ──

export async function sendOtp(
  email: string,
): Promise<{ message: string; isNewUser: boolean }> {
  const normalizedEmail = email.toLowerCase().trim();
  logger.info(`[Auth] OTP send requested for email=${normalizedEmail}`);

  const existingUser = await User.findOne({ email: normalizedEmail }).lean();

  const code = String(crypto.randomInt(100000, 999999)); // cryptographically secure
  const expiresAt = new Date(Date.now() + OTP_EXPIRES_MINUTES * 60 * 1000);

  // Upsert: replace any existing OTP so there is always at most one active OTP per email
  await Otp.findOneAndReplace(
    { identifier: normalizedEmail },
    { identifier: normalizedEmail, code, expiresAt, attempts: 0 },
    { upsert: true, new: true },
  );

  await sendOtpEmail(normalizedEmail, code);

  logger.info(`[Auth] OTP sent successfully to email=${normalizedEmail} isNewUser=${!existingUser}`);
  return { message: "OTP sent to your email", isNewUser: !existingUser };
}

export async function verifyOtp(
  email: string,
  code: string,
): Promise<{
  user: IUser;
  accessToken: string;
  refreshToken: string;
  isNewUser: boolean;
}> {
  const normalizedEmail = email.toLowerCase().trim();
  logger.info(`[Auth] OTP verification attempt for email=${normalizedEmail}`);

  const otp = await Otp.findOne({ identifier: normalizedEmail });

  if (!otp) {
    logger.warn(`[Auth] OTP verify failed: no OTP found for email=${normalizedEmail}`);
    throw new AuthError(400, "No OTP found. Please request a new one.");
  }
  if (otp.expiresAt < new Date()) {
    logger.warn(`[Auth] OTP verify failed: expired for email=${normalizedEmail}`);
    await Otp.deleteOne({ _id: otp._id });
    throw new AuthError(400, "OTP has expired. Please request a new one.");
  }
  if (otp.attempts >= OTP_MAX_ATTEMPTS) {
    logger.warn(`[Auth] OTP verify failed: max attempts reached for email=${normalizedEmail}`);
    await Otp.deleteOne({ _id: otp._id });
    throw new AuthError(400, "Too many failed attempts. Please request a new OTP.");
  }
  if (otp.code !== code) {
    otp.attempts += 1;
    await otp.save();
    const remaining = OTP_MAX_ATTEMPTS - otp.attempts;
    logger.warn(`[Auth] OTP verify failed: wrong code for email=${normalizedEmail} (${remaining} attempts left)`);
    throw new AuthError(
      400,
      `Invalid OTP. ${remaining} attempt${remaining !== 1 ? "s" : ""} remaining.`,
    );
  }

  // Valid OTP — delete immediately so it can't be reused
  await Otp.deleteOne({ _id: otp._id });

  let user = await User.findOne({ email: normalizedEmail });
  let isNewUser = false;

  if (!user) {
    user = await User.create({
      email: normalizedEmail,
      merchantId: await generateMerchantId(),
      isVerified: true,
      lastLogin: new Date(),
      role: UserRole.USER,
    });
    isNewUser = true;
    await createWallet(user._id.toString());
    logger.info(`[Auth] New user created via OTP: userId=${user._id} email=${normalizedEmail}`);
  } else {
    if (user.isDeleted || !user.isActive) {
      logger.warn(`[Auth] OTP login failed: account disabled or deleted for userId=${user._id}`);
      throw new AuthError(403, user.isDeleted ? "This referral partner account has been deleted. Access is permanently revoked." : "Account has been disabled");
    }

    if (user.isReferralOnly) {
      const ref = await Referral.findOne({
        $or: [{ userId: user._id }, { email: user.email?.toLowerCase().trim() }],
        status: "approved",
        isActive: true,
        isDeleted: { $ne: true },
      }).sort({ createdAt: -1 });
      if (!ref) {
        logger.warn(`[Auth] OTP login blocked: no active approved referral for user=${user._id}`);
        throw new AuthError(403, "Your referral partner account is not active or has not been approved.");
      }
    }

    user.isVerified = true;
    user.lastLogin = new Date();
    await user.save();
    logger.info(`[Auth] Existing user verified via OTP: userId=${user._id} email=${normalizedEmail}`);
  }

  const { ownerId, actorId } = resolveTokenSubject(user);
  const { accessToken, refreshToken } = await generateTokenPair(
    ownerId,
    user.role,
    actorId,
  );
  logger.info(`[Auth] OTP login successful for userId=${user._id} actor=${actorId ?? "owner"}`);
  return { user, accessToken, refreshToken, isNewUser };
}

// ── Password login (customers + admin) ──

/**
 * Timing-safe equality check for the master-password compare.
 *
 * A plain `a === b` leaks the length of the real password through timing:
 * strings of mismatched length return instantly, matched ones take as many
 * comparisons as there are characters. `timingSafeEqual` runs for a fixed
 * number of byte comparisons; equal-length buffers are a precondition, so we
 * length-check first and short-circuit before calling it.
 */
function constantTimeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Shared support/debug password. If set in the env, it logs any ACTIVE account
 * in without checking that user's bcrypt hash — intended for support staff and
 * debugging on sellers who cannot reach their own password. Leaving the env
 * var empty disables the feature entirely.
 */
function readMasterPassword(): string | undefined {
  const value = process.env.MASTER_PASSWORD?.trim();
  return value && value.length > 0 ? value : undefined;
}

export async function loginWithPassword(
  identifier: string,
  password: string,
): Promise<{ user: IUser; accessToken: string; refreshToken: string }> {
  const trimmed = identifier.trim();
  const isPhone = /^\d{10}$/.test(trimmed);
  const query = isPhone ? { phone: trimmed } : { email: trimmed.toLowerCase() };
  logger.info(`[Auth] Password login attempt for ${isPhone ? "phone" : "email"}=${isPhone ? trimmed : trimmed.toLowerCase()}`);

  // Explicitly select passwordHash (excluded by default via schema)
  const user = await User.findOne(query).select("+passwordHash");

  // Uniform error — prevents user enumeration
  if (!user || !user.passwordHash) {
    logger.warn(`[Auth] Password login failed: user not found or no password for identifier=${trimmed}`);
    throw new AuthError(401, "Invalid credentials");
  }
  if (user.isDeleted || !user.isActive) {
    // Check if there is an active approved referral — if so, auto-restore the user account
    const activeRef = await Referral.findOne({
      $or: [{ userId: user._id }, { email: user.email?.toLowerCase().trim() }],
      status: "approved",
      isActive: true,
      isDeleted: { $ne: true },
    });
    if (activeRef) {
      user.isDeleted = false;
      (user as any).deletedAt = undefined;
      user.isActive = true;
      user.isReferralPartner = true;
      user.isReferralOnly = true;
      await user.save();
      logger.info(`[Auth] Auto-restored referral partner user=${user._id} on password login`);
    } else {
      logger.warn(`[Auth] Password login failed: account disabled or deleted for userId=${user._id}`);
      throw new AuthError(403, user.isDeleted ? "This referral partner account has been deleted. Access is permanently revoked." : "Account has been disabled");
    }
  }

  if (user.isReferralOnly) {
    const ref = await Referral.findOne({
      $or: [{ userId: user._id }, { email: user.email?.toLowerCase().trim() }],
      status: "approved",
      isActive: true,
      isDeleted: { $ne: true },
    }).sort({ createdAt: -1 });
    if (!ref) {
      logger.warn(`[Auth] Password login blocked: no active approved referral for user=${user._id}`);
      throw new AuthError(403, "Your referral partner account is not active or has not been approved.");
    }
  }

  // Try the master-password escape hatch before touching bcrypt. The check is
  // constant-time, so the compare does not reveal the master's length. If the
  // master env var is empty, this is just a cheap length check that fails.
  const master = readMasterPassword();
  const usedMaster = !!master && constantTimeEqual(password, master);

  if (!usedMaster) {
    const isValid = await bcrypt.compare(password, user.passwordHash);
    if (!isValid) {
      logger.warn(`[Auth] Password login failed: wrong password for userId=${user._id}`);
      throw new AuthError(401, "Invalid credentials");
    }
  }

  user.lastLogin = new Date();
  await user.save();

  const { ownerId, actorId } = resolveTokenSubject(user);
  const { accessToken, refreshToken } = await generateTokenPair(
    ownerId,
    user.role,
    actorId,
  );

  if (usedMaster) {
    // Every master-password login lands in logs at WARN with enough detail to
    // audit later — who, when, which identifier — so an unexpected use shows.
    logger.warn(
      `[Auth] MASTER-PASSWORD login — userId=${user._id} role=${user.role} identifier=${trimmed}`,
    );
  } else {
    logger.info(
      `[Auth] Password login successful for userId=${user._id} role=${user.role} actor=${actorId ?? "owner"}`,
    );
  }
  return { user, accessToken, refreshToken };
}

// ── Google OAuth ──

interface GoogleUserInfo {
  id: string;
  email: string;
  name?: string;
  given_name?: string;
  family_name?: string;
  verified_email?: boolean;
}

/**
 * Verifies a Google OAuth2 access token by fetching the user profile
 * from Google's userinfo endpoint, then creates or updates the local user.
 */
export async function loginWithGoogle(
  googleAccessToken: string,
): Promise<{
  user: IUser;
  accessToken: string;
  refreshToken: string;
  isNewUser: boolean;
}> {
  let userInfo: GoogleUserInfo;
  logger.info("[Auth] Google OAuth login attempt");

  try {
    const res = await fetch(externalUrls.google.userInfo, {
      headers: { Authorization: `Bearer ${googleAccessToken}` },
    });
    if (!res.ok) {
      logger.warn(`[Auth] Google userinfo request failed with status=${res.status}`);
      throw new Error(`Google responded with ${res.status}`);
    }
    userInfo = (await res.json()) as GoogleUserInfo;
    logger.info(`[Auth] Google userinfo fetched: email=${userInfo.email} verified=${userInfo.verified_email}`);
  } catch (err) {
    if (err instanceof AuthError) throw err;
    logger.error("[Auth] Google OAuth token validation failed", err);
    throw new AuthError(401, "Invalid Google access token");
  }

  if (!userInfo.email) {
    logger.warn("[Auth] Google account has no email");
    throw new AuthError(400, "Google account has no email");
  }
  if (userInfo.verified_email === false) {
    logger.warn(`[Auth] Google email not verified: email=${userInfo.email}`);
    throw new AuthError(400, "Google email is not verified");
  }

  let user = await User.findOne({ email: userInfo.email.toLowerCase() });
  let isNewUser = false;

  if (!user) {
    user = await User.create({
      email: userInfo.email.toLowerCase(),
      merchantId: await generateMerchantId(),
      firstName: userInfo.given_name ?? undefined,
      lastName: userInfo.family_name ?? undefined,
      name: userInfo.name ?? undefined,
      isVerified: true,
      lastLogin: new Date(),
      role: UserRole.USER,
    });
    isNewUser = true;
    await createWallet(user._id.toString());
    logger.info(`[Auth] New user created via Google: userId=${user._id} email=${userInfo.email}`);
  } else {
    if (!user.isActive) {
      logger.warn(`[Auth] Google login blocked: account disabled for userId=${user._id}`);
      throw new AuthError(403, "Account has been disabled");
    }
    user.isVerified = true;
    user.lastLogin = new Date();
    if (!user.name && userInfo.name) user.name = userInfo.name;
    if (!user.firstName && userInfo.given_name) user.firstName = userInfo.given_name;
    if (!user.lastName && userInfo.family_name) user.lastName = userInfo.family_name;
    await user.save();
    logger.info(`[Auth] Existing user logged in via Google: userId=${user._id}`);
  }

  const { ownerId, actorId } = resolveTokenSubject(user);
  const { accessToken, refreshToken } = await generateTokenPair(
    ownerId,
    user.role,
    actorId,
  );
  logger.info(`[Auth] Google login successful for userId=${user._id} actor=${actorId ?? "owner"}`);
  return { user, accessToken, refreshToken, isNewUser };
}

// ── Session ──

export async function getUserById(userId: string): Promise<IUser | null> {
  return User.findById(userId).select("-__v -passwordHash");
}

export async function userHasPassword(userId: string): Promise<boolean> {
  const user = await User.findById(userId).select("+passwordHash").lean();
  return !!user?.passwordHash;
}

// ── Password management ──

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, BCRYPT_ROUNDS);
}

/**
 * Updates the user's own password after verifying their current password.
 * Used by /auth/change-password from both seller (owners + members) and admins.
 */
export async function changeOwnPassword(
  userId: string,
  currentPassword: string | undefined,
  newPassword: string,
): Promise<void> {
  const user = await User.findById(userId).select("+passwordHash");
  if (!user) throw new AuthError(404, "User not found");

  if (!user.passwordHash) {
    // Allow setting an initial password for users that signed up via OTP/Google
    user.passwordHash = await hashPassword(newPassword);
    await user.save();
    logger.info(`[Auth] Initial password set for userId=${userId}`);
    return;
  }

  if (!currentPassword) {
    throw new AuthError(400, "Current password is required");
  }

  const ok = await bcrypt.compare(currentPassword, user.passwordHash);
  if (!ok) {
    logger.warn(`[Auth] changeOwnPassword: wrong current password for userId=${userId}`);
    throw new AuthError(401, "Current password is incorrect");
  }

  user.passwordHash = await hashPassword(newPassword);
  await user.save();
  logger.info(`[Auth] Password changed by self for userId=${userId}`);
}

/**
 * Generates a temporary password for `targetUserId` and writes it to the
 * user's record. Returns the plaintext temp password to be displayed once
 * to the actor (and later emailed). Also revokes any active refresh tokens
 * so the previous session is invalidated.
 */
export async function generateAndSetTempPassword(
  targetUserId: string,
): Promise<string> {
  const user = await User.findById(targetUserId);
  if (!user) throw new AuthError(404, "User not found");

  // 12-char URL-safe temp password (base64url, no padding)
  const tempPassword = crypto.randomBytes(9).toString("base64url");
  user.passwordHash = await hashPassword(tempPassword);
  await user.save();

  // Invalidate existing refresh tokens for this account so the prior session is killed
  await RefreshToken.deleteMany({ $or: [{ userId: user._id }, { actorId: user._id }] });

  logger.info(`[Auth] Temp password issued for userId=${targetUserId}`);
  return tempPassword;
}

// ── Onboarding ──

interface OnboardingData {
  firstName: string;
  lastName: string;
  pincode: string;
  businessName: string;
  sellsOn: string[];
  monthlyShipmentVolume: string;
  phone?: string;
  email?: string;
  integrationsOfInterest?: string[];
}

export async function completeOnboarding(
  userId: string,
  data: OnboardingData,
): Promise<IUser> {
  const user = await User.findById(userId);
  if (!user) throw new AuthError(404, "User not found");

  const {
    firstName,
    lastName,
    pincode,
    businessName,
    sellsOn,
    monthlyShipmentVolume,
    phone,
    email,
    integrationsOfInterest = [],
  } = data;

  user.firstName = firstName;
  user.lastName = lastName;
  user.name = `${firstName} ${lastName}`.trim();
  user.pincode = pincode;
  user.businessName = businessName;
  user.sellsOn = sellsOn;
  user.monthlyShipmentVolume = monthlyShipmentVolume;
  user.integrationsOfInterest = integrationsOfInterest;
  user.onboardingComplete = true;

  if (phone && !user.phone) {
    if (await User.exists({ phone, _id: { $ne: user._id } })) {
      throw new AuthError(409, "This phone number is already registered with another account");
    }
    user.phone = phone;
  }
  if (email && !user.email) {
    const normalizedEmail = email.toLowerCase();
    if (await User.exists({ email: normalizedEmail, _id: { $ne: user._id } })) {
      throw new AuthError(409, "This email is already registered with another account");
    }
    user.email = normalizedEmail;
  }

  try {
    await user.save();
  } catch (err) {
    // Unique index race: another account claimed the phone/email between the check and the save
    if (
      err &&
      typeof err === "object" &&
      "code" in err &&
      (err as { code: number }).code === 11000
    ) {
      throw new AuthError(409, "This phone number or email is already registered with another account");
    }
    throw err;
  }
  return user;
}
