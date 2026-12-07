import { api } from "./api";

export type CreditStatementStatus = "open" | "partially_settled" | "settled" | "overdue";
export type BankAdvanceStatus = "pending" | "partial" | "recovered";

export interface BankAdvance {
  _id: string;
  advanceId?: string;
  amount: number;
  recoveredAmount: number;
  status: BankAdvanceStatus;
  bankReferenceNumber?: string;
  bankName?: string;
  ourBankName?: string;
  notes?: string;
  createdAt: string;
}

export interface CreditSummary {
  balance: number;
  currency: string;
  creditLimit: number;
  usedCredit: number;
  availableCredit: number;
  availableBalance: number;
  unsettledStatementAmount: number;
  nextDueDate: string | null;
}

export interface CreditStatement {
  _id: string;
  statementNumber: string;
  periodStart: string;
  periodEnd: string;
  dueDate: string;
  creditLimit: number;
  creditUsed: number;
  amountDue: number;
  settledByCod: number;
  settledByRazorpay: number;
  settledManually: number;
  pendingBalance: number;
  status: CreditStatementStatus;
  createdAt: string;
}

export const creditBillingApi = {
  summary: async () => {
    const { data } = await api.get<CreditSummary>("/credit-billing/summary");
    return data;
  },
  statements: async (params?: { status?: CreditStatementStatus; page?: number; limit?: number }) => {
    const { data } = await api.get<{
      statements: CreditStatement[];
      pagination: { total: number; page: number; limit: number };
    }>("/credit-billing/statements", { params });
    return data;
  },
  createRazorpayOrder: async (statementId: string, amount?: number) => {
    const { data } = await api.post<{ orderId: string; amount: number; currency: string; keyId: string }>(
      `/credit-billing/statements/${statementId}/razorpay/create-order`,
      { amount },
    );
    return data;
  },
  verifyRazorpay: async (
    statementId: string,
    payload: {
      razorpayOrderId: string;
      razorpayPaymentId: string;
      razorpaySignature: string;
    },
  ) => {
    const { data } = await api.post(`/credit-billing/statements/${statementId}/razorpay/verify`, payload);
    return data;
  },
  bankAdvances: async (params?: { page?: number; limit?: number }) => {
    const { data } = await api.get<{ advances: BankAdvance[]; total: number; page: number; limit: number }>(
      "/credit-billing/bank-advances",
      { params },
    );
    return data;
  },
};
