import type { Request, Response } from "express";
import mongoose from "mongoose";
import {
  listExpenseCategories,
  createExpenseCategory,
  updateExpenseCategory,
  deleteExpenseCategory,
  listCostCenters,
  createCostCenter,
  updateCostCenter,
  deleteCostCenter,
  listExpenses,
  getExpense,
  createExpense,
  updateExpense,
  deleteExpense,
  getExpenseAttachment,
  getExpenseDocument,
  addExpensePayment,
  removeExpensePayment,
  setPaymentReconciled,
  runExpenseWorkflow,
  findDuplicateExpenses,
  getExpenseOverview,
  getGstSummary,
  listGstBills,
  setItcVerified,
  getExpenseReport,
  exportExpenseReportCsv,
  exportExpenseRegisterCsv,
  getExpenseExceptions,
  listExpenseAudit,
  getExpenseHistory,
  type ExceptionType,
  type GstBillFlag,
  type ReportGroup,
  type WorkflowAction,
} from "../services/expense.js";
import { uploadDocument, downloadDocument } from "../services/storage.js";
import { MIME_TO_EXT } from "../config/constants.js";
import type { IExpenseAttachment } from "../models/Expense.js";
import { parseQuery, QType } from "../utils/parseQuery.js";
import { recordAudit } from "../utils/auditLog.js";
import { PERMISSIONS } from "../config/permissions.js";

// ── Categories ──

export async function handleListExpenseCategories(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.EXPENSE_VIEW);
  res.json(await listExpenseCategories());
}

export async function handleCreateExpenseCategory(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.EXPENSE_MANAGE);
  const category = await createExpenseCategory(req.body, req.actorId!);
  recordAudit(req, {
    action: "expense.category_create",
    targetType: "ExpenseCategory",
    targetId: category._id,
    metadata: { name: category.name },
  });
  res.status(201).json({ message: "Category created", category });
}

export async function handleUpdateExpenseCategory(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.EXPENSE_MANAGE);
  const category = await updateExpenseCategory(req.params.id, req.body);
  recordAudit(req, {
    action: "expense.category_update",
    targetType: "ExpenseCategory",
    targetId: category._id,
    metadata: req.body,
  });
  res.json({ message: "Category updated", category });
}

export async function handleDeleteExpenseCategory(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.EXPENSE_MANAGE);
  const category = await deleteExpenseCategory(req.params.id);
  recordAudit(req, {
    action: "expense.category_delete",
    targetType: "ExpenseCategory",
    targetId: category._id,
    metadata: { name: category.name },
  });
  res.json({ message: "Category deleted" });
}

// ── Cost centers ──

export async function handleListCostCenters(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.EXPENSE_VIEW);
  res.json(await listCostCenters());
}

export async function handleCreateCostCenter(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.EXPENSE_MANAGE);
  const costCenter = await createCostCenter(req.body, req.actorId!);
  recordAudit(req, {
    action: "expense.cost_center_create",
    targetType: "CostCenter",
    targetId: costCenter._id,
    metadata: { name: costCenter.name },
  });
  res.status(201).json({ message: "Cost center created", costCenter });
}

export async function handleUpdateCostCenter(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.EXPENSE_MANAGE);
  const costCenter = await updateCostCenter(req.params.id, req.body);
  recordAudit(req, {
    action: "expense.cost_center_update",
    targetType: "CostCenter",
    targetId: costCenter._id,
    metadata: req.body,
  });
  res.json({ message: "Cost center updated", costCenter });
}

export async function handleDeleteCostCenter(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.EXPENSE_MANAGE);
  const costCenter = await deleteCostCenter(req.params.id);
  recordAudit(req, {
    action: "expense.cost_center_delete",
    targetType: "CostCenter",
    targetId: costCenter._id,
    metadata: { name: costCenter.name },
  });
  res.json({ message: "Cost center deleted" });
}

// ── Overview & checks ──

export async function handleGetExpenseOverview(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.EXPENSE_VIEW);
  const query = parseQuery(req, { dateFrom: QType.STRING, dateTo: QType.STRING });
  res.json(await getExpenseOverview(query));
}

export async function handleCheckDuplicateExpense(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.EXPENSE_VIEW);
  const query = parseQuery(req, {
    vendorGstin: QType.STRING,
    invoiceNumber: QType.STRING,
    vendor: QType.STRING,
    totalAmount: QType.NUMBER,
    date: QType.STRING,
    excludeId: QType.STRING,
  });
  res.json(await findDuplicateExpenses(query));
}

// ── Expenses ──

type UploadedFiles = { attachment?: Express.Multer.File[]; documents?: Express.Multer.File[] } | undefined;

/** Uploads a bill or supporting document (same key layout as support-ticket attachments). */
async function storeFile(expenseId: string, file: Express.Multer.File): Promise<IExpenseAttachment> {
  const ext = MIME_TO_EXT[file.mimetype] || file.originalname.split(".").pop() || "bin";
  const key = `expenses/${expenseId}/${new mongoose.Types.ObjectId().toString()}.${ext}`;
  await uploadDocument(key, file.buffer, file.mimetype);
  return { url: key, name: file.originalname, contentType: file.mimetype, size: file.size };
}

async function storeUploads(expenseId: string, files: UploadedFiles) {
  const bill = files?.attachment?.[0];
  return {
    attachment: bill ? await storeFile(expenseId, bill) : undefined,
    addDocuments: await Promise.all((files?.documents ?? []).map((f) => storeFile(expenseId, f))),
  };
}

async function sendStoredFile(res: Response, file: IExpenseAttachment) {
  try {
    const { buffer, contentType } = await downloadDocument(file.url);
    res.set({
      "Content-Type": contentType || file.contentType,
      "Content-Disposition": `inline; filename="${file.name}"`,
      "Content-Length": String(buffer.length),
    });
    res.send(buffer);
  } catch {
    res.status(404).json({ error: "File not found" });
  }
}

export async function handleListExpenses(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.EXPENSE_VIEW);
  const query = parseQuery(req, {
    page: QType.NUMBER,
    limit: QType.NUMBER,
    category: QType.STRING,
    costCenter: QType.STRING,
    status: QType.STRING,
    accountingType: QType.STRING,
    paymentStatus: QType.STRING,
    dateFrom: QType.STRING,
    dateTo: QType.STRING,
    search: QType.STRING,
  });
  res.json(await listExpenses(query));
}

export async function handleGetExpense(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.EXPENSE_VIEW);
  res.json({ expense: await getExpense(req.params.id) });
}

export async function handleCreateExpense(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.EXPENSE_MANAGE);
  const id = new mongoose.Types.ObjectId();
  const uploads = await storeUploads(id.toString(), req.files as UploadedFiles);
  const expense = await createExpense(req.body, req.actorId!, id, uploads);
  recordAudit(req, {
    action: "expense.create",
    targetType: "Expense",
    targetId: expense._id,
    metadata: { expenseId: expense.expenseId, totalAmount: expense.totalAmount, status: expense.status },
  });
  res.status(201).json({ message: expense.status === "draft" ? "Draft saved" : "Expense submitted for approval", expense });
}

export async function handleUpdateExpense(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.EXPENSE_MANAGE);
  const { removeAttachment, removeDocumentIds, payments: _payments, ...changes } = req.body;
  const uploads = await storeUploads(req.params.id, req.files as UploadedFiles);
  // New bill replaces the current one; removeAttachment clears it; otherwise it is kept
  const attachment = uploads.attachment ?? (removeAttachment === true ? null : undefined);
  const expense = await updateExpense(req.params.id, req.body, req.actorId!, {
    attachment,
    addDocuments: uploads.addDocuments,
    removeDocumentIds,
  });
  recordAudit(req, {
    action: "expense.update",
    targetType: "Expense",
    targetId: expense._id,
    metadata: { expenseId: expense.expenseId, ...changes, status: expense.status },
  });
  res.json({ message: expense.status === "draft" ? "Draft saved" : "Expense submitted for approval", expense });
}

export async function handleGetExpenseAttachment(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.EXPENSE_VIEW);
  await sendStoredFile(res, await getExpenseAttachment(req.params.id));
}

export async function handleGetExpenseDocument(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.EXPENSE_VIEW);
  await sendStoredFile(res, await getExpenseDocument(req.params.id, req.params.documentId));
}

export async function handleDeleteExpense(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.EXPENSE_MANAGE);
  const expense = await deleteExpense(req.params.id);
  recordAudit(req, {
    action: "expense.delete",
    targetType: "Expense",
    targetId: expense._id,
    metadata: { expenseId: expense.expenseId, totalAmount: expense.totalAmount },
  });
  res.json({ message: "Expense deleted" });
}

// ── Payments ──

export async function handleAddExpensePayment(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.EXPENSE_MANAGE);
  const expense = await addExpensePayment(req.params.id, req.body, req.actorId!);
  recordAudit(req, {
    action: "expense.payment_add",
    targetType: "Expense",
    targetId: expense._id,
    metadata: { expenseId: expense.expenseId, ...req.body, paymentStatus: expense.paymentStatus },
  });
  res.status(201).json({ message: "Payment recorded", expense });
}

export async function handleRemoveExpensePayment(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.EXPENSE_MANAGE);
  const expense = await removeExpensePayment(req.params.id, req.params.paymentId, req.actorId!);
  recordAudit(req, {
    action: "expense.payment_remove",
    targetType: "Expense",
    targetId: expense._id,
    metadata: { expenseId: expense.expenseId, paymentId: req.params.paymentId },
  });
  res.json({ message: "Payment removed", expense });
}

export async function handleReconcileExpensePayment(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.EXPENSE_MANAGE);
  const expense = await setPaymentReconciled(req.params.id, req.params.paymentId, req.body.reconciled, req.actorId!);
  recordAudit(req, {
    action: "expense.payment_reconcile",
    targetType: "Expense",
    targetId: expense._id,
    metadata: { expenseId: expense.expenseId, paymentId: req.params.paymentId, reconciled: req.body.reconciled },
  });
  res.json({ message: req.body.reconciled ? "Payment reconciled" : "Payment marked unreconciled", expense });
}

// ── Approval workflow ──

const WORKFLOW_MESSAGES: Record<WorkflowAction, string> = {
  submit: "Submitted for approval",
  approve: "Expense approved and posted",
  reject: "Expense rejected",
  reopen: "Expense reopened as a draft",
};

export async function handleExpenseWorkflow(req: Request, res: Response) {
  const action = req.body.action as WorkflowAction;
  req.adminScope!.requirePermission(action === "submit" ? PERMISSIONS.EXPENSE_MANAGE : PERMISSIONS.EXPENSE_APPROVE);
  const { expense, from } = await runExpenseWorkflow(req.params.id, action, req.actorId!, req.body.comment);
  recordAudit(req, {
    action: `expense.${action}`,
    targetType: "Expense",
    targetId: expense._id,
    metadata: { expenseId: expense.expenseId, from, to: expense.status, comment: req.body.comment ?? "" },
  });
  res.json({ message: WORKFLOW_MESSAGES[action], expense: await getExpense(req.params.id) });
}

// ── GST & Bills ──

export async function handleGetGstSummary(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.EXPENSE_VIEW);
  const query = parseQuery(req, { from: QType.STRING, to: QType.STRING });
  res.json(await getGstSummary(query));
}

export async function handleListGstBills(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.EXPENSE_VIEW);
  const query = parseQuery(req, {
    from: QType.STRING,
    to: QType.STRING,
    flag: QType.STRING,
    page: QType.NUMBER,
    limit: QType.NUMBER,
  });
  res.json(await listGstBills({ ...query, flag: query.flag as GstBillFlag | undefined }));
}

export async function handleSetItcVerified(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.EXPENSE_APPROVE);
  const expense = await setItcVerified(req.params.id, req.body.verified, req.actorId!);
  recordAudit(req, {
    action: req.body.verified ? "expense.itc_verify" : "expense.itc_unverify",
    targetType: "Expense",
    targetId: expense._id,
    metadata: { expenseId: expense.expenseId, gstAmount: expense.gstAmount },
  });
  res.json({ message: req.body.verified ? "ITC marked as verified" : "ITC verification removed", expense });
}

// ── Reports ──

function reportQuery(req: Request) {
  const query = parseQuery(req, { groupBy: QType.STRING, from: QType.STRING, to: QType.STRING, scope: QType.STRING });
  return { ...query, groupBy: query.groupBy as ReportGroup | undefined, scope: query.scope as "posted" | "all" | undefined };
}

export async function handleGetExpenseReport(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.EXPENSE_VIEW);
  res.json(await getExpenseReport(reportQuery(req)));
}

export async function handleExportExpenseReport(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.EXPENSE_VIEW);
  const opts = reportQuery(req);
  const csv = await exportExpenseReportCsv(opts);
  res.setHeader("Content-Type", "text/csv");
  res.setHeader("Content-Disposition", `attachment; filename=expense-report-${opts.groupBy ?? "month"}.csv`);
  res.send(csv);
}

export async function handleExportExpenseRegister(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.EXPENSE_VIEW);
  const csv = await exportExpenseRegisterCsv(reportQuery(req));
  res.setHeader("Content-Type", "text/csv");
  res.setHeader("Content-Disposition", "attachment; filename=expense-register.csv");
  res.send(csv);
}

// ── Exceptions ──

export async function handleGetExpenseExceptions(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.EXPENSE_VIEW);
  const query = parseQuery(req, { type: QType.STRING, page: QType.NUMBER, limit: QType.NUMBER });
  res.json(await getExpenseExceptions({ ...query, type: query.type as ExceptionType | undefined }));
}

// ── Audit history ──

export async function handleListExpenseAudit(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.EXPENSE_VIEW);
  const query = parseQuery(req, {
    page: QType.NUMBER,
    limit: QType.NUMBER,
    action: QType.STRING,
    search: QType.STRING,
    dateFrom: QType.STRING,
    dateTo: QType.STRING,
  });
  res.json(await listExpenseAudit(query));
}

export async function handleGetExpenseHistory(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.EXPENSE_VIEW);
  res.json(await getExpenseHistory(req.params.id));
}
