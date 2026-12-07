import { api } from "@/lib/api";
import { downloadBlob } from "@/lib/utils";
import type {
  CourierNote,
  CourierNoteFilters,
  CourierNotePayload,
  CourierBillRow,
  CourierPurchaseFilters,
  CourierTaxProfile,
  DateRange,
  GstSummary,
  Overview,
  Pagination,
  PurchaseSummary,
  SalesFilters,
  SalesResponse,
  VendorBillRow,
  VendorPurchaseFilters,
} from "./types";

const exportName = (base: string, r: DateRange) =>
  r.dateFrom || r.dateTo ? `${base}-${r.dateFrom ?? "start"}-to-${r.dateTo ?? "today"}.xlsx` : `${base}-all-time.xlsx`;

async function download(path: string, params: object, filename: string) {
  const { data } = await api.get(path, { params, responseType: "blob" });
  downloadBlob(data as Blob, filename);
}

export const salesPurchaseApi = {
  overview: async (params: DateRange) => {
    const { data } = await api.get<Overview>("/sales-purchases/overview", { params });
    return data;
  },

  sales: async (params: SalesFilters) => {
    const { data } = await api.get<SalesResponse>("/sales-purchases/sales", { params });
    return data;
  },

  courierPurchases: async (params: CourierPurchaseFilters) => {
    const { data } = await api.get<{ bills: CourierBillRow[]; summary: PurchaseSummary; pagination: Pagination }>(
      "/sales-purchases/purchases/couriers",
      { params },
    );
    return data;
  },

  vendorPurchases: async (params: VendorPurchaseFilters) => {
    const { data } = await api.get<{ bills: VendorBillRow[]; summary: PurchaseSummary; pagination: Pagination }>(
      "/sales-purchases/purchases/vendors",
      { params },
    );
    return data;
  },

  gstSummary: async (params: DateRange) => {
    const { data } = await api.get<GstSummary>("/sales-purchases/gst-summary", { params });
    return data;
  },

  exportSales: (params: SalesFilters) => download("/sales-purchases/sales/export", params, exportName("sales-register", params)),
  exportPurchases: (params: DateRange) => download("/sales-purchases/purchases/export", params, exportName("purchase-register", params)),
  exportGstSummary: (params: DateRange) => download("/sales-purchases/gst-summary/export", params, exportName("gst-summary", params)),

  // ── Courier credit / debit notes ──

  notes: async (params: CourierNoteFilters) => {
    const { data } = await api.get<{ notes: CourierNote[]; summary: { count: number; amount: number }; pagination: Pagination }>(
      "/sales-purchases/notes",
      { params },
    );
    return data;
  },

  createNote: async ({ file, ...fields }: CourierNotePayload) => {
    const fd = new FormData();
    for (const [key, value] of Object.entries(fields)) {
      if (value !== undefined && value !== null) fd.append(key, String(value));
    }
    fd.append("file", file);
    const { data } = await api.post<{ message: string; note: CourierNote }>("/sales-purchases/notes", fd, {
      headers: { "Content-Type": undefined },
    });
    return data;
  },

  deleteNote: async (id: string) => {
    await api.delete(`/sales-purchases/notes/${id}`);
  },

  noteFilePath: (id: string) => `/sales-purchases/notes/${id}/file`,

  courierTaxProfiles: async () => {
    const { data } = await api.get<{ profiles: CourierTaxProfile[] }>("/sales-purchases/courier-tax-profiles");
    return data;
  },

  saveCourierTaxProfile: async (slug: string, payload: { legalName: string; gstin: string; state: string }) => {
    const { data } = await api.put<{ message: string }>(`/sales-purchases/courier-tax-profiles/${slug}`, payload);
    return data;
  },
};
