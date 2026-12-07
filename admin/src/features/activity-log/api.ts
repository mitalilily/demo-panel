import { api } from "@/lib/api";
import type { AuditLogFilters, ListAuditLogsResponse } from "./types";

export const activityLogApi = {
  list: async (params?: AuditLogFilters): Promise<ListAuditLogsResponse> => {
    const { data } = await api.get("/audit-logs", { params });
    return data as ListAuditLogsResponse;
  },
};
