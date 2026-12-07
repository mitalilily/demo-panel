import type { Pagination } from "../service-providers/types";

export type CreditSettlementMethod = "cod" | "razorpay" | "manual";
export type CreditStatementStatus = "open" | "partially_settled" | "settled" | "overdue";
export type CreditStatementFrequency = "weekly" | "monthly" | "manual";

export interface CreditBillingSetting {
  _id: string;
  scope: "global" | "seller";
  userId?: string | null;
  creditLimit: number;
  statementFrequency: CreditStatementFrequency;
  statementGenerationDay: number;
  creditDueDate?: string | null;
  settlementModes: CreditSettlementMethod[];
  usageAlertThresholdPercent: number;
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

export interface AssignedCreditSummary {
  userId: string;
  merchantId: string | null;
  name: string | null;
  email: string | null;
  businessName: string | null;
  balance: number;
  creditLimit: number;
  usedCredit: number;
  availableCredit: number;
  unsettledStatementAmount: number;
  nextDueDate: string | null;
}

export interface CreditStatement {
  _id: string;
  userId: string;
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
  user?: {
    name?: string;
    email?: string;
    businessName?: string;
    merchantId?: string | null;
  };
}

export interface ListCreditStatementsResponse {
  statements: CreditStatement[];
  pagination: Pagination;
}

export type BankAdvanceStatus = "pending" | "partial" | "recovered";

export interface BankAdvance {
  _id: string;
  advanceId?: string;
  userId: { _id: string; name?: string; businessName?: string; email?: string; merchantId?: string } | string;
  amount: number;
  recoveredAmount: number;
  status: BankAdvanceStatus;
  bankReferenceNumber?: string;
  bankName?: string;
  ourBankName?: string;
  notes?: string;
  createdAt: string;
}

export interface ListBankAdvancesResponse {
  advances: BankAdvance[];
  total: number;
  page: number;
  limit: number;
}

export interface CreditSettingPayload {
  creditLimit: number;
  statementFrequency: CreditStatementFrequency;
  statementGenerationDay: number;
  creditDueDate?: string | null;
  settlementModes: CreditSettlementMethod[];
  usageAlertThresholdPercent: number;
}
