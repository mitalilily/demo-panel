export type PaymentState = "paid" | "partial" | "unpaid";
export type ReconciliationState = "pending" | "matched" | "disputed";
export type TaxType = "intra" | "inter";

export interface DateRange {
  /** YYYY-MM-DD; both empty = all time */
  dateFrom?: string;
  dateTo?: string;
}

export interface Pagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface Overview {
  range: { dateFrom: string | null; dateTo: string | null };
  stats: {
    taxableSales: number;
    salesInvoices: number;
    outputGst: number;
    nilRatedSales: number;
    taxablePurchases: number;
    purchaseBills: number;
    inputGst: number;
    eligibleItc: number;
    netGst: number;
    unpaidPurchases: number;
    unpaidPurchaseBills: number;
    creditNotes: number;
    creditNoteCount: number;
    debitNotes: number;
    debitNoteCount: number;
  };
  trend: { period: string; sales: number; purchases: number; outputGst: number; inputGst: number }[];
  alerts: { couriersWithoutGstin: number };
}

export interface SalesInvoiceRow {
  _id: string;
  sellerId: string;
  invoiceNumber: string;
  invoiceDate: string;
  periodStart: string;
  periodEnd: string;
  issuedAt: string;
  invoiceType: string;
  sellerName: string;
  merchantId: string;
  sellerGstin: string;
  sellerPan: string;
  sellerState: string;
  taxType: TaxType;
  service: string;
  shipmentCount: number;
  taxableValue: number;
  nilRated: number;
  gstRate: number;
  cgst: number;
  sgst: number;
  igst: number;
  gst: number;
  total: number;
  paymentStatus: PaymentState;
  paymentSource: "wallet" | "credit";
  statementNumber: string | null;
}

export interface SalesFilters extends DateRange {
  search?: string;
  taxType?: TaxType;
  page?: number;
  limit?: number;
}

export interface SalesResponse {
  invoices: SalesInvoiceRow[];
  summary: { count: number; taxable: number; gst: number; total: number; shipments: number };
  pagination: Pagination;
}

export interface CourierBillRow {
  _id: string;
  courierSlug: string;
  vendor: string;
  vendorGstin: string;
  invoiceNumber: string;
  invoiceDate: string;
  periodFrom: string;
  periodTo: string;
  category: string;
  shipments: number;
  taxable: number;
  taxType: TaxType;
  cgst: number;
  sgst: number;
  igst: number;
  gst: number;
  total: number;
  creditNotes: number;
  expectedAmount: number;
  difference: number;
  billStatus: string;
  reconciliation: ReconciliationState;
  paid: number;
  unpaid: number;
  paymentStatus: PaymentState;
  hasBill: boolean;
}

export interface VendorBillRow {
  _id: string;
  expenseId: string;
  vendor: string;
  vendorGstin: string;
  invoiceNumber: string;
  invoiceDate: string;
  category: string;
  accountingType: string;
  taxable: number;
  taxType: TaxType;
  cgst: number;
  sgst: number;
  igst: number;
  gst: number;
  total: number;
  itcEligible: boolean;
  paid: number;
  unpaid: number;
  paymentStatus: PaymentState;
  hasBill: boolean;
}

export interface PurchaseSummary {
  count: number;
  taxable: number;
  gst: number;
  total: number;
  unpaid: number;
}

export interface CourierPurchaseFilters extends DateRange {
  search?: string;
  courierSlug?: string;
  reconciliation?: ReconciliationState;
  paymentStatus?: PaymentState;
  page?: number;
  limit?: number;
}

export interface VendorPurchaseFilters extends DateRange {
  search?: string;
  paymentStatus?: PaymentState;
  page?: number;
  limit?: number;
}

export interface TaxSplit {
  taxable: number;
  cgst: number;
  sgst: number;
  igst: number;
  gst: number;
}

export interface GstMonth {
  period: string;
  output: TaxSplit;
  input: TaxSplit;
  courierInput: number;
  vendorInput: number;
  eligibleItc: number;
  netGst: number;
  nilRated: number;
  b2bTaxable: number;
  b2cTaxable: number;
  salesInvoices: number;
  purchaseBills: number;
}

export interface GstSummary {
  range: { dateFrom: string | null; dateTo: string | null };
  months: GstMonth[];
  totals: Omit<GstMonth, "period">;
}

export interface CourierTaxProfile {
  courierSlug: string;
  displayName: string;
  legalName: string;
  gstin: string;
  state: string;
  updatedAt: string | null;
}

// ── Courier credit / debit notes ──

export type CourierNoteKind = "credit" | "debit";

export interface CourierNote {
  _id: string;
  kind: CourierNoteKind;
  courierSlug: string;
  courierName: string;
  courierInvoiceId: string | null;
  courierInvoiceNumber: string | null;
  noteNumber: string;
  noteDate: string;
  amount: number;
  remarks: string;
  file: { name: string; contentType: string; size: number };
  createdBy: { _id: string; name?: string; email?: string } | null;
  createdAt: string;
}

export interface CourierNoteFilters extends DateRange {
  kind: CourierNoteKind;
  courierSlug?: string;
  search?: string;
  page?: number;
  limit?: number;
}

export interface CourierNotePayload {
  kind: CourierNoteKind;
  courierSlug: string;
  courierInvoiceId?: string | null;
  noteNumber: string;
  /** YYYY-MM-DD */
  noteDate: string;
  amount: number;
  remarks?: string;
  file: File;
}
