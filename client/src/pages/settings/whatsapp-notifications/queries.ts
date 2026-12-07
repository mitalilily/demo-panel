import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { whatsappApi } from "./api";
import type { SaveSettingsPayload } from "./types";

const WA_SETTINGS_KEY = ["whatsapp", "settings"] as const;
const WA_PERFORMANCE_KEY = (p: object) => ["whatsapp", "performance", p] as const;

export function useWaSettings() {
  return useQuery({
    queryKey: WA_SETTINGS_KEY,
    queryFn: whatsappApi.getSettings,
    staleTime: 1000 * 60 * 5,
  });
}

export function useSaveWaSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: SaveSettingsPayload) => whatsappApi.saveSettings(payload),
    onSuccess: () => qc.invalidateQueries({ queryKey: WA_SETTINGS_KEY }),
  });
}

export function useWaPerformance(params?: { page?: number; dateFrom?: string; dateTo?: string; orderId?: string }) {
  return useQuery({
    queryKey: WA_PERFORMANCE_KEY(params ?? {}),
    queryFn: () => whatsappApi.getPerformance(params),
    staleTime: 1000 * 60,
  });
}
