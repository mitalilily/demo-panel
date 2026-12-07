import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { message } from "antd";
import { STALE_TIME_5M } from "@/lib/constants";
import { weightDiscrepancyApi, type WeightDiscrepancyListParams, type WeightAuditSettings } from "@/lib/weightDiscrepancyApi";

export const WEIGHT_DISCREPANCIES_KEY = ["weight-discrepancies"] as const;

export function useWeightDiscrepancies(params?: WeightDiscrepancyListParams) {
  return useQuery({
    queryKey: [...WEIGHT_DISCREPANCIES_KEY, "list", params],
    queryFn: () => weightDiscrepancyApi.list(params),
    staleTime: STALE_TIME_5M,
    placeholderData: keepPreviousData,
  });
}

export function useWeightDiscrepancyStats() {
  return useQuery({
    queryKey: [...WEIGHT_DISCREPANCIES_KEY, "stats"],
    queryFn: weightDiscrepancyApi.getStats,
    staleTime: STALE_TIME_5M,
  });
}

export function useWeightAuditSettings() {
  return useQuery({
    queryKey: [...WEIGHT_DISCREPANCIES_KEY, "settings"],
    queryFn: weightDiscrepancyApi.getSettings,
    staleTime: STALE_TIME_5M,
  });
}

export function useUpdateWeightAuditSettings() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: Partial<WeightAuditSettings>) => weightDiscrepancyApi.updateSettings(payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: WEIGHT_DISCREPANCIES_KEY });
      message.success("Weight audit settings saved");
    },
    onError: (err: Error) => message.error(err.message || "Could not save settings"),
  });
}

export function useAcceptWeightDiscrepancy() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: weightDiscrepancyApi.accept,
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: WEIGHT_DISCREPANCIES_KEY });
      message.success(data.message);
    },
    onError: (err: Error) => message.error(err.message || "Could not accept discrepancy"),
  });
}

export function useDisputeWeightDiscrepancy() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, reason, comment }: { id: string; reason: string; comment?: string }) =>
      weightDiscrepancyApi.dispute(id, { reason, comment }),
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: WEIGHT_DISCREPANCIES_KEY });
      message.success(data.message);
    },
    onError: (err: Error) => message.error(err.message || "Could not submit dispute"),
  });
}
