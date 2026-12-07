import { z } from "zod";
import dayjs from "dayjs";
import type { DefaultValues } from "react-hook-form";
import { regex } from "@/lib/constants";
import type { AccountingType, ExceptionType, Expense, ExpenseStatus, GstBillFlag, GstType, PaymentStatus, ReportGroup } from "./types";

/** Mirrors `GST_RATES` in server/src/validators/expense.validator.ts */
export const GST_RATES = [0, 5, 9, 12, 18, 28] as const;

/** Mirrors `PAYMENT_MODES` in server/src/models/Expense.ts */
export const PAYMENT_MODES = [
  { value: "cash", label: "Cash" },
  { value: "online", label: "Online / Bank" },
] as const;

export const ACCOUNTING_TYPES: { value: AccountingType; label: string; hint: string }[] = [
  { value: "operating_expense", label: "Operating expense", hint: "Day-to-day costs that hit the P&L: rent, utilities, staff welfare, maintenance." },
  { value: "fixed_asset", label: "Fixed asset", hint: "Capitalised purchases that last over a year: laptops, furniture, equipment." },
  { value: "refundable_deposit", label: "Refundable deposit", hint: "Money you get back later: office rent deposit, security deposits." },
  { value: "prepaid_expense", label: "Prepaid expense", hint: "Paid now for a later period: annual subscriptions, insurance." },
  { value: "vendor_advance", label: "Vendor advance", hint: "Paid before the goods or service is received." },
  { value: "other", label: "Other liability / asset", hint: "Anything that doesn't fit above; flag it for CFO review." },
];

export const ACCOUNTING_TYPE_LABEL = Object.fromEntries(ACCOUNTING_TYPES.map((t) => [t.value, t.label])) as Record<
  AccountingType,
  string
>;

export const STATUS_META: Record<ExpenseStatus, { label: string; color: string }> = {
  draft: { label: "Draft", color: "default" },
  pending_approval: { label: "Pending approval", color: "gold" },
  posted: { label: "Posted", color: "green" },
  rejected: { label: "Rejected", color: "red" },
};

export const PAYMENT_STATUS_META: Record<PaymentStatus, { label: string; color: string }> = {
  unpaid: { label: "Unpaid", color: "red" },
  partial: { label: "Partial", color: "orange" },
  paid: { label: "Paid", color: "green" },
};

export const TDS_SECTIONS = [
  { value: "194C", label: "194C · Contractors", rate: 2 },
  { value: "194J", label: "194J · Professional / technical", rate: 10 },
  { value: "194I", label: "194I · Rent", rate: 10 },
  { value: "194H", label: "194H · Commission", rate: 5 },
  { value: "194Q", label: "194Q · Purchase of goods", rate: 0.1 },
];

/** Mirrors `MAX_UPLOAD_SIZE` in server/src/config/constants.ts */
export const MAX_ATTACHMENT_MB = 5;
export const MAX_DOCUMENTS = 5;
export const ATTACHMENT_TYPES = ["image/jpeg", "image/png", "image/webp", "application/pdf"];

// ── Categories & cost centers ──

export const categorySchema = z.object({
  name: z.string().trim().min(1, "Category name is required").max(60, "Keep it under 60 characters"),
  description: z.string().trim().max(200, "Keep it under 200 characters"),
});

export type CategoryFormValues = z.infer<typeof categorySchema>;

export const CATEGORY_DEFAULTS: CategoryFormValues = { name: "", description: "" };

export const costCenterSchema = z.object({
  name: z.string().trim().min(1, "Cost center name is required").max(60, "Keep it under 60 characters"),
  location: z.string().trim().max(120, "Keep it under 120 characters"),
  description: z.string().trim().max(200, "Keep it under 200 characters"),
  isActive: z.boolean(),
});

export type CostCenterFormValues = z.infer<typeof costCenterSchema>;

export const COST_CENTER_DEFAULTS: CostCenterFormValues = { name: "", location: "", description: "", isActive: true };

// ── Calculation rules (same as calcExpenseAmounts in server/src/services/expense.ts) ──

const round2 = (n: number) => Math.round(n * 100) / 100;

export function calcExpense(v: {
  amount?: number;
  gstInclusive?: boolean;
  gstPercent?: number;
  gstType?: GstType;
  otherCharges?: number;
  discount?: number;
  itcEligible?: boolean;
  tdsApplicable?: boolean;
  tdsPercent?: number;
  payments?: { amount?: number }[];
}) {
  const rate = v.gstPercent ?? 0;
  const entered = round2(v.amount && v.amount > 0 ? v.amount : 0);
  const taxable = v.gstInclusive ? round2(entered / (1 + rate / 100)) : entered;
  const gstAmount = v.gstInclusive ? round2(entered - taxable) : round2((taxable * rate) / 100);
  const intra = (v.gstType ?? "intra") === "intra";
  const cgst = intra ? round2(gstAmount / 2) : 0;
  const sgst = intra ? round2(gstAmount - cgst) : 0;
  const igst = intra ? 0 : gstAmount;
  const otherCharges = round2(v.otherCharges ?? 0);
  const discount = round2(v.discount ?? 0);
  const totalAmount = round2(taxable + gstAmount + otherCharges - discount);
  const itcEligible = Boolean(v.itcEligible) && gstAmount > 0;
  const tdsAmount = v.tdsApplicable ? round2((taxable * (v.tdsPercent ?? 0)) / 100) : 0;
  const payable = round2(totalAmount - tdsAmount);
  const paidAmount = round2((v.payments ?? []).reduce((s, p) => s + (p.amount ?? 0), 0));
  const unpaidAmount = round2(Math.max(payable - paidAmount, 0));
  const paymentStatus: PaymentStatus = paidAmount <= 0 ? "unpaid" : unpaidAmount <= 0 ? "paid" : "partial";

  return {
    taxable,
    gstAmount,
    cgst,
    sgst,
    igst,
    otherCharges,
    discount,
    totalAmount,
    eligibleItc: itcEligible ? gstAmount : 0,
    bookedAmount: round2(totalAmount - (itcEligible ? gstAmount : 0)),
    tdsAmount,
    payable,
    paidAmount,
    unpaidAmount,
    paymentStatus,
  };
}

// ── Expense form ──

const paymentSchema = z.object({
  _id: z.string().optional(),
  amount: z.number({ error: "Amount is required" }).positive("Amount must be greater than 0"),
  mode: z.enum(["cash", "online"], { error: "Select a mode" }),
  sourceAccount: z.string().trim().max(120),
  date: z.string().min(1, "Select a date"),
  utr: z.string().trim().max(60),
  reconciled: z.boolean(),
});

export type PaymentFormValues = z.infer<typeof paymentSchema>;

export const expenseSchema = z
  .object({
    // 01 Basic
    date: z
      .string()
      .min(1, "Select a date")
      .refine((d) => !dayjs(d).isAfter(dayjs(), "day"), "Date can't be in the future"),
    accountingPeriod: z.string().regex(/^\d{4}-\d{2}$/, "Select an accounting period"),
    vendor: z.string().trim().min(1, "Vendor name is required").max(120, "Keep it under 120 characters"),
    description: z.string().trim().min(1, "Description is required").max(500, "Keep it under 500 characters"),
    category: z.string().min(1, "Select a category"),
    costCenter: z.string(),
    officeLocation: z.string().trim().max(120),

    // 02 Invoice & GST
    invoiceNumber: z.string().trim().max(60),
    invoiceDate: z.string(),
    vendorGstin: z
      .string()
      .trim()
      .toUpperCase()
      .refine((g) => g === "" || regex.gstin.test(g), "Not a valid 15-character GSTIN"),
    gstInclusive: z.boolean(),
    amount: z.number({ error: "Amount is required" }).positive("Amount must be greater than 0"),
    gstPercent: z.number(),
    gstType: z.enum(["intra", "inter"]),
    otherCharges: z.number().min(0),
    discount: z.number().min(0),
    itcEligible: z.boolean(),
    tdsApplicable: z.boolean(),
    tdsSection: z.string(),
    tdsPercent: z.number().min(0).max(30),

    // 03 Accounting
    accountingType: z.enum([
      "operating_expense",
      "fixed_asset",
      "refundable_deposit",
      "prepaid_expense",
      "vendor_advance",
      "other",
    ]),

    // 04 Payments
    payments: z.array(paymentSchema),

    // 05 Documents & approval
    remark: z.string().trim().max(500, "Keep it under 500 characters"),
  })
  .superRefine((v, ctx) => {
    const c = calcExpense(v);
    if (c.totalAmount <= 0) {
      ctx.addIssue({ code: "custom", path: ["discount"], message: "Discount can't wipe out the whole invoice" });
    }
    if (v.tdsApplicable && !v.tdsSection) {
      ctx.addIssue({ code: "custom", path: ["tdsSection"], message: "Select a TDS section" });
    }
    if (c.paidAmount > c.payable + 0.01) {
      ctx.addIssue({
        code: "custom",
        path: ["payments"],
        message: `Payments exceed the amount payable (₹${c.payable.toFixed(2)})`,
      });
    }
  });

export type ExpenseFormValues = z.infer<typeof expenseSchema>;

/** Fields validated before moving past each step of the form. */
export const STEP_FIELDS: (keyof ExpenseFormValues)[][] = [
  ["date", "accountingPeriod", "vendor", "description", "category", "costCenter", "officeLocation"],
  [
    "invoiceNumber",
    "invoiceDate",
    "vendorGstin",
    "gstInclusive",
    "amount",
    "gstPercent",
    "gstType",
    "otherCharges",
    "discount",
    "itcEligible",
    "tdsApplicable",
    "tdsSection",
    "tdsPercent",
  ],
  ["accountingType"],
  ["payments"],
  ["remark"],
  [],
];

export const expenseDefaults = (): DefaultValues<ExpenseFormValues> => ({
  date: dayjs().format("YYYY-MM-DD"),
  accountingPeriod: dayjs().format("YYYY-MM"),
  vendor: "",
  description: "",
  category: "",
  costCenter: "",
  officeLocation: "",
  invoiceNumber: "",
  invoiceDate: "",
  vendorGstin: "",
  gstInclusive: false,
  amount: undefined,
  gstPercent: 18,
  gstType: "intra",
  otherCharges: 0,
  discount: 0,
  itcEligible: true,
  tdsApplicable: false,
  tdsSection: "",
  tdsPercent: 0,
  accountingType: "operating_expense",
  payments: [],
  remark: "",
});

export const expenseToForm = (e: Expense): ExpenseFormValues => ({
  date: e.date.slice(0, 10),
  accountingPeriod: e.accountingPeriod,
  vendor: e.vendor,
  description: e.description,
  category: e.category?._id ?? "",
  costCenter: e.costCenter?._id ?? "",
  officeLocation: e.officeLocation,
  invoiceNumber: e.invoiceNumber,
  invoiceDate: e.invoiceDate ? e.invoiceDate.slice(0, 10) : "",
  vendorGstin: e.vendorGstin,
  gstInclusive: e.gstInclusive,
  amount: e.enteredAmount,
  gstPercent: e.gstPercent,
  gstType: e.gstType,
  otherCharges: e.otherCharges,
  discount: e.discount,
  itcEligible: e.itcEligible,
  tdsApplicable: e.tdsApplicable,
  tdsSection: e.tdsSection,
  tdsPercent: e.tdsPercent,
  accountingType: e.accountingType,
  payments: e.payments.map((p) => ({
    _id: p._id,
    amount: p.amount,
    mode: p.mode,
    sourceAccount: p.sourceAccount,
    date: p.date.slice(0, 10),
    utr: p.utr,
    reconciled: p.reconciled,
  })),
  remark: e.remark,
});

// ── Record payment modal ──

export const recordPaymentSchema = paymentSchema.omit({ _id: true });
export type RecordPaymentValues = z.infer<typeof recordPaymentSchema>;

// ── Phase 2 labels ──

export const GST_FLAG_META: Record<GstBillFlag, { label: string; color: string }> = {
  missing_gstin: { label: "No GSTIN", color: "red" },
  missing_invoice: { label: "No invoice no.", color: "orange" },
  missing_bill: { label: "No bill", color: "red" },
  itc_unverified: { label: "ITC unverified", color: "gold" },
  itc_without_gstin: { label: "ITC without GSTIN", color: "magenta" },
};

export const EXCEPTION_META: Record<ExceptionType, { label: string; hint: string; color: string }> = {
  missing_bill: { label: "Missing bill", hint: "Submitted or posted with no bill / receipt attached", color: "#DC2626" },
  duplicate: { label: "Possible duplicates", hint: "Same vendor GSTIN and invoice number recorded more than once", color: "#DC2626" },
  missing_gstin: { label: "GST without GSTIN", hint: "GST charged but the vendor GSTIN is blank", color: "#D97706" },
  missing_invoice: { label: "GST without invoice no.", hint: "GST charged but no vendor invoice number", color: "#D97706" },
  unreconciled: { label: "Unreconciled payments", hint: "Posted bills with payments not matched to bank / cash", color: "#3B82F6" },
  overdue_unpaid: { label: "Overdue unpaid", hint: "Posted bills still unpaid 30+ days after the expense date", color: "#DC2626" },
  stale_approval: { label: "Stuck in approval", hint: "Waiting for approval for more than 7 days", color: "#0891B2" },
  other_classification: { label: "Needs classification", hint: "Classified as Other; CFO should confirm the treatment", color: "#8B5CF6" },
};

export const REPORT_GROUP_OPTIONS: { value: ReportGroup; label: string }[] = [
  { value: "month", label: "Monthly" },
  { value: "year", label: "Yearly (FY)" },
  { value: "vendor", label: "Vendor-wise" },
  { value: "category", label: "Category-wise" },
  { value: "costCenter", label: "Cost center" },
  { value: "accountingType", label: "Accounting type" },
];

export const AUDIT_ACTION_LABELS: Record<string, string> = {
  "expense.create": "Created",
  "expense.update": "Edited",
  "expense.delete": "Deleted",
  "expense.submit": "Submitted for approval",
  "expense.approve": "Approved & posted",
  "expense.reject": "Rejected",
  "expense.reopen": "Reopened as draft",
  "expense.payment_add": "Payment recorded",
  "expense.payment_remove": "Payment removed",
  "expense.payment_reconcile": "Payment reconciliation changed",
  "expense.itc_verify": "ITC verified",
  "expense.itc_unverify": "ITC verification removed",
  "expense.category_create": "Category created",
  "expense.category_update": "Category edited",
  "expense.category_delete": "Category deleted",
  "expense.cost_center_create": "Cost center created",
  "expense.cost_center_update": "Cost center edited",
  "expense.cost_center_delete": "Cost center deleted",
};

export const auditActionLabel = (action: string) => AUDIT_ACTION_LABELS[action] ?? action.replace(/^expense\./, "").replace(/_/g, " ");
