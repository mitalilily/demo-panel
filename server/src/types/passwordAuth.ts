// Request bodies for password endpoints (seller /auth/* and admin /admin/auth/*), already validated

export interface ChangePasswordBody {
  currentPassword?: string;
  newPassword: string;
}

export interface ForgotPasswordSendOtpBody {
  email: string;
}

export interface ForgotPasswordVerifyOtpBody {
  email: string;
  otp: string;
}

export interface ForgotPasswordResetBody {
  resetToken: string;
  newPassword: string;
}
