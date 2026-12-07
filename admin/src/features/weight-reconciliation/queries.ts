import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { message } from "antd";
import { weightReconciliationApi } from "./api";
import type { CreateWeightDiscrepancyPayload, WeightDiscrepancyListParams, WeightDiscrepancyStatus } from "./types";

export const ADMIN_WEIGHT_RECONCILIATION_KEY = ["admin-weight-reconciliation"] as const;
const STALE_TIME_5M = 1000 * 60 * 5;

export function useAdminWeightDiscrepancies(params?: WeightDiscrepancyListParams) {
  return useQuery({
    queryKey: [...ADMIN_WEIGHT_RECONCILIATION_KEY, "list", params],
    queryFn: () => weightReconciliationApi.list(params),
    staleTime: STALE_TIME_5M,
    placeholderData: keepPreviousData,
  });
}

export function useAdminWeightStats() {
  return useQuery({
    queryKey: [...ADMIN_WEIGHT_RECONCILIATION_KEY, "stats"],
    queryFn: weightReconciliationApi.getStats,
    staleTime: STALE_TIME_5M,
  });
}

export function useCreateWeightDiscrepancy() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: CreateWeightDiscrepancyPayload) => weightReconciliationApi.create(payload),
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ADMIN_WEIGHT_RECONCILIATION_KEY });
      message.success(data.message);
    },
    onError: (err: Error) => message.error(err.message || "Could not add discrepancy"),
  });
}

export function useImportWeightDiscrepancies() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (file: File) => weightReconciliationApi.importCsv(file),
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ADMIN_WEIGHT_RECONCILIATION_KEY });
      message.success(data.message);
    },
    onError: (err: Error) => message.error(err.message || "Could not import discrepancies"),
  });
}

export function useUpdateWeightDiscrepancyStatus() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, status, adminNotes }: { id: string; status: Extract<WeightDiscrepancyStatus, "accepted" | "resolved" | "rejected">; adminNotes?: string }) =>
      weightReconciliationApi.updateStatus(id, { status, adminNotes }),
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ADMIN_WEIGHT_RECONCILIATION_KEY });
      message.success(data.message);
    },
    onError: (err: Error) => message.error(err.message || "Could not update discrepancy"),
  });
}
