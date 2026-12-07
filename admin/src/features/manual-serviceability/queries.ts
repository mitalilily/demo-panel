import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  manualPincodesApi,
  manualOrdersApi,
  regionsApi,
} from "./api";
import type {
  ManualOrderPayload,
} from "./types";

// ── Keys ──

export const MANUAL_PINCODES_KEY = ["manual-pincodes"] as const;
export const REGIONS_KEY = ["regions"] as const;

// ── Pincodes ──

export function useManualPincodes(
  courierId: string | undefined,
  filters?: { search?: string; state?: string; isActive?: string; page?: number; limit?: number },
) {
  return useQuery({
    queryKey: [...MANUAL_PINCODES_KEY, courierId, filters],
    queryFn: () => manualPincodesApi.list(courierId!, filters),
    enabled: !!courierId,
  });
}

export function useAddSinglePincode() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      courierId,
      pincode,
    }: { courierId: string; pincode: string }) =>
      manualPincodesApi.addSingle(courierId, { pincode }),
    onSuccess: () => qc.invalidateQueries({ queryKey: MANUAL_PINCODES_KEY }),
  });
}

export function useBulkImportPincodes() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      courierId,
      entries,
    }: {
      courierId: string;
      entries: { pincode: string }[];
    }) => manualPincodesApi.bulkImport(courierId, entries),
    onSuccess: () => qc.invalidateQueries({ queryKey: MANUAL_PINCODES_KEY }),
  });
}

export function useDeletePincode() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => manualPincodesApi.delete(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: MANUAL_PINCODES_KEY }),
  });
}

export function useTogglePincode() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => manualPincodesApi.toggle(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: MANUAL_PINCODES_KEY }),
  });
}

export function useRollbackBatch() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (batchId: string) => manualPincodesApi.rollbackBatch(batchId),
    onSuccess: () => qc.invalidateQueries({ queryKey: MANUAL_PINCODES_KEY }),
  });
}

export function useManualPincodeStates(courierId: string | undefined) {
  return useQuery({
    queryKey: [...MANUAL_PINCODES_KEY, "states", courierId],
    queryFn: () => manualPincodesApi.getStates(courierId!),
    enabled: !!courierId,
  });
}

// ── Orders ──

export const MANUAL_ORDERS_KEY = ["manual-orders"] as const;

export function useCreateManualOrder() {
  return useMutation({
    mutationFn: (payload: ManualOrderPayload) =>
      manualOrdersApi.create(payload),
  });
}

export function useUserPickupAddresses(userId: string | undefined) {
  return useQuery({
    queryKey: ["user-pickup-addresses", userId],
    queryFn: () => manualOrdersApi.getUserPickupAddresses(userId!),
    enabled: !!userId,
  });
}

// ── Regions ──

export function useStates() {
  return useQuery({
    queryKey: [...REGIONS_KEY, "states"],
    queryFn: () => regionsApi.getStates(),
  });
}

export function useCities(state: string | undefined) {
  return useQuery({
    queryKey: [...REGIONS_KEY, "cities", state],
    queryFn: () => regionsApi.getCities(state!),
    enabled: !!state,
  });
}
