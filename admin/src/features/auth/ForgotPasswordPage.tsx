import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowLeft, CheckCircle2, Eye, EyeOff, Loader2, Lock, Mail } from "lucide-react";
import { AppLogo } from "@/components/common/AppLogo";
import { OtpInput } from "@/components/auth/OtpInput";
import {
  useForgotPasswordSendOtp,
  useForgotPasswordVerifyOtp,
  useForgotPasswordReset,
} from "@/features/auth/queries";

const RESEND_COOLDOWN = 30;
const PASSWORD_MIN = 8;
const PASSWORD_MAX = 15; // matches the admin login form's password field limit
const EASE = [0.22, 1, 0.36, 1] as const;

type Step = "email" | "otp" | "password" | "done";

const slideVariants = {
  enter: { opacity: 0, x: 20 },
  center: { opacity: 1, x: 0 },
  exit: { opacity: 0, x: -20 },
};

function FieldShell({ focused, icon, children }: { focused: boolean; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <div
      className={`flex items-center h-12 rounded-lg border transition-all duration-200 ${
        focused ? "border-primary bg-primary/[0.03] ring-[3px] ring-primary-bg" : "border-border-light bg-background hover:border-primary/20"
      }`}
    >
      <span className={`flex items-center justify-center w-10 h-full transition-colors ${focused ? "text-primary" : "text-muted"}`}>
        {icon}
      </span>
      {children}
    </div>
  );
}

function ErrorText({ message }: { message: string }) {
  return (
    <motion.p
      initial={{ opacity: 0, y: -4 }}
      animate={{ opacity: 1, y: 0 }}
      role="alert"
      className="text-xs text-danger font-medium bg-danger-bg rounded-lg px-3 py-2"
    >
      {message}
    </motion.p>
  );
}

function PrimaryButton({ loading, label, loadingLabel }: { loading: boolean; label: string; loadingLabel: string }) {
  return (
    <motion.button
      type="submit"
      disabled={loading}
      whileHover={{ scale: loading ? 1 : 1.01 }}
      whileTap={{ scale: loading ? 1 : 0.98 }}
      className="w-full inline-flex items-center justify-center gap-2 h-12 text-sm font-bold text-[#F7FAFC] bg-primary rounded-lg transition-all shadow-[0_8px_24px_rgba(22,133,148,0.18)] hover:bg-primary-hover hover:text-[#193A46] disabled:opacity-60 disabled:cursor-not-allowed"
    >
      {loading ? (
        <>
          <Loader2 className="w-4 h-4 animate-spin" />
          {loadingLabel}
        </>
      ) : (
        label
      )}
    </motion.button>
  );
}

export default function ForgotPasswordPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const [step, setStep] = useState<Step>("email");
  const [email, setEmail] = useState(searchParams.get("email") ?? "");
  const [resetToken, setResetToken] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [focused, setFocused] = useState<string | null>(null);
  const [resendTimer, setResendTimer] = useState(0);
  const [formError, setFormError] = useState<string | null>(null);

  const sendOtp = useForgotPasswordSendOtp();
  const verifyOtp = useForgotPasswordVerifyOtp();
  const resetPassword = useForgotPasswordReset();

  const loading = sendOtp.isPending || verifyOtp.isPending || resetPassword.isPending;
  const error = formError ?? sendOtp.error?.message ?? verifyOtp.error?.message ?? resetPassword.error?.message ?? null;

  useEffect(() => {
    if (resendTimer <= 0) return;
    const id = setTimeout(() => setResendTimer((t) => t - 1), 1000);
    return () => clearTimeout(id);
  }, [resendTimer]);

  const clearErrors = () => {
    setFormError(null);
    sendOtp.reset();
    verifyOtp.reset();
    resetPassword.reset();
  };

  const requestCode = async () => {
    clearErrors();
    try {
      await sendOtp.mutateAsync(email.trim());
      setStep("otp");
      setResendTimer(RESEND_COOLDOWN);
    } catch { /* shown via mutation error */ }
  };

  const handleEmailSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) return;
    void requestCode();
  };

  const handleOtpComplete = async (otp: string) => {
    clearErrors();
    try {
      const result = await verifyOtp.mutateAsync({ email: email.trim(), otp });
      setResetToken(result.resetToken);
      setStep("password");
    } catch { /* shown via mutation error */ }
  };

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    clearErrors();
    if (newPassword.length < PASSWORD_MIN) {
      setFormError(`Password must be at least ${PASSWORD_MIN} characters`);
      return;
    }
    if (newPassword !== confirmPassword) {
      setFormError("Passwords do not match");
      return;
    }
    try {
      await resetPassword.mutateAsync({ resetToken, newPassword });
      setStep("done");
    } catch { /* shown via mutation error */ }
  };

  const startOver = () => {
    clearErrors();
    setResetToken("");
    setNewPassword("");
    setConfirmPassword("");
    setStep("email");
  };

  const transition = { duration: 0.25, ease: EASE };

  return (
    <div className="min-h-screen flex bg-background">
      {/* Left branding panel (desktop) — same look as the login page */}
      <aside className="hidden lg:flex lg:w-[48%] xl:w-[52%] min-h-screen flex-col justify-center p-10 xl:p-16 bg-[#168594] text-[#F7FAFC]">
        <AppLogo size="lg" className="mb-10" />
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#D6E7EA] mb-5">Account recovery</p>
        <h1 className="text-[38px] xl:text-[46px] font-bold text-[#F7FAFC] leading-[1.04] mb-4">Get back into your workspace.</h1>
        <p className="text-[#F7FAFC]/75 text-sm leading-6 max-w-lg">
          We'll email a one-time code to your admin address. For your security, every other device will be signed out once you reset.
        </p>
      </aside>

      <div className="flex-1 flex flex-col bg-background">
        <div className="lg:hidden flex items-center px-5 h-16 border-b border-[#D6E7EA] bg-[#168594]">
          <AppLogo size="sm" />
        </div>

        <div className="flex-1 flex items-center justify-center px-5 sm:px-8 py-10 sm:py-16">
          <div className="w-full max-w-[440px]">
            <AnimatePresence mode="wait">
              {step === "email" && (
                <motion.div key="email" variants={slideVariants} initial="enter" animate="center" exit="exit" transition={transition}>
                  <Link to="/login" className="inline-flex items-center gap-1.5 text-xs font-medium text-muted hover:text-foreground transition-colors mb-8 no-underline">
                    <ArrowLeft className="w-3.5 h-3.5" />
                    Back to login
                  </Link>
                  <div className="mb-8">
                    <h2 className="text-3xl sm:text-4xl font-bold text-foreground leading-tight mb-2">Forgot password?</h2>
                    <p className="text-sm leading-6 text-muted">Enter your admin email and we'll send you a 6-digit code to reset your password.</p>
                  </div>
                  <form onSubmit={handleEmailSubmit} className="space-y-4">
                    <FieldShell focused={focused === "email"} icon={<Mail className="w-4 h-4" />}>
                      <input
                        type="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        onFocus={() => setFocused("email")}
                        onBlur={() => setFocused(null)}
                        placeholder="admin@demo-panel.local"
                        autoComplete="username"
                        autoFocus
                        required
                        className="flex-1 h-full pr-3 text-sm font-medium text-foreground bg-transparent border-none outline-none placeholder:text-tertiary"
                      />
                    </FieldShell>
                    {error && <ErrorText message={error} />}
                    <PrimaryButton loading={loading} label="Send reset code" loadingLabel="Sending..." />
                  </form>
                </motion.div>
              )}

              {step === "otp" && (
                <motion.div key="otp" variants={slideVariants} initial="enter" animate="center" exit="exit" transition={transition}>
                  <button
                    type="button"
                    onClick={startOver}
                    className="flex items-center gap-1.5 text-xs font-medium text-muted hover:text-foreground transition-colors mb-8"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    Change email
                  </button>
                  <div className="mb-8">
                    <h2 className="text-2xl sm:text-3xl font-bold text-foreground mb-2">Check your email</h2>
                    <p className="text-sm text-muted">
                      If an admin account exists for <span className="font-semibold text-foreground">{email.trim()}</span>, we've sent a 6-digit code to it.
                    </p>
                  </div>
                  <div className="mb-6">
                    <OtpInput onComplete={handleOtpComplete} disabled={loading} length={6} />
                  </div>
                  {verifyOtp.isPending && (
                    <div className="flex items-center justify-center gap-2 mb-4">
                      <Loader2 className="w-4 h-4 text-primary animate-spin" />
                      <span className="text-sm text-muted">Verifying...</span>
                    </div>
                  )}
                  {error && <ErrorText message={error} />}
                  <p className="text-center text-sm text-muted mt-4">
                    Didn't receive the code?{" "}
                    {resendTimer > 0 ? (
                      <span className="text-tertiary">Resend in {resendTimer}s</span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void requestCode()}
                        disabled={loading}
                        className="text-primary font-semibold hover:text-primary-hover transition-colors disabled:opacity-50"
                      >
                        Resend
                      </button>
                    )}
                  </p>
                </motion.div>
              )}

              {step === "password" && (
                <motion.div key="password" variants={slideVariants} initial="enter" animate="center" exit="exit" transition={transition}>
                  <div className="mb-8">
                    <h2 className="text-2xl sm:text-3xl font-bold text-foreground mb-2">Set a new password</h2>
                    <p className="text-sm text-muted">Use {PASSWORD_MIN}–{PASSWORD_MAX} characters. You'll be signed out of all other devices.</p>
                  </div>
                  <form onSubmit={handlePasswordSubmit} className="space-y-4">
                    <FieldShell focused={focused === "new"} icon={<Lock className="w-4 h-4" />}>
                      <input
                        type={showPassword ? "text" : "password"}
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value.slice(0, PASSWORD_MAX))}
                        onFocus={() => setFocused("new")}
                        onBlur={() => setFocused(null)}
                        placeholder="New password"
                        maxLength={PASSWORD_MAX}
                        autoComplete="new-password"
                        autoFocus
                        className="flex-1 h-full text-sm font-medium text-foreground bg-transparent border-none outline-none placeholder:text-tertiary"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((s) => !s)}
                        tabIndex={-1}
                        aria-label={showPassword ? "Hide password" : "Show password"}
                        className="px-3 text-muted hover:text-foreground transition-colors"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </FieldShell>
                    <FieldShell focused={focused === "confirm"} icon={<Lock className="w-4 h-4" />}>
                      <input
                        type={showPassword ? "text" : "password"}
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value.slice(0, PASSWORD_MAX))}
                        onFocus={() => setFocused("confirm")}
                        onBlur={() => setFocused(null)}
                        placeholder="Confirm new password"
                        maxLength={PASSWORD_MAX}
                        autoComplete="new-password"
                        className="flex-1 h-full pr-3 text-sm font-medium text-foreground bg-transparent border-none outline-none placeholder:text-tertiary"
                      />
                    </FieldShell>
                    {error && <ErrorText message={error} />}
                    <PrimaryButton loading={loading} label="Reset password" loadingLabel="Resetting..." />
                    {resetPassword.isError && (
                      <button
                        type="button"
                        onClick={startOver}
                        className="w-full text-center text-sm font-semibold text-primary hover:text-primary-hover transition-colors"
                      >
                        Start again
                      </button>
                    )}
                  </form>
                </motion.div>
              )}

              {step === "done" && (
                <motion.div key="done" variants={slideVariants} initial="enter" animate="center" exit="exit" transition={transition} className="text-center">
                  <div className="mx-auto mb-6 flex h-14 w-14 items-center justify-center rounded-full bg-primary-bg text-primary">
                    <CheckCircle2 className="w-7 h-7" />
                  </div>
                  <h2 className="text-2xl sm:text-3xl font-bold text-foreground mb-2">Password reset</h2>
                  <p className="text-sm text-muted mb-8">Your password has been updated. Sign in with your new password to continue.</p>
                  <button
                    type="button"
                    onClick={() => navigate("/login", { replace: true })}
                    className="w-full h-12 rounded-lg bg-primary text-sm font-bold text-[#F7FAFC] hover:bg-primary-hover hover:text-[#193A46] transition-colors"
                  >
                    Back to login
                  </button>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      </div>
    </div>
  );
}
