import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { creditBillingApi } from "./api";
import type { CreditSettingPayload, CreditStatementStatus } from "./types";

export const CREDIT_BILLING_KEY = ["admin-credit-billing"];

export function useSellerCreditSetting(userId?: string) {
  return useQuery({
    queryKey: [...CREDIT_BILLING_KEY, "seller", userId],
    queryFn: () => creditBillingApi.getSellerSetting(userId!),
    enabled: !!userId,
  });
}

export function useAssignedCreditSummaries() {
  return useQuery({
    queryKey: [...CREDIT_BILLING_KEY, "assigned-summaries"],
    queryFn: creditBillingApi.listAssignedSummaries,
  });
}

export function useCreditStatements(params?: {
  search?: string;
  userId?: string;
  status?: CreditStatementStatus;
  page?: number;
  limit?: number;
}) {
  return useQuery({
    queryKey: [...CREDIT_BILLING_KEY, "statements", params],
    queryFn: () => creditBillingApi.listStatements(params),
  });
}

export function useUpdateSellerCreditSetting() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ userId, payload }: { userId: string; payload: CreditSettingPayload }) =>
      creditBillingApi.updateSellerSetting(userId, payload),
    onSuccess: () => qc.invalidateQueries({ queryKey: CREDIT_BILLING_KEY }),
  });
}

export function useGenerateCreditStatement() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: creditBillingApi.generateStatement,
    onSuccess: () => qc.invalidateQueries({ queryKey: CREDIT_BILLING_KEY }),
  });
}

export function useBankAdvances(userId?: string) {
  return useQuery({
    queryKey: [...CREDIT_BILLING_KEY, "bank-advances", userId],
    queryFn: () => creditBillingApi.listBankAdvances({ userId, limit: 50 }),
    enabled: !!userId,
  });
}

export function useRecoverBankAdvance() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      advanceId,
      payload,
    }: {
      advanceId: string;
      payload: { remittanceIds: string[]; amount: number; notes?: string };
    }) => creditBillingApi.recoverBankAdvance(advanceId, payload),
    onSuccess: () => qc.invalidateQueries({ queryKey: CREDIT_BILLING_KEY }),
  });
}

export function useSettleCreditStatement() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      statementId,
      method,
      payload,
    }: {
      statementId: string;
      method: "manual" | "cod";
      payload: any;
    }) =>
      method === "manual"
        ? creditBillingApi.settleManual(statementId, payload)
        : creditBillingApi.settleCod(statementId, payload),
    onSuccess: () => qc.invalidateQueries({ queryKey: CREDIT_BILLING_KEY }),
  });
}
