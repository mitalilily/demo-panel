import type { Request, Response } from "express";
import {
  getAdminStats,
  listAdminDailySettlements,
  listRemittancesWithUsers,
  listRemittances,
  getRemittancesForExport,
  getAdminDailySettlementsForExport,
  creditCodRemittanceToWallet,
  settleCodRemittanceWithBank,
  type CodSettlementMode,
  updateRemittanceNotes,
  previewSettlementCsv,
  confirmSettlement,
  autoCreditPendingRemittances,
  getAdminCourierLedger,
} from "../services/codRemittance.js";
import {
  listPayoutCycles,
  upsertPayoutCycle,
  listUserWisePendingSettlements,
  settlePendingForUser,
  settlePendingForUsers,
} from "../services/codPayoutCycle.js";
import { CodRemittance } from "../models/CodRemittance.js";
import { parseSortParams } from "../utils/parseQuery.js";
import { recordAudit } from "../utils/auditLog.js";
import { PERMISSIONS } from "../config/permissions.js";

const REMITTANCE_SORT_FIELDS = ["createdAt", "codAmount", "remittableAmount", "collectedAt", "creditedAt"];

function settlementModeFrom(req: Request): CodSettlementMode {
  return req.body.mode === "bank" ? "bank" : "wallet";
}

/** Bulk endpoints in bank mode additionally need the bank-settlement permission. */
function requireSettlementModePermission(req: Request, mode: CodSettlementMode) {
  if (mode === "bank") req.adminScope!.requirePermission(PERMISSIONS.COD_REMITTANCE_SETTLE_BANK);
}

function settledMessage(mode: CodSettlementMode, settled: number, failed?: number): string {
  const action = mode === "bank" ? "Marked settled with bank" : "Credited to wallet";
  return failed === undefined
    ? `${action}: ${settled} remittances`
    : `${action}: ${settled} remittances, ${failed} failed`;
}

// ── Stats ──

export async function handleGetStats(req: Request, res: Response) {
  const scope = req.adminScope!;
  scope.requirePermission(PERMISSIONS.COD_REMITTANCE_VIEW);
  const stats = await getAdminStats({
    scopeSellerIds: scope.canAccessAllSellers ? undefined : scope.scopedSellerIds,
  });
  res.json(stats);
}

export async function handleListPayoutCycles(req: Request, res: Response) {
  // The seller plan & settlement picker also needs this list.
  if (!req.adminScope!.has(PERMISSIONS.SELLER_UPDATE_PLAN)) {
    req.adminScope!.requirePermission(PERMISSIONS.COD_REMITTANCE_VIEW);
  }
  const cycles = await listPayoutCycles();
  res.json({ cycles });
}

export async function handleSavePayoutCycle(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.COD_REMITTANCE_CONFIRM_SETTLEMENT);
  const cycle = await upsertPayoutCycle({
    id: req.params.id,
    name: req.body.name,
    daysAfterDelivery: Number(req.body.daysAfterDelivery),
    description: req.body.description,
    isActive: req.body.isActive,
  });
  recordAudit(req, {
    action: PERMISSIONS.COD_REMITTANCE_CONFIRM_SETTLEMENT,
    targetType: "CodRemittance",
    targetId: cycle._id.toString(),
    sellerId: null,
    metadata: { name: cycle.name, daysAfterDelivery: cycle.daysAfterDelivery, isActive: cycle.isActive },
  });
  res.json({ message: "COD payout cycle saved", cycle });
}

export async function handleUserWisePendingSettlements(req: Request, res: Response) {
  const scope = req.adminScope!;
  scope.requirePermission(PERMISSIONS.COD_REMITTANCE_VIEW);
  const users = await listUserWisePendingSettlements({
    scopeSellerIds: scope.canAccessAllSellers ? undefined : scope.scopedSellerIds,
  });
  res.json({ users });
}

export async function handleSettlePendingForUser(req: Request, res: Response) {
  const scope = req.adminScope!;
  scope.requirePermission(PERMISSIONS.COD_REMITTANCE_CONFIRM_SETTLEMENT);
  const mode = settlementModeFrom(req);
  requireSettlementModePermission(req, mode);
  scope.assertCanAccessSeller(req.params.userId);
  const result = await settlePendingForUser({
    userId: req.params.userId,
    adminId: req.userId!,
    utrNumber: req.body.utrNumber,
    mode,
  });
  recordAudit(req, {
    action: mode === "bank"
      ? PERMISSIONS.COD_REMITTANCE_SETTLE_BANK
      : PERMISSIONS.COD_REMITTANCE_CONFIRM_SETTLEMENT,
    targetType: "CodRemittance",
    targetId: req.params.userId,
    sellerId: req.params.userId,
    metadata: { ...result, mode: "user-wise-bulk", settlementMode: mode, utrNumber: req.body.utrNumber },
  });
  res.json({ message: settledMessage(mode, result.settled), ...result });
}

export async function handleSettlePendingForUsers(req: Request, res: Response) {
  const scope = req.adminScope!;
  scope.requirePermission(PERMISSIONS.COD_REMITTANCE_CONFIRM_SETTLEMENT);
  const mode = settlementModeFrom(req);
  requireSettlementModePermission(req, mode);
  const userIds = [...new Set((req.body.userIds as string[]).map((id) => id.trim()))];
  for (const userId of userIds) scope.assertCanAccessSeller(userId);

  const result = await settlePendingForUsers({
    userIds,
    adminId: req.userId!,
    utrNumber: req.body.utrNumber,
    mode,
  });
  recordAudit(req, {
    action: mode === "bank"
      ? PERMISSIONS.COD_REMITTANCE_SETTLE_BANK
      : PERMISSIONS.COD_REMITTANCE_CONFIRM_SETTLEMENT,
    targetType: "CodRemittance",
    targetId: userIds[0],
    sellerId: null,
    metadata: { ...result, mode: "multi-user-bulk", settlementMode: mode, userIds, utrNumber: req.body.utrNumber },
  });
  res.json({
    message: `${settledMessage(mode, result.settled, result.failed)} across ${userIds.length} sellers`,
    ...result,
  });
}

// ── List all remittances (grouped by date and seller) ──

export async function handleListRemittances(req: Request, res: Response) {
  const scope = req.adminScope!;
  scope.requirePermission(PERMISSIONS.COD_REMITTANCE_VIEW);
  const userId = req.query.userId as string | undefined;
  if (userId) scope.assertCanAccessSeller(userId);
  const sort = parseSortParams(req, REMITTANCE_SORT_FIELDS);
  const result = await listAdminDailySettlements({
    status: req.query.status as string | undefined,
    search: req.query.search as string | undefined,
    dateFrom: req.query.dateFrom as string | undefined,
    dateTo: req.query.dateTo as string | undefined,
    nextDateFrom: req.query.nextDateFrom as string | undefined,
    nextDateTo: req.query.nextDateTo as string | undefined,
    page: req.query.page ? Number(req.query.page) : undefined,
    limit: req.query.limit ? Number(req.query.limit) : undefined,
    sort,
    userId,
    scopeSellerIds: userId ? undefined : (scope.canAccessAllSellers ? undefined : scope.scopedSellerIds),
    includeWalletBalance: scope.has(PERMISSIONS.WALLET_VIEW),
  });
  res.json(result);
}

// ── Get remittances for specific user ──

export async function handleGetUserRemittances(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.COD_REMITTANCE_VIEW);
  req.adminScope!.assertCanAccessSeller(req.params.userId);
  const sort = parseSortParams(req, REMITTANCE_SORT_FIELDS);
  const result = await listRemittances({
    userId: req.params.userId,
    status: req.query.status as string | undefined,
    dateFrom: req.query.dateFrom as string | undefined,
    dateTo: req.query.dateTo as string | undefined,
    page: req.query.page ? Number(req.query.page) : undefined,
    limit: req.query.limit ? Number(req.query.limit) : undefined,
    sort,
  });
  res.json(result);
}

// ── Manual credit ──

export async function handleCreditRemittance(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.COD_REMITTANCE_CREDIT_MANUALLY);
  const existing = await CodRemittance.findById(req.params.id).select("userId").lean();
  if (!existing) {
    res.status(404).json({ error: "Remittance not found" });
    return;
  }
  req.adminScope!.assertCanAccessSeller(existing.userId.toString());

  const remittance = await creditCodRemittanceToWallet({
    remittanceId: req.params.id,
    adminId: req.userId!,
    utrNumber: req.body.utrNumber,
    creditDate: req.body.creditDate,
    amount: req.body.amount ? Number(req.body.amount) : undefined,
    notes: req.body.notes,
  });
  recordAudit(req, {
    action: PERMISSIONS.COD_REMITTANCE_CREDIT_MANUALLY,
    targetType: "CodRemittance",
    targetId: req.params.id,
    sellerId: existing.userId,
    metadata: { utrNumber: req.body.utrNumber, amount: req.body.amount, notes: req.body.notes },
  });

  res.json({ message: "Remittance credited successfully", remittance });
}

// ── Mark as settled with bank (no wallet credit) ──

export async function handleSettleRemittanceWithBank(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.COD_REMITTANCE_SETTLE_BANK);
  const existing = await CodRemittance.findById(req.params.id).select("userId").lean();
  if (!existing) {
    res.status(404).json({ error: "Remittance not found" });
    return;
  }
  req.adminScope!.assertCanAccessSeller(existing.userId.toString());

  const remittance = await settleCodRemittanceWithBank({
    remittanceId: req.params.id,
    adminId: req.userId!,
    utrNumber: req.body.utrNumber,
    settledDate: req.body.settledDate,
    amount: req.body.amount ? Number(req.body.amount) : undefined,
    notes: req.body.notes,
  });
  recordAudit(req, {
    action: PERMISSIONS.COD_REMITTANCE_SETTLE_BANK,
    targetType: "CodRemittance",
    targetId: req.params.id,
    sellerId: existing.userId,
    metadata: {
      utrNumber: req.body.utrNumber,
      settledDate: req.body.settledDate,
      amount: remittance.bankSettledAmount,
      notes: req.body.notes,
    },
  });

  res.json({ message: "Remittance marked as settled with bank", remittance });
}

// ── Update notes ──

export async function handleUpdateNotes(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.COD_REMITTANCE_UPDATE_NOTES);
  const existing = await CodRemittance.findById(req.params.id).select("userId").lean();
  if (!existing) {
    res.status(404).json({ error: "Remittance not found" });
    return;
  }
  req.adminScope!.assertCanAccessSeller(existing.userId.toString());

  const remittance = await updateRemittanceNotes(req.params.id, req.body.notes);
  recordAudit(req, {
    action: PERMISSIONS.COD_REMITTANCE_UPDATE_NOTES,
    targetType: "CodRemittance",
    targetId: req.params.id,
    sellerId: existing.userId,
    metadata: { notes: req.body.notes },
  });
  res.json({ message: "Notes updated", remittance });
}

// ── Preview settlement CSV ──

export async function handlePreviewSettlementCsv(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.COD_REMITTANCE_CONFIRM_SETTLEMENT);
  const rows = req.body.rows as Array<{ awbNumber: string; amount: number }>;
  if (!rows || !Array.isArray(rows)) {
    res.status(400).json({ error: "rows array is required" });
    return;
  }

  const result = await previewSettlementCsv(rows);
  res.json(result);
}

// ── Confirm settlement ──

export async function handleConfirmSettlement(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.COD_REMITTANCE_CONFIRM_SETTLEMENT);
  const mode = settlementModeFrom(req);
  requireSettlementModePermission(req, mode);
  const { remittanceIds, utrNumber, creditDate, amount, notes, settlementId } = req.body;
  if (!remittanceIds || !Array.isArray(remittanceIds) || (mode === "wallet" && !utrNumber)) {
    res.status(400).json({ error: "remittanceIds array and utrNumber are required" });
    return;
  }

  // Scope check — every remittance in the batch must be in scope
  if (!req.adminScope!.isSuperadmin) {
    const remittances = await CodRemittance.find({ _id: { $in: remittanceIds } })
      .select("userId")
      .lean();
    for (const r of remittances) {
      req.adminScope!.assertCanAccessSeller(r.userId.toString());
    }
  }

  const result = await confirmSettlement(
    remittanceIds,
    utrNumber,
    req.userId!,
    {
      creditDate,
      amount: amount !== undefined && amount !== null && amount !== "" ? Number(amount) : undefined,
      notes,
      settlementId,
      mode,
    },
  );
  recordAudit(req, {
    action: mode === "bank"
      ? PERMISSIONS.COD_REMITTANCE_SETTLE_BANK
      : PERMISSIONS.COD_REMITTANCE_CONFIRM_SETTLEMENT,
    targetType: "CodRemittance",
    targetId: remittanceIds[0],
    sellerId: null,
    metadata: {
      settlementMode: mode,
      utrNumber,
      count: remittanceIds.length,
      credited: result.credited,
      settled: result.settled,
      failed: result.failed,
      creditDate,
      amount,
      notes,
    },
  });
  res.json({
    message: settledMessage(mode, result.settled, result.failed),
    ...result,
  });
}

export async function handleAutoCredit(req: Request, res: Response) {
  const scope = req.adminScope!;
  scope.requirePermission(PERMISSIONS.COD_REMITTANCE_CONFIRM_SETTLEMENT);
  const result = await autoCreditPendingRemittances({
    daysOld: req.body.daysOld ? Number(req.body.daysOld) : undefined,
    adminId: req.userId!,
    scopeSellerIds: scope.canAccessAllSellers ? undefined : scope.scopedSellerIds,
  });
  recordAudit(req, {
    action: PERMISSIONS.COD_REMITTANCE_CONFIRM_SETTLEMENT,
    targetType: "CodRemittance",
    targetId: "auto-credit",
    sellerId: null,
    metadata: { daysOld: req.body.daysOld, ...result },
  });
  res.json({ message: `Auto-credited ${result.credited} remittances`, ...result });
}

// ── CSV Template ──

export async function handleGetCsvTemplate(_req: Request, res: Response) {
  const headers = ["AWB Number", "COD Amount"];
  const sampleRows = [
    ["DEL1234567890", "1000.00"],
    ["DEL9876543210", "750.50"],
    ["XB1122334455", "1250.00"],
  ];

  const csv = [headers, ...sampleRows].map((row) => row.join(",")).join("\n");

  res.setHeader("Content-Type", "text/csv");
  res.setHeader("Content-Disposition", "attachment; filename=settlement-csv-template.csv");
  res.send(csv);
}

// ── Export CSV ──

export async function handleExportRemittances(req: Request, res: Response) {
  const scope = req.adminScope!;
  scope.requirePermission(PERMISSIONS.COD_REMITTANCE_EXPORT);
  const remittances = await getRemittancesForExport({
    status: req.query.status as string | undefined,
    dateFrom: req.query.dateFrom as string | undefined,
    dateTo: req.query.dateTo as string | undefined,
    scopeSellerIds: scope.canAccessAllSellers ? undefined : scope.scopedSellerIds,
  });

  const csvRows = [
    ["Order Number", "AWB", "Courier", "User ID", "COD Cycle", "Next Date", "COD Amount", "Remittable Amount", "Status", "UTR", "Collected At", "Credited At", "Bank Settled At", "Bank Settled Amount"],
    ...remittances.map((r) => [
      r.orderNumber,
      r.awbNumber,
      r.courierPartner,
      r.userId.toString(),
      r.payoutCycle?.name || "D+7",
      r.expectedPayoutAt ? new Date(r.expectedPayoutAt).toISOString() : "",
      r.codAmount.toFixed(2),
      r.remittableAmount.toFixed(2),
      r.status,
      r.utrNumber || "",
      r.collectedAt ? new Date(r.collectedAt).toISOString() : "",
      r.creditedAt ? new Date(r.creditedAt).toISOString() : "",
      r.bankSettledAt ? new Date(r.bankSettledAt).toISOString() : "",
      r.bankSettledAmount != null ? Number(r.bankSettledAmount).toFixed(2) : "",
    ]),
  ];

  const csv = csvRows.map((row) => row.join(",")).join("\n");

  res.setHeader("Content-Type", "text/csv");
  res.setHeader("Content-Disposition", "attachment; filename=cod-remittances-admin.csv");
  res.send(csv);
}

// ── Export the list table (grouped by date and seller) as CSV ──

// Same labels the admin table shows (admin features/cod-remittance/statusMeta.ts)
const GROUP_STATUS_LABELS: Record<string, string> = {
  pending: "Pending",
  partial: "Partial",
  credited: "Credited to Wallet",
  settled_bank: "Settled with Bank",
  settled_advance: "Settled (Advance Recovery)",
  settled: "Settled (Wallet + Bank)",
};

// Same names the admin table shows (admin lib/utils.ts formatCourierDisplay)
const COURIER_LABELS: Record<string, string> = {
  amazon: "Amazon Shipping 500g", amazon_b2c: "Amazon Shipping 500g",
  amazon_1kg: "Amazon Shipping 1kg", amazon_surface: "Amazon Shipping Zonewise", amazon_express: "Amazon Shipping Express/Air",
  fship: "F_BD 500g", fship_b2c: "F_BD 500g",
  fship_1kg: "F_BD 1kg", fship_surface: "F_BD Zonewise", fship_express: "F_BD Express/Air",
  delhivery: "Delhivery 500g", delhivery_b2c: "Delhivery 500g",
  delhivery_1kg: "Delhivery 1kg", delhivery_surface: "Delhivery Zonewise", delhivery_express: "Delhivery Express/Air",
  ekart: "Ekart 500g", ekart_b2c: "Ekart 500g",
  ekart_1kg: "Ekart 1kg", ekart_surface: "Ekart Zonewise", ekart_express: "Ekart Express/Air",
  shadowfax: "Shadowfax 500g", shadowfax_b2c: "Shadowfax 500g",
  shadowfax_1kg: "Shadowfax 1kg", shadowfax_surface: "Shadowfax Zonewise", shadowfax_express: "Shadowfax Express/Air",
  xpressbees: "Xpressbees 500g", xpressbees_b2c: "Xpressbees 500g",
  xpressbees_1kg: "Xpressbees 1kg", xpressbees_surface: "Xpressbees Zonewise", xpressbees_express: "Xpressbees Express/Air",
  nimbuspost: "N_XB 500g",
  nimbuspost_1kg: "N_XB 1kg", nimbuspost_surface: "N_XB Zonewise", nimbuspost_express: "N_XB Express/Air",
};

function csvEscape(value: unknown): string {
  const str = value == null ? "" : String(value);
  return /[",\n\r]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
}

function csvDate(value: Date | string | null | undefined): string {
  return value ? new Date(value).toISOString().slice(0, 10) : "";
}

export async function handleExportSettlementsTable(req: Request, res: Response) {
  const scope = req.adminScope!;
  scope.requirePermission(PERMISSIONS.COD_REMITTANCE_EXPORT);
  const settlements = await getAdminDailySettlementsForExport({
    status: req.query.status as string | undefined,
    search: (req.query.search as string | undefined)?.trim() || undefined,
    dateFrom: req.query.dateFrom as string | undefined,
    dateTo: req.query.dateTo as string | undefined,
    nextDateFrom: req.query.nextDateFrom as string | undefined,
    nextDateTo: req.query.nextDateTo as string | undefined,
    sort: parseSortParams(req, REMITTANCE_SORT_FIELDS),
    scopeSellerIds: scope.canAccessAllSellers ? undefined : scope.scopedSellerIds,
  });

  const csvRows = [
    [
      "Collected Date", "Settlement ID", "Seller", "Email", "Merchant ID", "Couriers", "Orders",
      "COD Amount", "Remittable Amount", "COD Cycle", "Next Date", "Wallet Credited At",
      "Bank Settled At", "Transaction ID", "Status", "Pending Orders", "Wallet Credited Orders",
      "Bank Settled Orders",
    ],
    ...settlements.map((s) => [
      s.collectedDateStr,
      s.settlementId || "",
      s.user?.businessName || s.user?.name || s.user?.email || "",
      s.user?.email || "",
      s.user?.merchantId || "",
      [...new Set(s.couriers.map((c) => COURIER_LABELS[c.toLowerCase()] ?? c))].join(" | "),
      s.ordersCount,
      s.codAmount.toFixed(2),
      s.remittableAmount.toFixed(2),
      s.payoutCycle?.name || "D+7",
      s.pendingCount > 0 ? s.settlementDate : "",
      csvDate(s.creditedAt),
      csvDate(s.bankSettledAt),
      s.utrNumber || "",
      GROUP_STATUS_LABELS[s.status] ?? s.status,
      s.pendingCount,
      s.creditedCount,
      s.bankSettledCount,
    ]),
  ];

  const csv = csvRows.map((row) => row.map(csvEscape).join(",")).join("\n");

  res.setHeader("Content-Type", "text/csv");
  res.setHeader("Content-Disposition", "attachment; filename=cod-remittances-table.csv");
  res.send(csv);
}
export async function handleGetCourierLedger(req: Request, res: Response) {
  const scopeSellerIds = req.adminScope?.assignedSellerIds;
  const rows = await getAdminCourierLedger(scopeSellerIds ? { scopeSellerIds } : undefined);
  res.json({ ledger: rows });
}
