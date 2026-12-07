import { useState, useEffect } from "react";
import { Link, useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import { Mail, Lock, Eye, EyeOff, Loader2 } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useLogin } from "@/features/auth/queries";
import { AppLogo } from "@/components/common/AppLogo";


export default function LoginPage() {
  const navigate = useNavigate();
  const { login, user } = useAuth();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [focusedField, setFocusedField] = useState<string | null>(null);

  const loginMutation = useLogin();
  const loading = loginMutation.isPending;
  const error = loginMutation.error?.message ?? null;

  // Redirect if already logged in
  useEffect(() => {
    if (user) navigate("/", { replace: true });
  }, [user, navigate]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!email.trim() || !password) return;

    loginMutation.reset();
    try {
      const result = await loginMutation.mutateAsync({ email: email.trim(), password });
      login(result.user);
      navigate("/", { replace: true });
    } catch {
      /* error captured by mutation */
    }
  }

  return (
    <div className="min-h-screen flex bg-background">
      {/* ━━━ LEFT BRANDING PANEL ━━━ */}
      <aside className="hidden lg:flex lg:w-[44%] min-h-screen flex-col justify-between px-12 py-10 bg-[#ECF7F8] border-r border-[#D6E7EA] text-[#193A46]">
        <AppLogo size="lg" label="Administration" />
        <div className="max-w-md py-16">
          <p className="text-sm font-semibold text-[#168594] mb-5">OPERATIONS WORKSPACE</p>
          <h1 className="text-[42px] font-semibold leading-[1.15] tracking-tight">A clear view.<br />A better working day.</h1>
          <p className="mt-5 text-base leading-7 text-[#536B75]">Manage sellers, shipments, pricing, and finance with the detail your team needs.</p>
          <div className="mt-10 border-t border-[#D6E7EA] pt-6 space-y-4 text-sm text-[#536B75]">
            <p>Seller accounts and team permissions</p><p>Shipping operations and courier configuration</p><p>Billing, settlements, and business reports</p>
          </div>
        </div>
        <p className="text-xs text-[#536B75]">Demo Panel · SearchCraft Digital</p>
      </aside>

      {/* ━━━ RIGHT FORM PANEL ━━━ */}
      <div className="flex-1 flex flex-col bg-background">
        {/* Mobile logo */}
        <div className="lg:hidden flex items-center px-5 h-16 border-b border-[#D6E7EA] bg-[#168594]">
          <AppLogo size="sm" />
        </div>

        {/* Form */}
        <div className="flex-1 flex items-center justify-center px-5 sm:px-8 py-10 sm:py-16">
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
            className="w-full max-w-[440px]"
          >
            {/* Header */}
            <div className="mb-8">
              <span className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-[0.14em] text-primary mb-4">
                Administrator sign-in
              </span>
              <h2 className="text-2xl sm:text-3xl font-semibold text-foreground leading-tight mb-2">
                Sign in to Demo Panel
              </h2>
              <p className="text-sm leading-6 text-muted">Use your administrator account to continue.</p>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              {/* Email */}
              <div
                className={`flex items-center h-12 rounded-lg border transition-all duration-200 ${
                  focusedField === "email"
                    ? "border-primary bg-primary/[0.03] ring-[3px] ring-primary-bg"
                    : "border-border-light bg-background hover:border-primary/20"
                }`}
              >
                <span
                  className={`flex items-center justify-center w-10 h-full transition-colors ${
                    focusedField === "email" ? "text-primary" : "text-muted"
                  }`}
                >
                  <Mail className="w-4 h-4" />
                </span>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  onFocus={() => setFocusedField("email")}
                  onBlur={() => setFocusedField(null)}
                  aria-label="Email address"
                  placeholder="Email address"
                  autoComplete="username"
                  autoFocus
                  required
                  className="flex-1 h-full pr-3 text-sm font-medium text-foreground bg-transparent border-none outline-none placeholder:text-tertiary"
                />
              </div>

              {/* Password */}
              <div
                className={`flex items-center h-12 rounded-lg border transition-all duration-200 ${
                  focusedField === "password"
                    ? "border-primary bg-primary/[0.03] ring-[3px] ring-primary-bg"
                    : "border-border-light bg-background hover:border-primary/20"
                }`}
              >
                <span
                  className={`flex items-center justify-center w-10 h-full transition-colors ${
                    focusedField === "password" ? "text-primary" : "text-muted"
                  }`}
                >
                  <Lock className="w-4 h-4" />
                </span>
                <input
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value.slice(0, 128))}
                  onFocus={() => setFocusedField("password")}
                  onBlur={() => setFocusedField(null)}
                  aria-label="Password"
                  placeholder="Password"
                  maxLength={128}
                  autoComplete="current-password"
                  required
                  className="flex-1 h-full text-sm font-medium text-foreground bg-transparent border-none outline-none placeholder:text-tertiary"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((s) => !s)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className="px-3 text-muted hover:text-foreground transition-colors"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>

              <div className="flex justify-end -mt-1">
                <Link
                  to={email.trim() ? `/forgot-password?email=${encodeURIComponent(email.trim())}` : "/forgot-password"}
                  className="text-xs font-semibold text-primary hover:text-primary-hover transition-colors no-underline"
                >
                  Forgot password?
                </Link>
              </div>

              {/* Error */}
              {error && (
                <motion.p
                  initial={{ opacity: 0, y: -4 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="text-xs text-danger font-medium bg-danger-bg rounded-lg px-3 py-2"
                >
                  {error}
                </motion.p>
              )}

              {/* Submit */}
              <motion.button
                type="submit"
                disabled={loading}
                whileHover={{ scale: loading ? 1 : 1.01 }}
                whileTap={{ scale: loading ? 1 : 0.98 }}
                className="w-full inline-flex items-center justify-center gap-2 h-12 text-sm font-bold text-[#F7FAFC] bg-primary rounded-lg transition-all shadow-none hover:bg-primary-hover hover:text-white disabled:opacity-60 disabled:cursor-not-allowed"
              >
                {loading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Signing in...
                  </>
                ) : (
                  "Sign in"
                )}
              </motion.button>
            </form>
          </motion.div>
        </div>
      </div>
    </div>
  );
}
