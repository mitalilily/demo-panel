import { api } from "@/lib/api";
import { downloadBlob } from "@/lib/utils";
import type {
  CreateWeightDiscrepancyPayload,
  ImportWeightDiscrepanciesResponse,
  WeightDiscrepancyItem,
  WeightDiscrepancyListParams,
  WeightDiscrepancyListResponse,
  WeightDiscrepancyStats,
  WeightDiscrepancyStatus,
} from "./types";

export const weightReconciliationApi = {
  list: async (params?: WeightDiscrepancyListParams): Promise<WeightDiscrepancyListResponse> => {
    const { data } = await api.get("/weight-discrepancies", { params });
    return data as WeightDiscrepancyListResponse;
  },

  getStats: async (): Promise<WeightDiscrepancyStats> => {
    const { data } = await api.get("/weight-discrepancies/stats");
    return data as WeightDiscrepancyStats;
  },

  create: async (
    payload: CreateWeightDiscrepancyPayload,
  ): Promise<{ message: string; discrepancy: WeightDiscrepancyItem }> => {
    const { data } = await api.post("/weight-discrepancies", payload);
    return data as { message: string; discrepancy: WeightDiscrepancyItem };
  },

  updateStatus: async (
    id: string,
    payload: { status: Extract<WeightDiscrepancyStatus, "accepted" | "resolved" | "rejected">; adminNotes?: string },
  ): Promise<{ message: string; discrepancy: WeightDiscrepancyItem }> => {
    const { data } = await api.patch(`/weight-discrepancies/${id}/status`, payload);
    return data as { message: string; discrepancy: WeightDiscrepancyItem };
  },

  export: async (params?: WeightDiscrepancyListParams): Promise<void> => {
    const { data } = await api.get("/weight-discrepancies/export", { params, responseType: "blob" });
    downloadBlob(data as Blob, "weight-discrepancies.csv");
  },

  downloadImportTemplate: async (): Promise<void> => {
    const { data } = await api.get("/weight-discrepancies/import-template", { responseType: "blob" });
    downloadBlob(data as Blob, "weight-discrepancy-import-template.csv");
  },

  importCsv: async (file: File): Promise<ImportWeightDiscrepanciesResponse> => {
    const formData = new FormData();
    formData.append("file", file);
    const { data } = await api.post("/weight-discrepancies/import", formData, {
      headers: { "Content-Type": "multipart/form-data" },
    });
    return data as ImportWeightDiscrepanciesResponse;
  },
};
