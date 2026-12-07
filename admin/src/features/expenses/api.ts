import { api } from "@/lib/api";
import { downloadBlob } from "@/lib/utils";
import type {
  CategoryPayload,
  ExceptionType,
  ExceptionsResponse,
  ExpenseAuditResponse,
  ExpenseReport,
  GstBillFlag,
  GstBillsResponse,
  GstSummary,
  ReportGroup,
  ReportScope,
  CostCenter,
  CostCenterPayload,
  DuplicateMatch,
  Expense,
  ExpenseCategory,
  ExpenseFilters,
  ExpenseOverview,
  ExpensePayload,
  ListExpensesResponse,
  PaymentPayload,
  WorkflowAction,
} from "./types";

/** Expenses are sent as multipart so the bill and documents can go with the fields. */
function toFormData({ file, removeAttachment, documents, removeDocumentIds, payments, ...fields }: ExpensePayload) {
  const fd = new FormData();
  for (const [key, value] of Object.entries(fields)) {
    if (value !== undefined && value !== null) fd.append(key, String(value));
  }
  fd.append("payments", JSON.stringify(payments));
  if (file) fd.append("attachment", file);
  else if (removeAttachment) fd.append("removeAttachment", "true");
  for (const doc of documents ?? []) fd.append("documents", doc);
  if (removeDocumentIds?.length) fd.append("removeDocumentIds", JSON.stringify(removeDocumentIds));
  return fd;
}

const MULTIPART = { headers: { "Content-Type": undefined } };

export const expensesApi = {
  // ── Categories ──

  listCategories: async () => {
    const { data } = await api.get<{ categories: ExpenseCategory[] }>("/expenses/categories");
    return data;
  },

  createCategory: async (payload: CategoryPayload) => {
    const { data } = await api.post<{ message: string; category: ExpenseCategory }>("/expenses/categories", payload);
    return data;
  },

  updateCategory: async (id: string, payload: CategoryPayload) => {
    const { data } = await api.put<{ message: string; category: ExpenseCategory }>(
      `/expenses/categories/${id}`,
      payload,
    );
    return data;
  },

  deleteCategory: async (id: string) => {
    await api.delete(`/expenses/categories/${id}`);
  },

  // ── Cost centers ──

  listCostCenters: async () => {
    const { data } = await api.get<{ costCenters: CostCenter[] }>("/expenses/cost-centers");
    return data;
  },

  createCostCenter: async (payload: CostCenterPayload) => {
    const { data } = await api.post<{ message: string; costCenter: CostCenter }>("/expenses/cost-centers", payload);
    return data;
  },

  updateCostCenter: async (id: string, payload: CostCenterPayload) => {
    const { data } = await api.put<{ message: string; costCenter: CostCenter }>(
      `/expenses/cost-centers/${id}`,
      payload,
    );
    return data;
  },

  deleteCostCenter: async (id: string) => {
    await api.delete(`/expenses/cost-centers/${id}`);
  },

  // ── Overview & checks ──

  overview: async (params: { dateFrom?: string; dateTo?: string }) => {
    const { data } = await api.get<ExpenseOverview>("/expenses/overview", { params });
    return data;
  },

  checkDuplicate: async (params: {
    vendorGstin?: string;
    invoiceNumber?: string;
    vendor?: string;
    totalAmount?: number;
    date?: string;
    excludeId?: string;
  }) => {
    const { data } = await api.get<{ duplicates: DuplicateMatch[] }>("/expenses/check-duplicate", { params });
    return data;
  },

  // ── Expenses ──

  list: async (params: ExpenseFilters) => {
    const { data } = await api.get<ListExpensesResponse>("/expenses", { params });
    return data;
  },

  get: async (id: string) => {
    const { data } = await api.get<{ expense: Expense }>(`/expenses/${id}`);
    return data;
  },

  create: async (payload: ExpensePayload) => {
    const { data } = await api.post<{ message: string; expense: Expense }>("/expenses", toFormData(payload), MULTIPART);
    return data;
  },

  update: async (id: string, payload: ExpensePayload) => {
    const { data } = await api.put<{ message: string; expense: Expense }>(
      `/expenses/${id}`,
      toFormData(payload),
      MULTIPART,
    );
    return data;
  },

  delete: async (id: string) => {
    await api.delete(`/expenses/${id}`);
  },

  attachmentPath: (id: string) => `/expenses/${id}/attachment`,

  documentPath: (id: string, documentId: string) => `/expenses/${id}/documents/${documentId}`,

  workflow: async (id: string, action: WorkflowAction, comment?: string) => {
    const { data } = await api.post<{ message: string; expense: Expense }>(`/expenses/${id}/workflow`, {
      action,
      comment,
    });
    return data;
  },

  // ── Payments ──

  addPayment: async (id: string, payload: PaymentPayload) => {
    const { data } = await api.post<{ message: string; expense: Expense }>(`/expenses/${id}/payments`, payload);
    return data;
  },

  removePayment: async (id: string, paymentId: string) => {
    const { data } = await api.delete<{ message: string; expense: Expense }>(`/expenses/${id}/payments/${paymentId}`);
    return data;
  },

  reconcilePayment: async (id: string, paymentId: string, reconciled: boolean) => {
    const { data } = await api.patch<{ message: string; expense: Expense }>(`/expenses/${id}/payments/${paymentId}`, {
      reconciled,
    });
    return data;
  },

  // ── GST & Bills ──

  gstSummary: async (params: { from?: string; to?: string }) => {
    const { data } = await api.get<GstSummary>("/expenses/gst-summary", { params });
    return data;
  },

  gstBills: async (params: { from?: string; to?: string; flag?: GstBillFlag; page?: number; limit?: number }) => {
    const { data } = await api.get<GstBillsResponse>("/expenses/gst-bills", { params });
    return data;
  },

  setItcVerified: async (id: string, verified: boolean) => {
    const { data } = await api.patch<{ message: string; expense: Expense }>(`/expenses/${id}/itc-verify`, { verified });
    return data;
  },

  // ── Reports ──

  report: async (params: { groupBy: ReportGroup; from?: string; to?: string; scope?: ReportScope }) => {
    const { data } = await api.get<ExpenseReport>("/expenses/reports", { params });
    return data;
  },

  exportReport: async (params: { groupBy: ReportGroup; from?: string; to?: string; scope?: ReportScope }) => {
    const { data } = await api.get("/expenses/reports/export", { params, responseType: "blob" });
    downloadBlob(data as Blob, `expense-report-${params.groupBy}-${params.from}-to-${params.to}.csv`);
  },

  exportRegister: async (params: { from?: string; to?: string; scope?: ReportScope }) => {
    const { data } = await api.get("/expenses/reports/export-register", { params, responseType: "blob" });
    downloadBlob(data as Blob, `expense-register-${params.from}-to-${params.to}.csv`);
  },

  // ── Exceptions & audit ──

  exceptions: async (params: { type?: ExceptionType; page?: number; limit?: number }) => {
    const { data } = await api.get<ExceptionsResponse>("/expenses/exceptions", { params });
    return data;
  },

  audit: async (params: { page?: number; limit?: number; action?: string; search?: string; dateFrom?: string; dateTo?: string }) => {
    const { data } = await api.get<ExpenseAuditResponse>("/expenses/audit", { params });
    return data;
  },

  history: async (id: string) => {
    const { data } = await api.get<{ logs: ExpenseAuditResponse["logs"] }>(`/expenses/${id}/history`);
    return data;
  },
};
