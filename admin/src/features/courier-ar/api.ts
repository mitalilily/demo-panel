import { api } from "@/lib/api";
import type {
  BatchFilters,
  CourierArStats,
  EntryFilters,
  GetBatchResponse,
  ListBatchesResponse,
  ListEntriesResponse,
} from "./types";

export const courierArApi = {
  getStats: async (params?: { dateFrom?: string; dateTo?: string }): Promise<{ stats: CourierArStats }> => {
    const { data } = await api.get<{ stats: CourierArStats }>("/courier-ar/stats", { params });
    return data;
  },

  listBatches: async (params: BatchFilters) => {
    const { data } = await api.get<ListBatchesResponse>("/courier-ar/batches", { params });
    return data;
  },

  getBatch: async (id: string) => {
    const { data } = await api.get<GetBatchResponse>(`/courier-ar/batches/${id}`);
    return data;
  },

  uploadCsv: async (payload: { courierSlug: string; batchLabel: string; file: File }) => {
    const fd = new FormData();
    fd.append("courierSlug", payload.courierSlug);
    fd.append("batchLabel", payload.batchLabel);
    fd.append("file", payload.file);
    const { data } = await api.post<{ message: string; batchId: string }>("/courier-ar/batches/upload", fd, {
      headers: { "Content-Type": undefined },
    });
    return data;
  },

  deleteBatch: async (id: string) => {
    await api.delete(`/courier-ar/batches/${id}`);
  },

  listEntries: async (batchId: string, params: EntryFilters) => {
    const { data } = await api.get<ListEntriesResponse>(`/courier-ar/batches/${batchId}/entries`, { params });
    return data;
  },

  resolveEntry: async (batchId: string, entryId: string, notes: string) => {
    const { data } = await api.patch<{ message: string }>(`/courier-ar/batches/${batchId}/entries/${entryId}/resolve`, { notes });
    return data;
  },
};
