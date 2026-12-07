import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { courierCostApi } from "./api";
import type { UpsertCourierCostPayload } from "./types";

export const COURIER_COSTS_KEY = ["courier-costs"];

export function useCourierCosts() {
  return useQuery({
    queryKey: COURIER_COSTS_KEY,
    queryFn: courierCostApi.list,
  });
}

export function useUpsertCourierCost() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ serviceProvider, payload }: { serviceProvider: string; payload: UpsertCourierCostPayload }) =>
      courierCostApi.upsert(serviceProvider, payload),
    onSuccess: () => qc.invalidateQueries({ queryKey: COURIER_COSTS_KEY }),
  });
}

export function useDeleteCourierCost() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (serviceProvider: string) => courierCostApi.delete(serviceProvider),
    onSuccess: () => qc.invalidateQueries({ queryKey: COURIER_COSTS_KEY }),
  });
}
