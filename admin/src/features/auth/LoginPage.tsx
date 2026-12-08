import { useState, useEffect } from "react";
import { Link, useNavigate } from "react-router-dom";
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
      const result = await loginMutation.mutateAsync({
        email: email.trim(),
        password,
      });
      login(result.user);
      navigate("/", { replace: true });
    } catch {
      /* error captured by mutation */
    }
  }

  return (
    <div className="reference-auth">
      <aside className="reference-auth-brand">
        <AppLogo size="lg" />
        <div>
          <p className="reference-auth-kicker">THE WORLD KEEPS MOVING.</p>
          <h1>
            Keep every
            <br />
            shipment in sync.
          </h1>
          <p>
            Your operations, couriers and seller network, connected in one
            SearchCraft workspace.
          </p>
          <div className="reference-auth-orbit">
            <div />
            <span>Operations, connected.</span>
            <strong>Make every delivery count.</strong>
          </div>
        </div>
        <small>© {new Date().getFullYear()} SearchCraft</small>
      </aside>
      <main className="reference-auth-main">
        <div className="reference-auth-form">
          <span className="reference-auth-label">ADMIN CONSOLE</span>
          <h1>Welcome back.</h1>
          <p>Sign in to manage SearchCraft.</p>
          <form onSubmit={handleSubmit}>
            <label htmlFor="admin-email">Email</label>
            <div
              className={`reference-auth-input ${focusedField === "email" ? "is-focused" : ""}`}
            >
              <Mail size={20} />
              <input
                id="admin-email"
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                onFocus={() => setFocusedField("email")}
                onBlur={() => setFocusedField(null)}
                placeholder="Email address"
                autoComplete="username"
                required
              />
            </div>
            <label htmlFor="admin-password">Password</label>
            <div
              className={`reference-auth-input ${focusedField === "password" ? "is-focused" : ""}`}
            >
              <Lock size={20} />
              <input
                id="admin-password"
                type={showPassword ? "text" : "password"}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                onFocus={() => setFocusedField("password")}
                onBlur={() => setFocusedField(null)}
                placeholder="Password"
                autoComplete="current-password"
                required
              />
              <button
                type="button"
                aria-label={showPassword ? "Hide password" : "Show password"}
                onClick={() => setShowPassword(!showPassword)}
              >
                {showPassword ? <EyeOff size={20} /> : <Eye size={20} />}
              </button>
            </div>
            {error && (
              <p className="reference-auth-error" role="alert">
                {error}
              </p>
            )}
            <button
              className="reference-auth-submit"
              type="submit"
              disabled={loading}
            >
              {loading ? (
                <>
                  <Loader2 size={18} className="animate-spin" />
                  Signing in...
                </>
              ) : (
                "Sign in"
              )}
            </button>
            <Link to="/forgot-password" className="reference-auth-forgot">
              Forgot password?
            </Link>
          </form>
          <small>© {new Date().getFullYear()} SearchCraft</small>
        </div>
      </main>
    </div>
  );
}
