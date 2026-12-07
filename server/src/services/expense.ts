import mongoose from "mongoose";
import {
  Expense,
  type AccountingType,
  type ExpenseStatus,
  type GstType,
  type IExpense,
  type IExpenseAttachment,
  type IExpensePayment,
  type PaymentMode,
  type PaymentStatus,
} from "../models/Expense.js";
import { ExpenseCategory } from "../models/ExpenseCategory.js";
import { CostCenter } from "../models/CostCenter.js";
import { User } from "../models/User.js";
import { AdminAuditLog, type AuditTargetType } from "../models/AdminAuditLog.js";
import { toCsv } from "../utils/csv.js";
import { AppError } from "../utils/AppError.js";
import { generateExpenseId } from "./idGenerator.js";
import type { Pagination } from "../types/index.js";

export class ExpenseError extends AppError {
  constructor(status: number, message: string) {
    super(status, message);
    this.name = "ExpenseError";
  }
}

// ── Helpers ──

const round2 = (n: number) => Math.round(n * 100) / 100;

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** "YYYY-MM-DD" → UTC midnight of that calendar day. */
const toDay = (ymd: string) => new Date(`${ymd.slice(0, 10)}T00:00:00.000Z`);

function isDuplicateKey(err: unknown) {
  return (err as { code?: number })?.code === 11000;
}

/** Statuses that count as a recorded bill (drafts and rejected ones don't). */
const RECORDED: ExpenseStatus[] = ["pending_approval", "posted"];

/** Statuses an expense can still be edited or deleted in. */
const EDITABLE: ExpenseStatus[] = ["draft", "pending_approval", "rejected"];

const OTHER_ASSET_TYPES: AccountingType[] = ["refundable_deposit", "prepaid_expense", "vendor_advance", "other"];

// ── Categories ──

export async function listExpenseCategories() {
  const [categories, counts] = await Promise.all([
    ExpenseCategory.find().sort({ name: 1 }).select("-__v -nameKey").lean(),
    Expense.aggregate<{ _id: mongoose.Types.ObjectId; count: number; total: number }>([
      { $group: { _id: "$category", count: { $sum: 1 }, total: { $sum: "$totalAmount" } } },
    ]),
  ]);
  const countById = new Map(counts.map((c) => [c._id.toString(), c]));

  return {
    categories: categories.map((c) => ({
      ...c,
      expenseCount: countById.get(c._id.toString())?.count ?? 0,
      totalAmount: round2(countById.get(c._id.toString())?.total ?? 0),
    })),
  };
}

export async function createExpenseCategory(data: { name: string; description?: string }, adminId: string) {
  try {
    return await ExpenseCategory.create({
      name: data.name,
      nameKey: data.name,
      description: data.description ?? "",
      createdBy: adminId,
    });
  } catch (err) {
    if (isDuplicateKey(err)) throw new ExpenseError(409, `Category "${data.name}" already exists`);
    throw err;
  }
}

export async function updateExpenseCategory(id: string, data: { name?: string; description?: string }) {
  const category = await ExpenseCategory.findById(id);
  if (!category) throw new ExpenseError(404, "Category not found");

  if (data.name !== undefined) {
    category.name = data.name;
    category.nameKey = data.name;
  }
  if (data.description !== undefined) category.description = data.description;

  try {
    return await category.save();
  } catch (err) {
    if (isDuplicateKey(err)) throw new ExpenseError(409, `Category "${data.name}" already exists`);
    throw err;
  }
}

/** Deletes a category, but only when no expense uses it. */
export async function deleteExpenseCategory(id: string) {
  const category = await ExpenseCategory.findById(id);
  if (!category) throw new ExpenseError(404, "Category not found");

  const used = await Expense.countDocuments({ category: category._id });
  if (used > 0) {
    throw new ExpenseError(
      400,
      `Can't delete "${category.name}" — ${used} expense${used === 1 ? " uses" : "s use"} it. Move or delete those expenses first.`,
    );
  }

  await category.deleteOne();
  return category;
}

// ── Cost centers ──

export interface CostCenterInput {
  name?: string;
  location?: string;
  description?: string;
  isActive?: boolean;
}

export async function listCostCenters() {
  const [costCenters, counts] = await Promise.all([
    CostCenter.find().sort({ name: 1 }).select("-__v -nameKey").lean(),
    Expense.aggregate<{ _id: mongoose.Types.ObjectId; count: number; total: number }>([
      { $match: { costCenter: { $ne: null } } },
      { $group: { _id: "$costCenter", count: { $sum: 1 }, total: { $sum: "$totalAmount" } } },
    ]),
  ]);
  const countById = new Map(counts.map((c) => [c._id.toString(), c]));

  return {
    costCenters: costCenters.map((c) => ({
      ...c,
      expenseCount: countById.get(c._id.toString())?.count ?? 0,
      totalAmount: round2(countById.get(c._id.toString())?.total ?? 0),
    })),
  };
}

export async function createCostCenter(data: CostCenterInput & { name: string }, adminId: string) {
  try {
    return await CostCenter.create({
      name: data.name,
      nameKey: data.name,
      location: data.location ?? "",
      description: data.description ?? "",
      isActive: data.isActive ?? true,
      createdBy: adminId,
    });
  } catch (err) {
    if (isDuplicateKey(err)) throw new ExpenseError(409, `Cost center "${data.name}" already exists`);
    throw err;
  }
}

export async function updateCostCenter(id: string, data: CostCenterInput) {
  const costCenter = await CostCenter.findById(id);
  if (!costCenter) throw new ExpenseError(404, "Cost center not found");

  if (data.name !== undefined) {
    costCenter.name = data.name;
    costCenter.nameKey = data.name;
  }
  if (data.location !== undefined) costCenter.location = data.location;
  if (data.description !== undefined) costCenter.description = data.description;
  if (data.isActive !== undefined) costCenter.isActive = data.isActive;

  try {
    return await costCenter.save();
  } catch (err) {
    if (isDuplicateKey(err)) throw new ExpenseError(409, `Cost center "${data.name}" already exists`);
    throw err;
  }
}

/** Deletes a cost center, but only when no expense uses it; otherwise deactivate it. */
export async function deleteCostCenter(id: string) {
  const costCenter = await CostCenter.findById(id);
  if (!costCenter) throw new ExpenseError(404, "Cost center not found");

  const used = await Expense.countDocuments({ costCenter: costCenter._id });
  if (used > 0) {
    throw new ExpenseError(
      400,
      `Can't delete "${costCenter.name}" — ${used} expense${used === 1 ? " uses" : "s use"} it. Mark it inactive instead.`,
    );
  }

  await costCenter.deleteOne();
  return costCenter;
}

// ── Calculation rules ──

export interface AmountInput {
  /** As typed: taxable value, or the GST-inclusive total when `gstInclusive` */
  amount: number;
  gstInclusive?: boolean;
  gstPercent?: number;
  gstType?: GstType;
  otherCharges?: number;
  discount?: number;
  itcEligible?: boolean;
  tdsApplicable?: boolean;
  tdsPercent?: number;
}

/**
 * GST, invoice total, TDS and booked amount are always worked out here, never
 * taken from the client. GST-inclusive amounts are split back into taxable +
 * GST so tax is never counted twice.
 */
export function calcExpenseAmounts(input: AmountInput) {
  const rate = input.gstPercent ?? 0;
  const entered = round2(input.amount);
  const taxable = input.gstInclusive ? round2(entered / (1 + rate / 100)) : entered;
  const gstAmount = input.gstInclusive ? round2(entered - taxable) : round2((taxable * rate) / 100);

  const gstType: GstType = input.gstType ?? "intra";
  const cgst = gstType === "intra" ? round2(gstAmount / 2) : 0;
  const sgst = gstType === "intra" ? round2(gstAmount - cgst) : 0;
  const igst = gstType === "inter" ? gstAmount : 0;

  const otherCharges = round2(input.otherCharges ?? 0);
  const discount = round2(input.discount ?? 0);
  const totalAmount = round2(taxable + gstAmount + otherCharges - discount);
  if (totalAmount <= 0) throw new ExpenseError(400, "Invoice total must be greater than 0 after discount");

  const itcEligible = Boolean(input.itcEligible) && gstAmount > 0;
  const tdsApplicable = Boolean(input.tdsApplicable);
  const tdsPercent = tdsApplicable ? (input.tdsPercent ?? 0) : 0;
  const tdsAmount = round2((taxable * tdsPercent) / 100);

  return {
    enteredAmount: entered,
    gstInclusive: Boolean(input.gstInclusive),
    amount: taxable,
    gstPercent: rate,
    gstType,
    cgst,
    sgst,
    igst,
    gstAmount,
    otherCharges,
    discount,
    totalAmount,
    itcEligible,
    tdsApplicable,
    tdsPercent,
    tdsAmount,
    // Eligible input GST is a recoverable credit, not a cost
    bookedAmount: round2(totalAmount - (itcEligible ? gstAmount : 0)),
  };
}

/** Unpaid = invoice total − TDS withheld − payments applied. */
function calcPaymentState(totalAmount: number, tdsAmount: number, payments: { amount: number }[]) {
  const payable = round2(totalAmount - tdsAmount);
  const paidAmount = round2(payments.reduce((sum, p) => sum + p.amount, 0));
  if (paidAmount > payable + 0.01) {
    throw new ExpenseError(
      400,
      `Payments (₹${paidAmount.toFixed(2)}) exceed the amount payable to the vendor (₹${payable.toFixed(2)})`,
    );
  }
  const unpaidAmount = round2(Math.max(payable - paidAmount, 0));
  const paymentStatus: PaymentStatus = paidAmount <= 0 ? "unpaid" : unpaidAmount <= 0 ? "paid" : "partial";
  return { paidAmount, unpaidAmount, paymentStatus };
}

// ── Expenses ──

export interface ExpensePaymentInput {
  _id?: string;
  amount: number;
  mode: PaymentMode;
  sourceAccount?: string;
  /** YYYY-MM-DD */
  date: string;
  utr?: string;
  reconciled?: boolean;
}

export interface ExpenseInput extends AmountInput {
  category: string;
  /** YYYY-MM-DD */
  date: string;
  /** YYYY-MM; defaults to the month of `date` */
  accountingPeriod?: string;
  costCenter?: string | null;
  officeLocation?: string;
  description: string;
  vendor: string;
  invoiceNumber?: string;
  /** YYYY-MM-DD */
  invoiceDate?: string | null;
  vendorGstin?: string;
  tdsSection?: string;
  accountingType?: AccountingType;
  payments?: ExpensePaymentInput[];
  remark?: string;
  /** true submits for approval; otherwise it is saved as a draft */
  submit?: boolean;
}

export interface ExpenseFiles {
  /** New bill: replaces the current one. `null` removes it, `undefined` keeps it. */
  attachment?: IExpenseAttachment | null;
  addDocuments?: IExpenseAttachment[];
  removeDocumentIds?: string[];
}

function toPayment(p: ExpensePaymentInput) {
  return {
    ...(p._id && mongoose.isValidObjectId(p._id) ? { _id: new mongoose.Types.ObjectId(p._id) } : {}),
    amount: round2(p.amount),
    mode: p.mode,
    sourceAccount: p.sourceAccount ?? "",
    date: toDay(p.date),
    utr: p.utr ?? "",
    reconciled: Boolean(p.reconciled),
  };
}

async function assertRefsExist(data: ExpenseInput) {
  const [category, costCenter] = await Promise.all([
    ExpenseCategory.exists({ _id: data.category }),
    data.costCenter ? CostCenter.exists({ _id: data.costCenter }) : true,
  ]);
  if (!category) throw new ExpenseError(400, "Category not found");
  if (!costCenter) throw new ExpenseError(400, "Cost center not found");
}

/** Every field the form owns, with amounts and payment state recalculated. */
function buildExpenseFields(data: ExpenseInput) {
  const amounts = calcExpenseAmounts(data);
  const payments = (data.payments ?? []).map(toPayment);
  const status: ExpenseStatus = data.submit ? "pending_approval" : "draft";

  return {
    category: data.category,
    date: toDay(data.date),
    accountingPeriod: data.accountingPeriod || data.date.slice(0, 7),
    costCenter: data.costCenter || null,
    officeLocation: data.officeLocation ?? "",
    description: data.description,
    vendor: data.vendor,
    invoiceNumber: data.invoiceNumber ?? "",
    invoiceDate: data.invoiceDate ? toDay(data.invoiceDate) : null,
    vendorGstin: (data.vendorGstin ?? "").toUpperCase(),
    ...amounts,
    tdsSection: amounts.tdsApplicable ? (data.tdsSection ?? "") : "",
    accountingType: data.accountingType ?? "operating_expense",
    payments,
    ...calcPaymentState(amounts.totalAmount, amounts.tdsAmount, payments),
    remark: data.remark ?? "",
    status,
    submittedAt: status === "pending_approval" ? new Date() : null,
    // A fresh save always clears any earlier rejection and ITC check
    approvalComment: "",
    itcVerified: false,
    itcVerifiedAt: null,
    itcVerifiedBy: "",
  };
}

const POPULATE = [
  { path: "category", select: "name" },
  { path: "costCenter", select: "name location" },
  { path: "createdBy", select: "name email" },
];

export async function getExpense(id: string) {
  const expense = await Expense.findById(id).populate(POPULATE).select("-__v").lean();
  if (!expense) throw new ExpenseError(404, "Expense not found");
  return expense;
}

/** Looks up an expense's bill. */
export async function getExpenseAttachment(id: string): Promise<IExpenseAttachment> {
  const expense = await Expense.findById(id).select("attachment").lean();
  if (!expense) throw new ExpenseError(404, "Expense not found");
  if (!expense.attachment) throw new ExpenseError(404, "This expense has no attachment");
  return expense.attachment;
}

/** Looks up one supporting document. */
export async function getExpenseDocument(id: string, documentId: string): Promise<IExpenseAttachment> {
  const expense = await Expense.findById(id).select("documents").lean();
  if (!expense) throw new ExpenseError(404, "Expense not found");
  const doc = expense.documents.find((d) => d._id.toString() === documentId);
  if (!doc) throw new ExpenseError(404, "Document not found");
  return doc;
}

export interface ListExpensesOptions {
  page?: number;
  limit?: number;
  category?: string;
  costCenter?: string;
  status?: string;
  accountingType?: string;
  paymentStatus?: string;
  dateFrom?: string;
  dateTo?: string;
  search?: string;
}

export async function listExpenses(opts: ListExpensesOptions) {
  const page = opts.page ?? 1;
  const limit = opts.limit ?? 20;

  const filter: Record<string, unknown> = {};
  if (opts.category) filter.category = new mongoose.Types.ObjectId(opts.category);
  if (opts.costCenter) filter.costCenter = new mongoose.Types.ObjectId(opts.costCenter);
  if (opts.status) filter.status = opts.status;
  if (opts.accountingType) filter.accountingType = opts.accountingType;
  if (opts.paymentStatus) filter.paymentStatus = opts.paymentStatus;
  if (opts.dateFrom || opts.dateTo) {
    filter.date = {
      ...(opts.dateFrom ? { $gte: toDay(opts.dateFrom) } : {}),
      ...(opts.dateTo ? { $lte: toDay(opts.dateTo) } : {}),
    };
  }
  if (opts.search) {
    const rx = new RegExp(escapeRegex(opts.search.trim()), "i");
    filter.$or = [
      { expenseId: rx },
      { description: rx },
      { vendor: rx },
      { invoiceNumber: rx },
      { vendorGstin: rx },
      { approvedBy: rx },
      { remark: rx },
    ];
  }

  const [total, expenses, [summary]] = await Promise.all([
    Expense.countDocuments(filter),
    Expense.find(filter)
      .sort({ date: -1, createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .populate(POPULATE)
      .select("-__v")
      .lean(),
    Expense.aggregate<{ amount: number; gstAmount: number; totalAmount: number; unpaidAmount: number }>([
      { $match: filter },
      {
        $group: {
          _id: null,
          amount: { $sum: "$amount" },
          gstAmount: { $sum: "$gstAmount" },
          totalAmount: { $sum: "$totalAmount" },
          unpaidAmount: { $sum: "$unpaidAmount" },
        },
      },
    ]),
  ]);

  return {
    expenses,
    summary: {
      count: total,
      amount: round2(summary?.amount ?? 0),
      gstAmount: round2(summary?.gstAmount ?? 0),
      totalAmount: round2(summary?.totalAmount ?? 0),
      unpaidAmount: round2(summary?.unpaidAmount ?? 0),
    },
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) || 1 } as Pagination,
  };
}

/** `_id` is pre-generated by the controller so attachment keys can use it. */
export async function createExpense(
  data: ExpenseInput,
  adminId: string,
  _id: mongoose.Types.ObjectId,
  files: ExpenseFiles,
) {
  await assertRefsExist(data);

  const expense = await Expense.create({
    _id,
    expenseId: await generateExpenseId(),
    ...buildExpenseFields(data),
    attachment: files.attachment ?? null,
    documents: files.addDocuments ?? [],
    createdBy: adminId,
    updatedBy: adminId,
  });
  return getExpense(expense._id.toString());
}

/** Posted expenses are locked; reopen them first. */
export async function updateExpense(id: string, data: ExpenseInput, adminId: string, files: ExpenseFiles) {
  const expense = await Expense.findById(id);
  if (!expense) throw new ExpenseError(404, "Expense not found");
  if (!EDITABLE.includes(expense.status)) {
    throw new ExpenseError(400, "Posted expenses can't be edited. Reopen it first.");
  }
  await assertRefsExist(data);

  const removeIds = new Set(files.removeDocumentIds ?? []);
  const documents = [
    ...expense.documents.filter((d) => !removeIds.has(d._id.toString())),
    ...(files.addDocuments ?? []),
  ];

  expense.set({
    ...buildExpenseFields(data),
    ...(files.attachment !== undefined ? { attachment: files.attachment } : {}),
    documents,
    updatedBy: adminId,
  });
  await expense.save();
  return getExpense(id);
}

export async function deleteExpense(id: string) {
  const expense = await Expense.findById(id);
  if (!expense) throw new ExpenseError(404, "Expense not found");
  if (!EDITABLE.includes(expense.status)) {
    throw new ExpenseError(400, "Posted expenses can't be deleted. Reopen it first.");
  }
  await expense.deleteOne();
  return expense;
}

// ── Payments ──

const plainPayment = (p: IExpensePayment): IExpensePayment => ({
  _id: p._id,
  amount: p.amount,
  mode: p.mode,
  sourceAccount: p.sourceAccount,
  date: p.date,
  utr: p.utr,
  reconciled: p.reconciled,
});

/** Records a payment against an existing bill (any status except rejected). */
export async function addExpensePayment(id: string, input: ExpensePaymentInput, adminId: string) {
  const expense = await Expense.findById(id);
  if (!expense) throw new ExpenseError(404, "Expense not found");
  if (expense.status === "rejected") throw new ExpenseError(400, "Can't record a payment on a rejected expense");

  const payments = [...expense.payments.map(plainPayment), toPayment(input)];
  expense.set({
    payments,
    ...calcPaymentState(expense.totalAmount, expense.tdsAmount, payments),
    updatedBy: adminId,
  });
  await expense.save();
  return getExpense(id);
}

export async function removeExpensePayment(id: string, paymentId: string, adminId: string) {
  const expense = await Expense.findById(id);
  if (!expense) throw new ExpenseError(404, "Expense not found");

  const payments = expense.payments.filter((p) => p._id.toString() !== paymentId).map(plainPayment);
  if (payments.length === expense.payments.length) throw new ExpenseError(404, "Payment not found");

  expense.set({
    payments,
    ...calcPaymentState(expense.totalAmount, expense.tdsAmount, payments),
    updatedBy: adminId,
  });
  await expense.save();
  return getExpense(id);
}

export async function setPaymentReconciled(id: string, paymentId: string, reconciled: boolean, adminId: string) {
  const expense = await Expense.findById(id);
  if (!expense) throw new ExpenseError(404, "Expense not found");
  const payment = expense.payments.find((p) => p._id.toString() === paymentId);
  if (!payment) throw new ExpenseError(404, "Payment not found");

  payment.reconciled = reconciled;
  expense.updatedBy = new mongoose.Types.ObjectId(adminId);
  await expense.save();
  return getExpense(id);
}

// ── Approval workflow ──

export const WORKFLOW_ACTIONS = ["submit", "approve", "reject", "reopen"] as const;
export type WorkflowAction = (typeof WORKFLOW_ACTIONS)[number];

/** Which status each action may start from, and where it leads. */
const TRANSITIONS: Record<WorkflowAction, { from: ExpenseStatus[]; to: ExpenseStatus }> = {
  submit: { from: ["draft", "rejected"], to: "pending_approval" },
  approve: { from: ["pending_approval"], to: "posted" },
  reject: { from: ["pending_approval"], to: "rejected" },
  reopen: { from: ["posted"], to: "draft" },
};

export async function runExpenseWorkflow(
  id: string,
  action: WorkflowAction,
  actorId: string,
  comment = "",
): Promise<{ expense: IExpense; from: ExpenseStatus }> {
  const expense = await Expense.findById(id);
  if (!expense) throw new ExpenseError(404, "Expense not found");

  const { from, to } = TRANSITIONS[action];
  if (!from.includes(expense.status)) {
    throw new ExpenseError(400, `Can't ${action} an expense that is ${expense.status.replace("_", " ")}`);
  }
  if (action === "reject" && !comment.trim()) throw new ExpenseError(400, "Give a reason for rejecting");

  const previous = expense.status;
  expense.status = to;
  expense.updatedBy = new mongoose.Types.ObjectId(actorId);

  if (action === "submit") {
    expense.submittedAt = new Date();
    expense.approvalComment = "";
  } else if (action === "approve") {
    const actor = await User.findById(actorId).select("name email").lean();
    expense.approvedBy = actor?.name || actor?.email || "";
    expense.approvedById = new mongoose.Types.ObjectId(actorId);
    expense.approvedAt = new Date();
    expense.approvalComment = comment.trim();
  } else if (action === "reject") {
    expense.approvalComment = comment.trim();
  } else {
    expense.approvedBy = "";
    expense.approvedById = null;
    expense.approvedAt = null;
    expense.approvalComment = comment.trim();
  }

  await expense.save();
  return { expense, from: previous };
}

// ── Duplicate check ──

/**
 * Strong match: same vendor GSTIN + invoice number.
 * Weak match: same vendor name + invoice total + expense date.
 */
export async function findDuplicateExpenses(opts: {
  vendorGstin?: string;
  invoiceNumber?: string;
  vendor?: string;
  totalAmount?: number;
  date?: string;
  excludeId?: string;
}) {
  const or: Record<string, unknown>[] = [];
  if (opts.vendorGstin && opts.invoiceNumber) {
    or.push({
      vendorGstin: opts.vendorGstin.toUpperCase(),
      invoiceNumber: new RegExp(`^${escapeRegex(opts.invoiceNumber.trim())}$`, "i"),
    });
  }
  if (opts.vendor && opts.totalAmount && opts.date) {
    or.push({
      vendor: new RegExp(`^${escapeRegex(opts.vendor.trim())}$`, "i"),
      totalAmount: round2(opts.totalAmount),
      date: toDay(opts.date),
    });
  }
  if (or.length === 0) return { duplicates: [] };

  const duplicates = await Expense.find({
    $or: or,
    status: { $ne: "rejected" },
    ...(opts.excludeId ? { _id: { $ne: new mongoose.Types.ObjectId(opts.excludeId) } } : {}),
  })
    .select("expenseId vendor invoiceNumber vendorGstin totalAmount date status")
    .limit(10)
    .lean();
  return { duplicates };
}

// ── Overview dashboard ──

/** Current Indian financial year (April–March) as YYYY-MM bounds. */
function currentFinancialYear() {
  const now = new Date();
  const year = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
  return { from: `${year}-04`, to: `${year + 1}-03` };
}

/** Last calendar day of a YYYY-MM month, as UTC midnight. */
const monthEnd = (ym: string) => {
  const [y, m] = ym.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0));
};

/**
 * Bills are picked by expense date (any day range; no range = all time) and
 * charted by accounting period, never by payment date, so a bill dated in
 * October and paid in November stays an October expense. Cash/bank paid use
 * the payment date. Unpaid bills and pending approvals are as of today,
 * whatever the range.
 */
export async function getExpenseOverview(opts: { dateFrom?: string; dateTo?: string }) {
  const dayRange =
    opts.dateFrom || opts.dateTo
      ? {
          ...(opts.dateFrom ? { $gte: toDay(opts.dateFrom) } : {}),
          ...(opts.dateTo ? { $lte: toDay(opts.dateTo) } : {}),
        }
      : null;
  const inPeriod = dayRange ? { date: dayRange } : {};
  const posted = { ...inPeriod, status: "posted" };

  const sumIf = (cond: unknown, field: string) => ({ $sum: { $cond: [cond, `$${field}`, 0] } });
  const isPosted = { $eq: ["$status", "posted"] };
  const typeIs = (t: AccountingType) => ({ $and: [isPosted, { $eq: ["$accountingType", t] }] });

  const [totals, payments, unpaid, pendingApprovals, trend, byCategory, alerts] = await Promise.all([
    Expense.aggregate([
      { $match: { ...inPeriod, status: { $in: RECORDED } } },
      {
        $group: {
          _id: null,
          totalBills: { $sum: "$totalAmount" },
          billCount: { $sum: 1 },
          operatingExpenses: sumIf(typeIs("operating_expense"), "bookedAmount"),
          capitalPurchases: sumIf(typeIs("fixed_asset"), "bookedAmount"),
          otherAssets: sumIf({ $and: [isPosted, { $in: ["$accountingType", OTHER_ASSET_TYPES] }] }, "bookedAmount"),
          inputGst: sumIf(isPosted, "gstAmount"),
          eligibleItc: sumIf({ $and: [isPosted, "$itcEligible"] }, "gstAmount"),
          tdsDeducted: sumIf(isPosted, "tdsAmount"),
        },
      },
    ]),
    Expense.aggregate<{ _id: PaymentMode; total: number }>([
      { $match: { status: "posted" } },
      { $unwind: "$payments" },
      ...(dayRange ? [{ $match: { "payments.date": dayRange } }] : []),
      { $group: { _id: "$payments.mode", total: { $sum: "$payments.amount" } } },
    ]),
    Expense.aggregate<{ total: number; count: number }>([
      { $match: { status: "posted", unpaidAmount: { $gt: 0 } } },
      { $group: { _id: null, total: { $sum: "$unpaidAmount" }, count: { $sum: 1 } } },
    ]),
    Expense.countDocuments({ status: "pending_approval" }),
    Expense.aggregate<{ _id: { period: string; type: AccountingType }; total: number }>([
      { $match: posted },
      { $group: { _id: { period: "$accountingPeriod", type: "$accountingType" }, total: { $sum: "$bookedAmount" } } },
    ]),
    Expense.aggregate<{ _id: mongoose.Types.ObjectId; name: string; total: number; count: number }>([
      { $match: { ...posted, accountingType: "operating_expense" } },
      { $group: { _id: "$category", total: { $sum: "$bookedAmount" }, count: { $sum: 1 } } },
      { $sort: { total: -1 } },
      { $limit: 8 },
      { $lookup: { from: "demo_panel_expense_categories", localField: "_id", foreignField: "_id", as: "cat" } },
      { $project: { total: 1, count: 1, name: { $ifNull: [{ $arrayElemAt: ["$cat.name", 0] }, "Uncategorised"] } } },
    ]),
    Promise.all([
      Expense.countDocuments({ ...inPeriod, status: { $in: RECORDED }, attachment: null }),
      Expense.countDocuments({ status: "draft" }),
      Expense.countDocuments({ status: "rejected" }),
      Expense.aggregate<{ count: number }>([
        { $match: { status: "posted" } },
        { $unwind: "$payments" },
        { $match: { "payments.reconciled": false } },
        { $count: "count" },
      ]),
    ]),
  ]);

  const t = totals[0] ?? {};
  const paidBy = new Map(payments.map((p) => [p._id, p.total]));

  // One row per month from the first to the last, so the chart has no gaps
  const found = trend.map((r) => r._id.period).sort();
  const firstMonth = [opts.dateFrom?.slice(0, 7), found[0]].filter(Boolean).sort()[0];
  const lastMonth = [opts.dateTo?.slice(0, 7), found[found.length - 1]].filter(Boolean).sort().reverse()[0];
  const months: string[] = [];
  if (firstMonth && lastMonth) {
    for (let d = toDay(`${firstMonth}-01`); d <= monthEnd(lastMonth); d.setUTCMonth(d.getUTCMonth() + 1)) {
      months.push(d.toISOString().slice(0, 7));
    }
  }
  const trendRows = months.map((period) => {
    const row = { period, operating: 0, capital: 0, other: 0 };
    for (const r of trend.filter((x) => x._id.period === period)) {
      if (r._id.type === "operating_expense") row.operating += r.total;
      else if (r._id.type === "fixed_asset") row.capital += r.total;
      else row.other += r.total;
    }
    return { period, operating: round2(row.operating), capital: round2(row.capital), other: round2(row.other) };
  });

  const [missingBill, drafts, rejected, unreconciled] = alerts;

  return {
    range: { dateFrom: opts.dateFrom ?? null, dateTo: opts.dateTo ?? null },
    stats: {
      totalBills: round2(t.totalBills ?? 0),
      billCount: t.billCount ?? 0,
      operatingExpenses: round2(t.operatingExpenses ?? 0),
      capitalPurchases: round2(t.capitalPurchases ?? 0),
      otherAssets: round2(t.otherAssets ?? 0),
      unpaidVendorBills: round2(unpaid[0]?.total ?? 0),
      unpaidBillCount: unpaid[0]?.count ?? 0,
      pendingApprovals,
      inputGst: round2(t.inputGst ?? 0),
      eligibleItc: round2(t.eligibleItc ?? 0),
      tdsDeducted: round2(t.tdsDeducted ?? 0),
      cashPaid: round2(paidBy.get("cash") ?? 0),
      bankPaid: round2(paidBy.get("online") ?? 0),
    },
    trend: trendRows,
    byCategory: byCategory.map((c) => ({ name: c.name, total: round2(c.total), count: c.count })),
    alerts: {
      missingBill,
      drafts,
      rejected,
      unreconciledPayments: unreconciled[0]?.count ?? 0,
    },
  };
}

// ── Shared period helpers ──

function periodRange(opts: { from?: string; to?: string }) {
  const fy = currentFinancialYear();
  const from = opts.from ?? fy.from;
  const to = opts.to ?? fy.to;
  return { from, to, match: { accountingPeriod: { $gte: from, $lte: to } } };
}

const DAY_MS = 24 * 60 * 60 * 1000;

// ── GST & Bills ──

/**
 * Month-wise input GST from posted bills. Eligible ITC is GST on bills marked
 * ITC-eligible; verified ITC is the part already matched with the vendor's
 * filing; blocked GST is GST on bills where ITC is not claimed (it is a cost).
 */
export async function getGstSummary(opts: { from?: string; to?: string }) {
  const { from, to, match } = periodRange(opts);
  const posted = { ...match, status: "posted" };
  const sumIf = (cond: unknown, field: string) => ({ $sum: { $cond: [cond, `$${field}`, 0] } });
  const verified = { $and: ["$itcEligible", { $eq: ["$itcVerified", true] }] };

  const fields = {
    bills: { $sum: 1 },
    taxable: { $sum: "$amount" },
    cgst: { $sum: "$cgst" },
    sgst: { $sum: "$sgst" },
    igst: { $sum: "$igst" },
    gst: { $sum: "$gstAmount" },
    eligibleItc: sumIf("$itcEligible", "gstAmount"),
    verifiedItc: sumIf(verified, "gstAmount"),
    blockedGst: sumIf({ $not: ["$itcEligible"] }, "gstAmount"),
    tds: { $sum: "$tdsAmount" },
  };

  const [months, totals, vendors] = await Promise.all([
    Expense.aggregate([{ $match: posted }, { $group: { _id: "$accountingPeriod", ...fields } }, { $sort: { _id: 1 } }]),
    Expense.aggregate([{ $match: posted }, { $group: { _id: null, ...fields } }]),
    Expense.aggregate([
      { $match: { ...posted, gstAmount: { $gt: 0 } } },
      {
        $group: {
          _id: { $cond: [{ $eq: ["$vendorGstin", ""] }, { $concat: ["no-gstin:", { $toLower: "$vendor" }] }, "$vendorGstin"] },
          vendor: { $first: "$vendor" },
          vendorGstin: { $first: "$vendorGstin" },
          bills: { $sum: 1 },
          taxable: { $sum: "$amount" },
          gst: { $sum: "$gstAmount" },
          eligibleItc: sumIf("$itcEligible", "gstAmount"),
        },
      },
      { $sort: { gst: -1 } },
      { $limit: 20 },
    ]),
  ]);

  type Row = Record<string, number | string>;
  const round = (r: Row) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === "number" ? round2(v) : v]));
  const t = totals[0] ?? {};

  return {
    period: { from, to },
    totals: round({
      bills: t.bills ?? 0,
      taxable: t.taxable ?? 0,
      cgst: t.cgst ?? 0,
      sgst: t.sgst ?? 0,
      igst: t.igst ?? 0,
      gst: t.gst ?? 0,
      eligibleItc: t.eligibleItc ?? 0,
      verifiedItc: t.verifiedItc ?? 0,
      blockedGst: t.blockedGst ?? 0,
      tds: t.tds ?? 0,
    }),
    months: months.map(({ _id, ...r }) => round({ period: _id, ...r })),
    vendors: vendors.map(({ _id, ...r }) => round(r)),
  };
}

export const GST_BILL_FLAGS = ["missing_gstin", "missing_invoice", "missing_bill", "itc_unverified", "itc_without_gstin"] as const;
export type GstBillFlag = (typeof GST_BILL_FLAGS)[number];

const GST_FLAG_FILTERS: Record<GstBillFlag, Record<string, unknown>> = {
  missing_gstin: { vendorGstin: "" },
  missing_invoice: { invoiceNumber: "" },
  missing_bill: { attachment: null },
  itc_unverified: { itcEligible: true, itcVerified: { $ne: true } },
  itc_without_gstin: { itcEligible: true, vendorGstin: "" },
};

function gstFlagsOf(e: { vendorGstin: string; invoiceNumber: string; attachment: unknown; itcEligible: boolean; itcVerified?: boolean }) {
  const flags: GstBillFlag[] = [];
  if (!e.vendorGstin) flags.push("missing_gstin");
  if (!e.invoiceNumber) flags.push("missing_invoice");
  if (!e.attachment) flags.push("missing_bill");
  if (e.itcEligible && !e.itcVerified) flags.push("itc_unverified");
  if (e.itcEligible && !e.vendorGstin) flags.push("itc_without_gstin");
  return flags;
}

/** Bills that carry GST (submitted or posted), with their compliance flags. */
export async function listGstBills(opts: { from?: string; to?: string; flag?: GstBillFlag; page?: number; limit?: number }) {
  const { match } = periodRange(opts);
  const page = opts.page ?? 1;
  const limit = opts.limit ?? 20;
  const base = { ...match, status: { $in: RECORDED }, gstAmount: { $gt: 0 } };
  const filter = opts.flag ? { ...base, ...GST_FLAG_FILTERS[opts.flag] } : base;

  const [total, bills, ...flagCounts] = await Promise.all([
    Expense.countDocuments(filter),
    Expense.find(filter)
      .sort({ accountingPeriod: -1, date: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .populate(POPULATE)
      .select("-__v")
      .lean(),
    ...GST_BILL_FLAGS.map((f) => Expense.countDocuments({ ...base, ...GST_FLAG_FILTERS[f] })),
  ]);

  return {
    bills: bills.map((b) => ({ ...b, flags: gstFlagsOf(b) })),
    flagCounts: Object.fromEntries(GST_BILL_FLAGS.map((f, i) => [f, flagCounts[i]])) as Record<GstBillFlag, number>,
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) || 1 } as Pagination,
  };
}

/** Marks a posted bill's ITC as checked (or unchecked) against the vendor's filing. */
export async function setItcVerified(id: string, verified: boolean, actorId: string) {
  const expense = await Expense.findById(id);
  if (!expense) throw new ExpenseError(404, "Expense not found");
  if (!expense.itcEligible || expense.gstAmount <= 0) throw new ExpenseError(400, "This bill has no ITC claimed");
  if (expense.status !== "posted") throw new ExpenseError(400, "Only posted bills can be ITC-verified");

  const actor = verified ? await User.findById(actorId).select("name email").lean() : null;
  expense.itcVerified = verified;
  expense.itcVerifiedAt = verified ? new Date() : null;
  expense.itcVerifiedBy = verified ? actor?.name || actor?.email || "" : "";
  expense.updatedBy = new mongoose.Types.ObjectId(actorId);
  await expense.save();
  return getExpense(id);
}

// ── Reports ──

export const REPORT_GROUPS = ["month", "year", "vendor", "category", "costCenter", "accountingType"] as const;
export type ReportGroup = (typeof REPORT_GROUPS)[number];

const ACCOUNTING_TYPE_LABELS: Record<AccountingType, string> = {
  operating_expense: "Operating expense",
  fixed_asset: "Fixed asset",
  refundable_deposit: "Refundable deposit",
  prepaid_expense: "Prepaid expense",
  vendor_advance: "Vendor advance",
  other: "Other",
};

/** Indian financial year start for a YYYY-MM period: 2026-11 → 2026, 2027-02 → 2026. */
const fyExpr = {
  $let: {
    vars: {
      y: { $toInt: { $substrBytes: ["$accountingPeriod", 0, 4] } },
      m: { $toInt: { $substrBytes: ["$accountingPeriod", 5, 2] } },
    },
    in: { $cond: [{ $gte: ["$$m", 4] }, "$$y", { $subtract: ["$$y", 1] }] },
  },
};

const GROUP_KEYS: Record<ReportGroup, unknown> = {
  month: "$accountingPeriod",
  year: fyExpr,
  vendor: { $toLower: "$vendor" },
  category: "$category",
  costCenter: "$costCenter",
  accountingType: "$accountingType",
};

export interface ReportOptions {
  groupBy?: ReportGroup;
  from?: string;
  to?: string;
  /** "posted" (default) or "all" (submitted + posted) */
  scope?: "posted" | "all";
}

interface ReportTotals {
  count: number;
  taxable: number;
  gst: number;
  total: number;
  booked: number;
  paid: number;
  unpaid: number;
  tds: number;
}

export async function getExpenseReport(opts: ReportOptions) {
  const groupBy = opts.groupBy ?? "month";
  const { from, to, match } = periodRange(opts);
  const status = opts.scope === "all" ? { $in: RECORDED } : "posted";

  const raw = await Expense.aggregate<ReportTotals & { _id: unknown; vendor?: string }>([
    { $match: { ...match, status } },
    {
      $group: {
        _id: GROUP_KEYS[groupBy],
        vendor: { $first: "$vendor" },
        count: { $sum: 1 },
        taxable: { $sum: "$amount" },
        gst: { $sum: "$gstAmount" },
        total: { $sum: "$totalAmount" },
        booked: { $sum: "$bookedAmount" },
        paid: { $sum: "$paidAmount" },
        unpaid: { $sum: "$unpaidAmount" },
        tds: { $sum: "$tdsAmount" },
      },
    },
  ]);

  // Resolve names for id-keyed groups
  const names = new Map<string, string>();
  if (groupBy === "category" || groupBy === "costCenter") {
    const ids = raw.map((r) => r._id).filter(Boolean) as mongoose.Types.ObjectId[];
    const docs =
      groupBy === "category"
        ? await ExpenseCategory.find({ _id: { $in: ids } }).select("name").lean()
        : await CostCenter.find({ _id: { $in: ids } }).select("name").lean();
    for (const d of docs) names.set(d._id.toString(), d.name);
  }

  const labelOf = (r: (typeof raw)[number]) => {
    switch (groupBy) {
      case "month":
        return String(r._id);
      case "year":
        return `FY ${r._id}-${String((Number(r._id) + 1) % 100).padStart(2, "0")}`;
      case "vendor":
        return r.vendor ?? String(r._id);
      case "accountingType":
        return ACCOUNTING_TYPE_LABELS[r._id as AccountingType] ?? String(r._id);
      default:
        return r._id ? (names.get(String(r._id)) ?? "Deleted") : groupBy === "costCenter" ? "No cost center" : "Uncategorised";
    }
  };

  const keys = ["count", "taxable", "gst", "total", "booked", "paid", "unpaid", "tds"] as const;
  const rows = raw
    .map((r) => ({
      key: String(r._id ?? "none"),
      label: labelOf(r),
      ...(Object.fromEntries(keys.map((k) => [k, k === "count" ? r[k] : round2(r[k])])) as unknown as ReportTotals),
    }))
    .sort((a, b) => (groupBy === "month" || groupBy === "year" ? a.key.localeCompare(b.key) : b.total - a.total));

  const totals = rows.reduce<ReportTotals>(
    (t, r) => {
      for (const k of keys) t[k] = round2(t[k] + r[k]);
      return t;
    },
    { count: 0, taxable: 0, gst: 0, total: 0, booked: 0, paid: 0, unpaid: 0, tds: 0 },
  );

  return { groupBy, period: { from, to }, rows, totals };
}

const GROUP_HEADINGS: Record<ReportGroup, string> = {
  month: "Month",
  year: "Financial year",
  vendor: "Vendor",
  category: "Category",
  costCenter: "Cost center",
  accountingType: "Accounting type",
};

export async function exportExpenseReportCsv(opts: ReportOptions) {
  const report = await getExpenseReport(opts);
  const header = [GROUP_HEADINGS[report.groupBy], "Bills", "Taxable", "GST", "Invoice total", "Booked", "TDS", "Paid", "Unpaid"];
  const line = (label: string, r: ReportTotals) => [label, r.count, r.taxable, r.gst, r.total, r.booked, r.tds, r.paid, r.unpaid];
  return toCsv([header, ...report.rows.map((r) => line(r.label, r)), line("Total", report.totals)]);
}

/** Line-level register export for the same period. */
export async function exportExpenseRegisterCsv(opts: ReportOptions) {
  const { match } = periodRange(opts);
  const status = opts.scope === "all" ? { $in: RECORDED } : "posted";
  const rows = await Expense.find({ ...match, status }).sort({ accountingPeriod: 1, date: 1 }).populate(POPULATE).lean();

  const header = [
    "Expense ID", "Status", "Expense date", "Period", "Vendor", "Vendor GSTIN", "Invoice no.", "Invoice date",
    "Description", "Category", "Cost center", "Type", "Taxable", "CGST", "SGST", "IGST", "GST", "Other charges",
    "Discount", "Invoice total", "ITC eligible", "TDS section", "TDS", "Booked", "Paid", "Unpaid", "Payment status", "Approved by",
  ];
  const ymd = (d: Date | null | undefined) => (d ? new Date(d).toISOString().slice(0, 10) : "");
  const nameOf = (ref: unknown) => (ref as { name?: string } | null)?.name ?? "";

  return toCsv([
    header,
    ...rows.map((e) => [
      e.expenseId, e.status, ymd(e.date), e.accountingPeriod, e.vendor, e.vendorGstin, e.invoiceNumber, ymd(e.invoiceDate),
      e.description, nameOf(e.category), nameOf(e.costCenter), ACCOUNTING_TYPE_LABELS[e.accountingType],
      e.amount, e.cgst, e.sgst, e.igst, e.gstAmount, e.otherCharges, e.discount, e.totalAmount,
      e.itcEligible ? "Yes" : "No", e.tdsSection, e.tdsAmount, e.bookedAmount, e.paidAmount, e.unpaidAmount, e.paymentStatus, e.approvedBy,
    ]),
  ]);
}

// ── Exceptions (CFO verification) ──

export const EXCEPTION_TYPES = [
  "missing_bill",
  "duplicate",
  "missing_gstin",
  "missing_invoice",
  "unreconciled",
  "overdue_unpaid",
  "stale_approval",
  "other_classification",
] as const;
export type ExceptionType = (typeof EXCEPTION_TYPES)[number];

/** Unpaid posted bills older than this are overdue. */
const OVERDUE_DAYS = 30;
/** Submissions waiting longer than this are stale. */
const STALE_APPROVAL_DAYS = 7;

/** Expense ids that share a vendor GSTIN + invoice number with another live expense. */
async function duplicateIds() {
  const groups = await Expense.aggregate<{ ids: mongoose.Types.ObjectId[] }>([
    { $match: { status: { $ne: "rejected" }, vendorGstin: { $ne: "" }, invoiceNumber: { $ne: "" } } },
    { $group: { _id: { g: "$vendorGstin", i: { $toLower: "$invoiceNumber" } }, ids: { $push: "$_id" }, n: { $sum: 1 } } },
    { $match: { n: { $gt: 1 } } },
  ]);
  return groups.flatMap((g) => g.ids);
}

async function exceptionFilter(type: ExceptionType): Promise<Record<string, unknown>> {
  const now = Date.now();
  switch (type) {
    case "missing_bill":
      return { status: { $in: RECORDED }, attachment: null };
    case "duplicate":
      return { _id: { $in: await duplicateIds() } };
    case "missing_gstin":
      return { status: { $in: RECORDED }, gstAmount: { $gt: 0 }, vendorGstin: "" };
    case "missing_invoice":
      return { status: { $in: RECORDED }, gstAmount: { $gt: 0 }, invoiceNumber: "" };
    case "unreconciled":
      return { status: "posted", payments: { $elemMatch: { reconciled: false } } };
    case "overdue_unpaid":
      return { status: "posted", unpaidAmount: { $gt: 0 }, date: { $lt: new Date(now - OVERDUE_DAYS * DAY_MS) } };
    case "stale_approval":
      return { status: "pending_approval", submittedAt: { $lt: new Date(now - STALE_APPROVAL_DAYS * DAY_MS) } };
    case "other_classification":
      return { status: { $in: RECORDED }, accountingType: "other" };
  }
}

export async function getExpenseExceptions(opts: { type?: ExceptionType; page?: number; limit?: number }) {
  const type = opts.type ?? "missing_bill";
  const page = opts.page ?? 1;
  const limit = opts.limit ?? 20;

  const filters = await Promise.all(EXCEPTION_TYPES.map(exceptionFilter));
  const counts = await Promise.all(filters.map((f) => Expense.countDocuments(f)));
  const index = EXCEPTION_TYPES.indexOf(type);

  const items = await Expense.find(filters[index])
    .sort(type === "duplicate" ? { vendorGstin: 1, invoiceNumber: 1, date: 1 } : { date: -1 })
    .skip((page - 1) * limit)
    .limit(limit)
    .populate(POPULATE)
    .select("-__v")
    .lean();

  return {
    type,
    counts: Object.fromEntries(EXCEPTION_TYPES.map((t, i) => [t, counts[i]])) as Record<ExceptionType, number>,
    items,
    pagination: { page, limit, total: counts[index], totalPages: Math.ceil(counts[index] / limit) || 1 } as Pagination,
  };
}

// ── Audit history ──

const EXPENSE_AUDIT_TARGETS: AuditTargetType[] = ["Expense", "ExpenseCategory", "CostCenter"];

export async function listExpenseAudit(opts: {
  page?: number;
  limit?: number;
  action?: string;
  search?: string;
  dateFrom?: string;
  dateTo?: string;
}) {
  const page = opts.page ?? 1;
  const limit = opts.limit ?? 30;
  const filter: Record<string, unknown> = { targetType: { $in: EXPENSE_AUDIT_TARGETS } };
  if (opts.action) filter.action = opts.action;
  if (opts.dateFrom || opts.dateTo) {
    filter.createdAt = {
      ...(opts.dateFrom ? { $gte: toDay(opts.dateFrom) } : {}),
      ...(opts.dateTo ? { $lt: new Date(toDay(opts.dateTo).getTime() + DAY_MS) } : {}),
    };
  }
  if (opts.search) {
    const rx = new RegExp(escapeRegex(opts.search.trim()), "i");
    filter.$or = [{ "metadata.expenseId": rx }, { actorName: rx }, { "metadata.name": rx }];
  }

  const [total, logs, actions] = await Promise.all([
    AdminAuditLog.countDocuments(filter),
    AdminAuditLog.find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .select("actorName actorRole action targetType targetId metadata createdAt")
      .lean(),
    AdminAuditLog.distinct("action", { targetType: { $in: EXPENSE_AUDIT_TARGETS } }),
  ]);

  return {
    logs,
    actions: (actions as string[]).sort(),
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) || 1 } as Pagination,
  };
}

/** Every recorded action on one expense, oldest first. */
export async function getExpenseHistory(id: string) {
  const logs = await AdminAuditLog.find({ targetType: "Expense", targetId: new mongoose.Types.ObjectId(id) })
    .sort({ createdAt: 1 })
    .select("actorName actorRole action metadata createdAt")
    .lean();
  return { logs };
}
