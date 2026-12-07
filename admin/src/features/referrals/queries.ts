import { keepPreviousData, useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { referralsApi } from "./api";
import type { ListReferralsResponse, ReferralDetail, UpdateReferralStatusPayload, ReferralSettings } from "./types";

export const REFERRALS_KEY = ["referrals"] as const;

export function useReferrals(filters?: {
  search?: string;
  status?: string;
  isActive?: string;
  page?: number;
  limit?: number;
  sortField?: string;
  sortOrder?: string;
}) {
  return useQuery<ListReferralsResponse>({
    queryKey: [...REFERRALS_KEY, filters],
    queryFn: () => referralsApi.list(filters),
    placeholderData: keepPreviousData,
  });
}

export function useReferral(id: string) {
  return useQuery<{ referral: ReferralDetail }>({
    queryKey: [...REFERRALS_KEY, id],
    queryFn: () => referralsApi.getById(id),
    enabled: !!id,
  });
}

export function useUpdateReferralStatus() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: UpdateReferralStatusPayload }) =>
      referralsApi.updateStatus(id, payload),
    onSuccess: (_, variables) => {
      qc.invalidateQueries({ queryKey: REFERRALS_KEY });
      qc.invalidateQueries({ queryKey: [...REFERRALS_KEY, variables.id] });
    },
  });
}

export function useToggleReferralActive() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => referralsApi.toggleActive(id),
    onSuccess: (_, id) => {
      qc.invalidateQueries({ queryKey: REFERRALS_KEY });
      qc.invalidateQueries({ queryKey: [...REFERRALS_KEY, id] });
    },
  });
}

export function useDeleteReferral() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => referralsApi.delete(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: REFERRALS_KEY });
    },
  });
}

export const REFERRAL_SETTINGS_KEY = ["referral-settings"] as const;

export function useReferralSettings() {
  return useQuery({
    queryKey: REFERRAL_SETTINGS_KEY,
    queryFn: () => referralsApi.getSettings(),
  });
}

export function useUpdateReferralSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (settings: Partial<ReferralSettings>) => referralsApi.updateSettings(settings),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: REFERRAL_SETTINGS_KEY });
    },
  });
}
