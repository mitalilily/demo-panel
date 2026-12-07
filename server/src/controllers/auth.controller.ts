import type { Request, Response } from "express";
import {
  sendOtp,
  verifyOtp,
  loginWithPassword,
  loginWithGoogle,
  rotateRefreshToken,
  revokeRefreshToken,
  getUserById,
  userHasPassword,
  completeOnboarding,
  changeOwnPassword,
  generateTokenPair,
  resolveTokenSubject,
} from "../services/auth.js";
import logger from "../config/logger.js";
import { REFRESH_TOKEN_MAX_AGE_MS } from "../config/constants.js";
import { UserRole, User } from "../models/User.js";
import Referral from "../models/Referral.js";
import { AppError } from "../utils/AppError.js";
import { notifyAsync, notifyAdmins } from "../services/notificationService.js";
import {
  sendPasswordResetOtp,
  verifyPasswordResetOtp,
  resetPasswordWithToken,
} from "../services/passwordReset.js";
import type {
  ChangePasswordBody,
  ForgotPasswordSendOtpBody,
  ForgotPasswordVerifyOtpBody,
  ForgotPasswordResetBody,
} from "../types/passwordAuth.js";

function buildDeviceLabel(req: Request): string {
  const ua = req.get("user-agent") ?? "";
  if (!ua) return "a new device";
  const m = ua.match(/(Chrome|Firefox|Safari|Edg|OPR)\/[\d.]+/);
  const browser = m?.[1] === "Edg" ? "Edge" : m?.[1] ?? "browser";
  const platformMatch = ua.match(/Mac OS X|Windows NT|Linux|Android|iPhone|iPad/);
  const os = platformMatch?.[0] ?? "unknown OS";
  return `${browser} on ${os}`;
}

// ── Cookie configuration ──

const REFRESH_COOKIE = "demo_panel_rt"; // httpOnly refresh token cookie name
const SECURE_COOKIES = process.env.COOKIE_SECURE !== "false";

const ACCESS_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: SECURE_COOKIES,
  sameSite: "lax" as const,
};

const REFRESH_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: SECURE_COOKIES,
  sameSite: "lax" as const,
  maxAge: REFRESH_TOKEN_MAX_AGE_MS,
  path: "/",
};

/** Same shape minus maxAge — used for clearCookie calls */
const CLEAR_REFRESH_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: SECURE_COOKIES,
  sameSite: "lax" as const,
  path: "/",
};

// ── Helpers ──

function formatUser(user: {
  _id: unknown;
  email?: string;
  phone?: string;
  merchantId?: string;
  name?: string;
  firstName?: string;
  lastName?: string;
  role: string;
  teamRole?: string;
  parentUserId?: unknown;
  isVerified: boolean;
  onboardingComplete: boolean;
}) {
  return {
    id: user._id,
    email: user.email ?? null,
    phone: user.phone ?? null,
    merchantId: user.merchantId ?? null,
    name: user.name ?? null,
    firstName: user.firstName ?? null,
    lastName: user.lastName ?? null,
    role: user.role,
    teamRole: user.teamRole ?? "owner",
    parentUserId: user.parentUserId ?? null,
    isVerified: user.isVerified,
    onboardingComplete: user.onboardingComplete,
    isReferralPartner: !!(user as any).isReferralPartner,
    isReferralOnly: !!(user as any).isReferralOnly,
    affiliateCodeVerified: !!(user as any).affiliateCodeVerified,
    sellerReferralCode: (user as any).sellerReferralCode ?? null,
  };
}

// ── OTP handlers ──

export async function handleSendOtp(req: Request, res: Response) {
  logger.info(`[Auth] POST /send-otp from ip=${req.ip}`);
  const result = await sendOtp(req.body.email);
  res.json(result);
}

export async function handleVerifyOtp(req: Request, res: Response) {
  logger.info(`[Auth] POST /verify-otp from ip=${req.ip}`);
  const { user, accessToken, refreshToken, isNewUser } = await verifyOtp(
    req.body.email,
    req.body.code,
  );
  res.cookie(REFRESH_COOKIE, refreshToken, REFRESH_COOKIE_OPTIONS);
  logger.info(`[Auth] verify-otp success → setting cookie="${REFRESH_COOKIE}" secure=${REFRESH_COOKIE_OPTIONS.secure} sameSite=${REFRESH_COOKIE_OPTIONS.sameSite}`);
  const hasPassword = await userHasPassword(String(user._id));
  const device = buildDeviceLabel(req);
  if (isNewUser) {
    notifyAdmins("admin.new_user_registered", {
      userId: String(user._id),
      userName: user.name ?? user.firstName ?? "New user",
      userEmail: user.email ?? "",
    });
  } else {
    notifyAsync({ userId: String(user._id), event: "auth.login", data: { device } });
  }
  res.json({ user: { ...formatUser(user), hasPassword }, accessToken, isNewUser });
}

// ── Password login handler ──

export async function handleLoginPassword(req: Request, res: Response) {
  logger.info(`[Auth] POST /login from ip=${req.ip}`);
  const { user, accessToken, refreshToken } = await loginWithPassword(
    req.body.identifier,
    req.body.password,
  );
  res.cookie(REFRESH_COOKIE, refreshToken, REFRESH_COOKIE_OPTIONS);
  logger.info(`[Auth] login-password success → setting cookie="${REFRESH_COOKIE}" secure=${REFRESH_COOKIE_OPTIONS.secure} sameSite=${REFRESH_COOKIE_OPTIONS.sameSite}`);
  notifyAsync({
    userId: String(user._id),
    event: "auth.login",
    data: { device: buildDeviceLabel(req) },
  });
  res.json({ user: { ...formatUser(user), hasPassword: true }, accessToken });
}

// ── Google OAuth handler ──

export async function handleGoogleLogin(req: Request, res: Response) {
  logger.info(`[Auth] POST /google from ip=${req.ip}`);
  const { user, accessToken, refreshToken, isNewUser } = await loginWithGoogle(
    req.body.accessToken,
  );
  res.cookie(REFRESH_COOKIE, refreshToken, REFRESH_COOKIE_OPTIONS);
  logger.info(`[Auth] google-login success → setting cookie="${REFRESH_COOKIE}" secure=${REFRESH_COOKIE_OPTIONS.secure} sameSite=${REFRESH_COOKIE_OPTIONS.sameSite}`);
  const hasPassword = await userHasPassword(String(user._id));
  const device = buildDeviceLabel(req);
  if (isNewUser) {
    notifyAdmins("admin.new_user_registered", {
      userId: String(user._id),
      userName: user.name ?? user.firstName ?? "New user",
      userEmail: user.email ?? "",
    });
  } else {
    notifyAsync({ userId: String(user._id), event: "auth.login", data: { device } });
  }
  res.json({ user: { ...formatUser(user), hasPassword }, accessToken, isNewUser });
}

// ── Affiliate one-time token login ──

export async function handleAffiliateTokenLogin(req: Request, res: Response) {
  const { token } = req.body;
  if (!token || typeof token !== "string") {
    res.status(400).json({ error: "Login token is required" });
    return;
  }

  const user = await User.findOne({
    affiliateLoginToken: token,
    affiliateLoginTokenExpiry: { $gt: new Date() },
    isReferralPartner: true,
    isActive: true,
    isDeleted: { $ne: true },
  }).select("+affiliateLoginToken +affiliateLoginTokenExpiry");

  if (!user) {
    res.status(400).json({ error: "Invalid or expired login link. Please contact support." });
    return;
  }

  // Consume the token
  user.affiliateLoginToken = undefined;
  user.affiliateLoginTokenExpiry = undefined;
  await user.save();

  const { ownerId, actorId } = resolveTokenSubject(user);
  const { accessToken, refreshToken } = await generateTokenPair(ownerId, user.role, actorId);

  res.cookie(REFRESH_COOKIE, refreshToken, REFRESH_COOKIE_OPTIONS);
  logger.info(`[Auth] affiliate-token-login success userId=${user._id}`);
  res.json({ user: formatUser(user), accessToken });
}

// ── Affiliate code verification (first-login gate) ──

export async function handleAffiliateVerifyCode(req: Request, res: Response) {
  const { referralCode } = req.body;
  if (!referralCode || typeof referralCode !== "string") {
    res.status(400).json({ success: false, error: "Referral code is required" });
    return;
  }

  const user = await User.findById(req.userId);
  if (!user || !user.isReferralPartner) {
    res.status(403).json({ success: false, error: "Not authorized" });
    return;
  }

  const referral = await Referral.findOne({
    $or: [{ userId: user._id }, { email: user.email?.toLowerCase().trim() }],
    status: "approved",
    isDeleted: { $ne: true },
  }).lean();

  if (!referral || !referral.referredByCode || referral.referredByCode.toUpperCase() !== referralCode.toUpperCase().trim()) {
    res.status(400).json({ success: false, error: "Incorrect referral code. Please check your approval email and try again." });
    return;
  }

  user.affiliateCodeVerified = true;
  await user.save();

  logger.info(`[Auth] affiliate-verify-code success userId=${user._id}`);
  res.json({ success: true });
}

// ── Refresh token handler ──

export async function handleRefresh(req: Request, res: Response) {
  const token = req.cookies?.[REFRESH_COOKIE];
  logger.info(`[Auth] POST /refresh from ip=${req.ip} hasCookie=${!!token} cookies=${Object.keys(req.cookies ?? {}).join(",")}`);

  if (!token) {
    logger.warn(`[Auth] Refresh failed: no "${REFRESH_COOKIE}" cookie present. Origin=${req.headers.origin} Referer=${req.headers.referer}`);
    res.status(401).json({ error: "No refresh token provided" });
    return;
  }

  try {
    const { accessToken, refreshToken, userId } = await rotateRefreshToken(token, UserRole.USER);
    res.cookie(REFRESH_COOKIE, refreshToken, REFRESH_COOKIE_OPTIONS);
    logger.info(`[Auth] Refresh success for userId=${userId}`);
    res.json({ accessToken, userId });
  } catch (err) {
    // Clear the invalid cookie before re-throwing
    res.clearCookie(REFRESH_COOKIE, CLEAR_REFRESH_COOKIE_OPTIONS);
    throw err;
  }
}

// ── Session handler ──

export async function handleGetMe(req: Request, res: Response) {
  // For team members, `req.actorId` is the member's own id; for owners it
  // equals `req.userId`. /me always returns the *actual* logged-in user.
  const actorId = req.actorId ?? req.userId;
  logger.info(`[Auth] GET /me from ip=${req.ip} actorId=${actorId ?? "none"}`);
  if (!actorId) {
    logger.warn("[Auth] get-me failed: no actor on request");
    res.status(401).json({ error: "Authentication required" });
    return;
  }
  const [user, hasPassword] = await Promise.all([
    getUserById(actorId),
    userHasPassword(actorId),
  ]);
  if (!user) {
    logger.warn(`[Auth] get-me failed: user not found for actorId=${actorId}`);
    throw new AppError(404, "User not found");
  }

  if (user.isDeleted || !user.isActive) {
    // For referral-only partners: if their Referral record is still approved & active,
    // auto-restore the User (handles stale isDeleted flag from a prior delete+re-approve cycle)
    if ((user as any).isReferralOnly) {
      const ReferralModel = (await import("../models/Referral.js")).default;
      const activeRef = await ReferralModel.findOne({
        $or: [{ userId: user._id }, { email: user.email?.toLowerCase().trim() }],
        status: "approved",
        isActive: true,
        isDeleted: { $ne: true },
      });
      if (activeRef) {
        (user as any).isDeleted = false;
        (user as any).deletedAt = undefined;
        (user as any).isActive = true;
        await (user as any).save();
        logger.info(`[Auth] Auto-restored referral partner user=${user._id} — referral is approved & active`);
      } else {
        logger.warn(`[Auth] get-me failed: account disabled or deleted for actorId=${actorId}`);
        res.status(403).json({ error: user.isDeleted ? "This referral partner account has been deleted. Access is permanently revoked." : "Account has been disabled" });
        return;
      }
    } else {
      logger.warn(`[Auth] get-me failed: account disabled or deleted for actorId=${actorId}`);
      res.status(403).json({ error: user.isDeleted ? "This referral partner account has been deleted. Access is permanently revoked." : "Account has been disabled" });
      return;
    }
  }

  if ((user as any).isReferralOnly) {
    const Referral = (await import("../models/Referral.js")).default;
    const ref = await Referral.findOne({
      $or: [{ userId: user._id }, { email: user.email?.toLowerCase().trim() }],
      status: "approved",
      isActive: true,
      isDeleted: { $ne: true },
    }).sort({ createdAt: -1 });
    if (!ref) {
      logger.warn(`[Auth] get-me failed: no active approved referral for user=${user._id}`);
      res.status(403).json({ error: "Your referral partner account is not active or has not been approved." });
      return;
    }
  }

  logger.info(`[Auth] get-me success for actorId=${actorId}`);
  res.json({ user: { ...formatUser(user), hasPassword } });
}

// ── Change own password handler ──

export const handleChangePassword = async (req: Request, res: Response): Promise<void> => {
  try {
    // actorId is the real logged-in person (a team member changes their own password, not the owner's)
    const actorId = req.actorId ?? req.userId;
    logger.info(`[Auth] Change password attempt: actorId=${actorId} ip=${req.ip}`);
    if (!actorId) throw new AppError(401, "Authentication required");

    const { currentPassword, newPassword } = req.body as ChangePasswordBody;
    await changeOwnPassword(actorId, currentPassword, newPassword);
    notifyAsync({ userId: actorId, event: "auth.password_reset" });

    logger.info(`[Auth] Change password successful: actorId=${actorId}`);
    res.status(200).json({ success: true, message: "Password updated successfully", data: null });
  } catch (error) {
    logger.error(`[Auth] Change password failed: ${error instanceof Error ? error.message : "Unknown error"}`);
    throw error;
  }
};

// ── Forgot password ──

export const handleForgotPasswordSendOtp = async (req: Request, res: Response): Promise<void> => {
  try {
    logger.info(`[Auth] Forgot password OTP request: ip=${req.ip}`);
    const { email } = req.body as ForgotPasswordSendOtpBody;

    await sendPasswordResetOtp(email, "seller");

    // Same response whether or not the account exists, so emails can't be probed
    res.status(200).json({
      success: true,
      message: "If an account exists for this email, a reset code has been sent.",
      data: null,
    });
  } catch (error) {
    logger.error(`[Auth] Forgot password OTP request failed: ${error instanceof Error ? error.message : "Unknown error"}`);
    throw error;
  }
};

export const handleForgotPasswordVerifyOtp = async (req: Request, res: Response): Promise<void> => {
  try {
    logger.info(`[Auth] Forgot password OTP verification attempt: ip=${req.ip}`);
    const { email, otp } = req.body as ForgotPasswordVerifyOtpBody;

    const { resetToken, expiresInMinutes } = await verifyPasswordResetOtp(email, otp, "seller");

    logger.info(`[Auth] Forgot password OTP verified: ip=${req.ip}`);
    res.status(200).json({
      success: true,
      message: "Code verified. You can now set a new password.",
      data: { resetToken, expiresInMinutes },
    });
  } catch (error) {
    logger.error(`[Auth] Forgot password OTP verification failed: ${error instanceof Error ? error.message : "Unknown error"}`);
    throw error;
  }
};

export const handleForgotPasswordReset = async (req: Request, res: Response): Promise<void> => {
  try {
    logger.info(`[Auth] Password reset attempt: ip=${req.ip}`);
    const { resetToken, newPassword } = req.body as ForgotPasswordResetBody;

    const { userId } = await resetPasswordWithToken(resetToken, newPassword, "seller");
    notifyAsync({ userId, event: "auth.password_reset" });

    logger.info(`[Auth] Password reset successful: userId=${userId}`);
    res.status(200).json({
      success: true,
      message: "Password reset successfully. Please log in with your new password.",
      data: null,
    });
  } catch (error) {
    logger.error(`[Auth] Password reset failed: ${error instanceof Error ? error.message : "Unknown error"}`);
    throw error;
  }
};

// ── Onboarding handler ──

export async function handleOnboarding(req: Request, res: Response) {
  if (!req.userId) {
    res.status(401).json({ error: "Authentication required" });
    return;
  }

  const user = await completeOnboarding(req.userId, req.body);
  const hasPassword = await userHasPassword(String(user._id));
  res.json({ user: { ...formatUser(user), hasPassword } });
}

// ── Logout handler ──

export async function handleLogout(req: Request, res: Response) {
  logger.info(`[Auth] POST /logout from ip=${req.ip}`);
  const token = req.cookies?.[REFRESH_COOKIE];
  if (token) {
    try {
      await revokeRefreshToken(token);
      logger.info("[Auth] Refresh token revoked on logout");
    } catch (err) {
      logger.warn("[Auth] Failed to revoke refresh token on logout", err);
    }
  }
  res.clearCookie(REFRESH_COOKIE, CLEAR_REFRESH_COOKIE_OPTIONS);
  res.json({ message: "Logged out" });
}
