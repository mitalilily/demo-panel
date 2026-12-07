import { api } from "@/lib/api";
import type {
  ListOrdersResponse,
  GetOrderDetailResponse,
  OrderStatus,
  TrackingEvent,
  NdrEventItem,
  RtoEventItem,
  OrderListItem,
} from "./types";

export interface OrderFiltersParams {
  search?: string;
  status?: string;
  orderType?: string;
  shipmentFlow?: string;
  paymentType?: string;
  serviceProvider?: string;
  userId?: string;
  /** Calendar days (YYYY-MM-DD), India time */
  dateFrom?: string;
  dateTo?: string;
  page?: number;
  limit?: number;
  sortField?: string;
  sortOrder?: string;
}

export const ordersApi = {
  list: async (params?: OrderFiltersParams): Promise<ListOrdersResponse> => {
    const { data } = await api.get("/orders", { params });
    return data as ListOrdersResponse;
  },

  getById: async (id: string): Promise<GetOrderDetailResponse> => {
    const { data } = await api.get(`/orders/${id}`);
    return data as GetOrderDetailResponse;
  },

  // ── Status Management ──

  updateStatus: async (
    id: string,
    payload: {
      status: OrderStatus;
      remarks?: string;
      location?: string;
      ndrReason?: string;
      ndrNextAction?: string;
      rtoCharges?: number;
      codAmount?: number;
    },
  ): Promise<{ order: OrderListItem }> => {
    const { data } = await api.patch(`/orders/${id}/status`, payload);
    return data;
  },

  getTransitions: async (id: string): Promise<{ currentStatus: string; validTransitions: OrderStatus[] }> => {
    const { data } = await api.get(`/orders/${id}/transitions`);
    return data;
  },

  cancelOrder: async (id: string, reason?: string): Promise<{ order: OrderListItem; outcome: "cancelled" | "queued"; message: string }> => {
    const { data } = await api.post(`/orders/${id}/cancel`, { reason });
    return data;
  },

  // ── Tracking ──

  getTracking: async (id: string): Promise<TrackingEvent[]> => {
    const { data } = await api.get(`/orders/${id}/tracking`);
    return data as TrackingEvent[];
  },

  // ── NDR ──

  listNdr: async (params?: { page?: number; limit?: number; search?: string; category?: string; courier?: string; payment?: string; dateFrom?: string; dateTo?: string; pending?: string; sortField?: string; sortOrder?: string }): Promise<{ orders: OrderListItem[]; total: number; counts: Record<string, number>; couriers: string[] }> => {
    const { data } = await api.get("/orders/ndr/list", { params });
    return data;
  },

  getNdrEvents: async (id: string): Promise<NdrEventItem[]> => {
    const { data } = await api.get(`/orders/${id}/ndr-events`);
    return data as NdrEventItem[];
  },

  recordNdr: async (id: string, payload: { reason: string; remarks?: string; location?: string; nextAction?: string; attemptDate?: string }): Promise<void> => {
    await api.post(`/orders/${id}/ndr`, payload);
  },

  takeNdrAction: async (id: string, payload: { action: "reattempt" | "rto" | "reschedule"; remarks?: string; rescheduledDate?: string }): Promise<void> => {
    await api.post(`/orders/${id}/ndr-action`, payload);
  },

  // ── RTO ──

  listRto: async (params?: { page?: number; limit?: number; search?: string; rtoPhase?: string; sortField?: string; sortOrder?: string }): Promise<{ orders: OrderListItem[]; total: number }> => {
    const { data } = await api.get("/orders/rto/list", { params });
    return data;
  },

  getRtoEvents: async (id: string): Promise<RtoEventItem[]> => {
    const { data } = await api.get(`/orders/${id}/rto-events`);
    return data as RtoEventItem[];
  },

  updateRtoPhase: async (id: string, payload: { phase: "initiated" | "in_transit" | "delivered"; remarks?: string; rtoCharges?: number }): Promise<void> => {
    await api.post(`/orders/${id}/rto`, payload);
  },

  // ── Refund ──

  refundOrder: async (id: string, payload: { amount: number; reason: string }): Promise<{ message: string }> => {
    const { data } = await api.post(`/orders/${id}/refund`, payload);
    return data;
  },
};
