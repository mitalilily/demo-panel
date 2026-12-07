import { api } from "@/lib/api";
import type { NotCostedOrders, SellerPnlDetail, SellerPnlReport } from "./types";

export interface PeriodParams {
  from: string;
  to: string;
}

export const sellerPnlApi = {
  getReport: async (period: PeriodParams) => {
    const { data } = await api.get<SellerPnlReport>("/seller-pnl", { params: period });
    return data;
  },

  getNotCosted: async (period: PeriodParams, userId?: string) => {
    const { data } = await api.get<NotCostedOrders>("/seller-pnl/not-costed", { params: { ...period, userId } });
    return data;
  },

  getDetail: async (userId: string, period: PeriodParams) => {
    const { data } = await api.get<SellerPnlDetail>(`/seller-pnl/${userId}`, { params: period });
    return data;
  },
};
