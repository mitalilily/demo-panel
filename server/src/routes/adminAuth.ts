import { Router } from "express";
import { requireAdminAuth } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import { loginLimiter, otpSendLimiter } from "../middleware/rateLimiter.js";
import {
  adminLoginValidation,
  changePasswordValidation,
  forgotPasswordSendOtpValidation,
  forgotPasswordVerifyOtpValidation,
  forgotPasswordResetValidation,
} from "../validators/auth.validator.js";
import {
  handleAdminLogin,
  handleAdminRefresh,
  handleAdminGetMe,
  handleAdminChangePassword,
  handleAdminLogout,
  handleAdminForgotPasswordSendOtp,
  handleAdminForgotPasswordVerifyOtp,
  handleAdminForgotPasswordReset,
} from "../controllers/adminAuth.controller.js";

const router = Router();

// Password-only login
router.post("/login", loginLimiter, adminLoginValidation, validate, asyncHandler(handleAdminLogin));

// Forgot password: email code → verify → set new password
router.post("/forgot-password/send-otp", otpSendLimiter, forgotPasswordSendOtpValidation, validate, asyncHandler(handleAdminForgotPasswordSendOtp) );
router.post("/forgot-password/verify-otp", loginLimiter, forgotPasswordVerifyOtpValidation, validate, asyncHandler(handleAdminForgotPasswordVerifyOtp));
router.post("/forgot-password/reset", loginLimiter, forgotPasswordResetValidation, validate, asyncHandler(handleAdminForgotPasswordReset));

// Refresh access token
router.post("/refresh", asyncHandler(handleAdminRefresh));

// Protected
router.get("/me", requireAdminAuth, asyncHandler(handleAdminGetMe));

// Self-service password change — both staff admin and superadmin
router.post(
  "/change-password",
  requireAdminAuth,
  changePasswordValidation,
  validate,
  asyncHandler(handleAdminChangePassword),
);

// Logout
router.post("/logout", asyncHandler(handleAdminLogout));

export default router;
