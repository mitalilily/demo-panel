import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import { otpSendLimiter, loginLimiter } from "../middleware/rateLimiter.js";
import {
  sendOtpValidation,
  verifyOtpValidation,
  loginPasswordValidation,
  googleLoginValidation,
  onboardingValidation,
  changePasswordValidation,
  forgotPasswordSendOtpValidation,
  forgotPasswordVerifyOtpValidation,
  forgotPasswordResetValidation,
} from "../validators/auth.validator.js";
import {
  handleSendOtp,
  handleVerifyOtp,
  handleLoginPassword,
  handleGoogleLogin,
  handleRefresh,
  handleGetMe,
  handleOnboarding,
  handleLogout,
  handleChangePassword,
  handleForgotPasswordSendOtp,
  handleForgotPasswordVerifyOtp,
  handleForgotPasswordReset,
  handleAffiliateTokenLogin,
  handleAffiliateVerifyCode,
} from "../controllers/auth.controller.js";

const router = Router();

// OTP flow
router.post("/send-otp", otpSendLimiter, sendOtpValidation, validate, asyncHandler(handleSendOtp));
router.post("/verify-otp", loginLimiter, verifyOtpValidation, validate, asyncHandler(handleVerifyOtp));

// Password login
router.post("/login", loginLimiter, loginPasswordValidation, validate, asyncHandler(handleLoginPassword));

// Google OAuth
router.post("/google", loginLimiter, googleLoginValidation, validate, asyncHandler(handleGoogleLogin));

// Forgot password: email code → verify → set new password
router.post(
  "/forgot-password/send-otp",
  otpSendLimiter,
  forgotPasswordSendOtpValidation,
  validate,
  asyncHandler(handleForgotPasswordSendOtp),
);
router.post(
  "/forgot-password/verify-otp",
  loginLimiter,
  forgotPasswordVerifyOtpValidation,
  validate,
  asyncHandler(handleForgotPasswordVerifyOtp),
);
router.post(
  "/forgot-password/reset",
  loginLimiter,
  forgotPasswordResetValidation,
  validate,
  asyncHandler(handleForgotPasswordReset),
);

// Refresh access token (reads httpOnly cookie)
router.post("/refresh", asyncHandler(handleRefresh));

// Protected
router.get("/me", requireAuth, asyncHandler(handleGetMe));
router.post("/onboarding", requireAuth, onboardingValidation, validate, asyncHandler(handleOnboarding));
router.post(
  "/change-password",
  requireAuth,
  changePasswordValidation,
  validate,
  asyncHandler(handleChangePassword),
);

// Affiliate one-time token login (legacy, kept for existing links in-flight)
router.post("/affiliate-login", loginLimiter, asyncHandler(handleAffiliateTokenLogin));

// Affiliate first-login code verification gate
router.post("/affiliate-verify-code", requireAuth, asyncHandler(handleAffiliateVerifyCode));

// Logout
router.post("/logout", asyncHandler(handleLogout));

export default router;
