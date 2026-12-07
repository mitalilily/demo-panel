export type PaymentMode = "cash" | "online";
export type AccountingType =
  | "operating_expense"
  | "fixed_asset"
  | "refundable_deposit"
  | "prepaid_expense"
  | "vendor_advance"
  | "other";
export type ExpenseStatus = "draft" | "pending_approval" | "posted" | "rejected";
export type GstType = "intra" | "inter";
export type PaymentStatus = "unpaid" | "partial" | "paid";
export type WorkflowAction = "submit" | "approve" | "reject" | "reopen";

/** The bill / receipt photo or PDF on an expense (same shape as ticket attachments). */
export interface ExpenseAttachment {
  url: string;
  name: string;
  contentType: string;
  size: number;
}

export interface ExpenseDocument extends ExpenseAttachment {
  _id: string;
}

export interface ExpensePayment {
  _id: string;
  amount: number;
  mode: PaymentMode;
  sourceAccount: string;
  date: string;
  utr: string;
  reconciled: boolean;
}

export interface ExpenseCategory {
  _id: string;
  name: string;
  description: string;
  /** Number of expenses filed under this category */
  expenseCount: number;
  /** Sum of those expenses' total amount */
  totalAmount: number;
  createdAt: string;
  updatedAt: string;
}

export interface CostCenter {
  _id: string;
  name: string;
  location: string;
  description: string;
  isActive: boolean;
  expenseCount: number;
  totalAmount: number;
  createdAt: string;
  updatedAt: string;
}

export interface Expense {
  _id: string;
  expenseId: string;

  category: { _id: string; name: string } | null;
  /** UTC midnight of the expense date */
  date: string;
  /** YYYY-MM */
  accountingPeriod: string;
  costCenter: { _id: string; name: string; location: string } | null;
  officeLocation: string;
  description: string;
  vendor: string;

  invoiceNumber: string;
  invoiceDate: string | null;
  vendorGstin: string;
  gstInclusive: boolean;
  enteredAmount: number;
  /** Taxable value */
  amount: number;
  gstPercent: number;
  gstType: GstType;
  cgst: number;
  sgst: number;
  igst: number;
  gstAmount: number;
  otherCharges: number;
  discount: number;
  /** Invoice total */
  totalAmount: number;
  itcEligible: boolean;
  /** Missing on records saved before ITC verification existed */
  itcVerified?: boolean;
  itcVerifiedAt?: string | null;
  itcVerifiedBy?: string;
  tdsApplicable: boolean;
  tdsSection: string;
  tdsPercent: number;
  tdsAmount: number;

  accountingType: AccountingType;
  bookedAmount: number;

  payments: ExpensePayment[];
  paidAmount: number;
  unpaidAmount: number;
  paymentStatus: PaymentStatus;

  attachment: ExpenseAttachment | null;
  documents: ExpenseDocument[];
  status: ExpenseStatus;
  submittedAt: string | null;
  approvedBy: string;
  approvedAt: string | null;
  approvalComment: string;
  remark: string;

  createdBy: { _id: string; name?: string; email?: string } | null;
  createdAt: string;
  updatedAt: string;
}

export interface ExpenseFilters {
  page?: number;
  limit?: number;
  category?: string;
  costCenter?: string;
  status?: ExpenseStatus;
  accountingType?: AccountingType;
  paymentStatus?: PaymentStatus;
  /** YYYY-MM-DD */
  dateFrom?: string;
  /** YYYY-MM-DD */
  dateTo?: string;
  search?: string;
}

export interface ListExpensesResponse {
  expenses: Expense[];
  summary: { count: number; amount: number; gstAmount: number; totalAmount: number; unpaidAmount: number };
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

export interface ExpenseOverview {
  range: { dateFrom: string | null; dateTo: string | null };
  stats: {
    totalBills: number;
    billCount: number;
    operatingExpenses: number;
    capitalPurchases: number;
    otherAssets: number;
    unpaidVendorBills: number;
    unpaidBillCount: number;
    pendingApprovals: number;
    inputGst: number;
    eligibleItc: number;
    tdsDeducted: number;
    cashPaid: number;
    bankPaid: number;
  };
  trend: { period: string; operating: number; capital: number; other: number }[];
  byCategory: { name: string; total: number; count: number }[];
  alerts: { missingBill: number; drafts: number; rejected: number; unreconciledPayments: number };
}

export interface DuplicateMatch {
  _id: string;
  expenseId: string;
  vendor: string;
  invoiceNumber: string;
  vendorGstin: string;
  totalAmount: number;
  date: string;
  status: ExpenseStatus;
}

export interface CategoryPayload {
  name: string;
  description?: string;
}

export interface CostCenterPayload {
  name: string;
  location?: string;
  description?: string;
  isActive?: boolean;
}

export interface PaymentPayload {
  _id?: string;
  amount: number;
  mode: PaymentMode;
  sourceAccount?: string;
  /** YYYY-MM-DD */
  date: string;
  utr?: string;
  reconciled?: boolean;
}

export interface ExpensePayload {
  category: string;
  /** YYYY-MM-DD */
  date: string;
  /** YYYY-MM */
  accountingPeriod: string;
  costCenter?: string | null;
  officeLocation?: string;
  description: string;
  vendor: string;
  invoiceNumber?: string;
  invoiceDate?: string | null;
  vendorGstin?: string;
  gstInclusive: boolean;
  amount: number;
  gstPercent: number;
  gstType: GstType;
  otherCharges?: number;
  discount?: number;
  itcEligible: boolean;
  tdsApplicable: boolean;
  tdsSection?: string;
  tdsPercent?: number;
  accountingType: AccountingType;
  payments: PaymentPayload[];
  remark?: string;
  submit: boolean;
  /** New bill to upload; replaces the current one */
  file?: File | null;
  /** On edit, with no new file: remove the current bill */
  removeAttachment?: boolean;
  /** New supporting documents */
  documents?: File[];
  removeDocumentIds?: string[];
}

// ── GST & Bills ──

export type GstBillFlag = "missing_gstin" | "missing_invoice" | "missing_bill" | "itc_unverified" | "itc_without_gstin";

export interface GstTotals {
  bills: number;
  taxable: number;
  cgst: number;
  sgst: number;
  igst: number;
  gst: number;
  eligibleItc: number;
  verifiedItc: number;
  blockedGst: number;
  tds: number;
}

export interface GstSummary {
  period: { from: string; to: string };
  totals: GstTotals;
  months: (GstTotals & { period: string })[];
  vendors: { vendor: string; vendorGstin: string; bills: number; taxable: number; gst: number; eligibleItc: number }[];
}

export interface GstBill extends Expense {
  flags: GstBillFlag[];
}

export interface GstBillsResponse {
  bills: GstBill[];
  flagCounts: Record<GstBillFlag, number>;
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

// ── Reports ──

export type ReportGroup = "month" | "year" | "vendor" | "category" | "costCenter" | "accountingType";
export type ReportScope = "posted" | "all";

export interface ReportTotals {
  count: number;
  taxable: number;
  gst: number;
  total: number;
  booked: number;
  paid: number;
  unpaid: number;
  tds: number;
}

export interface ExpenseReport {
  groupBy: ReportGroup;
  period: { from: string; to: string };
  rows: (ReportTotals & { key: string; label: string })[];
  totals: ReportTotals;
}

// ── Exceptions ──

export type ExceptionType =
  | "missing_bill"
  | "duplicate"
  | "missing_gstin"
  | "missing_invoice"
  | "unreconciled"
  | "overdue_unpaid"
  | "stale_approval"
  | "other_classification";

export interface ExceptionsResponse {
  type: ExceptionType;
  counts: Record<ExceptionType, number>;
  items: Expense[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

// ── Audit ──

export interface ExpenseAuditLog {
  _id: string;
  actorName: string;
  actorRole: "admin" | "superadmin";
  action: string;
  targetType: "Expense" | "ExpenseCategory" | "CostCenter";
  targetId: string;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface ExpenseAuditResponse {
  logs: ExpenseAuditLog[];
  actions: string[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}
