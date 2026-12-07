import { keepPreviousData, useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { usersApi } from "./api";
import type {
  ListUsersResponse,
  UserListItem,
  UserSummary,
  ListTeamMembersResponse,
  CreateTeamMemberPayload,
  SellerPricingResponse,
  SellerPricingPayload,
  SellerPricingImportRow,
} from "./types";

export const USERS_KEY = ["users"] as const;

export function useUsers(filters?: {
  search?: string;
  onboardingComplete?: string;
  isVerified?: string;
  isActive?: string;
  plan?: string;
  kycStatus?: string;
  page?: number;
  limit?: number;
  sortField?: string;
  sortOrder?: string;
}) {
  return useQuery<ListUsersResponse>({
    queryKey: [...USERS_KEY, filters],
    queryFn: () => usersApi.list(filters),
    placeholderData: keepPreviousData,
  });
}

export function useUser(id: string) {
  return useQuery<{ user: UserListItem }>({
    queryKey: [...USERS_KEY, id],
    queryFn: () => usersApi.getById(id),
    enabled: !!id,
  });
}

export function useToggleUserActive() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => usersApi.toggleActive(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: USERS_KEY });
    },
  });
}

export function useUpdateUserPlan() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, plan }: { id: string; plan: string }) =>
      usersApi.updatePlan(id, plan),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: USERS_KEY });
    },
  });
}

export function useUpdateUserCodPayoutCycle() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, cycleId }: { id: string; cycleId: string }) =>
      usersApi.updateCodPayoutCycle(id, cycleId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: USERS_KEY });
    },
  });
}

// ── Team members ──

export const TEAM_MEMBERS_KEY = ["users", "team-members"] as const;

export function useUserTeamMembers(userId: string) {
  return useQuery<ListTeamMembersResponse>({
    queryKey: [...TEAM_MEMBERS_KEY, userId],
    queryFn: () => usersApi.listTeamMembers(userId),
    enabled: !!userId,
  });
}

export function useCreateUserTeamMember(userId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: CreateTeamMemberPayload) =>
      usersApi.createTeamMember(userId, payload),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: [...TEAM_MEMBERS_KEY, userId] });
    },
  });
}

export function useDeleteUserTeamMember(userId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (memberId: string) =>
      usersApi.deleteTeamMember(userId, memberId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: [...TEAM_MEMBERS_KEY, userId] });
    },
  });
}

export function useResetUserPassword() {
  return useMutation({
    mutationFn: (userId: string) => usersApi.resetPassword(userId),
  });
}

// ── Summary ──

export const USER_SUMMARY_KEY = ["users", "summary"] as const;

export function useUserSummary(userId: string) {
  return useQuery<UserSummary>({
    queryKey: [...USER_SUMMARY_KEY, userId],
    queryFn: () => usersApi.getSummary(userId),
    enabled: !!userId,
  });
}

// ── Custom (per-seller) pricing ──

export const SELLER_PRICING_KEY = ["users", "seller-pricing"] as const;

export function useSellerPricing(userId: string, enabled = true) {
  return useQuery<SellerPricingResponse>({
    queryKey: [...SELLER_PRICING_KEY, userId],
    queryFn: () => usersApi.getSellerPricing(userId),
    enabled: !!userId && enabled,
  });
}

function useInvalidateSellerPricing(userId: string) {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: [...SELLER_PRICING_KEY, userId] });
}

export function useUpsertSellerPricing(userId: string) {
  const onSuccess = useInvalidateSellerPricing(userId);
  return useMutation({
    mutationFn: (payload: SellerPricingPayload) => usersApi.upsertSellerPricing(userId, payload),
    onSuccess,
  });
}

export function useImportSellerPricing(userId: string) {
  const onSuccess = useInvalidateSellerPricing(userId);
  return useMutation({
    mutationFn: (rows: SellerPricingImportRow[]) => usersApi.importSellerPricing(userId, rows),
    onSuccess,
  });
}

export function useToggleSellerPricing(userId: string) {
  const onSuccess = useInvalidateSellerPricing(userId);
  return useMutation({
    mutationFn: (pricingId: string) => usersApi.toggleSellerPricing(userId, pricingId),
    onSuccess,
  });
}

export function useDeleteSellerPricing(userId: string) {
  const onSuccess = useInvalidateSellerPricing(userId);
  return useMutation({
    mutationFn: (pricingId: string) => usersApi.deleteSellerPricing(userId, pricingId),
    onSuccess,
  });
}

// ── Per-seller courier on/off ──

const SELLER_COURIERS_KEY = ["users", "couriers"] as const;

export function useSellerCouriers(userId: string) {
  return useQuery({
    queryKey: [...SELLER_COURIERS_KEY, userId],
    queryFn: () => usersApi.listSellerCouriers(userId),
    enabled: !!userId,
  });
}

export function useSetSellerCourierEnabled(userId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ courierId, enabled }: { courierId: string; enabled: boolean }) =>
      usersApi.setSellerCourierEnabled(userId, courierId, enabled),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: [...SELLER_COURIERS_KEY, userId] });
    },
  });
}
