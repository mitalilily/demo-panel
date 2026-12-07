import { api } from "@/lib/api";
import type { CourierPrioritySettings, CourierPriorityUpdatePayload } from "./types";

export const courierPriorityApi = {
  get: async (): Promise<CourierPrioritySettings> => {
    const { data } = await api.get("/courier-priority");
    return data as CourierPrioritySettings;
  },

  update: async (payload: CourierPriorityUpdatePayload): Promise<CourierPrioritySettings> => {
    const { data } = await api.put("/courier-priority", payload);
    return data as CourierPrioritySettings;
  },
};
