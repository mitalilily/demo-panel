import { api } from "./api";
import { downloadBlob } from "./utils";
import type { Order, CreateOrderPayload, TrackingEvent, BulkBatchStatusResponse, ActiveBulkBatch } from "./ordersTypes";

// Re-export types for backward compatibility
export type { Order, OrderStatus, OrderAddress, OrderProduct, OrderRate, CreateOrderPayload, TrackingEvent, BulkBatchStatusResponse, BulkBatchProgressEvent, BulkBatchFailure, ActiveBulkBatch } from "./ordersTypes";

export interface OrderStats {
  total: number;
  created: number;
  processing: number;
  booked: number;
  pickup_initiated: number;
  shipped: number;
  in_transit: number;
  out_for_delivery: number;
  delivered: number;
  ndr: number;
  rto_initiated: number;
  rto_in_transit: number;
  rto_delivered: number;
  cancelled: number;
  lost: number;
  totalRevenue: number;
  failed?: number;
}

export interface OrderListParams {
  search?: string;
  searchField?: string;
  serviceProvider?: string;
  dateFrom?: string;
  dateTo?: string;
  status?: string;
  orderType?: string;
  shipmentFlow?: string;
  paymentType?: string;
  pickupAddressId?: string;
  page?: number;
  limit?: number;
  sortField?: string;
  sortOrder?: "asc" | "desc";
}

export interface BulkCreateRowResult {
  rowNumber: number;
  orderId: string;
  success: boolean;
  order?: Order;
  error?: string;
}

export interface BulkCreateResponse {
  success: boolean;
  total: number;
  successCount: number;
  failedCount: number;
  results: BulkCreateRowResult[];
}

export interface OrderListResponse {
  orders: Order[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
  stats: OrderStats;
  couriers?: string[];
}

export interface CancellationResponse {
  order: Order;
  outcome: "cancelled" | "queued";
  message: string;
}

export interface BulkCancellationResponse {
  total: number;
  cancelledCount: number;
  queuedCount: number;
  failedCount: number;
  results: Array<{
    orderId: string;
    awb?: string;
    outcome: "cancelled" | "queued" | "failed";
    message: string;
  }>;
}

export interface BulkRebookAssignment {
  orderId: string;
  courierId: string;
  chargeableWeight: number;
  rate: Order["rate"];
}

export interface BulkRebookResponse {
  total: number;
  successCount: number;
  failedCount: number;
  results: Array<{
    orderId: string;
    clientOrderId?: string;
    success: boolean;
    order?: Order;
    error?: string;
  }>;
}

const BULK_ORDER_TIMEOUT_MS = 10 * 60 * 1000;

export const ordersApi = {
  uploadInvoiceFile: async (file: File): Promise<{ fileUrl: string; originalName: string }> => {
    const formData = new FormData();
    formData.append("file", file);
    const { data } = await api.post("/orders/invoice-files", formData);
    return data as { fileUrl: string; originalName: string };
  },

  create: async (data: CreateOrderPayload): Promise<Order> => {
    const { data: result } = await api.post("/orders", data);
    return result.order as Order;
  },

  getAll: async (params?: OrderListParams): Promise<OrderListResponse> => {
    const { data } = await api.get("/orders", { params });
    return data as OrderListResponse;
  },

  getById: async (id: string): Promise<Order> => {
    const { data } = await api.get(`/orders/${id}`);
    return data.order as Order;
  },

  downloadLabel: async (id: string, awb: string): Promise<void> => {
    const { data } = await api.get(`/orders/${id}/label`, { responseType: "blob" });
    downloadBlob(data, `label-${awb}.pdf`);
  },

  downloadInvoice: async (id: string, orderId: string): Promise<void> => {
    const { data } = await api.get(`/orders/${id}/invoice`, { responseType: "blob" });
    downloadBlob(data, `invoice-${orderId}.pdf`);
  },

  downloadManifest: async (orderIds: string[]): Promise<void> => {
    const { data } = await api.post("/orders/manifest", { orderIds }, { responseType: "blob" });
    downloadBlob(data, `manifest-${orderIds.length}-orders.pdf`);
  },

  downloadBulkLabels: async (orderIds: string[]): Promise<void> => {
    const { data } = await api.post("/orders/labels/bulk", { orderIds }, { responseType: "blob" });
    downloadBlob(data, `labels-${orderIds.length}-orders.pdf`);
  },

  exportCsv: async (params?: OrderListParams): Promise<void> => {
    const { data } = await api.get("/orders/export", { params, responseType: "blob" });
    const suffix = params?.status ? `-${params.status}` : "";
    downloadBlob(data, `orders${suffix}.csv`);
  },

  rebookPending: async (
    id: string,
    payload: { courierId: string; chargeableWeight: number; rate: Order["rate"] },
  ): Promise<Order> => {
    const { data } = await api.post(`/orders/${id}/rebook`, payload);
    return data.order as Order;
  },

  bulkRebookPending: async (
    assignments: BulkRebookAssignment[],
  ): Promise<BulkRebookResponse> => {
    const { data } = await api.post("/orders/rebook/bulk", { assignments }, { timeout: BULK_ORDER_TIMEOUT_MS });
    return data as BulkRebookResponse;
  },

  // ── New lifecycle APIs ──

  manifestOrders: async (orderIds: string[]): Promise<{ ordersProcessed: number; errors: Array<{ awb: string; error: string }> }> => {
    const { data } = await api.post("/orders/manifest-orders", { orderIds });
    return data;
  },

  // ── Bulk B2C ──

  bulkCreate: async (orders: CreateOrderPayload[]): Promise<BulkCreateResponse> => {
    const { data } = await api.post("/orders/bulk-create", { orders }, { timeout: BULK_ORDER_TIMEOUT_MS });
    return data as BulkCreateResponse;
  },

  bulkCreateB2B: async (orders: CreateOrderPayload[]): Promise<BulkCreateResponse> => {
    const { data } = await api.post("/orders/bulk-create-b2b", { orders }, { timeout: BULK_ORDER_TIMEOUT_MS });
    return data as BulkCreateResponse;
  },

  createBulkBatch: async (payload: {
    flow: "B2C" | "B2B";
    fileName?: string;
    orders: CreateOrderPayload[];
    isReferral?: boolean;
  }): Promise<{ success: boolean; batchId: string; totalOrders: number; status: string; message: string }> => {
    const { data } = await api.post("/orders/bulk-upload-batch", payload);
    return data;
  },

  getBulkBatchStatus: async (batchId: string): Promise<BulkBatchStatusResponse> => {
    const { data } = await api.get(`/orders/bulk-batch/${batchId}`);
    return data as BulkBatchStatusResponse;
  },

  /** Every failed row of an upload, with the reason, as a CSV download. */
  downloadBulkBatchFailures: async (batchId: string): Promise<void> => {
    const res = await api.get(`/orders/bulk-batch/${encodeURIComponent(batchId)}/failed.csv`, { responseType: "blob" });
    const disposition = String(res.headers["content-disposition"] ?? "");
    const fileName = /filename="([^"]+)"/.exec(disposition)?.[1] ?? `${batchId}-failed-rows.csv`;
    downloadBlob(res.data, fileName);
  },

  cancelBulkBatch: async (batchId: string): Promise<{ success: boolean; cancelledQueued: number; cancelledOrders: number }> => {
    const { data } = await api.post(`/orders/bulk-batch/${encodeURIComponent(batchId)}/cancel`);
    return data;
  },

  /** The seller's uploads still being processed, newest first. */
  getActiveBulkBatches: async (): Promise<ActiveBulkBatch[]> => {
    const { data } = await api.get<{ success: boolean; data: ActiveBulkBatch[] }>("/orders/bulk-batches/active");
    return data.data;
  },

  bulkManifest: async (orderIds: string[]): Promise<{ ordersProcessed: number; errors: Array<{ awb: string; error: string }> }> => {
    const { data } = await api.post("/orders/bulk-manifest", { orderIds });
    return data;
  },

  downloadBulkTemplate: async (): Promise<void> => {
    const { data } = await api.get("/orders/bulk-template", { responseType: "blob" });
    downloadBlob(data, "b2c-bulk-upload-template.csv");
  },

  updateOrder: async (id: string, data: Record<string, unknown>): Promise<Order> => {
    const { data: result } = await api.patch(`/orders/${id}`, data);
    return result.order as Order;
  },

  cancelOrder: async (id: string, reason?: string): Promise<CancellationResponse> => {
    const { data } = await api.post(`/orders/${id}/cancel`, { reason });
    return data as CancellationResponse;
  },

  cancelOrdersBulk: async (orderIds: string[], reason?: string): Promise<BulkCancellationResponse> => {
    const { data } = await api.post("/orders/cancel/bulk", { orderIds, reason }, { timeout: BULK_ORDER_TIMEOUT_MS });
    return data as BulkCancellationResponse;
  },

  deleteCancelledOrdersBulk: async (orderIds: string[]): Promise<{ success: boolean; deletedCount: number; message: string }> => {
    const { data } = await api.delete("/orders/bulk-cancelled", { data: { orderIds } });
    return data;
  },

  getTracking: async (id: string): Promise<TrackingEvent[]> => {
    const { data } = await api.get(`/orders/${id}/tracking`);
    return data as TrackingEvent[];
  },

  // ── NDR ──

  listNdr: async (params?: Record<string, string | number | undefined>): Promise<{ orders: (Order & { ndrAttemptCount?: number; ndrPending: boolean; ndrLastUpdate?: string; ndrNotes?: { text: string; createdAt: string }[] })[]; total: number; counts: Record<string, number>; couriers: string[] }> => {
    const { data } = await api.get("/orders/ndr/list", { params });
    return data;
  },

  takeNdrAction: async (id: string, payload: { action: "reattempt" | "rto" | "reschedule"; remarks?: string; rescheduledDate?: string; updatedAddress?: string; updatedPhone?: string }): Promise<void> => {
    await api.post(`/orders/${id}/ndr-action`, payload);
  },
  addNdrNote: async (id: string, note: string) => { await api.post(`/orders/${id}/ndr-note`, { note }); },
  confirmNdrDelivery: async (id: string) => { await api.post(`/orders/${id}/ndr-confirm-delivery`); },

  // ── RTO ──

  listRto: async (params?: { page?: number; limit?: number; search?: string; rtoPhase?: string; sortField?: string; sortOrder?: string }): Promise<{ orders: Order[]; total: number }> => {
    const { data } = await api.get("/orders/rto/list", { params });
    return data;
  },
};
