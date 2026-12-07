import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { salesPurchaseApi } from "./api";
import type {
  CourierNoteFilters,
  CourierNotePayload,
  CourierPurchaseFilters,
  DateRange,
  SalesFilters,
  VendorPurchaseFilters,
} from "./types";

export const SALES_PURCHASE_KEY = ["sales-purchases"];
export const COURIER_TAX_PROFILES_KEY = ["sales-purchases", "courier-tax-profiles"];

export function useSalesPurchaseOverview(params: DateRange) {
  return useQuery({
    queryKey: [...SALES_PURCHASE_KEY, "overview", params],
    queryFn: () => salesPurchaseApi.overview(params),
    placeholderData: keepPreviousData,
  });
}

export function useSalesRegister(params: SalesFilters) {
  return useQuery({
    queryKey: [...SALES_PURCHASE_KEY, "sales", params],
    queryFn: () => salesPurchaseApi.sales(params),
    placeholderData: keepPreviousData,
  });
}

export function useCourierPurchases(params: CourierPurchaseFilters) {
  return useQuery({
    queryKey: [...SALES_PURCHASE_KEY, "purchases", "couriers", params],
    queryFn: () => salesPurchaseApi.courierPurchases(params),
    placeholderData: keepPreviousData,
  });
}

export function useVendorPurchases(params: VendorPurchaseFilters) {
  return useQuery({
    queryKey: [...SALES_PURCHASE_KEY, "purchases", "vendors", params],
    queryFn: () => salesPurchaseApi.vendorPurchases(params),
    placeholderData: keepPreviousData,
  });
}

export function useGstSummary(params: DateRange) {
  return useQuery({
    queryKey: [...SALES_PURCHASE_KEY, "gst-summary", params],
    queryFn: () => salesPurchaseApi.gstSummary(params),
    placeholderData: keepPreviousData,
  });
}

export function useCourierTaxProfiles(enabled = true) {
  return useQuery({
    queryKey: COURIER_TAX_PROFILES_KEY,
    queryFn: salesPurchaseApi.courierTaxProfiles,
    enabled,
  });
}

export function useSaveCourierTaxProfile() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ slug, ...payload }: { slug: string; legalName: string; gstin: string; state: string }) =>
      salesPurchaseApi.saveCourierTaxProfile(slug, payload),
    // Vendor names and GSTINs show on every courier purchase row
    onSuccess: () => qc.invalidateQueries({ queryKey: SALES_PURCHASE_KEY }),
  });
}

// ── Courier credit / debit notes ──

export function useCourierNotes(params: CourierNoteFilters) {
  return useQuery({
    queryKey: [...SALES_PURCHASE_KEY, "notes", params],
    queryFn: () => salesPurchaseApi.notes(params),
    placeholderData: keepPreviousData,
  });
}

export function useCreateCourierNote() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: CourierNotePayload) => salesPurchaseApi.createNote(payload),
    // Dashboard totals include notes
    onSuccess: () => qc.invalidateQueries({ queryKey: SALES_PURCHASE_KEY }),
  });
}

export function useDeleteCourierNote() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => salesPurchaseApi.deleteNote(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: SALES_PURCHASE_KEY }),
  });
}

/** Bills of one courier, for linking a note to the bill it adjusts. */
export function useCourierBillOptions(courierSlug: string | undefined) {
  return useQuery({
    queryKey: [...SALES_PURCHASE_KEY, "bill-options", courierSlug],
    queryFn: () => salesPurchaseApi.courierPurchases({ courierSlug, limit: 100 }),
    enabled: !!courierSlug,
  });
}
