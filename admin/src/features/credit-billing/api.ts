import { api } from "@/lib/api";
import type {
  CreditBillingSetting,
  AssignedCreditSummary,
  CreditSettingPayload,
  CreditStatementStatus,
  CreditSummary,
  ListCreditStatementsResponse,
  ListBankAdvancesResponse,
} from "./types";

export const creditBillingApi = {
  getSellerSetting: async (userId: string) => {
    const { data } = await api.get<{ setting: CreditBillingSetting; summary: CreditSummary }>(
      `/credit-billing/users/${userId}/settings`,
    );
    return data;
  },
  listAssignedSummaries: async () => {
    const { data } = await api.get<{ sellers: AssignedCreditSummary[] }>(
      "/credit-billing/assigned-summaries",
    );
    return data;
  },
  updateSellerSetting: async (userId: string, payload: CreditSettingPayload) => {
    const { data } = await api.put<{ setting: CreditBillingSetting }>(
      `/credit-billing/users/${userId}/settings`,
      payload,
    );
    return data;
  },
  listStatements: async (params?: {
    search?: string;
    userId?: string;
    status?: CreditStatementStatus;
    page?: number;
    limit?: number;
  }) => {
    const { data } = await api.get<ListCreditStatementsResponse>("/credit-billing/statements", { params });
    return data;
  },
  generateStatement: async (payload: { userId?: string; dueDate?: string; notes?: string }) => {
    const { data } = await api.post("/credit-billing/statements/generate", payload);
    return data;
  },
  settleManual: async (statementId: string, payload: { amount: number; utrNumber?: string; notes?: string }) => {
    const { data } = await api.post(`/credit-billing/statements/${statementId}/settle/manual`, payload);
    return data;
  },
  settleCod: async (
    statementId: string,
    payload: { remittanceId?: string; remittanceIds?: string[]; amount?: number; notes?: string },
  ) => {
    const { data } = await api.post(`/credit-billing/statements/${statementId}/settle/cod`, payload);
    return data;
  },
  createRazorpayOrder: async (statementId: string, payload?: { amount?: number }) => {
    const { data } = await api.post(`/credit-billing/statements/${statementId}/razorpay/create-order`, payload ?? {});
    return data;
  },
  listBankAdvances: async (params?: { userId?: string; page?: number; limit?: number }): Promise<ListBankAdvancesResponse> => {
    const { data } = await api.get("/credit-billing/bank-advances", { params });
    return data as ListBankAdvancesResponse;
  },
  recoverBankAdvance: async (
    advanceId: string,
    payload: { remittanceIds: string[]; amount: number; notes?: string },
  ) => {
    const { data } = await api.post(`/credit-billing/bank-advances/${advanceId}/recover`, payload);
    return data;
  },
};
