import { useState, useEffect } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import type { User } from "@/contexts/AuthContext";
import { AppLogo } from "@/components/common/AppLogo";
import { useSendOtp, useVerifyOtp, useLoginWithPassword } from "@/queries/useAuth";
import { BrandingPanel } from "@/components/auth/BrandingPanel";
import { IdentifierStep } from "@/components/auth/IdentifierStep";
import { OtpVerificationStep } from "@/components/auth/OtpVerificationStep";

// ── Constants ──

const RESEND_COOLDOWN = 30; // seconds

// ── Types ──

type LoginMethod = "otp" | "password";
type AuthStep = "identifier" | "otp";

// ── Main page ──

export function SignUpPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { login, user } = useAuth();

  // OTP flow state
  const [step, setStep] = useState<AuthStep>("identifier");
  const [identifier, setIdentifier] = useState("");
  const [isNewUser, setIsNewUser] = useState(false);
  const [resendTimer, setResendTimer] = useState(0);

  // Login method
  const [loginMethod, setLoginMethod] = useState<LoginMethod>("password");
  const initialPassword = "";

  // Read URL params (e.g. from partner approval email)
  useEffect(() => {
    const emailParam = searchParams.get("email");
    const methodParam = searchParams.get("method");


    if (emailParam) {
      setIdentifier(emailParam.trim());
      if (methodParam === "password" || !methodParam) {
        setLoginMethod("password");
      }
    }

  }, [searchParams]);

  const sendOtpMutation = useSendOtp();
  const verifyOtpMutation = useVerifyOtp();
  const loginPasswordMutation = useLoginWithPassword();

  const loading = sendOtpMutation.isPending || verifyOtpMutation.isPending || loginPasswordMutation.isPending;
  const error = sendOtpMutation.error?.message ?? verifyOtpMutation.error?.message ?? loginPasswordMutation.error?.message ?? null;

  // Redirect if already logged in — skip when affiliate auto-login params are present
  useEffect(() => {
    if (!user) return;
    if (searchParams.get("email") && searchParams.get("pwd")) return;
    navigate(user.onboardingComplete ? "/home" : "/onboarding", { replace: true });
  }, [user, navigate, searchParams]);

  // Resend countdown
  useEffect(() => {
    if (resendTimer <= 0) return;
    const id = setTimeout(() => setResendTimer((t) => t - 1), 1000);
    return () => clearTimeout(id);
  }, [resendTimer]);

  // ── Helpers ──

  function afterLogin(resultUser: User, newUser = false) {
    login(resultUser);
    navigate(newUser || !resultUser.onboardingComplete ? "/onboarding" : "/home", {
      replace: true,
    });
  }

  function resetMutations() {
    sendOtpMutation.reset();
    verifyOtpMutation.reset();
    loginPasswordMutation.reset();
  }

  // ── OTP flow ──

  async function sendOtp() {
    resetMutations();
    const result = await sendOtpMutation.mutateAsync(identifier.trim());
    setIsNewUser(result.isNewUser);
    setStep("otp");
    setResendTimer(RESEND_COOLDOWN);
  }

  async function handleIdentifierSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!identifier.trim()) return;
    try { await sendOtp(); } catch { /* captured by mutation */ }
  }

  async function handleOtpComplete(code: string) {
    resetMutations();
    try {
      const result = await verifyOtpMutation.mutateAsync({ identifier: identifier.trim(), code });
      afterLogin(result.user, result.isNewUser);
    } catch { /* captured by mutation */ }
  }

  async function handleResend() {
    if (resendTimer > 0) return;
    try { await sendOtp(); } catch { /* captured by mutation */ }
  }

  // ── Password flow ──

  async function handlePasswordSubmit(password: string) {
    resetMutations();
    try {
      const result = await loginPasswordMutation.mutateAsync({ identifier: identifier.trim(), password });
      afterLogin(result.user);
    } catch { /* captured by mutation */ }
  }

  function switchLoginMethod(method: LoginMethod) {
    setLoginMethod(method);
    resetMutations();
  }

  function goBack() {
    setStep("identifier");
    resetMutations();
  }

  return (
    <div className="searchcraft-auth">
      <BrandingPanel />
      <main className="auth-main" id="auth-content">
        <div className="auth-mobile-brand"><AppLogo size="md" /></div>
        <div className="auth-form">
          {step === "identifier" ? (
            <IdentifierStep loginMethod={loginMethod} identifier={identifier} initialPassword={initialPassword} loading={loading} error={error}
              onLoginMethodChange={switchLoginMethod} onIdentifierChange={setIdentifier} onOtpSubmit={handleIdentifierSubmit}
              onPasswordSubmit={handlePasswordSubmit} onGoogleSuccess={afterLogin}/>
          ) : (
            <OtpVerificationStep identifier={identifier} isNewUser={isNewUser} loading={loading} error={error} resendTimer={resendTimer}
              onBack={goBack} onOtpComplete={handleOtpComplete} onResend={handleResend}/>
          )}
        </div>
        <footer className="auth-footer">© {new Date().getFullYear()} SearchCraft Digital</footer>
      </main>
    </div>
  );
}
