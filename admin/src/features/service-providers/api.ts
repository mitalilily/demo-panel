import { api } from "@/lib/api";
import type { ProviderCredentialsResponse, ListProvidersResponse, ProviderListItem } from "./types";

export const serviceProvidersApi = {
  list: async (params?: { page?: number; limit?: number; configured?: boolean }): Promise<ListProvidersResponse> => {
    const { data } = await api.get("/service-providers", { params });
    return data as ListProvidersResponse;
  },

  getById: async (id: string): Promise<ProviderListItem> => {
    const { data } = await api.get(`/service-providers/${id}`);
    return data.provider as ProviderListItem;
  },

  update: async (
    id: string,
    payload: {
      status?: "active" | "inactive";
      isEnabled?: boolean;
      b2bSameAsB2c?: boolean;
    },
  ): Promise<void> => {
    await api.put(`/service-providers/${id}`, payload);
  },

  updateCredentials: async (
    id: string,
    type: "b2c" | "b2b",
    credentials: Record<string, string>,
  ): Promise<void> => {
    await api.patch(`/service-providers/${id}/credentials`, { type, credentials });
  },

  getCredentials: async (id: string): Promise<ProviderCredentialsResponse> => {
    const { data } = await api.get(`/service-providers/${id}/credentials`);
    return data as ProviderCredentialsResponse;
  },

  listEkartWebhooks: async (id: string): Promise<{ webhooks: Array<{ url?: string; topics?: unknown[]; active?: boolean; id?: string }>; webhookUrl: string }> => {
    const { data } = await api.get(`/service-providers/${id}/ekart-webhook`);
    return data;
  },

  registerEkartWebhook: async (id: string): Promise<{ registered: boolean; alreadyExists?: boolean; webhook?: unknown }> => {
    const { data } = await api.post(`/service-providers/${id}/ekart-webhook`);
    return data;
  },

  uploadBrandLogo: async (brandSlug: string, file: File): Promise<{ logoUrl: string }> => {
    const formData = new FormData();
    formData.append("brandSlug", brandSlug);
    formData.append("logo", file);
    const { data } = await api.post("/service-providers/brand-logo", formData, {
      headers: { "Content-Type": "multipart/form-data" },
    });
    return data;
  },
};
