import { api } from "./api";
import { downloadBlob } from "./utils";

/** "credited" = credited to wallet; "settled_bank" = paid directly to the seller's bank (wallet untouched); "settled_advance" = recovered against a bank advance. */
export type CodRemittanceStatus = "pending" | "credited" | "settled_bank" | "settled_advance";

/** Status of a day's group of remittances. */
export type CodSettlementGroupStatus = "pending" | "partial" | "credited" | "settled_bank" | "settled";

export interface CodRemittanceItem {
  _id: string;
  userId: string;
  orderId: string;
  orderType: "B2B" | "B2C";
  orderNumber: string;
  awbNumber: string;
  courierPartner: string;
  codAmount: number;
  remittableAmount: number;
  status: CodRemittanceStatus;
  collectedAt: string;
  expectedPayoutAt?: string | null;
  creditedAt?: string;
  bankSettledAt?: string | null;
  bankSettledAmount?: number | null;
  walletTransactionId?: string;
  utrNumber?: string;
  settlementId?: string;
}

export interface CodRemittanceStats {
  remittedTillDate: number;
  remittedCount: number;
  lastRemittanceAmount: number;
  pendingAmount: number;
  pendingCount: number;
  bankSettledAmount?: number;
  bankSettledCount?: number;
  bankAdvance?: number;
  payoutPreference?: {
    cycleId: string | null;
    cycle: CodPayoutCycle | null;
  };
}

export interface CodPayoutCycle {
  _id: string;
  name: string;
  daysAfterDelivery: number;
  description?: string;
  isCustom?: boolean;
  isActive?: boolean;
}

export interface CodRemittanceOrderItem {
  _id: string;
  orderId: string;
  orderNumber: string;
  awbNumber: string;
  courierPartner: string;
  codAmount: number;
  remittableAmount: number;
  status: CodRemittanceStatus;
  collectedAt: string;
  deliveredDate?: string;
  creditedAt?: string | null;
  bankSettledAt?: string | null;
  bankSettledAmount?: number | null;
  utrNumber?: string | null;
  settlementId?: string;
}

export interface CodSettlementItem {
  _id: string;
  settlementDate: string;
  collectedDateStr?: string;
  settlementId?: string;
  utrNumber?: string | null;
  couriers?: string[];
  ordersCount: number;
  totalOrders?: number;
  codAmount?: number;
  codCollected: number;
  remittableAmount: number;
  status: CodSettlementGroupStatus;
  pendingCount?: number;
  creditedCount?: number;
  bankSettledCount?: number;
  creditedAt?: string | null;
  bankSettledAt?: string | null;
  orders: CodRemittanceOrderItem[];
}

export interface ListRemittancesResponse {
  settlements?: CodSettlementItem[];
  remittances: CodSettlementItem[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export const codRemittanceApi = {
  getStats: async (): Promise<CodRemittanceStats> => {
    const { data } = await api.get<CodRemittanceStats>("/cod-remittance/stats");
    return data;
  },

  list: async (params?: {
    status?: string;
    dateFrom?: string;
    dateTo?: string;
    page?: number;
    limit?: number;
    sortField?: string;
    sortOrder?: string;
  }): Promise<ListRemittancesResponse> => {
    const { data } = await api.get<ListRemittancesResponse>("/cod-remittance/remittances", {
      params,
    });
    return data;
  },

  export: async (params?: {
    status?: string;
    dateFrom?: string;
    dateTo?: string;
  }): Promise<void> => {
    const { data } = await api.get("/cod-remittance/remittances/export", {
      params,
      responseType: "blob",
    });
    downloadBlob(data as Blob, "cod-order-details.csv");
  },

  exportSettlements: async (params?: {
    status?: string;
    dateFrom?: string;
    dateTo?: string;
  }): Promise<void> => {
    const { data } = await api.get("/cod-remittance/remittances/export-settlements", {
      params,
      responseType: "blob",
    });
    downloadBlob(data as Blob, "cod-settlements.csv");
  },

  exportSingle: async (id: string): Promise<Record<string, unknown>> => {
    const { data } = await api.get(`/cod-remittance/remittances/${id}/export`);
    return data as Record<string, unknown>;
  },

  listPayoutCycles: async (): Promise<{ cycles: CodPayoutCycle[] }> => {
    const { data } = await api.get("/cod-remittance/payout-cycles");
    return data as { cycles: CodPayoutCycle[] };
  },

  getPayoutPreference: async (): Promise<{ cycleId: string | null; cycle: CodPayoutCycle | null }> => {
    const { data } = await api.get("/cod-remittance/payout-preference");
    return data as { cycleId: string | null; cycle: CodPayoutCycle | null };
  },

  updatePayoutPreference: async (cycleId: string): Promise<{ message: string; cycleId: string; cycle: CodPayoutCycle }> => {
    const { data } = await api.put("/cod-remittance/payout-preference", { cycleId });
    return data as { message: string; cycleId: string; cycle: CodPayoutCycle };
  },
};
