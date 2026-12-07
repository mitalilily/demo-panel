// ── Mirror of ICourierInvoice in server/src/models/CourierInvoice.ts ──

export const INVOICE_STATUSES = [
  "uploaded",
  "reconciled",
  "disputed",
  "approved",
  "payment_scheduled",
  "paid",
] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];

export interface InvoicePayment {
  amount: number;
  date: string;
  reference: string;
  bankName: string;
  recordedBy: string;
  recordedByName: string;
  recordedAt: string;
}

export interface LineCounts {
  matched: number;
  rateMismatch: number;
  weightMismatch: number;
  unmatched: number;
  duplicate: number;
}

export const TAX_TYPES = ["intra", "inter"] as const;
export type TaxType = (typeof TAX_TYPES)[number];
export const TAX_TYPE_LABELS: Record<TaxType, string> = {
  intra: "Intra-state (CGST + SGST)",
  inter: "Inter-state (IGST)",
};

export interface CourierInvoiceListItem {
  _id: string;
  courierSlug: string;
  invoiceNumber: string;
  periodFrom: string;
  periodTo: string;
  shipmentsBilled: number;
  totalInvoiceAmount: number;
  taxableAmount: number;
  discount: number;
  taxType: TaxType;
  cgstPercent: number;
  cgstAmount: number;
  sgstPercent: number;
  sgstAmount: number;
  igstPercent: number;
  igstAmount: number;
  gstAmount: number;
  roundOff: number;
  expectedShipments: number;
  expectedAmount: number;
  difference: number;
  status: InvoiceStatus;
  paidAmount: number;
  creditedAmount: number;
  netPayable: number;
  outstanding: number;
  lineCounts: LineCounts;
  linesUploadedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface InvoiceCreditNote {
  amount: number;
  reason: string;
  reference: string;
  date: string;
  recordedBy: string;
  recordedByName: string;
  recordedAt: string;
}

/** The courier's own bill (photo or PDF), kept as-is for manual verification — never parsed. */
export interface InvoiceAttachment {
  url: string;
  name: string;
  contentType: string;
  size: number;
}

export interface CourierInvoiceDetail extends CourierInvoiceListItem {
  baseFreight: number;
  fscAmount: number;
  dphAmount: number;
  otherCharges: number;
  codCharges: number;
  gstPercent: number;
  expectedCostedShipments: number;
  expectedComputedAt: string;
  disputeReason: string;
  notes: string;
  billAttachment: InvoiceAttachment | null;
  billAttachments: InvoiceAttachment[];
  payments: InvoicePayment[];
  creditNotes: InvoiceCreditNote[];
  linesBilledTotal: number;
  linesExpectedTotal: number;
  createdBy: string;
  createdByName: string | null;
  approvedBy: string | null;
  approvedByName: string | null;
  approvedAt: string | null;
}

export const LINE_MATCH_STATUSES = ["matched", "rate_mismatch", "weight_mismatch", "unmatched", "duplicate"] as const;
export type LineMatchStatus = (typeof LINE_MATCH_STATUSES)[number];

export interface CourierInvoiceLine {
  _id: string;
  invoiceId: string;
  invoiceNumber?: string | null;
  invoiceStatus?: InvoiceStatus | null;
  courierSlug: string;
  awbNumber: string;
  billedAmount: number;
  billedWeight: number | null;
  billedZone: string | null;
  orderId: string | null;
  orderNumber: string | null;
  expectedAmount: number | null;
  ourWeight: number | null;
  ourZone: string | null;
  matchStatus: LineMatchStatus;
  discrepancyAmount: number;
  resolved: boolean;
  resolvedBy: string | null;
  resolvedAt: string | null;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export const LINE_STATUS_LABELS: Record<LineMatchStatus, string> = {
  matched: "Matched",
  rate_mismatch: "Rate Mismatch",
  weight_mismatch: "Weight Mismatch",
  unmatched: "Unmatched",
  duplicate: "Duplicate Billing",
};

export const LINE_STATUS_COLORS: Record<LineMatchStatus, string> = {
  matched: "green",
  rate_mismatch: "orange",
  weight_mismatch: "gold",
  unmatched: "red",
  duplicate: "volcano",
};

export interface CourierBillingStats {
  totalBilled: number;
  totalPaid: number;
  totalCredited: number;
  totalExpected: number;
  billingDifference: number;
  outstanding: number;
  disputedAmount: number;
  disputedCount: number;
  invoiceCount: number;
  unmatchedLines: number;
  rateMismatchLines: number;
  duplicateLines: number;
}

export interface ExpectedCost {
  shipments: number;
  costedShipments: number;
  uncostedShipments: number;
  expectedAmount: number;
}

export interface InvoiceFilters {
  courierSlug?: string;
  status?: InvoiceStatus | "";
  from?: string;
  to?: string;
  search?: string;
  page?: number;
  limit?: number;
}

export interface CreateInvoicePayload {
  courierSlug: string;
  invoiceNumber: string;
  periodFrom: string;
  periodTo: string;
  shipmentsBilled?: number;
  baseFreight: number;
  fscAmount: number;
  dphAmount: number;
  otherCharges: number;
  codCharges: number;
  discount: number;
  taxType: TaxType;
  cgstPercent: number;
  sgstPercent: number;
  igstPercent: number;
  roundOff: number;
  notes?: string;
}

export type UpdateInvoicePayload = Partial<Omit<CreateInvoicePayload, "courierSlug" | "periodFrom" | "periodTo">>;

export interface AddPaymentPayload {
  amount: number;
  date: string;
  reference?: string;
  bankName?: string;
}

export interface AddCreditNotePayload {
  amount: number;
  reason: string;
  date: string;
  reference?: string;
}

export interface PaymentRow {
  invoiceId: string;
  invoiceNumber: string;
  courierSlug: string;
  amount: number;
  date: string;
  reference: string;
  bankName: string;
  recordedBy: string;
  recordedByName: string;
  recordedAt: string;
}

export interface CreditNoteRow {
  invoiceId: string;
  invoiceNumber: string;
  courierSlug: string;
  amount: number;
  reason: string;
  reference: string;
  date: string;
  recordedBy: string;
  recordedByName: string;
  recordedAt: string;
}

export const STATUS_LABELS: Record<InvoiceStatus, string> = {
  uploaded: "Uploaded",
  reconciled: "Reconciled",
  disputed: "Disputed",
  approved: "Finance Approved",
  payment_scheduled: "Payment Scheduled",
  paid: "Paid",
};

export const STATUS_COLORS: Record<InvoiceStatus, string> = {
  uploaded: "default",
  reconciled: "blue",
  disputed: "red",
  approved: "purple",
  payment_scheduled: "orange",
  paid: "green",
};

// ── Courier-wise P&L (company-wide) — mirrors CourierPnlRow in seller-pnl/types.ts,
//    one row per courier instead of per seller ──

export interface Split {
  forward: number;
  cod: number;
  rto: number;
  total: number;
}

export interface NotCosted {
  noCourierRate: number;
  overWeight: number;
  noRtoRate: number;
  noCodRate: number;
  heaviestGrams: number;
  couriersWithoutRates: string[];
}

export interface PnlFigures {
  orders: number;
  codOrders: number;
  returnedOrders: number;
  sellerPaid: Split;
  gst: number;
  costedOrders: number;
  notCosted: NotCosted;
  courierCost: Split | null;
  courierGst: number | null;
  margin: Split | null;
  marginPercent: number | null;
}

export interface CourierPnlRow extends PnlFigures {
  courier: string;
  courierName: string;
  variants: string[];
}

export interface CourierPnlReport {
  period: string;
  totals: PnlFigures;
  couriers: CourierPnlRow[];
}
