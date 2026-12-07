import { useQuery, useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";
import type { User } from "@/contexts/AuthContext";
import { authApi } from "@/lib/authApi";
import { ACCOUNT_STORAGE_KEYS, STALE_TIME_5M } from "@/lib/constants";
import { disconnectSocket } from "@/lib/socket";

export const SESSION_QUERY_KEY = ["auth", "session"] as const;

/** Drops every cached query, the realtime socket and account-specific storage so data from a
 *  previous account never leaks into the next session. */
export function resetSessionCache(queryClient: QueryClient, user: User | null) {
  // The socket authenticates once at connect time, so an open one keeps receiving the previous
  // account's events. Components reconnect with the new token when `user` changes.
  disconnectSocket();
  for (const key of ACCOUNT_STORAGE_KEYS) {
    try {
      localStorage.removeItem(key);
    } catch { /* storage unavailable — nothing to clear */ }
  }

  // Keep the session query itself: AuthProvider stays subscribed to it, and removing it would
  // leave that observer on a detached query that never sees the new user (redirect loop to /signup).
  const isNotSession = { predicate: (q: { queryKey: readonly unknown[] }) => !isSessionKey(q.queryKey) };
  queryClient.cancelQueries(isNotSession);
  queryClient.removeQueries(isNotSession);
  queryClient.setQueryData(SESSION_QUERY_KEY, user);
}

function isSessionKey(key: readonly unknown[]): boolean {
  return key.length === SESSION_QUERY_KEY.length && SESSION_QUERY_KEY.every((part, i) => key[i] === part);
}

/** Restores the logged-in user on mount by calling /auth/me.
 *  If the access token is gone (page refresh), the axios interceptor silently
 *  calls /auth/refresh first using the httpOnly cookie, then retries /auth/me. */
export function useSession() {
  return useQuery<User | null>({
    queryKey: SESSION_QUERY_KEY,
    queryFn: authApi.getSession,
    retry: 2,               // retry a couple times before giving up (handles transient failures)
    retryDelay: 1000,       // 1s between retries
    staleTime: STALE_TIME_5M,
    refetchOnWindowFocus: true, // re-check session when user returns to tab
  });
}

/** Send OTP to the given identifier (email or phone). */
export function useSendOtp() {
  return useMutation({
    mutationFn: authApi.sendOtp,
  });
}

/** Verify OTP and log in — updates the session cache on success. */
export function useVerifyOtp() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: authApi.verifyOtp,
    onSuccess: ({ user }) => {
      resetSessionCache(queryClient, user);
    },
  });
}

/** Log in with email/phone + password — updates the session cache on success. */
export function useLoginWithPassword() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: authApi.loginWithPassword,
    onSuccess: ({ user }) => {
      resetSessionCache(queryClient, user);
    },
  });
}

/** Log in with Google credential — updates the session cache on success. */
export function useLoginWithGoogle() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: authApi.loginWithGoogle,
    onSuccess: ({ user }) => {
      resetSessionCache(queryClient, user);
    },
  });
}

/** Complete the onboarding form. */
export function useOnboarding() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: authApi.onboarding,
    onSuccess: ({ user }) => {
      queryClient.setQueryData(SESSION_QUERY_KEY, user);
    },
  });
}

// ── Forgot password (no session involved) ──

export function useForgotPasswordSendOtp() {
  return useMutation({ mutationFn: authApi.forgotPasswordSendOtp });
}

export function useForgotPasswordVerifyOtp() {
  return useMutation({ mutationFn: authApi.forgotPasswordVerifyOtp });
}

export function useForgotPasswordReset() {
  return useMutation({ mutationFn: authApi.forgotPasswordReset });
}

/** Destroy the server session and clear local auth state. */
export function useLogout() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: authApi.logout,
    onSettled: () => {
      resetSessionCache(queryClient, null);
    },
  });
}
