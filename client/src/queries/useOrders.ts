import { useMutation, useQuery, useQueryClient, keepPreviousData } from "@tanstack/react-query";
import { ordersApi, type CreateOrderPayload, type TrackingEvent, type OrderListParams, type BulkCreateResponse } from "@/lib/ordersApi";
import { toast } from "sonner";

export const ORDERS_QUERY_KEY = ["orders"] as const;

export function useCreateOrder() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: CreateOrderPayload) => ordersApi.create(payload),
    onSuccess: (order) => {
      queryClient.invalidateQueries({ queryKey: ORDERS_QUERY_KEY });
      toast.success("Order created successfully", {
        description: `AWB: ${order.awb} — ${order.serviceProvider}`,
      });
    },
    onError: (error: Error) => {
      toast.error("Failed to create order", {
        description: error.message,
      });
    },
  });
}

export function useOrders(params?: OrderListParams) {
  return useQuery({
    queryKey: [...ORDERS_QUERY_KEY, "list", params],
    queryFn: () => ordersApi.getAll(params),
    placeholderData: keepPreviousData,
  });
}

export function useOrder(id: string) {
  return useQuery({
    queryKey: [...ORDERS_QUERY_KEY, id],
    queryFn: () => ordersApi.getById(id),
    enabled: !!id,
  });
}

export function useBulkCreateOrders() {
  const queryClient = useQueryClient();
  return useMutation<BulkCreateResponse, Error, CreateOrderPayload[]>({
    mutationFn: (orders) => ordersApi.bulkCreate(orders),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ORDERS_QUERY_KEY });
      if (result.failedCount === 0) {
        toast.success(`${result.successCount} order${result.successCount !== 1 ? "s" : ""} created`);
      } else {
        toast.warning(`${result.successCount} succeeded, ${result.failedCount} failed`, {
          description: "Check the results below for per-row errors.",
        });
      }
    },
    onError: (error) => {
      toast.error("Bulk upload failed", { description: error.message });
    },
  });
}

export function useBulkManifest() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (orderIds: string[]) => ordersApi.bulkManifest(orderIds),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ORDERS_QUERY_KEY });
      toast.success(`${result.ordersProcessed} order(s) manifested`, {
        description: result.errors.length > 0 ? `${result.errors.length} failed` : "All processed successfully",
      });
    },
    onError: (error: Error) => {
      toast.error("Bulk manifest failed", { description: error.message });
    },
  });
}

export function useBulkLabels() {
  return useMutation({
    mutationFn: (orderIds: string[]) => ordersApi.downloadBulkLabels(orderIds),
    onSuccess: (_result, orderIds) => {
      toast.success(`${orderIds.length} label${orderIds.length !== 1 ? "s" : ""} downloaded`);
    },
    onError: (error: Error) => {
      toast.error("Bulk label download failed", { description: error.message });
    },
  });
}

export function useRebookPendingOrder() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: Parameters<typeof ordersApi.rebookPending>[1] }) =>
      ordersApi.rebookPending(id, payload),
    onSuccess: (order) => {
      queryClient.invalidateQueries({ queryKey: ORDERS_QUERY_KEY });
      toast.success("Pending order booked", { description: `AWB: ${order.awb}` });
    },
    onError: (error: Error) => {
      toast.error("Courier assignment failed", { description: error.message });
    },
  });
}

export function useBulkRebookPendingOrders() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (assignments: Parameters<typeof ordersApi.bulkRebookPending>[0]) =>
      ordersApi.bulkRebookPending(assignments),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ORDERS_QUERY_KEY });
      if (result.successCount > 0) {
        toast.success(`${result.successCount} of ${result.total} orders booked successfully`);
      }
      if (result.failedCount > 0) {
        toast.error(`${result.failedCount} orders failed to book`);
      }
    },
    onError: (error: Error) => {
      toast.error("Bulk courier assignment failed", { description: error.message });
    },
  });
}

export function useManifestOrders() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (orderIds: string[]) => ordersApi.manifestOrders(orderIds),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ORDERS_QUERY_KEY });
      toast.success(`${result.ordersProcessed} order(s) manifested`, {
        description: result.errors.length > 0
          ? `${result.errors.length} failed`
          : "All orders processed successfully",
      });
    },
    onError: (error: Error) => {
      toast.error("Manifest failed", { description: error.message });
    },
  });
}

export function useUpdateOrder() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: Record<string, unknown> }) =>
      ordersApi.updateOrder(id, data),
    onSuccess: (order) => {
      queryClient.invalidateQueries({ queryKey: ORDERS_QUERY_KEY });
      toast.success("Order updated successfully", { description: `Order ${order.orderId} updated` });
    },
    onError: (error: Error) => {
      toast.error("Failed to update order", { description: error.message });
    },
  });
}

export function useCancelOrder() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, reason }: { id: string; reason?: string }) => ordersApi.cancelOrder(id, reason),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ORDERS_QUERY_KEY });
      if (result.outcome === "queued") {
        toast.info("Cancellation queued", { description: result.message });
      } else {
        toast.success("Order cancelled");
      }
    },
    onError: (error: Error) => {
      toast.error("Cancel failed", { description: error.message });
    },
  });
}

export function useBulkCancelOrders() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ orderIds, reason }: { orderIds: string[]; reason?: string }) =>
      ordersApi.cancelOrdersBulk(orderIds, reason),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ORDERS_QUERY_KEY });
      const completed = result.cancelledCount + result.queuedCount;
      if (result.failedCount === 0) {
        toast.success(`${completed} cancellation request${completed !== 1 ? "s" : ""} accepted`, {
          description: result.queuedCount > 0
            ? `${result.queuedCount} queued by the courier for confirmation`
            : "All selected orders were cancelled",
        });
      } else {
        toast.warning(`${completed} accepted, ${result.failedCount} failed`, {
          description: "Failed orders remain selected so you can review or retry them.",
        });
      }
    },
    onError: (error: Error) => {
      toast.error("Bulk cancellation failed", { description: error.message });
    },
  });
}

export function useBulkDeleteCancelledOrders() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (orderIds: string[]) => ordersApi.deleteCancelledOrdersBulk(orderIds),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ORDERS_QUERY_KEY });
      toast.success(`Deleted ${result.deletedCount} cancelled order(s)`);
    },
    onError: (error: Error) => {
      toast.error("Failed to delete cancelled orders", { description: error.message });
    },
  });
}

export function useOrderTracking(id: string) {
  return useQuery<TrackingEvent[]>({
    queryKey: [...ORDERS_QUERY_KEY, "tracking", id],
    queryFn: () => ordersApi.getTracking(id),
    enabled: !!id,
  });
}

// ── NDR ──

export function useNdrOrders(params: Record<string, string | number | undefined> = {}) {
  return useQuery({
    queryKey: [...ORDERS_QUERY_KEY, "ndr", params],
    queryFn: () => ordersApi.listNdr(params),
    placeholderData: keepPreviousData,
  });
}

export function useNdrAction() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...payload }: { id: string; action: "reattempt" | "rto" | "reschedule"; remarks?: string }) =>
      ordersApi.takeNdrAction(id, payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ORDERS_QUERY_KEY });
      toast.success("NDR action submitted");
    },
    onError: (error: Error) => {
      toast.error("NDR action failed", { description: error.message });
    },
  });
}

// ── RTO ──

export function useRtoOrders(params: { page?: number; limit?: number; search?: string; rtoPhase?: string; sortField?: string; sortOrder?: string } = {}) {
  return useQuery({
    queryKey: [...ORDERS_QUERY_KEY, "rto", params],
    queryFn: () => ordersApi.listRto(params),
    placeholderData: keepPreviousData,
  });
}
