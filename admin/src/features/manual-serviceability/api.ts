import { api } from "@/lib/api";
import type {
  ListManualPincodesResponse,
  BulkImportResult,
  ManualOrderPayload,
} from "./types";

const BASE = "/manual-serviceability";

// ── Pincodes ──

export const manualPincodesApi = {
  list: async (
    courierId: string,
    params?: { search?: string; state?: string; isActive?: string; page?: number; limit?: number },
  ): Promise<ListManualPincodesResponse> => {
    const { data } = await api.get(`${BASE}/${courierId}/pincodes`, { params });
    return data as ListManualPincodesResponse;
  },

  addSingle: async (
    courierId: string,
    payload: { pincode: string },
  ): Promise<{ message: string }> => {
    const { data } = await api.post(`${BASE}/${courierId}/pincodes/single`, payload);
    return data as { message: string };
  },

  bulkImport: async (
    courierId: string,
    entries: { pincode: string }[],
  ): Promise<BulkImportResult> => {
    const { data } = await api.post(`${BASE}/${courierId}/pincodes/bulk`, { entries });
    return data as BulkImportResult;
  },

  delete: async (id: string): Promise<void> => {
    await api.delete(`${BASE}/pincodes/${id}`);
  },

  toggle: async (id: string): Promise<{ message: string }> => {
    const { data } = await api.patch(`${BASE}/pincodes/${id}/toggle`);
    return data as { message: string };
  },

  rollbackBatch: async (batchId: string): Promise<{ deleted: number }> => {
    const { data } = await api.delete(`${BASE}/pincodes/batch/${batchId}`);
    return data as { deleted: number };
  },

  getStates: async (courierId: string): Promise<{ states: string[] }> => {
    const { data } = await api.get(`${BASE}/${courierId}/pincodes/states`);
    return data as { states: string[] };
  },
};

// ── Orders ──

export const manualOrdersApi = {
  create: async (payload: ManualOrderPayload): Promise<{
    message: string;
    order: { id: string; orderId: string; awb: string; status: string; totalCharge: number };
  }> => {
    const { data } = await api.post(`${BASE}/orders`, payload);
    return data as {
      message: string;
      order: { id: string; orderId: string; awb: string; status: string; totalCharge: number };
    };
  },

  getUserPickupAddresses: async (
    userId: string,
  ): Promise<{
    addresses: {
      _id: string;
      nickname: string;
      contactName: string;
      phone: string;
      addressLine1: string;
      city: string;
      state: string;
      pincode: string;
      isPrimary: boolean;
    }[];
  }> => {
    const { data } = await api.get(`${BASE}/users/${userId}/pickup-addresses`);
    return data as {
      addresses: {
        _id: string;
        nickname: string;
        contactName: string;
        phone: string;
        addressLine1: string;
        city: string;
        state: string;
        pincode: string;
        isPrimary: boolean;
      }[];
    };
  },
};

// ── Regions ──

export const regionsApi = {
  getStates: async (): Promise<{ states: string[] }> => {
    const { data } = await api.get(`${BASE}/regions/states`);
    return data as { states: string[] };
  },

  getCities: async (state: string): Promise<{ cities: string[] }> => {
    const { data } = await api.get(`${BASE}/regions/cities`, { params: { state } });
    return data as { cities: string[] };
  },
};
