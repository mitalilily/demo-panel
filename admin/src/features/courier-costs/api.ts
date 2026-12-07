import { api } from "@/lib/api";
import type { CourierCostConfig, UpsertCourierCostPayload } from "./types";

export const courierCostApi = {
  list: async () => {
    const { data } = await api.get<{ success: boolean; data: CourierCostConfig[] }>("/courier-costs");
    return data.data;
  },

  get: async (serviceProvider: string) => {
    const { data } = await api.get<{ success: boolean; data: CourierCostConfig }>(`/courier-costs/${serviceProvider}`);
    return data.data;
  },

  upsert: async (serviceProvider: string, payload: UpsertCourierCostPayload) => {
    const { data } = await api.put<{ success: boolean; data: CourierCostConfig }>(
      `/courier-costs/${serviceProvider}`,
      payload,
    );
    return data.data;
  },

  delete: async (serviceProvider: string) => {
    const { data } = await api.delete<{ success: boolean; message: string }>(`/courier-costs/${serviceProvider}`);
    return data;
  },
};
