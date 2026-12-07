import { useEffect } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { connectSocket } from "@/lib/socket";
import { dashboardApi } from "./api";
import type { DashboardFilters } from "./types";

export const DASHBOARD_KEY = ["admin-dashboard"] as const;

/**
 * Refetches the dashboard the moment a real order status changes, using the
 * same live "order:status_changed" push already used elsewhere in the admin
 * panel (see AdminHeader) — so counts/trends move as it actually happens,
 * not only on the next 5-minute poll. The poll stays as a fallback for when
 * the socket is briefly disconnected.
 */
function useLiveDashboardRefresh() {
  const qc = useQueryClient();
  useEffect(() => {
    let socket;
    try {
      socket = connectSocket();
    } catch {
      return;
    }
    const onOrderStatusChanged = () => {
      qc.invalidateQueries({ queryKey: DASHBOARD_KEY });
    };
    socket.on("order:status_changed", onOrderStatusChanged);
    socket.on("support:new_ticket", onOrderStatusChanged);
    socket.on("support:ticket_updated", onOrderStatusChanged);
    return () => {
      socket?.off("order:status_changed", onOrderStatusChanged);
      socket?.off("support:new_ticket", onOrderStatusChanged);
      socket?.off("support:ticket_updated", onOrderStatusChanged);
    };
  }, [qc]);
}

export function useAdminDashboard(filters?: DashboardFilters, enabled = true) {
  useLiveDashboardRefresh();
  return useQuery({
    queryKey: [...DASHBOARD_KEY, filters],
    queryFn: () => dashboardApi.get(filters),
    // Keeps the filters' courier options populated while a new filter combination loads
    placeholderData: keepPreviousData,
    staleTime: 60_000,
    // Fallback only — the socket listener above is what actually keeps this live.
    refetchInterval: 5 * 60_000,
    enabled,
  });
}
