import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { courierPriorityApi } from "./api";
import type { CourierPriorityUpdatePayload } from "./types";

export const COURIER_PRIORITY_QUERY_KEY = ["courier-priority"] as const;

export function useCourierPriority() {
  return useQuery({
    queryKey: COURIER_PRIORITY_QUERY_KEY,
    queryFn: courierPriorityApi.get,
    staleTime: 0,
  });
}

export function useUpdateCourierPriority() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: CourierPriorityUpdatePayload) => courierPriorityApi.update(payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: COURIER_PRIORITY_QUERY_KEY });
      // The rate card is cached — refetch so switched-off couriers drop out of it right away
      queryClient.invalidateQueries({ queryKey: ["rate-card"] });
    },
  });
}
