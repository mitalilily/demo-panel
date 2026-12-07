import { api } from "@/lib/api";
import type { SaveSettingsPayload, PerformanceResponse } from "./types";

export const whatsappApi = {
  getSettings: () =>
    api.get<{ settings: import("./types").WhatsappSettings | null }>("/whatsapp/settings").then((r) => r.data),

  saveSettings: (payload: SaveSettingsPayload) =>
    api.put<{ settings: import("./types").WhatsappSettings }>("/whatsapp/settings", payload).then((r) => r.data),

  getPerformance: (params?: { page?: number; dateFrom?: string; dateTo?: string; orderId?: string }) =>
    api.get<PerformanceResponse>("/whatsapp/performance", { params }).then((r) => r.data),
};
