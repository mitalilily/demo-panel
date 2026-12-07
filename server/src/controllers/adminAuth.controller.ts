import type { Request, Response } from "express";
import {
  loginWithPassword,
  rotateRefreshToken,
  revokeRefreshToken,
  getUserById,
  changeOwnPassword,
} from "../services/auth.js";
import { ADMIN_ROLES } from "../models/User.js";
import { notifyAsync } from "../services/notificationService.js";
import logger from "../config/logger.js";
import { REFRESH_TOKEN_MAX_AGE_MS } from "../config/constants.js";
import { AppError } from "../utils/AppError.js";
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

// ── Cookie configuration ──

const REFRESH_COOKIE = "demo_panel_admin_rt"; // separate from customer refresh token
const SECURE_COOKIES = process.env.COOKIE_SECURE !== "false";

const COOKIE_BASE = {
  httpOnly: true,
  secure: SECURE_COOKIES,
};

const REFRESH_COOKIE_OPTIONS = {
  ...COOKIE_BASE,
  sameSite: "lax" as const,
  maxAge: REFRESH_TOKEN_MAX_AGE_MS,
  path: "/",
};

/** Same shape minus maxAge — used for clearCookie calls */
const CLEAR_REFRESH_COOKIE_OPTIONS = {
  ...COOKIE_BASE,
  sameSite: "lax" as const,
  path: "/",
};

// ── Helpers ──

function formatUser(user: {
  _id: unknown;
  email?: string;
  phone?: string;
  name?: string;
  firstName?: string;
  lastName?: string;
  role: string;
  designation?: string;
  roleLabel?: string;
  assignedSellerIds?: { toString(): string }[];
  canAccessAllSellers?: boolean;
  permissions?: string[];
  isVerified: boolean;
  onboardingComplete: boolean;
}) {
  return {
    id: user._id,
    email: user.email ?? null,
    phone: user.phone ?? null,
    name: user.name ?? null,
    firstName: user.firstName ?? null,
    lastName: user.lastName ?? null,
    role: user.role,
    designation: user.designation ?? null,
    roleLabel: user.roleLabel ?? null,
    assignedSellerIds: (user.assignedSellerIds ?? []).map((id) => id.toString()),
    canAccessAllSellers: Boolean(user.canAccessAllSellers),
    permissions: user.permissions ?? [],
    isVerified: user.isVerified,
    onboardingComplete: user.onboardingComplete,
  };
}

// ── Login (password only) ──

export async function handleAdminLogin(req: Request, res: Response) {
  logger.info(`[AdminAuth] POST /login from ip=${req.ip}`);
  const { user, accessToken, refreshToken } = await loginWithPassword(
    req.body.email,
    req.body.password,
  );

  // Extra safety: ensure only admin/superadmin accounts can log in here
  if (!ADMIN_ROLES.includes(user.role)) {
    logger.warn(`[AdminAuth] Non-admin user attempted admin login: userId=${user._id} role=${user.role}`);
    throw new AppError(403, "Access denied");
  }

  res.cookie(REFRESH_COOKIE, refreshToken, REFRESH_COOKIE_OPTIONS);
  logger.info(`[AdminAuth] Login success → setting cookie="${REFRESH_COOKIE}" secure=${REFRESH_COOKIE_OPTIONS.secure} sameSite=${REFRESH_COOKIE_OPTIONS.sameSite} path=${REFRESH_COOKIE_OPTIONS.path}`);
  res.json({ user: formatUser(user), accessToken });
}

// ── Refresh token ──

export async function handleAdminRefresh(req: Request, res: Response) {
  const token = req.cookies?.[REFRESH_COOKIE];
  logger.info(`[AdminAuth] POST /refresh from ip=${req.ip} hasCookie=${!!token} cookies=${Object.keys(req.cookies ?? {}).join(",")}`);

  if (!token) {
    logger.warn(`[AdminAuth] Refresh failed: no "${REFRESH_COOKIE}" cookie. Origin=${req.headers.origin} Referer=${req.headers.referer}`);
    res.status(401).json({ error: "No refresh token provided" });
    return;
  }

  try {
    const { accessToken, refreshToken } = await rotateRefreshToken(token, ADMIN_ROLES);
    res.cookie(REFRESH_COOKIE, refreshToken, REFRESH_COOKIE_OPTIONS);
    logger.info("[AdminAuth] Refresh token rotated successfully");
    res.json({ accessToken });
  } catch (err) {
    // Clear the invalid cookie before re-throwing
    res.clearCookie(REFRESH_COOKIE, CLEAR_REFRESH_COOKIE_OPTIONS);
    throw err;
  }
}

// ── Session ──

export async function handleAdminGetMe(req: Request, res: Response) {
  logger.info(`[AdminAuth] GET /me from ip=${req.ip} userId=${req.userId ?? "none"}`);
  if (!req.userId) {
    logger.warn("[AdminAuth] get-me failed: no userId on request");
    res.status(401).json({ error: "Authentication required" });
    return;
  }
  const user = await getUserById(req.userId);
  if (!user) {
    logger.warn(`[AdminAuth] get-me failed: user not found for userId=${req.userId}`);
    throw new AppError(404, "User not found");
  }
  if (!ADMIN_ROLES.includes(user.role)) {
    logger.warn(`[AdminAuth] get-me failed: non-admin role=${user.role} for userId=${req.userId}`);
    throw new AppError(403, "Access denied");
  }
  logger.info(`[AdminAuth] get-me success for userId=${req.userId}`);
  res.json({ user: formatUser(user) });
}

// ── Change own password (self-service) ──

export const handleAdminChangePassword = async (req: Request, res: Response): Promise<void> => {
  try {
    const actorId = req.actorId ?? req.userId;
    logger.info(`[AdminAuth] Change password attempt: actorId=${actorId} ip=${req.ip}`);
    if (!actorId) throw new AppError(401, "Authentication required");

    const { currentPassword, newPassword } = req.body as ChangePasswordBody;
    await changeOwnPassword(actorId, currentPassword, newPassword);
    notifyAsync({ userId: actorId, event: "admin.password_changed" });

    logger.info(`[AdminAuth] Change password successful: actorId=${actorId}`);
    res.status(200).json({ success: true, message: "Password updated successfully", data: null });
  } catch (error) {
    logger.error(`[AdminAuth] Change password failed: ${error instanceof Error ? error.message : "Unknown error"}`);
    throw error;
  }
};

// ── Forgot password ──

export const handleAdminForgotPasswordSendOtp = async (req: Request, res: Response): Promise<void> => {
  try {
    logger.info(`[AdminAuth] Forgot password OTP request: ip=${req.ip}`);
    const { email } = req.body as ForgotPasswordSendOtpBody;

    await sendPasswordResetOtp(email, "admin");

    // Same response whether or not the account exists, so emails can't be probed
    res.status(200).json({
      success: true,
      message: "If an admin account exists for this email, a reset code has been sent.",
      data: null,
    });
  } catch (error) {
    logger.error(`[AdminAuth] Forgot password OTP request failed: ${error instanceof Error ? error.message : "Unknown error"}`);
    throw error;
  }
};

export const handleAdminForgotPasswordVerifyOtp = async (req: Request, res: Response): Promise<void> => {
  try {
    logger.info(`[AdminAuth] Forgot password OTP verification attempt: ip=${req.ip}`);
    const { email, otp } = req.body as ForgotPasswordVerifyOtpBody;

    const { resetToken, expiresInMinutes } = await verifyPasswordResetOtp(email, otp, "admin");

    logger.info(`[AdminAuth] Forgot password OTP verified: ip=${req.ip}`);
    res.status(200).json({
      success: true,
      message: "Code verified. You can now set a new password.",
      data: { resetToken, expiresInMinutes },
    });
  } catch (error) {
    logger.error(`[AdminAuth] Forgot password OTP verification failed: ${error instanceof Error ? error.message : "Unknown error"}`);
    throw error;
  }
};

export const handleAdminForgotPasswordReset = async (req: Request, res: Response): Promise<void> => {
  try {
    logger.info(`[AdminAuth] Password reset attempt: ip=${req.ip}`);
    const { resetToken, newPassword } = req.body as ForgotPasswordResetBody;

    const { userId } = await resetPasswordWithToken(resetToken, newPassword, "admin");
    notifyAsync({ userId, event: "admin.password_changed" });

    logger.info(`[AdminAuth] Password reset successful: userId=${userId}`);
    res.status(200).json({
      success: true,
      message: "Password reset successfully. Please log in with your new password.",
      data: null,
    });
  } catch (error) {
    logger.error(`[AdminAuth] Password reset failed: ${error instanceof Error ? error.message : "Unknown error"}`);
    throw error;
  }
};

// ── Logout ──

export async function handleAdminLogout(req: Request, res: Response) {
  logger.info(`[AdminAuth] POST /logout from ip=${req.ip}`);
  const token = req.cookies?.[REFRESH_COOKIE];
  if (token) {
    try {
      await revokeRefreshToken(token);
      logger.info("[AdminAuth] Refresh token revoked on logout");
    } catch (err) {
      logger.warn("[AdminAuth] Failed to revoke refresh token on logout", err);
    }
  }
  res.clearCookie(REFRESH_COOKIE, CLEAR_REFRESH_COOKIE_OPTIONS);
  res.json({ message: "Logged out" });
}
