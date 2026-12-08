import { useState, useCallback, useEffect } from "react";
import { Link } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
import { Lock, Eye, EyeOff, Mail, UserRound } from "lucide-react";
import { animationConfig } from "@/config/animations";
import { GoogleButton } from "./GoogleButton";
import { ErrorBanner } from "./ErrorBanner";
import { SubmitButton } from "./SubmitButton";
import type { User } from "@/contexts/AuthContext";

type LoginMethod = "otp" | "password";
const GOOGLE_ENABLED = Boolean(import.meta.env.VITE_GOOGLE_CLIENT_ID);

const slideVariants = {
  enter: { opacity: 0, x: 20 },
  center: { opacity: 1, x: 0 },
  exit: { opacity: 0, x: -20 },
};

const formSlideVariants = {
  enter: (dir: number) => ({ opacity: 0, x: dir * 40 }),
  center: { opacity: 1, x: 0 },
  exit: (dir: number) => ({ opacity: 0, x: dir * -40 }),
};

interface IdentifierStepProps {
  loginMethod: LoginMethod;
  identifier: string;
  initialPassword?: string;
  loading: boolean;
  error: string | null;
  onLoginMethodChange: (method: LoginMethod) => void;
  onIdentifierChange: (value: string) => void;
  onOtpSubmit: (e: React.FormEvent) => void;
  onPasswordSubmit: (password: string) => void;
  onGoogleSuccess: (user: User, isNewUser?: boolean) => void;
}

export function IdentifierStep({
  loginMethod,
  identifier,
  initialPassword = "",
  loading,
  error,
  onLoginMethodChange,
  onIdentifierChange,
  onOtpSubmit,
  onPasswordSubmit,
  onGoogleSuccess,
}: IdentifierStepProps) {
  const [focusedField, setFocusedField] = useState<string | null>(null);
  const [password, setPassword] = useState(initialPassword);
  const [showPassword, setShowPassword] = useState(false);
  const [slideDir, setSlideDir] = useState(1);
  const [googleLoading, setGoogleLoading] = useState(false);

  useEffect(() => {
    if (initialPassword) {
      setPassword(initialPassword);
    }
  }, [initialPassword]);

  const handleGoogleLoadingChange = useCallback((isLoading: boolean) => {
    setGoogleLoading(isLoading);
  }, []);

  function handlePasswordSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!identifier.trim() || !password) return;
    onPasswordSubmit(password);
  }

  function handleMethodChange(method: LoginMethod) {
    setSlideDir(method === "password" ? 1 : -1);
    onLoginMethodChange(method);
  }

  // Email-only identifier input
  function renderIdentifierInput() {
    return (
      <div
        className={`relative flex items-center h-12 rounded-lg border transition-all duration-200 ${
          focusedField === "identifier"
            ? "border-primary/40 bg-primary/[0.02] ring-[3px] ring-primary-bg"
            : "border-border-light bg-surface-muted/50 hover:border-border"
        }`}
      >
        <span className={`flex items-center justify-center w-10 h-full transition-colors ${focusedField === "identifier" ? "text-primary" : "text-tertiary"}`}>
          <Mail className="w-4 h-4" />
        </span>
        <input
          type="email"
          inputMode="email"
          value={identifier}
          onChange={(e) => onIdentifierChange(e.target.value)}
          onFocus={() => setFocusedField("identifier")}
          onBlur={() => setFocusedField(null)}
          placeholder="you@company.com"
          autoFocus
          className="flex-1 h-full pr-3 text-sm font-medium text-foreground bg-transparent border-none outline-none placeholder:text-tertiary"
        />
      </div>
    );
  }

  return (
    <motion.div
      key="identifier"
      variants={slideVariants}
      initial="enter"
      animate="center"
      exit="exit"
      transition={{ duration: 0.25, ease: animationConfig.ease.out }}
    >
      {/* Header */}
      <div className="mb-8">
        <span className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-[0.14em] text-primary mb-4">
          Seller sign-in
        </span>
        <h2 className="text-2xl sm:text-3xl font-semibold text-foreground leading-tight mb-2">Sign in to SearchCraft</h2>
        <p className="text-sm leading-6 text-muted">
          {loginMethod === "password"
            ? "Sign in with your email or phone number"
            : "Sign in or create your account to continue"}
        </p>
      </div>

      {/* Google button */}
      {GOOGLE_ENABLED && (
        <>
          <GoogleButton onSuccess={onGoogleSuccess} disabled={loading} onLoadingChange={handleGoogleLoadingChange} />
          <div className="flex items-center gap-4 my-6">
            <div className="flex-1 h-px bg-border-light" />
            <span className="text-xs text-tertiary font-medium">or</span>
            <div className="flex-1 h-px bg-border-light" />
          </div>
        </>
      )}

      {/* Login method tabs */}
      {import.meta.env.VITE_OTP_ENABLED === "true" && <div className="grid grid-cols-2 gap-1 rounded-lg bg-[#D6E7EA]/35 p-1 mb-6" role="tablist" aria-label="Sign-in method">
        {(["otp", "password"] as const).map((method) => (
          <button
            key={method}
            type="button"
            onClick={() => handleMethodChange(method)}
            className={`relative rounded-md px-4 py-2.5 text-sm font-semibold transition-colors ${
              loginMethod === method ? "bg-[#F7FAFC] text-primary shadow-sm" : "text-muted hover:text-foreground"
            }`}
          >
            {method === "otp" ? "OTP" : "Password"}
          </button>
        ))}
      </div>

      }
      {/* Animated form area */}
      <div className="relative overflow-hidden">
        <AnimatePresence mode="wait" custom={slideDir}>
          {loginMethod === "otp" ? (
            <motion.div
              key="otp-form"
              custom={slideDir}
              variants={formSlideVariants}
              initial="enter"
              animate="center"
              exit="exit"
              transition={{ duration: 0.2, ease: animationConfig.ease.out }}
            >
              <form onSubmit={onOtpSubmit} className="space-y-4">
                {renderIdentifierInput()}
                {error && <ErrorBanner message={error} />}
                <SubmitButton loading={loading} label="Continue" disabled={googleLoading} />
              </form>
            </motion.div>
          ) : (
            <motion.div
              key="password-form"
              custom={slideDir}
              variants={formSlideVariants}
              initial="enter"
              animate="center"
              exit="exit"
              transition={{ duration: 0.2, ease: animationConfig.ease.out }}
            >
              <form onSubmit={handlePasswordSubmit} className="space-y-4">
                {/* Email or phone identifier */}
                <div
                  className={`relative flex items-center h-12 rounded-lg border transition-all duration-200 ${
                    focusedField === "pwd-identifier"
                      ? "border-primary/40 bg-primary/[0.02] ring-[3px] ring-primary-bg"
                      : "border-border-light bg-surface-muted/50 hover:border-border"
                  }`}
                >
                  <span className={`flex items-center justify-center w-10 h-full transition-colors ${focusedField === "pwd-identifier" ? "text-primary" : "text-tertiary"}`}>
                    <UserRound className="w-4 h-4" />
                  </span>
                  <input
                    type="text"
                    inputMode="email"
                    value={identifier}
                    onChange={(e) => onIdentifierChange(e.target.value)}
                    onFocus={() => setFocusedField("pwd-identifier")}
                    onBlur={() => setFocusedField(null)}
                    aria-label="Email or phone number"
                    autoComplete="username"
                    placeholder="Email or phone number"
                    autoFocus
                    className="flex-1 h-full pr-3 text-sm font-medium text-foreground bg-transparent border-none outline-none placeholder:text-tertiary"
                  />
                </div>

                <div
                  className={`flex items-center h-12 rounded-lg border transition-all duration-200 ${
                    focusedField === "password"
                      ? "border-primary/40 bg-primary/[0.02] ring-[3px] ring-primary-bg"
                      : "border-border-light bg-surface-muted/50 hover:border-border"
                  }`}
                >
                  <span className={`flex items-center justify-center w-10 h-full transition-colors ${focusedField === "password" ? "text-primary" : "text-tertiary"}`}>
                    <Lock className="w-4 h-4" />
                  </span>
                  <input
                    type={showPassword ? "text" : "password"}
                    value={password}
                    onChange={(e) => setPassword(e.target.value.slice(0, 128))}
                    onFocus={() => setFocusedField("password")}
                    onBlur={() => setFocusedField(null)}
                    aria-label="Password"
                    autoComplete="current-password"
                    placeholder="Password"
                    maxLength={128}
                    className="flex-1 h-full text-sm font-medium text-foreground bg-transparent border-none outline-none placeholder:text-tertiary"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((s) => !s)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    className="px-3 text-tertiary hover:text-foreground transition-colors"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>

                <div className="flex justify-end -mt-1">
                  <Link
                    to={identifier.includes("@") ? `/forgot-password?email=${encodeURIComponent(identifier.trim())}` : "/forgot-password"}
                    className="text-xs font-semibold text-primary hover:text-primary-hover transition-colors no-underline"
                  >
                    Forgot password?
                  </Link>
                </div>

                {error && <ErrorBanner message={error} />}
                <SubmitButton loading={loading} label="Sign in" disabled={googleLoading} />
              </form>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <p className="text-center text-xs text-tertiary mt-5">Need an account? Contact your workspace administrator.</p>
    </motion.div>
  );
}
