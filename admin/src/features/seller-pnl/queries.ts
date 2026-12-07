import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { sellerPnlApi, type PeriodParams } from "./api";
import { walletsApi } from "@/features/wallets/api";
import { codRemittanceApi } from "@/features/cod-remittance/api";

const STALE_TIME_5M = 1000 * 60 * 5;

export const SELLER_PNL_KEY = ["seller-pnl"];

export function useSellerPnlReport(period: PeriodParams) {
  return useQuery({
    queryKey: [...SELLER_PNL_KEY, "report", period.from, period.to],
    queryFn: () => sellerPnlApi.getReport(period),
    placeholderData: keepPreviousData,
  });
}

export function useSellerPnlDetail(userId: string | null, period: PeriodParams) {
  return useQuery({
    queryKey: [...SELLER_PNL_KEY, "detail", userId, period.from, period.to],
    queryFn: () => sellerPnlApi.getDetail(userId!, period),
    enabled: !!userId,
  });
}

export function useNotCostedOrders(period: PeriodParams, userId: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: [...SELLER_PNL_KEY, "not-costed", period.from, period.to, userId ?? "all"],
    queryFn: () => sellerPnlApi.getNotCosted(period, userId),
    enabled,
  });
}

export function useSellerWallet(userId: string | null) {
  return useQuery({
    queryKey: ["seller-wallet", userId],
    queryFn: () => walletsApi.getByUserId(userId!),
    enabled: !!userId,
    staleTime: STALE_TIME_5M,
  });
}

export function useSellerPendingCod(userId: string | null) {
  return useQuery({
    queryKey: ["seller-pending-cod", userId],
    queryFn: () => codRemittanceApi.getUserRemittances(userId!, { status: "pending", limit: 500 }),
    enabled: !!userId,
    staleTime: STALE_TIME_5M,
  });
}
