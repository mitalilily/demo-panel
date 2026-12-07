import { api } from "@/lib/api";
import { downloadBlob } from "@/lib/utils";
import type {
  CodRemittanceStats,
  ListRemittancesResponse,
  ListUserRemittancesResponse,
  ListRemittancesParams,
  CreditRemittancePayload,
  SettleBankPayload,
  CodSettlementMode,
  CodRemittanceItem,
  SettlementPreviewResponse,
  ConfirmSettlementPayload,
  ConfirmSettlementResponse,
  CodPayoutCycle,
  UserWisePendingSettlement,
  CourierLedgerRow,
} from "./types";

export const codRemittanceApi = {
  getStats: async (): Promise<CodRemittanceStats> => {
    const { data } = await api.get("/cod-remittance/stats");
    return data as CodRemittanceStats;
  },

  list: async (params?: ListRemittancesParams): Promise<ListRemittancesResponse> => {
    const { data } = await api.get("/cod-remittance/remittances", { params });
    return data as ListRemittancesResponse;
  },

  getUserRemittances: async (
    userId: string,
    params?: ListRemittancesParams,
  ): Promise<ListUserRemittancesResponse> => {
    const { data } = await api.get(`/cod-remittance/users/${userId}/remittances`, { params });
    return data as ListUserRemittancesResponse;
  },

  credit: async (
    id: string,
    payload: CreditRemittancePayload,
  ): Promise<{ message: string; remittance: CodRemittanceItem }> => {
    const { data } = await api.post(`/cod-remittance/remittances/${id}/credit`, payload);
    return data as { message: string; remittance: CodRemittanceItem };
  },

  /** Record a direct bank payout. Does NOT credit the seller's wallet. */
  settleWithBank: async (
    id: string,
    payload: SettleBankPayload,
  ): Promise<{ message: string; remittance: CodRemittanceItem }> => {
    const { data } = await api.post(`/cod-remittance/remittances/${id}/settle-bank`, payload);
    return data as { message: string; remittance: CodRemittanceItem };
  },

  updateNotes: async (
    id: string,
    notes: string,
  ): Promise<{ message: string; remittance: CodRemittanceItem }> => {
    const { data } = await api.patch(`/cod-remittance/remittances/${id}/notes`, { notes });
    return data as { message: string; remittance: CodRemittanceItem };
  },

  autoCredit: async (
    daysOld?: number,
  ): Promise<{ message: string; credited: number; failed: number }> => {
    const { data } = await api.post("/cod-remittance/remittances/auto-credit", { daysOld });
    return data as { message: string; credited: number; failed: number };
  },

  previewSettlementCsv: async (
    rows: Array<{ awbNumber: string; amount: number }>,
  ): Promise<SettlementPreviewResponse> => {
    const { data } = await api.post("/cod-remittance/preview-settlement-csv", { rows });
    return data as SettlementPreviewResponse;
  },

  confirmSettlement: async (
    payload: ConfirmSettlementPayload,
  ): Promise<ConfirmSettlementResponse> => {
    const { data } = await api.post("/cod-remittance/confirm-settlement", payload);
    return data as ConfirmSettlementResponse;
  },

  listPayoutCycles: async (): Promise<{ cycles: CodPayoutCycle[] }> => {
    const { data } = await api.get("/cod-remittance/payout-cycles");
    return data as { cycles: CodPayoutCycle[] };
  },

  savePayoutCycle: async (
    payload: Partial<CodPayoutCycle> & { name: string; daysAfterDelivery: number },
  ): Promise<{ message: string; cycle: CodPayoutCycle }> => {
    const { _id, ...body } = payload;
    const { data } = _id
      ? await api.put(`/cod-remittance/payout-cycles/${_id}`, body)
      : await api.post("/cod-remittance/payout-cycles", body);
    return data as { message: string; cycle: CodPayoutCycle };
  },

  userWisePending: async (): Promise<{ users: UserWisePendingSettlement[] }> => {
    const { data } = await api.get("/cod-remittance/user-wise-pending");
    return data as { users: UserWisePendingSettlement[] };
  },

  settleUserPending: async (
    userId: string,
    payload: { utrNumber?: string; mode?: CodSettlementMode },
  ): Promise<ConfirmSettlementResponse> => {
    const { data } = await api.post(`/cod-remittance/users/${userId}/settle-pending`, payload);
    return data as ConfirmSettlementResponse;
  },

  settleUsersPending: async (
    payload: { userIds: string[]; utrNumber?: string; mode?: CodSettlementMode },
  ): Promise<ConfirmSettlementResponse> => {
    const { data } = await api.post("/cod-remittance/users/bulk-settle-pending", payload);
    return data as ConfirmSettlementResponse;
  },

  getCourierLedger: async (): Promise<{ ledger: CourierLedgerRow[] }> => {
    const { data } = await api.get("/cod-remittance/courier-ledger");
    return data as { ledger: CourierLedgerRow[] };
  },

  downloadCsvTemplate: async (): Promise<void> => {
    const { data } = await api.get("/cod-remittance/csv-template", {
      responseType: "blob",
    });
    downloadBlob(data as Blob, "settlement-csv-template.csv");
  },

  export: async (params?: { status?: string; dateFrom?: string; dateTo?: string; nextDateFrom?: string; nextDateTo?: string }): Promise<void> => {
    const { data } = await api.get("/cod-remittance/remittances/export", {
      params,
      responseType: "blob",
    });
    downloadBlob(data as Blob, "cod-remittances.csv");
  },

  /** Downloads every row of the list table matching these filters and sort, unpaginated. */
  exportTable: async (params?: Omit<ListRemittancesParams, "page" | "limit">): Promise<void> => {
    const { data } = await api.get("/cod-remittance/remittances/export-table", {
      params,
      responseType: "blob",
    });
    downloadBlob(data as Blob, "cod-remittances-table.csv");
  },
};
