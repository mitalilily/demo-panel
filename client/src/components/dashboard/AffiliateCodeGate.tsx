import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Gift, ShieldCheck, AlertCircle } from "lucide-react";
import { api } from "@/lib/api";
import { SESSION_QUERY_KEY } from "@/queries/useAuth";

export function AffiliateCodeGate() {
  const queryClient = useQueryClient();
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [verified, setVerified] = useState(false);

  async function handleVerify(e: React.FormEvent) {
    e.preventDefault();
    if (!code.trim()) {
      setError("Please enter your referral code.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await api.post("/auth/affiliate-verify-code", { referralCode: code.trim().toUpperCase() });
      setVerified(true);
      // Refetch session so affiliateCodeVerified becomes true and gate disappears
      await queryClient.invalidateQueries({ queryKey: SESSION_QUERY_KEY });
    } catch (err: any) {
      setError(err?.response?.data?.error || "Incorrect code. Please check your approval email and try again.");
    } finally {
      setSubmitting(false);
    }
  }

  if (verified) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm px-4">
      <div className="w-full max-w-md bg-background rounded-2xl shadow-2xl border border-border-light overflow-hidden">
        <div className="h-1.5 bg-gradient-to-r from-primary via-primary/70 to-primary/40" />

        <div className="p-8 text-center">
          <div className="w-16 h-16 rounded-2xl bg-primary/10 border-2 border-primary/20 flex items-center justify-center mx-auto mb-5">
            <Gift className="w-8 h-8 text-primary" />
          </div>

          <h2 className="text-xl font-extrabold text-foreground mb-2">Verify Your Referral Code</h2>
          <p className="text-sm text-muted mb-6">
            Welcome! To access your affiliate partner dashboard, enter the referral code of the person who referred you (e.g. <strong>SLR-NAME-1234</strong>) — it's shown in your approval email. You only need to do this once.
          </p>

          <form onSubmit={handleVerify} className="space-y-4 text-left">
            <div>
              <label className="block text-xs font-bold text-foreground uppercase tracking-wider mb-2">
                Referral Code (from the person who referred you)
              </label>
              <input
                type="text"
                value={code}
                onChange={(e) => { setCode(e.target.value.toUpperCase()); setError(null); }}
                placeholder="e.g. SLR-NAME-1234"
                autoFocus
                className="w-full px-4 py-3 rounded-xl border border-border-light bg-surface-muted text-sm font-mono font-bold text-foreground uppercase placeholder:normal-case placeholder:font-normal focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all"
              />
            </div>

            {error && (
              <div className="flex items-start gap-2 p-3 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200/60 dark:border-red-800/40 text-red-700 dark:text-red-400">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <p className="text-xs">{error}</p>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3 rounded-xl bg-primary text-white font-bold text-sm hover:bg-primary/90 transition-all flex items-center justify-center gap-2 shadow-lg shadow-primary/25 disabled:opacity-60 cursor-pointer"
            >
              {submitting ? (
                <>
                  <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  Verifying...
                </>
              ) : (
                <>
                  <ShieldCheck className="w-4 h-4" />
                  Verify & Access Dashboard
                </>
              )}
            </button>
          </form>

          <p className="text-xs text-muted mt-4">
            Can't find your code? Check your approval email from SearchCraft or contact{" "}
            <a href="mailto:support@demo-panel.local" className="text-primary hover:underline">
              support@demo-panel.local
            </a>
          </p>
        </div>
      </div>
    </div>
  );
}
