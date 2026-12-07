import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ordersApi, type OrderFiltersParams } from "./api";
import type { ListOrdersResponse, GetOrderDetailResponse, TrackingEvent, NdrEventItem, RtoEventItem, OrderStatus } from "./types";
import { message } from "antd";

export const ORDERS_KEY = ["admin-orders"] as const;

function useInvalidateOrders() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: ORDERS_KEY });
}

// ── List & Detail ──

export function useAdminOrders(
  filters: OrderFiltersParams = {},
  /** Keep the previous page on screen while the next loads (opt-in: unsafe where the scope, e.g. user, changes). */
  { keepPrevious = false }: { keepPrevious?: boolean } = {},
) {
  return useQuery<ListOrdersResponse>({
    queryKey: [...ORDERS_KEY, filters],
    queryFn: () => ordersApi.list(filters),
    placeholderData: keepPrevious ? keepPreviousData : undefined,
  });
}

export function useAdminOrderDetail(id: string | undefined) {
  return useQuery<GetOrderDetailResponse>({
    queryKey: [...ORDERS_KEY, "detail", id],
    queryFn: () => ordersApi.getById(id!),
    enabled: !!id,
  });
}

// ── Status Management ──

export function useUpdateOrderStatus() {
  const invalidate = useInvalidateOrders();
  return useMutation({
    mutationFn: ({ id, ...payload }: { id: string; status: OrderStatus; remarks?: string; location?: string; ndrReason?: string; ndrNextAction?: string; rtoCharges?: number; codAmount?: number }) =>
      ordersApi.updateStatus(id, payload),
    onSuccess: () => {
      message.success("Status updated");
      invalidate();
    },
    onError: (err: Error) => message.error(err.message),
  });
}

export function useOrderTransitions(id: string | undefined) {
  return useQuery({
    queryKey: [...ORDERS_KEY, "transitions", id],
    queryFn: () => ordersApi.getTransitions(id!),
    enabled: !!id,
  });
}

export function useCancelOrder() {
  const invalidate = useInvalidateOrders();
  return useMutation({
    mutationFn: ({ id, reason }: { id: string; reason?: string }) => ordersApi.cancelOrder(id, reason),
    onSuccess: (result) => {
      message.success(result.outcome === "queued" ? "Cancellation queued with courier" : "Order cancelled");
      invalidate();
    },
    onError: (err: Error) => message.error(err.message),
  });
}

// ── Tracking ──

export function useOrderTracking(id: string | undefined) {
  return useQuery<TrackingEvent[]>({
    queryKey: [...ORDERS_KEY, "tracking", id],
    queryFn: () => ordersApi.getTracking(id!),
    enabled: !!id,
  });
}

// ── NDR ──

export function useNdrOrders(params: { page?: number; limit?: number; search?: string; category?: string; courier?: string; payment?: string; dateFrom?: string; dateTo?: string; pending?: string; sortField?: string; sortOrder?: string } = {}) {
  return useQuery({
    queryKey: [...ORDERS_KEY, "ndr", params],
    queryFn: () => ordersApi.listNdr(params),
    placeholderData: keepPreviousData,
  });
}

export function useNdrEvents(id: string | undefined) {
  return useQuery<NdrEventItem[]>({
    queryKey: [...ORDERS_KEY, "ndr-events", id],
    queryFn: () => ordersApi.getNdrEvents(id!),
    enabled: !!id,
  });
}

export function useRecordNdr() {
  const invalidate = useInvalidateOrders();
  return useMutation({
    mutationFn: ({ id, ...payload }: { id: string; reason: string; remarks?: string; location?: string; nextAction?: string }) =>
      ordersApi.recordNdr(id, payload),
    onSuccess: () => {
      message.success("NDR recorded");
      invalidate();
    },
    onError: (err: Error) => message.error(err.message),
  });
}

export function useNdrAction() {
  const invalidate = useInvalidateOrders();
  return useMutation({
    mutationFn: ({ id, ...payload }: { id: string; action: "reattempt" | "rto" | "reschedule"; remarks?: string; rescheduledDate?: string }) =>
      ordersApi.takeNdrAction(id, payload),
    onSuccess: () => {
      message.success("NDR action taken");
      invalidate();
    },
    onError: (err: Error) => message.error(err.message),
  });
}

// ── RTO ──

export function useRtoOrders(params: { page?: number; limit?: number; search?: string; rtoPhase?: string; sortField?: string; sortOrder?: string } = {}) {
  return useQuery({
    queryKey: [...ORDERS_KEY, "rto", params],
    queryFn: () => ordersApi.listRto(params),
    placeholderData: keepPreviousData,
  });
}

export function useRtoEvents(id: string | undefined) {
  return useQuery<RtoEventItem[]>({
    queryKey: [...ORDERS_KEY, "rto-events", id],
    queryFn: () => ordersApi.getRtoEvents(id!),
    enabled: !!id,
  });
}

export function useUpdateRtoPhase() {
  const invalidate = useInvalidateOrders();
  return useMutation({
    mutationFn: ({ id, ...payload }: { id: string; phase: "initiated" | "in_transit" | "delivered"; remarks?: string; rtoCharges?: number }) =>
      ordersApi.updateRtoPhase(id, payload),
    onSuccess: () => {
      message.success("RTO phase updated");
      invalidate();
    },
    onError: (err: Error) => message.error(err.message),
  });
}

// ── Refund ──

export function useRefundOrder() {
  const invalidate = useInvalidateOrders();
  return useMutation({
    mutationFn: ({ id, ...payload }: { id: string; amount: number; reason: string }) =>
      ordersApi.refundOrder(id, payload),
    onSuccess: () => {
      message.success("Refund processed. Amount debited from seller wallet.");
      invalidate();
    },
    onError: (err: Error) => message.error(err.message),
  });
}
