import { api } from "./api";
import { downloadBlob } from "./utils";

export interface WalletBalance {
  balance: number;
  currency: string;
  creditLimit?: number;
  usedCredit?: number;
  availableCredit?: number;
  availableBalance?: number;
  unsettledStatementAmount?: number;
  nextDueDate?: string | null;
}

export interface WalletTransaction {
  _id: string;
  walletId: string;
  amount: number;
  currency: string;
  type: "credit" | "debit";
  reason: string;
  ref?: string;
  meta?: Record<string, unknown>;
  createdAt: string;
}

export interface WalletTransactionStats {
  totalCredits: number;
  totalDebits: number;
}

export interface WalletTransactionsResponse {
  transactions: WalletTransaction[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
  stats: WalletTransactionStats;
  courierOptions: string[];
}

export interface CreateRechargeOrderResponse {
  orderId: string;
  amount: number;
  currency: string;
  keyId: string;
}

export interface VerifyRechargeResponse {
  message: string;
  balance: number;
  creditedAmount: number;
}

export const walletApi = {
  getBalance: async (): Promise<WalletBalance> => {
    const { data } = await api.get<WalletBalance>("/wallet/balance");
    return data;
  },

  getTransactions: async (params?: {
    type?: "credit" | "debit";
    serviceProvider?: string;
    dateFrom?: string;
    dateTo?: string;
    page?: number;
    limit?: number;
    sortField?: string;
    sortOrder?: string;
  }): Promise<WalletTransactionsResponse> => {
    const { data } = await api.get<WalletTransactionsResponse>(
      "/wallet/transactions",
      { params },
    );
    return data;
  },

  createRechargeOrder: async (amount: number): Promise<CreateRechargeOrderResponse> => {
    const { data } = await api.post<CreateRechargeOrderResponse>(
      "/wallet/recharge/create-order",
      { amount },
    );
    return data;
  },

  verifyRecharge: async (payload: {
    razorpayOrderId: string;
    razorpayPaymentId: string;
    razorpaySignature: string;
  }): Promise<VerifyRechargeResponse> => {
    const { data } = await api.post<VerifyRechargeResponse>(
      "/wallet/recharge/verify",
      payload,
    );
    return data;
  },

  exportTransactions: async (params?: {
    type?: "credit" | "debit";
    serviceProvider?: string;
    dateFrom?: string;
    dateTo?: string;
  }): Promise<void> => {
    const { data } = await api.get("/wallet/transactions/export", {
      params,
      responseType: "blob",
    });
    const date = new Date().toISOString().slice(0, 10);
    downloadBlob(data as Blob, `wallet-transactions-${date}.csv`);
  },
};
