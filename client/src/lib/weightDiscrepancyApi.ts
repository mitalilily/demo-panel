import { api } from "./api";
import { downloadBlob } from "./utils";

export type WeightDiscrepancyStatus = "pending" | "accepted" | "disputed" | "resolved" | "rejected";
export type WeightDiscrepancyPriority = "low" | "medium" | "high";

export interface WeightDiscrepancyItem {
  _id: string;
  userId: string;
  orderId: string;
  orderNumber: string;
  awbNumber: string;
  courierPartner: string;
  declaredWeightKg: number;
  chargedWeightKg: number;
  differenceKg: number;
  extraCharge: number;
  status: WeightDiscrepancyStatus;
  priority: WeightDiscrepancyPriority;
  hasDispute: boolean;
  disputeReason?: string;
  disputeComment?: string;
  adminNotes?: string;
  source: "manual" | "courier";
  createdAt: string;
  updatedAt: string;
}

export interface WeightDiscrepancyStats {
  total: number;
  pending: number;
  disputed: number;
  accepted: number;
  resolved: number;
  rejected: number;
  totalExtraCharge: number;
}

export interface WeightAuditSettings {
  _id: string;
  userId: string;
  autoAcceptEnabled: boolean;
  autoAcceptThresholdKg: number;
  notifyLargeDiscrepancies: boolean;
  largeDiscrepancyThresholdKg: number;
  dailySummary: boolean;
  weeklyReport: boolean;
}

export interface WeightDiscrepancyListParams {
  search?: string;
  status?: string;
  hasDispute?: boolean;
  dateFrom?: string;
  dateTo?: string;
  page?: number;
  limit?: number;
  sortField?: string;
  sortOrder?: string;
}

export interface WeightDiscrepancyListResponse {
  discrepancies: WeightDiscrepancyItem[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
  stats: WeightDiscrepancyStats;
}

export const weightDiscrepancyApi = {
  list: async (params?: WeightDiscrepancyListParams): Promise<WeightDiscrepancyListResponse> => {
    const { data } = await api.get<WeightDiscrepancyListResponse>("/weight-discrepancies", { params });
    return data;
  },

  getStats: async (): Promise<WeightDiscrepancyStats> => {
    const { data } = await api.get<WeightDiscrepancyStats>("/weight-discrepancies/stats");
    return data;
  },

  getSettings: async (): Promise<WeightAuditSettings> => {
    const { data } = await api.get<WeightAuditSettings>("/weight-discrepancies/settings");
    return data;
  },

  updateSettings: async (payload: Partial<WeightAuditSettings>): Promise<{ message: string; settings: WeightAuditSettings }> => {
    const { data } = await api.put("/weight-discrepancies/settings", payload);
    return data;
  },

  accept: async (id: string): Promise<{ message: string; discrepancy: WeightDiscrepancyItem }> => {
    const { data } = await api.post(`/weight-discrepancies/${id}/accept`);
    return data;
  },

  dispute: async (
    id: string,
    payload: { reason: string; comment?: string },
  ): Promise<{ message: string; discrepancy: WeightDiscrepancyItem }> => {
    const { data } = await api.post(`/weight-discrepancies/${id}/dispute`, payload);
    return data;
  },

  export: async (params?: WeightDiscrepancyListParams): Promise<void> => {
    const { data } = await api.get("/weight-discrepancies/export", { params, responseType: "blob" });
    downloadBlob(data as Blob, "weight-discrepancies.csv");
  },
};
