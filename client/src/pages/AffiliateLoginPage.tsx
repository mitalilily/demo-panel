import { useEffect, useState } from "react";
import { useSearchParams, useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { Gift, AlertCircle } from "lucide-react";
import { api, setAccessToken } from "@/lib/api";
import { SESSION_QUERY_KEY, resetSessionCache } from "@/queries/useAuth";
import type { User } from "@/contexts/AuthContext";

export function AffiliateLoginPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const token = searchParams.get("token");
    if (!token) {
      setError("Invalid login link. Please contact support.");
      return;
    }

    api
      .post<{ user: User; accessToken: string }>("/auth/affiliate-login", { token })
      .then(({ data }) => {
        setAccessToken(data.accessToken);
        resetSessionCache(queryClient, data.user);
        queryClient.setQueryData(SESSION_QUERY_KEY, data.user);
        navigate("/home", { replace: true });
      })
      .catch((err) => {
        const msg =
          err?.response?.data?.error ||
          "This login link is invalid or has expired. Please contact support.";
        setError(msg);
      });
  }, []);

  if (error) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F7FAFC] px-5">
        <div className="max-w-md w-full p-8 rounded-2xl border border-border-light bg-background-elevated shadow-lg text-center">
          <div className="w-14 h-14 rounded-full bg-red-50 border-2 border-red-200 flex items-center justify-center mx-auto mb-4 text-red-500">
            <AlertCircle className="w-7 h-7" />
          </div>
          <h2 className="text-xl font-bold text-foreground mb-2">Login Link Expired</h2>
          <p className="text-sm text-muted mb-6">{error}</p>
          <a
            href="/login"
            className="inline-block px-6 py-2.5 rounded-xl bg-primary text-white font-semibold text-sm hover:bg-primary/90 transition-all"
          >
            Go to Login
          </a>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#F7FAFC]">
      <div className="text-center space-y-4">
        <div className="w-16 h-16 rounded-full bg-primary/10 border-2 border-primary/30 flex items-center justify-center mx-auto">
          <Gift className="w-8 h-8 text-primary animate-pulse" />
        </div>
        <p className="text-sm font-medium text-foreground">Signing you in to your Partner Dashboard…</p>
        <p className="text-xs text-muted">Please wait a moment.</p>
      </div>
    </div>
  );
}

export default AffiliateLoginPage;
