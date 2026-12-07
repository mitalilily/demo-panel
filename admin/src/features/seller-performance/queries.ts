import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";

// ── Types (mirror getSellerPerformanceReport in server/src/services/sellerPerformance.ts) ──

export type RiskLevel = "low" | "moderate" | "high";

export interface SellerPerformanceRow {
  userId: string;
  name: string | null;
  businessName: string | null;
  email: string | null;
  merchantId: string | null;
  /** All booked, non-cancelled orders in the period. */
  shipments: number;
  /** Orders that reached (or are at) the customer's door — the base for the 3 rates below. */
  attempted: number;
  delivered: number;
  /** Currently open/awaiting re-attempt NDR. */
  ndr: number;
  rto: number;
  /** % of attempted; null when there were no attempted orders. */
  deliveryRate: number | null;
  ndrRate: number | null;
  rtoRate: number | null;
  previousShipments: number;
  /** The previous (equal-length) period's own breakdown — same definitions as above. */
  previousAttempted: number;
  previousDelivered: number;
  previousNdr: number;
  previousRto: number;
  previousDeliveryRate: number | null;
  previousNdrRate: number | null;
  previousRtoRate: number | null;
  growth: number | null;
  walletBalance: number;
  pendingCod: number;
  advanceOutstanding: number;
  risk: RiskLevel;
}

export interface SellerPerformanceReport {
  period: string;
  totals: {
    sellers: number;
    activeSellers: number;
    shipments: number;
    attempted: number;
    delivered: number;
    ndr: number;
    rto: number;
    deliveryRate: number | null;
    ndrRate: number | null;
    rtoRate: number | null;
    negativeWalletSellers: number;
    advanceOutstanding: number;
    risk: Record<RiskLevel, number>;
  };
  sellers: SellerPerformanceRow[];
}

export interface PeriodParams {
  from: string;
  to: string;
}

async function fetchReport(period: PeriodParams) {
  const { data } = await api.get<SellerPerformanceReport>("/seller-performance", { params: period });
  return data;
}

export const SELLER_PERFORMANCE_KEY = ["seller-performance"];

/**
 * Same query key for the whole from/to range, shared by the list and detail
 * pages, so navigating from a card into its detail page reuses the already
 * fetched report instead of refetching.
 */
export function useSellerPerformanceReport(period: PeriodParams) {
  return useQuery({
    queryKey: [...SELLER_PERFORMANCE_KEY, period.from, period.to],
    queryFn: () => fetchReport(period),
    placeholderData: keepPreviousData,
  });
}

// ── Top-selling products (mirror getSellerTopProducts in server/src/services/sellerPerformance.ts) ──

export interface SellerTopProduct {
  name: string;
  /** Units sold = sum of the product line's quantity across all its orders in the period. */
  quantity: number;
  /** Distinct orders that included this product (each order counts once). */
  orders: number;
  /** Of those orders — same "attempted" base and rates used everywhere else on this page.
   * delivered + ndr + rto + inProgress === attempted. */
  attempted: number;
  delivered: number;
  ndr: number;
  rto: number;
  inProgress: number;
  deliveryRate: number | null;
  ndrRate: number | null;
  rtoRate: number | null;
}

export interface SellerTopProductsReport {
  period: string;
  products: SellerTopProduct[];
}

async function fetchTopProducts(userId: string, period: PeriodParams) {
  const { data } = await api.get<SellerTopProductsReport>(`/seller-performance/${userId}/top-products`, { params: period });
  return data;
}

/** Polls every 20s so a change in rank (a product overtaking another) shows up on its own — no manual refresh needed. */
const TOP_PRODUCTS_POLL_MS = 20_000;

export function useSellerTopProducts(userId: string | null, period: PeriodParams) {
  return useQuery({
    queryKey: ["seller-performance", "top-products", userId, period.from, period.to],
    queryFn: () => fetchTopProducts(userId!, period),
    enabled: !!userId,
    placeholderData: keepPreviousData,
    refetchInterval: TOP_PRODUCTS_POLL_MS,
  });
}
