import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { expensesApi } from "./api";
import type {
  ExceptionType,
  GstBillFlag,
  ReportGroup,
  ReportScope,
  CategoryPayload,
  CostCenterPayload,
  ExpenseFilters,
  ExpensePayload,
  PaymentPayload,
  WorkflowAction,
} from "./types";

export const EXPENSES_KEY = ["expenses"];
export const EXPENSE_CATEGORIES_KEY = ["expenses", "categories"];
export const COST_CENTERS_KEY = ["expenses", "cost-centers"];
export const EXPENSE_OVERVIEW_KEY = ["expenses", "overview"];

// ── Categories ──

export function useExpenseCategories() {
  return useQuery({
    queryKey: EXPENSE_CATEGORIES_KEY,
    queryFn: expensesApi.listCategories,
  });
}

export function useSaveExpenseCategory() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...payload }: CategoryPayload & { id?: string }) =>
      id ? expensesApi.updateCategory(id, payload) : expensesApi.createCategory(payload),
    // Expense rows show the category name, so refresh them too
    onSuccess: () => qc.invalidateQueries({ queryKey: EXPENSES_KEY }),
  });
}

export function useDeleteExpenseCategory() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => expensesApi.deleteCategory(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: EXPENSE_CATEGORIES_KEY }),
  });
}

// ── Cost centers ──

export function useCostCenters() {
  return useQuery({
    queryKey: COST_CENTERS_KEY,
    queryFn: expensesApi.listCostCenters,
  });
}

export function useSaveCostCenter() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...payload }: CostCenterPayload & { id?: string }) =>
      id ? expensesApi.updateCostCenter(id, payload) : expensesApi.createCostCenter(payload),
    onSuccess: () => qc.invalidateQueries({ queryKey: EXPENSES_KEY }),
  });
}

export function useDeleteCostCenter() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => expensesApi.deleteCostCenter(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: COST_CENTERS_KEY }),
  });
}

// ── Overview ──

export function useExpenseOverview(params: { dateFrom?: string; dateTo?: string }) {
  return useQuery({
    queryKey: [...EXPENSE_OVERVIEW_KEY, params],
    queryFn: () => expensesApi.overview(params),
    placeholderData: keepPreviousData,
  });
}

// ── Expenses ──

export function useExpenses(filters: ExpenseFilters) {
  return useQuery({
    queryKey: [...EXPENSES_KEY, "list", filters],
    queryFn: () => expensesApi.list(filters),
    placeholderData: keepPreviousData,
  });
}

export function useExpense(id: string | undefined) {
  return useQuery({
    queryKey: [...EXPENSES_KEY, "detail", id],
    queryFn: () => expensesApi.get(id!),
    enabled: !!id,
  });
}

export function useSaveExpense() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...payload }: ExpensePayload & { id?: string }) =>
      id ? expensesApi.update(id, payload) : expensesApi.create(payload),
    // Category counts, overview totals and lists all change with every expense
    onSuccess: () => qc.invalidateQueries({ queryKey: EXPENSES_KEY }),
  });
}

export function useDeleteExpense() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => expensesApi.delete(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: EXPENSES_KEY }),
  });
}

export function useExpenseWorkflow() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, action, comment }: { id: string; action: WorkflowAction; comment?: string }) =>
      expensesApi.workflow(id, action, comment),
    onSuccess: () => qc.invalidateQueries({ queryKey: EXPENSES_KEY }),
  });
}

// ── Payments ──

export function useAddExpensePayment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...payload }: PaymentPayload & { id: string }) => expensesApi.addPayment(id, payload),
    onSuccess: () => qc.invalidateQueries({ queryKey: EXPENSES_KEY }),
  });
}

export function useRemoveExpensePayment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, paymentId }: { id: string; paymentId: string }) => expensesApi.removePayment(id, paymentId),
    onSuccess: () => qc.invalidateQueries({ queryKey: EXPENSES_KEY }),
  });
}

export function useReconcileExpensePayment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, paymentId, reconciled }: { id: string; paymentId: string; reconciled: boolean }) =>
      expensesApi.reconcilePayment(id, paymentId, reconciled),
    onSuccess: () => qc.invalidateQueries({ queryKey: EXPENSES_KEY }),
  });
}

// ── GST & Bills ──

export function useGstSummary(params: { from?: string; to?: string }) {
  return useQuery({
    queryKey: [...EXPENSES_KEY, "gst-summary", params],
    queryFn: () => expensesApi.gstSummary(params),
    placeholderData: keepPreviousData,
  });
}

export function useGstBills(params: { from?: string; to?: string; flag?: GstBillFlag; page?: number; limit?: number }) {
  return useQuery({
    queryKey: [...EXPENSES_KEY, "gst-bills", params],
    queryFn: () => expensesApi.gstBills(params),
    placeholderData: keepPreviousData,
  });
}

export function useSetItcVerified() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, verified }: { id: string; verified: boolean }) => expensesApi.setItcVerified(id, verified),
    onSuccess: () => qc.invalidateQueries({ queryKey: EXPENSES_KEY }),
  });
}

// ── Reports, exceptions, audit ──

export function useExpenseReport(params: { groupBy: ReportGroup; from?: string; to?: string; scope?: ReportScope }) {
  return useQuery({
    queryKey: [...EXPENSES_KEY, "report", params],
    queryFn: () => expensesApi.report(params),
    placeholderData: keepPreviousData,
  });
}

export function useExpenseExceptions(params: { type?: ExceptionType; page?: number; limit?: number }) {
  return useQuery({
    queryKey: [...EXPENSES_KEY, "exceptions", params],
    queryFn: () => expensesApi.exceptions(params),
    placeholderData: keepPreviousData,
  });
}

export function useExpenseAudit(params: { page?: number; limit?: number; action?: string; search?: string; dateFrom?: string; dateTo?: string }) {
  return useQuery({
    queryKey: [...EXPENSES_KEY, "audit", params],
    queryFn: () => expensesApi.audit(params),
    placeholderData: keepPreviousData,
  });
}

export function useExpenseHistory(id: string | undefined) {
  return useQuery({
    queryKey: [...EXPENSES_KEY, "history", id],
    queryFn: () => expensesApi.history(id!),
    enabled: !!id,
  });
}
