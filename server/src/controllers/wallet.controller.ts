import type { Request, Response } from "express";
import {
  listWallets,
  getWalletByUserId,
  listTransactions,
  adjustWallet,
  getBalance,
  createWallet,
  getWalletSummaryByWalletId,
} from "../services/wallet.js";
import { TransactionType } from "../models/WalletTransaction.js";
import { Order } from "../models/Order.js";
import { parseSortParams } from "../utils/parseQuery.js";
import { recordAudit } from "../utils/auditLog.js";
import { PERMISSIONS } from "../config/permissions.js";
import { getCreditSummary } from "../services/creditBilling.js";

const TX_SORT_FIELDS = ["createdAt", "amount"];

// ── Admin: list all wallets ──

export async function handleListWallets(req: Request, res: Response) {
  const scope = req.adminScope!;
  scope.requirePermission(PERMISSIONS.WALLET_VIEW);
  const result = await listWallets({
    search: req.query.search as string | undefined,
    page: req.query.page ? Number(req.query.page) : undefined,
    limit: req.query.limit ? Number(req.query.limit) : undefined,
    sortBy: req.query.sortBy as string | undefined,
    sortOrder: req.query.sortOrder as "asc" | "desc" | undefined,
    scopeSellerIds: scope.canAccessAllSellers ? undefined : scope.scopedSellerIds,
  });
  res.json(result);
}

// ── Admin: get wallet for a specific user ──

export async function handleGetUserWallet(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.WALLET_VIEW);
  req.adminScope!.assertCanAccessSeller(req.params.userId);
  const wallet = await getWalletByUserId(req.params.userId);
  res.json({ wallet });
}

// ── Admin: get transaction history for a user ──

export async function handleGetUserTransactions(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.WALLET_VIEW_TRANSACTIONS);
  req.adminScope!.assertCanAccessSeller(req.params.userId);
  const wallet = await getWalletByUserId(req.params.userId);
  const sort = parseSortParams(req, TX_SORT_FIELDS);
  const result = await listTransactions({
    walletId: wallet._id.toString(),
    type: req.query.type as TransactionType | undefined,
    serviceProvider: req.query.serviceProvider as string | undefined,
    dateFrom: req.query.dateFrom as string | undefined,
    dateTo: req.query.dateTo as string | undefined,
    page: req.query.page ? Number(req.query.page) : undefined,
    limit: req.query.limit ? Number(req.query.limit) : undefined,
    sort,
  });
  res.json(result);
}

// ── Admin: manual credit/debit ──

export async function handleAdjustWallet(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.WALLET_ADJUST);
  req.adminScope!.assertCanAccessSeller(req.params.userId);
  const { type, amount, reason, notes } = req.body;
  const result = await adjustWallet({
    userId: req.params.userId,
    type: type as TransactionType,
    amount: Number(amount),
    reason,
    notes,
    adminId: req.userId!,
  });
  recordAudit(req, {
    action: PERMISSIONS.WALLET_ADJUST,
    targetType: "Wallet",
    targetId: result.wallet._id,
    sellerId: req.params.userId,
    metadata: { type, amount: Number(amount), reason, notes },
  });
  res.json({
    message: `Wallet ${type}ed ₹${amount}`,
    wallet: result.wallet,
    transaction: result.transaction,
  });
}

// ── Admin: wallet financial summary by wallet ID ──

export async function handleGetWalletSummaryById(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.WALLET_VIEW);
  const summary = await getWalletSummaryByWalletId(req.params.walletId);
  req.adminScope!.assertCanAccessSeller(summary.userId);
  res.json({ summary });
}

// ── Customer: get own wallet balance ──

export async function handleGetMyBalance(req: Request, res: Response) {
  // createWallet is idempotent — ensures wallet exists for legacy users
  await createWallet(req.userId!);
  const [result, credit] = await Promise.all([getBalance(req.userId!), getCreditSummary(req.userId!)]);
  res.json({ ...result, ...credit });
}

// ── Customer: get own transaction history ──

export async function handleGetMyTransactions(req: Request, res: Response) {
  const wallet = await getWalletByUserId(req.userId!);
  const sort = parseSortParams(req, TX_SORT_FIELDS);
  const result = await listTransactions({
    walletId: wallet._id.toString(),
    type: req.query.type as TransactionType | undefined,
    serviceProvider: req.query.serviceProvider as string | undefined,
    dateFrom: req.query.dateFrom as string | undefined,
    dateTo: req.query.dateTo as string | undefined,
    page: req.query.page ? Number(req.query.page) : undefined,
    limit: req.query.limit ? Number(req.query.limit) : undefined,
    sort,
  });
  res.json(result);
}

// ── Customer: export own transactions as CSV ──

function escapeCsvCell(value: string): string {
  if (/[,"\n\r]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}

export async function handleExportMyTransactions(req: Request, res: Response) {
  const wallet = await getWalletByUserId(req.userId!);
  const sort = parseSortParams(req, TX_SORT_FIELDS);

  const result = await listTransactions({
    walletId: wallet._id.toString(),
    type: req.query.type as TransactionType | undefined,
    serviceProvider: req.query.serviceProvider as string | undefined,
    dateFrom: req.query.dateFrom as string | undefined,
    dateTo: req.query.dateTo as string | undefined,
    page: 1,
    limit: 10000,
    sort: sort ?? { createdAt: -1 },
  });

  const headers = ["Date", "Time", "Type", "Amount (INR)", "Reason", "Order ID", "AWB", "Courier"];

  // Collect order IDs that are missing an AWB in meta so we can backfill in one query
  const missingAwbOrderIds: string[] = [];
  for (const tx of result.transactions) {
    const meta = (tx.meta as Record<string, unknown>) ?? {};
    const hasAwb = meta.awb && String(meta.awb).trim() !== "";
    const ref = tx.ref as string | undefined;
    if (!hasAwb && ref) missingAwbOrderIds.push(ref);
  }

  const awbByOrderId = new Map<string, string>();
  if (missingAwbOrderIds.length > 0) {
    const orders = await Order.find(
      { orderId: { $in: missingAwbOrderIds } },
      { orderId: 1, awb: 1 },
    ).lean();
    for (const o of orders) {
      if (o.awb) awbByOrderId.set(o.orderId, o.awb);
    }
  }

  const rows = result.transactions.map((tx) => {
    const d = new Date(tx.createdAt as unknown as string);
    const date = d.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" });
    const time = d.toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour12: false });
    const meta = (tx.meta as Record<string, unknown>) ?? {};
    const ref = (tx.ref as string) ?? "";
    const awb = String(meta.awb ?? awbByOrderId.get(ref) ?? "");
    const courier = String(meta.courier_name ?? meta.service_provider ?? "");
    const amount = tx.type === "credit" ? `+${tx.amount.toFixed(2)}` : `-${tx.amount.toFixed(2)}`;
    return [date, time, tx.type, amount, tx.reason, ref, awb, courier];
  });

  const csvLines = [headers, ...rows].map((row) => row.map(escapeCsvCell).join(",")).join("\n");
  const filename = `wallet-transactions-${new Date().toISOString().slice(0, 10)}.csv`;

  res.setHeader("Content-Type", "text/csv");
  res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
  res.send(csvLines);
}
