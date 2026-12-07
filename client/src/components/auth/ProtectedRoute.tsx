import { Navigate, useLocation } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { FullPageLoader } from "@/components/common";

const REFERRAL_ALLOWED_PATHS = [
  "/home",
  "/settings/change-password",
  "/support",
  "/notifications",
];

export function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) return <FullPageLoader />;
  if (!user) return <Navigate to="/login" replace />;
  if (!user.onboardingComplete) return <Navigate to="/onboarding" replace />;

  // Referral-only read-only lock: can only access affiliate dashboard and allowed settings
  if (user.isReferralOnly) {
    const isAllowed = REFERRAL_ALLOWED_PATHS.some((path) =>
      location.pathname === path || location.pathname.startsWith("/support/")
    );
    if (!isAllowed) {
      return <Navigate to="/home" replace />;
    }
  }

  return <>{children}</>;
}
