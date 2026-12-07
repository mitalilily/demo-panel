import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { courierArApi } from "./api";
import type { BatchFilters, EntryFilters } from "./types";

export const COURIER_AR_KEY = ["courier-ar"] as const;
export const COURIER_AR_BATCHES_KEY = ["courier-ar", "batches"];

export function useCourierArStats(params?: { dateFrom?: string; dateTo?: string }) {
  return useQuery({
    queryKey: [...COURIER_AR_KEY, "stats", params],
    queryFn: () => courierArApi.getStats(params),
  });
}

export function useCourierArBatches(filters: BatchFilters) {
  return useQuery({
    queryKey: [...COURIER_AR_BATCHES_KEY, filters],
    queryFn: () => courierArApi.listBatches(filters),
    placeholderData: keepPreviousData,
  });
}

export function useCourierArBatch(id: string) {
  return useQuery({
    queryKey: [...COURIER_AR_BATCHES_KEY, id],
    queryFn: () => courierArApi.getBatch(id),
    enabled: !!id,
    refetchInterval: (query) => {
      // Poll while still processing
      if (query.state.data?.batch.status === "processing") return 3000;
      return false;
    },
  });
}

export function useUploadCourierAr() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: courierArApi.uploadCsv,
    onSuccess: () => qc.invalidateQueries({ queryKey: COURIER_AR_BATCHES_KEY }),
  });
}

export function useDeleteCourierArBatch() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => courierArApi.deleteBatch(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: COURIER_AR_BATCHES_KEY }),
  });
}

export function useCourierArEntries(batchId: string, filters: EntryFilters) {
  return useQuery({
    queryKey: [...COURIER_AR_BATCHES_KEY, batchId, "entries", filters],
    queryFn: () => courierArApi.listEntries(batchId, filters),
    enabled: !!batchId,
    placeholderData: keepPreviousData,
  });
}

export function useResolveArEntry(batchId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ entryId, notes }: { entryId: string; notes: string }) =>
      courierArApi.resolveEntry(batchId, entryId, notes),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: [...COURIER_AR_BATCHES_KEY, batchId] });
      qc.invalidateQueries({ queryKey: [...COURIER_AR_BATCHES_KEY, batchId, "entries"] });
    },
  });
}
