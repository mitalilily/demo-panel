import { keepPreviousData, useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { codRemittanceApi } from "./api";
import type {
  ListRemittancesParams,
  CreditRemittancePayload,
  SettleBankPayload,
  ConfirmSettlementPayload,
  CodPayoutCycle,
  CodSettlementMode,
} from "./types";

export const COD_REMITTANCE_KEY = ["cod-remittance"] as const;

function useInvalidate() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: COD_REMITTANCE_KEY });
}

export function useCodRemittanceStats() {
  return useQuery({
    queryKey: [...COD_REMITTANCE_KEY, "stats"],
    queryFn: codRemittanceApi.getStats,
  });
}

export function useCodRemittances(params?: ListRemittancesParams) {
  return useQuery({
    queryKey: [...COD_REMITTANCE_KEY, "list", params],
    queryFn: () => codRemittanceApi.list(params),
    placeholderData: keepPreviousData,
  });
}

export function useCreditRemittance() {
  const onSuccess = useInvalidate();
  return useMutation({
    mutationFn: ({ id, ...payload }: CreditRemittancePayload & { id: string }) =>
      codRemittanceApi.credit(id, payload),
    onSuccess,
  });
}

export function useSettleRemittanceWithBank() {
  const onSuccess = useInvalidate();
  return useMutation({
    mutationFn: ({ id, ...payload }: SettleBankPayload & { id: string }) =>
      codRemittanceApi.settleWithBank(id, payload),
    onSuccess,
  });
}

export function useUpdateNotes() {
  const onSuccess = useInvalidate();
  return useMutation({
    mutationFn: ({ id, notes }: { id: string; notes: string }) =>
      codRemittanceApi.updateNotes(id, notes),
    onSuccess,
  });
}

export function useAutoCredit() {
  const onSuccess = useInvalidate();
  return useMutation({
    mutationFn: (daysOld?: number) => codRemittanceApi.autoCredit(daysOld),
    onSuccess,
  });
}

export function usePreviewSettlement() {
  return useMutation({
    mutationFn: (rows: Array<{ awbNumber: string; amount: number }>) =>
      codRemittanceApi.previewSettlementCsv(rows),
  });
}

export function useConfirmSettlement() {
  const onSuccess = useInvalidate();
  return useMutation({
    mutationFn: (payload: ConfirmSettlementPayload) =>
      codRemittanceApi.confirmSettlement(payload),
    onSuccess,
  });
}

export function usePayoutCycles() {
  return useQuery({
    queryKey: [...COD_REMITTANCE_KEY, "payout-cycles"],
    queryFn: codRemittanceApi.listPayoutCycles,
  });
}

export function useSavePayoutCycle() {
  const onSuccess = useInvalidate();
  return useMutation({
    mutationFn: (payload: Partial<CodPayoutCycle> & { name: string; daysAfterDelivery: number }) =>
      codRemittanceApi.savePayoutCycle(payload),
    onSuccess,
  });
}

export function useCourierLedger() {
  return useQuery({
    queryKey: [...COD_REMITTANCE_KEY, "courier-ledger"],
    queryFn: codRemittanceApi.getCourierLedger,
  });
}

export function useUserWisePendingSettlements() {
  return useQuery({
    queryKey: [...COD_REMITTANCE_KEY, "user-wise-pending"],
    queryFn: codRemittanceApi.userWisePending,
  });
}

export function useSettleUserPending() {
  const onSuccess = useInvalidate();
  return useMutation({
    mutationFn: ({ userId, utrNumber, mode }: { userId: string; utrNumber?: string; mode?: CodSettlementMode }) =>
      codRemittanceApi.settleUserPending(userId, { utrNumber, mode }),
    onSuccess,
  });
}

export function useSettleUsersPending() {
  const onSuccess = useInvalidate();
  return useMutation({
    mutationFn: ({ userIds, utrNumber, mode }: { userIds: string[]; utrNumber?: string; mode?: CodSettlementMode }) =>
      codRemittanceApi.settleUsersPending({ userIds, utrNumber, mode }),
    onSuccess,
  });
}
