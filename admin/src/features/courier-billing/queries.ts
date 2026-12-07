import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { courierBillingApi } from "./api";
import type { AddCreditNotePayload, AddPaymentPayload, CreateInvoicePayload, InvoiceFilters, UpdateInvoicePayload } from "./types";

export const COURIER_BILLING_KEY = ["courier-billing"] as const;
export const COURIER_BILLING_INVOICES_KEY = ["courier-billing", "invoices"];
export const COURIER_BILLING_LINES_KEY = ["courier-billing", "lines"];

export function useCourierBillingStats(params?: { from?: string; to?: string }) {
  return useQuery({
    queryKey: [...COURIER_BILLING_KEY, "stats", params],
    queryFn: () => courierBillingApi.getStats(params),
  });
}

export function useExpectedCost(params: { courierSlug: string; from: string; to: string } | null) {
  return useQuery({
    queryKey: [...COURIER_BILLING_KEY, "expected-cost", params],
    queryFn: () => courierBillingApi.getExpectedCost(params!),
    enabled: !!params?.courierSlug && !!params.from && !!params.to,
  });
}

export function useCourierInvoices(filters: InvoiceFilters) {
  return useQuery({
    queryKey: [...COURIER_BILLING_INVOICES_KEY, filters],
    queryFn: () => courierBillingApi.listInvoices(filters),
    placeholderData: keepPreviousData,
  });
}

export function useCourierInvoice(id: string | null) {
  return useQuery({
    queryKey: [...COURIER_BILLING_INVOICES_KEY, id],
    queryFn: () => courierBillingApi.getInvoice(id!),
    enabled: !!id,
  });
}

function useInvalidateBilling() {
  const qc = useQueryClient();
  return () => {
    qc.invalidateQueries({ queryKey: COURIER_BILLING_KEY });
  };
}

export function useCreateCourierInvoice() {
  const invalidate = useInvalidateBilling();
  return useMutation({
    mutationFn: (payload: CreateInvoicePayload) => courierBillingApi.createInvoice(payload),
    onSuccess: invalidate,
  });
}

export function useUpdateCourierInvoice(id: string) {
  const invalidate = useInvalidateBilling();
  return useMutation({
    mutationFn: (payload: UpdateInvoicePayload) => courierBillingApi.updateInvoice(id, payload),
    onSuccess: invalidate,
  });
}

export function useRecomputeExpected(id: string) {
  const invalidate = useInvalidateBilling();
  return useMutation({
    mutationFn: () => courierBillingApi.recomputeExpected(id),
    onSuccess: invalidate,
  });
}

export function useSetInvoiceStatus(id: string) {
  const invalidate = useInvalidateBilling();
  return useMutation({
    mutationFn: (payload: { status: string; disputeReason?: string; notes?: string }) => courierBillingApi.setStatus(id, payload),
    onSuccess: invalidate,
  });
}

export function useAddInvoicePayment(id: string) {
  const invalidate = useInvalidateBilling();
  return useMutation({
    mutationFn: (payload: AddPaymentPayload) => courierBillingApi.addPayment(id, payload),
    onSuccess: invalidate,
  });
}

export function useUpdateInvoicePayment(id: string) {
  const invalidate = useInvalidateBilling();
  return useMutation({
    mutationFn: ({ index, payload }: { index: number; payload: AddPaymentPayload }) =>
      courierBillingApi.updatePayment(id, index, payload),
    onSuccess: invalidate,
  });
}

export function useDeleteInvoicePayment(id: string) {
  const invalidate = useInvalidateBilling();
  return useMutation({
    mutationFn: (index: number) => courierBillingApi.deletePayment(id, index),
    onSuccess: invalidate,
  });
}

export function useUploadInvoiceDocuments(id: string) {
  const invalidate = useInvalidateBilling();
  return useMutation({
    mutationFn: (files: File[]) => courierBillingApi.uploadDocuments(id, files),
    onSuccess: invalidate,
  });
}

export function useDeleteInvoiceDocument(id: string) {
  const invalidate = useInvalidateBilling();
  return useMutation({
    mutationFn: (index: number) => courierBillingApi.deleteDocument(id, index),
    onSuccess: invalidate,
  });
}

export function useDeleteCourierInvoice() {
  const invalidate = useInvalidateBilling();
  return useMutation({
    mutationFn: (id: string) => courierBillingApi.deleteInvoice(id),
    onSuccess: invalidate,
  });
}

export function useUploadInvoiceBill(id: string) {
  const invalidate = useInvalidateBilling();
  return useMutation({
    mutationFn: (file: File) => courierBillingApi.uploadBill(id, file),
    onSuccess: invalidate,
  });
}

export function useDeleteInvoiceBill(id: string) {
  const invalidate = useInvalidateBilling();
  return useMutation({
    mutationFn: () => courierBillingApi.deleteBill(id),
    onSuccess: invalidate,
  });
}

export function useAddCreditNote(id: string) {
  const invalidate = useInvalidateBilling();
  return useMutation({
    mutationFn: (payload: AddCreditNotePayload) => courierBillingApi.addCreditNote(id, payload),
    onSuccess: invalidate,
  });
}

export function useExportCourierInvoices() {
  return useMutation({
    mutationFn: (params: Omit<InvoiceFilters, "page" | "limit">) => courierBillingApi.exportInvoices(params),
  });
}

// ── AWB-level reconciliation (per-invoice) ──

export function useInvoiceLines(id: string, filters: { matchStatus?: string; page?: number; limit?: number }) {
  return useQuery({
    queryKey: [...COURIER_BILLING_LINES_KEY, id, filters],
    queryFn: () => courierBillingApi.listLines(id, filters),
    enabled: !!id,
    placeholderData: keepPreviousData,
  });
}

export function useUploadInvoiceLines(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (file: File) => courierBillingApi.uploadLines(id, file),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: COURIER_BILLING_KEY });
      qc.invalidateQueries({ queryKey: [...COURIER_BILLING_LINES_KEY, id] });
    },
  });
}

export function useResolveInvoiceLine(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ lineId, notes }: { lineId: string; notes: string }) => courierBillingApi.resolveLine(id, lineId, notes),
    onSuccess: () => qc.invalidateQueries({ queryKey: [...COURIER_BILLING_LINES_KEY, id] }),
  });
}

// ── Cross-invoice dashboards (tabs on the single Courier Billing page) ──

export function useAllInvoiceLines(filters: { matchStatus?: string; courierSlug?: string; page?: number; limit?: number }) {
  return useQuery({
    queryKey: [...COURIER_BILLING_KEY, "all-lines", filters],
    queryFn: () => courierBillingApi.listAllLines(filters),
    placeholderData: keepPreviousData,
  });
}

export function useResolveAnyLine() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ invoiceId, lineId, notes }: { invoiceId: string; lineId: string; notes: string }) =>
      courierBillingApi.resolveLine(invoiceId, lineId, notes),
    onSuccess: () => qc.invalidateQueries({ queryKey: COURIER_BILLING_KEY }),
  });
}

export function useAllPayments(filters: { courierSlug?: string; from?: string; to?: string; page?: number; limit?: number }) {
  return useQuery({
    queryKey: [...COURIER_BILLING_KEY, "all-payments", filters],
    queryFn: () => courierBillingApi.listAllPayments(filters),
    placeholderData: keepPreviousData,
  });
}

export function useAllCreditNotes(filters: { courierSlug?: string; page?: number; limit?: number }) {
  return useQuery({
    queryKey: [...COURIER_BILLING_KEY, "all-credit-notes", filters],
    queryFn: () => courierBillingApi.listAllCreditNotes(filters),
    placeholderData: keepPreviousData,
  });
}

export function useCourierPnl(params: { month?: string; from?: string; to?: string }) {
  return useQuery({
    queryKey: [...COURIER_BILLING_KEY, "courier-pnl", params],
    queryFn: () => courierBillingApi.getCourierPnl(params),
    placeholderData: keepPreviousData,
  });
}
