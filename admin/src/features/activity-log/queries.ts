import { useQuery, keepPreviousData } from "@tanstack/react-query";
import { activityLogApi } from "./api";
import type { AuditLogFilters, ListAuditLogsResponse } from "./types";

export const ACTIVITY_LOG_KEY = ["activity-log"] as const;

export function useActivityLog(filters?: AuditLogFilters) {
  return useQuery<ListAuditLogsResponse>({
    queryKey: [...ACTIVITY_LOG_KEY, filters],
    queryFn: () => activityLogApi.list(filters),
    placeholderData: keepPreviousData,
  });
}
