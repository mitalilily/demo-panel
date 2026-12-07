import mongoose, { Schema, type Document } from "mongoose";

export const PAYMENT_MODES = ["cash", "online"] as const;
export type PaymentMode = (typeof PAYMENT_MODES)[number];

/** How the bill lands in the books. Only `operating_expense` hits the P&L. */
export const ACCOUNTING_TYPES = [
  "operating_expense",
  "fixed_asset",
  "refundable_deposit",
  "prepaid_expense",
  "vendor_advance",
  "other",
] as const;
export type AccountingType = (typeof ACCOUNTING_TYPES)[number];

/** draft → pending_approval → posted; pending_approval → rejected → (edit) → pending_approval. */
export const EXPENSE_STATUSES = ["draft", "pending_approval", "posted", "rejected"] as const;
export type ExpenseStatus = (typeof EXPENSE_STATUSES)[number];

/** intra = CGST + SGST (same state), inter = IGST. */
export const GST_TYPES = ["intra", "inter"] as const;
export type GstType = (typeof GST_TYPES)[number];

export const PAYMENT_STATUSES = ["unpaid", "partial", "paid"] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

/** Same shape as `ITicketAttachment` in SupportTicket.ts; `url` is the storage key. */
export interface IExpenseAttachment {
  url: string;
  name: string;
  contentType: string;
  size: number;
}

export interface IExpenseDocument extends IExpenseAttachment {
  _id: mongoose.Types.ObjectId;
}

export interface IExpensePayment {
  _id: mongoose.Types.ObjectId;
  amount: number;
  mode: PaymentMode;
  /** Bank account or cash box the money left from */
  sourceAccount: string;
  date: Date;
  utr: string;
  reconciled: boolean;
}

export interface IExpense extends Document {
  _id: mongoose.Types.ObjectId;
  /** Human-readable ID, e.g. DP-EXP-202610-000001 */
  expenseId: string;

  // ── Basic ──
  category: mongoose.Types.ObjectId;
  /** Calendar date of the expense, stored as UTC midnight. */
  date: Date;
  /** YYYY-MM the expense is recognised in; independent of when it is paid. */
  accountingPeriod: string;
  costCenter: mongoose.Types.ObjectId | null;
  officeLocation: string;
  description: string;
  vendor: string;

  // ── Invoice & GST ──
  invoiceNumber: string;
  invoiceDate: Date | null;
  vendorGstin: string;
  /** True when `enteredAmount` already includes GST */
  gstInclusive: boolean;
  /** Amount as typed on the form, before the inclusive/exclusive split */
  enteredAmount: number;
  /** Taxable value (before GST) */
  amount: number;
  gstPercent: number;
  gstType: GstType;
  cgst: number;
  sgst: number;
  igst: number;
  gstAmount: number;
  otherCharges: number;
  discount: number;
  /** Invoice total: taxable + GST + other charges − discount */
  totalAmount: number;
  itcEligible: boolean;
  /** ITC checked against the vendor's GST filing (GSTR-2B); missing on older records means false */
  itcVerified: boolean;
  itcVerifiedAt: Date | null;
  itcVerifiedBy: string;
  tdsApplicable: boolean;
  tdsSection: string;
  tdsPercent: number;
  tdsAmount: number;

  // ── Accounting ──
  accountingType: AccountingType;
  /** What is booked to the expense/asset head: invoice total less eligible ITC */
  bookedAmount: number;

  // ── Payment ──
  payments: IExpensePayment[];
  paidAmount: number;
  /** Invoice total − TDS − payments */
  unpaidAmount: number;
  paymentStatus: PaymentStatus;

  // ── Documents & approval ──
  /** Bill / receipt photo or PDF */
  attachment: IExpenseAttachment | null;
  documents: IExpenseDocument[];
  status: ExpenseStatus;
  submittedAt: Date | null;
  /** Approver's name; free text on records from before the approval workflow */
  approvedBy: string;
  approvedById: mongoose.Types.ObjectId | null;
  approvedAt: Date | null;
  approvalComment: string;
  remark: string;

  createdBy: mongoose.Types.ObjectId | null;
  updatedBy: mongoose.Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const attachmentSchema = new Schema<IExpenseAttachment>(
  {
    url: { type: String, required: true },
    name: { type: String, required: true },
    contentType: { type: String, required: true },
    size: { type: Number, required: true },
  },
  { _id: false },
);

const documentSchema = new Schema<IExpenseDocument>({
  url: { type: String, required: true },
  name: { type: String, required: true },
  contentType: { type: String, required: true },
  size: { type: Number, required: true },
});

const paymentSchema = new Schema<IExpensePayment>({
  amount: { type: Number, required: true, min: 0 },
  mode: { type: String, enum: PAYMENT_MODES, required: true },
  sourceAccount: { type: String, default: "", trim: true },
  date: { type: Date, required: true },
  utr: { type: String, default: "", trim: true },
  reconciled: { type: Boolean, default: false },
});

const expenseSchema = new Schema<IExpense>(
  {
    expenseId: { type: String, required: true, unique: true },

    category: { type: Schema.Types.ObjectId, ref: "ExpenseCategory", required: true },
    date: { type: Date, required: true },
    accountingPeriod: { type: String, required: true },
    costCenter: { type: Schema.Types.ObjectId, ref: "CostCenter", default: null },
    officeLocation: { type: String, default: "", trim: true },
    description: { type: String, required: true, trim: true },
    vendor: { type: String, required: true, trim: true },

    invoiceNumber: { type: String, default: "", trim: true },
    invoiceDate: { type: Date, default: null },
    vendorGstin: { type: String, default: "", trim: true, uppercase: true },
    gstInclusive: { type: Boolean, default: false },
    enteredAmount: { type: Number, required: true, min: 0 },
    amount: { type: Number, required: true, min: 0 },
    gstPercent: { type: Number, default: 0, min: 0 },
    gstType: { type: String, enum: GST_TYPES, default: "intra" },
    cgst: { type: Number, default: 0, min: 0 },
    sgst: { type: Number, default: 0, min: 0 },
    igst: { type: Number, default: 0, min: 0 },
    gstAmount: { type: Number, default: 0, min: 0 },
    otherCharges: { type: Number, default: 0, min: 0 },
    discount: { type: Number, default: 0, min: 0 },
    totalAmount: { type: Number, required: true, min: 0 },
    itcEligible: { type: Boolean, default: false },
    itcVerified: { type: Boolean, default: false },
    itcVerifiedAt: { type: Date, default: null },
    itcVerifiedBy: { type: String, default: "", trim: true },
    tdsApplicable: { type: Boolean, default: false },
    tdsSection: { type: String, default: "", trim: true },
    tdsPercent: { type: Number, default: 0, min: 0 },
    tdsAmount: { type: Number, default: 0, min: 0 },

    accountingType: { type: String, enum: ACCOUNTING_TYPES, default: "operating_expense" },
    bookedAmount: { type: Number, required: true, min: 0 },

    payments: { type: [paymentSchema], default: [] },
    paidAmount: { type: Number, default: 0, min: 0 },
    unpaidAmount: { type: Number, default: 0 },
    paymentStatus: { type: String, enum: PAYMENT_STATUSES, default: "unpaid" },

    attachment: { type: attachmentSchema, default: null },
    documents: { type: [documentSchema], default: [] },
    status: { type: String, enum: EXPENSE_STATUSES, default: "draft" },
    submittedAt: { type: Date, default: null },
    approvedBy: { type: String, default: "", trim: true },
    approvedById: { type: Schema.Types.ObjectId, ref: "User", default: null },
    approvedAt: { type: Date, default: null },
    approvalComment: { type: String, default: "", trim: true },
    remark: { type: String, default: "", trim: true },

    createdBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    updatedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true },
);

expenseSchema.index({ date: -1 });
expenseSchema.index({ category: 1, date: -1 });
expenseSchema.index({ status: 1, accountingPeriod: 1 });
expenseSchema.index({ vendorGstin: 1, invoiceNumber: 1 });

export const Expense = mongoose.model<IExpense>("Expense", expenseSchema, "demo_panel_expenses");
