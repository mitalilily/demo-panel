import { api } from "@/lib/api";
import type {
  ListReferralsResponse,
  ReferralDetail,
  UpdateReferralStatusPayload,
  ReferralSettings,
} from "./types";

export const referralsApi = {
  list: async (params?: {
    search?: string;
    status?: string;
    isActive?: string;
    page?: number;
    limit?: number;
    sortField?: string;
    sortOrder?: string;
  }): Promise<ListReferralsResponse> => {
    const { data } = await api.get("/referrals", { params });
    return data as ListReferralsResponse;
  },

  getById: async (id: string): Promise<{ referral: ReferralDetail }> => {
    const { data } = await api.get(`/referrals/${id}`);
    return data as { referral: ReferralDetail };
  },

  updateStatus: async (
    id: string,
    payload: UpdateReferralStatusPayload,
  ): Promise<{ message: string; referral: ReferralDetail }> => {
    const { data } = await api.patch(`/referrals/${id}/status`, payload);
    return data as { message: string; referral: ReferralDetail };
  },

  toggleActive: async (id: string): Promise<{ message: string; isActive: boolean }> => {
    const { data } = await api.patch(`/referrals/${id}/toggle-active`);
    return data as { message: string; isActive: boolean };
  },

  delete: async (id: string): Promise<{ success: boolean; message: string }> => {
    const { data } = await api.delete(`/referrals/${id}`);
    return data as { success: boolean; message: string };
  },

  fetchDocumentBlob: async (id: string, docKey: string): Promise<string> => {
    const response = await api.get(`/referrals/${id}/document/${docKey}`, {
      responseType: "blob",
    });
    return URL.createObjectURL(response.data as Blob);
  },

  getSettings: async (): Promise<{ settings: ReferralSettings }> => {
    const { data } = await api.get("/referrals/settings");
    return data as { settings: ReferralSettings };
  },

  updateSettings: async (settings: Partial<ReferralSettings>): Promise<{ settings: ReferralSettings }> => {
    const { data } = await api.put("/referrals/settings", settings);
    return data as { settings: ReferralSettings };
  },
};
