import { api } from "@/lib/api";
import { downloadBlob } from "@/lib/utils";
import type {
  AddCreditNotePayload,
  AddPaymentPayload,
  CourierBillingStats,
  CourierInvoiceDetail,
  CourierInvoiceLine,
  CourierInvoiceListItem,
  CourierPnlReport,
  CreateInvoicePayload,
  CreditNoteRow,
  ExpectedCost,
  InvoiceAttachment,
  InvoiceFilters,
  PaymentRow,
  UpdateInvoicePayload,
} from "./types";

export const courierBillingApi = {
  getStats: async (params?: { from?: string; to?: string }): Promise<{ stats: CourierBillingStats }> => {
    const { data } = await api.get("/courier-billing/stats", { params });
    return data;
  },

  getExpectedCost: async (params: { courierSlug: string; from: string; to: string }): Promise<{ expected: ExpectedCost }> => {
    const { data } = await api.get("/courier-billing/expected-cost", { params });
    return data;
  },

  listInvoices: async (params: InvoiceFilters): Promise<{ invoices: CourierInvoiceListItem[]; total: number; page: number; limit: number }> => {
    const { data } = await api.get("/courier-billing/invoices", { params });
    return data;
  },

  exportInvoices: async (params: Omit<InvoiceFilters, "page" | "limit">): Promise<void> => {
    const { data } = await api.get("/courier-billing/invoices/export", { params, responseType: "blob" });
    downloadBlob(data as Blob, "courier-invoices.csv");
  },

  getInvoice: async (id: string): Promise<{ invoice: CourierInvoiceDetail }> => {
    const { data } = await api.get(`/courier-billing/invoices/${id}`);
    return data;
  },

  createInvoice: async (payload: CreateInvoicePayload): Promise<{ invoice: CourierInvoiceDetail }> => {
    const { data } = await api.post("/courier-billing/invoices", payload);
    return data;
  },

  updateInvoice: async (id: string, payload: UpdateInvoicePayload): Promise<{ invoice: CourierInvoiceDetail }> => {
    const { data } = await api.patch(`/courier-billing/invoices/${id}`, payload);
    return data;
  },

  recomputeExpected: async (id: string): Promise<{ invoice: CourierInvoiceDetail }> => {
    const { data } = await api.post(`/courier-billing/invoices/${id}/recompute-expected`);
    return data;
  },

  setStatus: async (id: string, payload: { status: string; disputeReason?: string; notes?: string }): Promise<{ invoice: CourierInvoiceDetail }> => {
    const { data } = await api.patch(`/courier-billing/invoices/${id}/status`, payload);
    return data;
  },

  addPayment: async (id: string, payload: AddPaymentPayload): Promise<{ invoice: CourierInvoiceDetail }> => {
    const { data } = await api.post(`/courier-billing/invoices/${id}/payments`, payload);
    return data;
  },

  updatePayment: async (id: string, index: number, payload: AddPaymentPayload): Promise<{ invoice: CourierInvoiceDetail }> => {
    const { data } = await api.patch(`/courier-billing/invoices/${id}/payments/${index}`, payload);
    return data;
  },

  deletePayment: async (id: string, index: number): Promise<{ invoice: CourierInvoiceDetail }> => {
    const { data } = await api.delete(`/courier-billing/invoices/${id}/payments/${index}`);
    return data;
  },

  uploadDocuments: async (id: string, files: File[]): Promise<{ attachments: InvoiceAttachment[] }> => {
    const form = new FormData();
    for (const f of files) form.append("attachments", f);
    const { data } = await api.post(`/courier-billing/invoices/${id}/attachments`, form, {
      headers: { "Content-Type": "multipart/form-data" },
    });
    return data;
  },

  documentPath: (id: string, index: number) => `/api/admin/courier-billing/invoices/${id}/attachments/${index}`,

  deleteDocument: async (id: string, index: number): Promise<void> => {
    await api.delete(`/courier-billing/invoices/${id}/attachments/${index}`);
  },

  addCreditNote: async (id: string, payload: AddCreditNotePayload): Promise<{ invoice: CourierInvoiceDetail }> => {
    const { data } = await api.post(`/courier-billing/invoices/${id}/credit-notes`, payload);
    return data;
  },

  deleteInvoice: async (id: string): Promise<void> => {
    await api.delete(`/courier-billing/invoices/${id}`);
  },

  uploadBill: async (id: string, file: File): Promise<{ attachment: InvoiceAttachment }> => {
    const fd = new FormData();
    fd.append("bill", file);
    const { data } = await api.post(`/courier-billing/invoices/${id}/bill`, fd, {
      headers: { "Content-Type": undefined },
    });
    return data;
  },

  billPath: (id: string) => `/courier-billing/invoices/${id}/bill`,

  deleteBill: async (id: string): Promise<void> => {
    await api.delete(`/courier-billing/invoices/${id}/bill`);
  },

  uploadLines: async (id: string, file: File): Promise<{ summary: { total: number; matched: number; rateMismatch: number; weightMismatch: number; unmatched: number; duplicate: number } }> => {
    const fd = new FormData();
    fd.append("file", file);
    const { data } = await api.post(`/courier-billing/invoices/${id}/lines/upload`, fd, {
      headers: { "Content-Type": undefined },
    });
    return data;
  },

  listLines: async (id: string, params: { matchStatus?: string; page?: number; limit?: number }): Promise<{ lines: CourierInvoiceLine[]; total: number; page: number; limit: number }> => {
    const { data } = await api.get(`/courier-billing/invoices/${id}/lines`, { params });
    return data;
  },

  resolveLine: async (id: string, lineId: string, notes: string): Promise<{ line: CourierInvoiceLine }> => {
    const { data } = await api.patch(`/courier-billing/invoices/${id}/lines/${lineId}/resolve`, { notes });
    return data;
  },

  // ── Cross-invoice dashboards (the single page's other tabs) ──

  listAllLines: async (params: { matchStatus?: string; courierSlug?: string; page?: number; limit?: number }): Promise<{ lines: CourierInvoiceLine[]; total: number; page: number; limit: number }> => {
    const { data } = await api.get("/courier-billing/lines", { params });
    return data;
  },

  listAllPayments: async (params: { courierSlug?: string; from?: string; to?: string; page?: number; limit?: number }): Promise<{ payments: PaymentRow[]; total: number; page: number; limit: number }> => {
    const { data } = await api.get("/courier-billing/payments", { params });
    return data;
  },

  listAllCreditNotes: async (params: { courierSlug?: string; page?: number; limit?: number }): Promise<{ creditNotes: CreditNoteRow[]; total: number; page: number; limit: number }> => {
    const { data } = await api.get("/courier-billing/credit-notes", { params });
    return data;
  },

  getCourierPnl: async (params?: { month?: string; from?: string; to?: string }): Promise<CourierPnlReport> => {
    const { data } = await api.get("/courier-billing/courier-pnl", { params });
    return data;
  },
};
