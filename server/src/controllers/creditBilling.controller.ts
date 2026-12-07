import type { Request, Response } from "express";
import {
  createBankAdvance,
  recoverBankAdvanceWithCod,
  createCreditSettlementRazorpayOrder,
  exportCreditStatementsCsv,
  generateCreditStatement,
  generateStatementsForEligibleSellers,
  getAdvanceSellerRegister,
  getCreditBillingStats,
  getCreditSummary,
  getEffectiveCreditSetting,
  listAssignedCreditSummaries,
  listBankAdvances,
  listCreditSettlements,
  listCreditStatements,
  settleStatementFromCodRemittance,
  settleStatementManually,
  updateCreditSetting,
  verifyCreditSettlementRazorpay,
} from "../services/creditBilling.js";
import { CreditStatement } from "../models/CreditBilling.js";
import { recordAudit } from "../utils/auditLog.js";
import { PERMISSIONS } from "../config/permissions.js";

export async function handleGetSellerCreditSetting(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.CREDIT_BILLING_VIEW);
  req.adminScope!.assertCanAccessSeller(req.params.userId);
  const [setting, summary] = await Promise.all([
    getEffectiveCreditSetting(req.params.userId),
    getCreditSummary(req.params.userId),
  ]);
  res.json({ setting, summary });
}

export async function handleUpdateSellerCreditSetting(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.CREDIT_BILLING_MANAGE);
  req.adminScope!.assertCanAccessSeller(req.params.userId);
  const setting = await updateCreditSetting({
    scope: "seller",
    userId: req.params.userId,
    creditLimit: Number(req.body.creditLimit),
    statementFrequency: req.body.statementFrequency,
    statementGenerationDay: Number(req.body.statementGenerationDay),
    creditDueDate: req.body.creditDueDate,
    settlementModes: req.body.settlementModes,
    usageAlertThresholdPercent: Number(req.body.usageAlertThresholdPercent),
    adminId: req.userId!,
  });
  recordAudit(req, {
    action: PERMISSIONS.CREDIT_BILLING_MANAGE,
    targetType: "CreditBillingSetting",
    targetId: setting._id,
    sellerId: req.params.userId,
    metadata: req.body,
  });
  res.json({ message: "Seller credit billing settings saved", setting });
}

export async function handleGetMyCreditSummary(req: Request, res: Response) {
  res.json(await getCreditSummary(req.userId!));
}

export async function handleGetCreditBillingStats(req: Request, res: Response) {
  const scopeSellerIds = req.adminScope?.assignedSellerIds?.map(String);
  const stats = await getCreditBillingStats({
    scopeSellerIds: scopeSellerIds?.length ? scopeSellerIds : undefined,
  });
  res.json({ stats });
}

export async function handleGetAdvanceSellerRegister(req: Request, res: Response) {
  const scopeSellerIds = req.adminScope?.assignedSellerIds?.map(String);
  const result = await getAdvanceSellerRegister({
    scopeSellerIds: scopeSellerIds?.length ? scopeSellerIds : undefined,
  });
  res.json(result);
}

export async function handleCreateBankAdvance(req: Request, res: Response) {
  const advance = await createBankAdvance({
    userId: req.body.userId,
    amount: Number(req.body.amount),
    bankReferenceNumber: req.body.bankReferenceNumber,
    bankName: req.body.bankName,
    ourBankName: req.body.ourBankName,
    notes: req.body.notes,
    adminId: req.userId!,
  });
  res.status(201).json({ message: "Bank advance recorded", advance });
}

export async function handleRecoverBankAdvance(req: Request, res: Response) {
  const result = await recoverBankAdvanceWithCod({
    advanceId: req.params.id,
    remittanceIds: Array.isArray(req.body.remittanceIds) ? req.body.remittanceIds : [],
    excessRemittanceIds: Array.isArray(req.body.excessRemittanceIds) ? req.body.excessRemittanceIds : undefined,
    excessAmount: req.body.excessAmount !== undefined ? Number(req.body.excessAmount) : undefined,
    amount: Number(req.body.amount),
    notes: req.body.notes,
    adminId: req.userId!,
  });
  res.json({ message: "Bank advance recovery recorded", ...result });
}

export async function handleListBankAdvances(req: Request, res: Response) {
  const scopeSellerIds = req.adminScope?.assignedSellerIds?.map(String);
  const result = await listBankAdvances({
    userId: req.query.userId as string | undefined,
    scopeSellerIds: scopeSellerIds?.length ? scopeSellerIds : undefined,
    page: req.query.page ? Number(req.query.page) : 1,
    limit: req.query.limit ? Number(req.query.limit) : 50,
  });
  res.json(result);
}

export async function handleGetMyBankAdvances(req: Request, res: Response) {
  const result = await listBankAdvances({
    userId: req.userId,
    page: req.query.page ? Number(req.query.page) : 1,
    limit: req.query.limit ? Number(req.query.limit) : 20,
  });
  res.json(result);
}

export async function handleListAssignedCreditSummaries(req: Request, res: Response) {
  const scope = req.adminScope!;
  scope.requirePermission(PERMISSIONS.CREDIT_BILLING_VIEW);
  const sellers = await listAssignedCreditSummaries({
    scopeSellerIds: scope.canAccessAllSellers ? undefined : scope.scopedSellerIds,
  });
  res.json({ sellers });
}

export async function handleListMyCreditStatements(req: Request, res: Response) {
  const result = await listCreditStatements({
    userId: req.userId!,
    status: req.query.status as any,
    page: req.query.page ? Number(req.query.page) : undefined,
    limit: req.query.limit ? Number(req.query.limit) : undefined,
  });
  res.json(result);
}

export async function handleExportMyCreditStatements(req: Request, res: Response) {
  const csv = await exportCreditStatementsCsv({ userId: req.userId! });
  res.setHeader("Content-Type", "text/csv");
  res.setHeader("Content-Disposition", "attachment; filename=credit-statements.csv");
  res.send(csv);
}

export async function handleListAdminCreditStatements(req: Request, res: Response) {
  const scope = req.adminScope!;
  scope.requirePermission(PERMISSIONS.CREDIT_BILLING_VIEW);
  const result = await listCreditStatements({
    userId: req.query.userId as string | undefined,
    status: req.query.status as any,
    search: req.query.search as string | undefined,
    dateFrom: req.query.dateFrom as string | undefined,
    dateTo: req.query.dateTo as string | undefined,
    page: req.query.page ? Number(req.query.page) : undefined,
    limit: req.query.limit ? Number(req.query.limit) : undefined,
    scopeSellerIds: scope.canAccessAllSellers ? undefined : scope.scopedSellerIds,
  });
  res.json(result);
}

export async function handleListCreditSettlements(req: Request, res: Response) {
  const statement = await CreditStatement.findById(req.params.id).select("userId").lean();
  if (!statement) {
    res.status(404).json({ error: "Credit statement not found" });
    return;
  }
  if (req.adminScope) {
    req.adminScope.requirePermission(PERMISSIONS.CREDIT_BILLING_VIEW);
    req.adminScope.assertCanAccessSeller(statement.userId.toString());
  } else if (statement.userId.toString() !== req.userId) {
    res.status(404).json({ error: "Credit statement not found" });
    return;
  }
  res.json({ settlements: await listCreditSettlements({ statementId: req.params.id }) });
}

export async function handleGenerateCreditStatement(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.CREDIT_BILLING_MANAGE);

  if (req.body.userId) {
    req.adminScope!.assertCanAccessSeller(req.body.userId);
    const statement = await generateCreditStatement({
      userId: req.body.userId,
      periodStart: req.body.periodStart,
      periodEnd: req.body.periodEnd,
      dueDate: req.body.dueDate,
      notes: req.body.notes,
      adminId: req.userId!,
    });
    recordAudit(req, {
      action: PERMISSIONS.CREDIT_BILLING_MANAGE,
      targetType: "CreditStatement",
      targetId: statement._id,
      sellerId: req.body.userId,
      metadata: { action: "generate_statement" },
    });
    res.json({ message: "Credit statement generated", statement });
    return;
  }

  const results = await generateStatementsForEligibleSellers({
    adminId: req.userId!,
    periodStart: req.body.periodStart,
    periodEnd: req.body.periodEnd,
    dueDate: req.body.dueDate,
  });
  res.json({ message: "Eligible statement generation completed", results });
}

export async function handleManualCreditSettlement(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.CREDIT_BILLING_SETTLE);
  const statement = await CreditStatement.findById(req.params.id).select("userId").lean();
  if (!statement) {
    res.status(404).json({ error: "Credit statement not found" });
    return;
  }
  req.adminScope!.assertCanAccessSeller(statement.userId.toString());
  const result = await settleStatementManually({
    statementId: req.params.id,
    amount: Number(req.body.amount),
    adminId: req.userId!,
    utrNumber: req.body.utrNumber,
    notes: req.body.notes,
  });
  recordAudit(req, {
    action: PERMISSIONS.CREDIT_BILLING_SETTLE,
    targetType: "CreditStatement",
    targetId: req.params.id,
    sellerId: statement.userId,
    metadata: { method: "manual", amount: Number(req.body.amount), utrNumber: req.body.utrNumber },
  });
  res.json({ message: "Manual settlement recorded", ...result });
}

export async function handleCodCreditSettlement(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.CREDIT_BILLING_SETTLE);
  const statement = await CreditStatement.findById(req.params.id).select("userId").lean();
  if (!statement) {
    res.status(404).json({ error: "Credit statement not found" });
    return;
  }
  req.adminScope!.assertCanAccessSeller(statement.userId.toString());
  const result = await settleStatementFromCodRemittance({
    statementId: req.params.id,
    remittanceId: req.body.remittanceId,
    remittanceIds: req.body.remittanceIds,
    amount: req.body.amount ? Number(req.body.amount) : undefined,
    adminId: req.userId!,
    notes: req.body.notes,
  });
  recordAudit(req, {
    action: PERMISSIONS.CREDIT_BILLING_SETTLE,
    targetType: "CreditStatement",
    targetId: req.params.id,
    sellerId: statement.userId,
    metadata: {
      method: "cod",
      remittanceId: req.body.remittanceId,
      remittanceIds: req.body.remittanceIds,
      amount: req.body.amount,
    },
  });
  res.json({ message: "COD remittance settlement applied", ...result });
}

export async function handleCreateCreditRazorpayOrder(req: Request, res: Response) {
  const statement = await CreditStatement.findById(req.params.id).select("userId").lean();
  if (!statement) {
    res.status(404).json({ error: "Credit statement not found" });
    return;
  }
  const userId = req.adminScope ? statement.userId.toString() : req.userId!;
  if (req.adminScope) {
    req.adminScope.requirePermission(PERMISSIONS.CREDIT_BILLING_SETTLE);
    req.adminScope.assertCanAccessSeller(userId);
  } else if (statement.userId.toString() !== req.userId) {
    res.status(404).json({ error: "Credit statement not found" });
    return;
  }
  res.json(await createCreditSettlementRazorpayOrder({
    userId,
    statementId: req.params.id,
    amount: req.body.amount ? Number(req.body.amount) : undefined,
  }));
}

export async function handleVerifyCreditRazorpay(req: Request, res: Response) {
  const result = await verifyCreditSettlementRazorpay({
    userId: req.userId!,
    statementId: req.params.id,
    razorpayOrderId: req.body.razorpayOrderId,
    razorpayPaymentId: req.body.razorpayPaymentId,
    razorpaySignature: req.body.razorpaySignature,
  });
  res.json({ message: "Credit statement payment received", ...result });
}

export async function handleExportAdminCreditStatements(req: Request, res: Response) {
  const scope = req.adminScope!;
  scope.requirePermission(PERMISSIONS.CREDIT_BILLING_VIEW);
  const csv = await exportCreditStatementsCsv({
    status: req.query.status as any,
    search: req.query.search as string | undefined,
    scopeSellerIds: scope.canAccessAllSellers ? undefined : scope.scopedSellerIds,
  });
  res.setHeader("Content-Type", "text/csv");
  res.setHeader("Content-Disposition", "attachment; filename=credit-statements-admin.csv");
  res.send(csv);
}
