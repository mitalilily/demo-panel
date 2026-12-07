import mongoose from "mongoose";
import { Wallet, type IWallet } from "../models/Wallet.js";
import {
  WalletTransaction,
  TransactionType,
  type IWalletTransaction,
} from "../models/WalletTransaction.js";
import { Order } from "../models/Order.js";
import type { Pagination } from "../types/index.js";
import { AppError } from "../utils/AppError.js";
import logger from "../config/logger.js";
import { generateWalletTransactionId } from "./idGenerator.js";

export class WalletError extends AppError {
  constructor(status: number, message: string) {
    super(status, message);
    this.name = "WalletError";
  }
}

// ── Wallet lifecycle ──

/**
 * Creates a wallet for a user. Idempotent — returns existing wallet if one exists.
 */
export async function createWallet(userId: string): Promise<IWallet> {
  const existing = await Wallet.findOne({ userId });
  if (existing) return existing;

  const wallet = await Wallet.create({ userId });
  logger.info(`[Wallet] Created wallet for userId=${userId} walletId=${wallet._id}`);
  return wallet;
}

/**
 * Get wallet by userId. Throws if not found.
 */
export async function getWalletByUserId(userId: string): Promise<IWallet> {
  const wallet = await Wallet.findOne({ userId });
  if (!wallet) throw new WalletError(404, "Wallet not found for this user");
  return wallet;
}

/**
 * Get wallet balance for a user.
 */
export async function getBalance(userId: string): Promise<{ balance: number; currency: string }> {
  const wallet = await getWalletByUserId(userId);
  return { balance: wallet.balance, currency: wallet.currency };
}

// ── Core mutation: single point of wallet balance change ──

export interface CreateTransactionInput {
  walletId: string;
  amount: number;
  type: TransactionType;
  reason: string;
  ref?: string;
  meta?: Record<string, unknown>;
  overdraftLimit?: number;
  session?: mongoose.ClientSession;
}

/**
 * The single point of mutation for all wallet balance changes.
 *
 * Uses atomic `$inc` to avoid read-then-write race conditions.
 * For debits, uses a balance floor. Callers can pass an approved overdraft
 * limit when a seller is allowed to use prepaid billing credit.
 *
 * Every call creates an immutable wallet_transaction record.
 */
export async function createWalletTransaction(
  input: CreateTransactionInput,
): Promise<IWalletTransaction> {
  const { walletId, amount, type, reason, ref, meta, overdraftLimit = 0, session } = input;

  if (amount <= 0) {
    throw new WalletError(400, "Transaction amount must be positive");
  }

  const delta = type === TransactionType.CREDIT ? amount : -amount;

  // Atomic balance update — for debits, only succeeds if balance >= amount
  const filter: Record<string, unknown> = { _id: walletId };
  if (type === TransactionType.DEBIT) {
    filter.balance = { $gte: amount - Math.max(0, overdraftLimit) };
  }

  const updated = await Wallet.findOneAndUpdate(
    filter,
    {
      $inc: { balance: delta },
      $set: { updatedAt: new Date() },
    },
    { returnDocument: "after", session },
  );

  if (!updated) {
    if (type === TransactionType.DEBIT) {
      throw new WalletError(400, "Insufficient wallet balance or approved credit limit");
    }
    throw new WalletError(404, "Wallet not found");
  }

  // Append to immutable ledger
  const [txn] = await WalletTransaction.create(
    [
      {
        walletId,
        transactionId: await generateWalletTransactionId(),
        amount,
        currency: updated.currency,
        type,
        reason,
        ref,
        meta,
      },
    ],
    { session },
  );

  logger.debug(
    `[Wallet] ${type} ₹${amount} walletId=${walletId} reason="${reason}" newBalance=${updated.balance}`,
  );

  // Low-balance alert — fires once when the balance crosses the threshold downward.
  const LOW_BALANCE_THRESHOLD = Number(process.env.WALLET_LOW_BALANCE_THRESHOLD ?? 250);
  if (
    type === TransactionType.DEBIT &&
    updated.balance < LOW_BALANCE_THRESHOLD &&
    updated.balance + amount >= LOW_BALANCE_THRESHOLD
  ) {
    (async () => {
      const { notifyAsync, notifyAdmins } = await import("./notificationService.js");
      const { User } = await import("../models/User.js");
      const userId = updated.userId.toString();
      notifyAsync({
        userId,
        event: "wallet.low_balance",
        data: { balance: updated.balance },
      });
      const seller = await User.findById(userId).select("name firstName email").lean();
      notifyAdmins("admin.low_wallet_alert", {
        balance: updated.balance,
        sellerName: seller?.name ?? seller?.firstName ?? "A seller",
      });
    })().catch(() => { });
  }

  return txn;
}

// ── Transaction history ──

export interface TransactionStats {
  totalCredits: number;
  totalDebits: number;
}

export interface ListTransactionsResult {
  transactions: IWalletTransaction[];
  pagination: Pagination;
  stats: TransactionStats;
  courierOptions: string[];
}

export async function listTransactions(opts: {
  walletId: string;
  type?: TransactionType;
  serviceProvider?: string;
  dateFrom?: string;
  dateTo?: string;
  page?: number;
  limit?: number;
  sort?: Record<string, 1 | -1>;
}): Promise<ListTransactionsResult> {
  const page = opts.page ?? 1;
  const limit = opts.limit ?? 20;
  const skip = (page - 1) * limit;

  const filter: Record<string, unknown> = { walletId: opts.walletId };

  if (opts.type) {
    filter.type = opts.type;
  }

  if (opts.serviceProvider) {
    filter["meta.service_provider"] = opts.serviceProvider;
  }

  if (opts.dateFrom || opts.dateTo) {
    const dateFilter: Record<string, Date> = {};
    if (opts.dateFrom) dateFilter.$gte = new Date(opts.dateFrom);
    if (opts.dateTo) dateFilter.$lte = new Date(opts.dateTo);
    filter.createdAt = dateFilter;
  }

  const walletObjId = new mongoose.Types.ObjectId(opts.walletId);

  const [total, transactions, statsResult, courierOptions] = await Promise.all([
    WalletTransaction.countDocuments(filter),
    WalletTransaction.find(filter)
      .sort(opts.sort ?? { createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    // Stats scoped to the same filters as the list query
    WalletTransaction.aggregate([
      { $match: { ...filter, walletId: walletObjId } },
      {
        $group: {
          _id: null,
          totalCredits: {
            $sum: { $cond: [{ $eq: ["$type", "credit"] }, "$amount", 0] },
          },
          totalDebits: {
            $sum: { $cond: [{ $eq: ["$type", "debit"] }, "$amount", 0] },
          },
        },
      },
    ]),
    // Distinct service providers across all wallet transactions (unfiltered)
    WalletTransaction.distinct("meta.service_provider", {
      walletId: opts.walletId,
      "meta.service_provider": { $exists: true, $ne: null },
    }) as Promise<string[]>,
  ]);
  const objectIdRefs: mongoose.Types.ObjectId[] = [];
  for (const tx of transactions as any[]) {
    const metaOrderId = (tx.meta?.orderId || tx.meta?.order_number) as string | undefined;
    if (metaOrderId) {
      tx.ref = metaOrderId;
    } else if (tx.ref && mongoose.isValidObjectId(tx.ref) && tx.ref.length === 24) {
      objectIdRefs.push(new mongoose.Types.ObjectId(tx.ref));
    }
  }

  if (objectIdRefs.length > 0) {
    const orders = await Order.find({ _id: { $in: objectIdRefs } })
      .select("_id orderId")
      .lean();
    const orderIdMap = new Map<string, string>(
      orders.map((o) => [o._id.toString(), o.orderId]),
    );
    for (const tx of transactions as any[]) {
      if (tx.ref && orderIdMap.has(tx.ref)) {
        tx.ref = orderIdMap.get(tx.ref);
      }
    }
  }

  const stats: TransactionStats = {
    totalCredits: statsResult[0]?.totalCredits ?? 0,
    totalDebits: statsResult[0]?.totalDebits ?? 0,
  };

  return {
    transactions: transactions as IWalletTransaction[],
    courierOptions: courierOptions.sort(),
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
    stats,
  };
}

// ── Admin: list all wallets ──

export interface WalletListItem {
  id: string;
  userId: string;
  userName: string | null;
  userEmail: string | null;
  userPhone: string | null;
  merchantId: string | null;
  businessName: string | null;
  balance: number;
  currency: string;
  plan: string;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface ListWalletsResult {
  wallets: WalletListItem[];
  pagination: Pagination;
  stats: {
    totalWallets: number;
    totalBalance: number;
    walletsWithBalance: number;
    walletsEmpty: number;
  };
}

export async function listWallets(opts?: {
  search?: string;
  page?: number;
  limit?: number;
  sortBy?: string;
  sortOrder?: "asc" | "desc";
  scopeSellerIds?: mongoose.Types.ObjectId[] | string[];
}): Promise<ListWalletsResult> {
  const page = opts?.page ?? 1;
  const limit = opts?.limit ?? 20;
  const skip = (page - 1) * limit;
  const sortOrder = opts?.sortOrder === "asc" ? 1 : -1;

  // Build user match stage for search
  const userMatch: Record<string, unknown> = {};
  if (opts?.search) {
    const regex = { $regex: opts.search, $options: "i" };
    userMatch.$or = [
      { "user.name": regex },
      { "user.email": regex },
      { "user.phone": regex },
      { "user.merchantId": regex },
      { "user.businessName": regex },
    ];
  }

  // Sort mapping
  const sortField =
    opts?.sortBy === "balance"
      ? "balance"
      : opts?.sortBy === "userName"
        ? "user.name"
        : "createdAt";

  const pipeline: mongoose.PipelineStage[] = [
    ...(opts?.scopeSellerIds
      ? [{ $match: { userId: { $in: opts.scopeSellerIds } } } as mongoose.PipelineStage]
      : []),
    {
      $lookup: {
        from: "demo_panel_users",
        localField: "userId",
        foreignField: "_id",
        as: "user",
      },
    },
    { $unwind: "$user" },
    ...(Object.keys(userMatch).length > 0 ? [{ $match: userMatch }] : []),
    { $sort: { [sortField]: sortOrder } as Record<string, 1 | -1> },
    {
      $facet: {
        data: [
          { $skip: skip },
          { $limit: limit },
          {
            $project: {
              _id: 1,
              userId: 1,
              balance: 1,
              currency: 1,
              createdAt: 1,
              updatedAt: 1,
              "user.name": 1,
              "user.email": 1,
              "user.phone": 1,
              "user.merchantId": 1,
              "user.businessName": 1,
              "user.plan": 1,
              "user.isActive": 1,
            },
          },
        ],
        total: [{ $count: "count" }],
      },
    },
  ];

  const [result] = await Wallet.aggregate(pipeline);
  const wallets: WalletListItem[] = (result.data ?? []).map((w: any) => ({
    id: w._id.toString(),
    userId: w.userId.toString(),
    userName: w.user?.name ?? null,
    userEmail: w.user?.email ?? null,
    userPhone: w.user?.phone ?? null,
    merchantId: w.user?.merchantId ?? null,
    businessName: w.user?.businessName ?? null,
    balance: w.balance,
    currency: w.currency,
    plan: w.user?.plan ?? "basic",
    isActive: w.user?.isActive ?? true,
    createdAt: w.createdAt,
    updatedAt: w.updatedAt,
  }));

  const total = result.total[0]?.count ?? 0;

  // Stats
  const [stats] = await Wallet.aggregate([
    {
      $group: {
        _id: null,
        totalWallets: { $sum: 1 },
        totalBalance: { $sum: "$balance" },
        walletsWithBalance: { $sum: { $cond: [{ $gt: ["$balance", 0] }, 1, 0] } },
        walletsEmpty: { $sum: { $cond: [{ $eq: ["$balance", 0] }, 1, 0] } },
      },
    },
  ]);

  return {
    wallets,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
    stats: stats ?? {
      totalWallets: 0,
      totalBalance: 0,
      walletsWithBalance: 0,
      walletsEmpty: 0,
    },
  };
}

// ── Wallet summary by wallet ID ──

export interface WalletSummary {
  walletId: string;
  userId: string;
  totalCredits: number;
  totalDebits: number;
  currentBalance: number;
  currency: string;
}

export async function getWalletSummaryByWalletId(walletId: string): Promise<WalletSummary> {
  const wallet = await Wallet.findById(walletId);
  if (!wallet) throw new WalletError(404, "Wallet not found");

  const walletObjId = new mongoose.Types.ObjectId(walletId);
  const [stats] = await WalletTransaction.aggregate([
    { $match: { walletId: walletObjId } },
    {
      $group: {
        _id: null,
        totalCredits: { $sum: { $cond: [{ $eq: ["$type", "credit"] }, "$amount", 0] } },
        totalDebits: { $sum: { $cond: [{ $eq: ["$type", "debit"] }, "$amount", 0] } },
      },
    },
  ]);

  return {
    walletId: wallet._id.toString(),
    userId: wallet.userId.toString(),
    totalCredits: stats?.totalCredits ?? 0,
    totalDebits: stats?.totalDebits ?? 0,
    currentBalance: wallet.balance,
    currency: wallet.currency,
  };
}

// ── Admin: manual adjustment ──

export async function adjustWallet(opts: {
  userId: string;
  type: TransactionType;
  amount: number;
  reason: string;
  notes?: string;
  adminId: string;
  ref?: string;
}): Promise<{ wallet: IWallet; transaction: IWalletTransaction }> {
  const wallet = await getWalletByUserId(opts.userId);

  const transaction = await createWalletTransaction({
    walletId: wallet._id.toString(),
    amount: opts.amount,
    type: opts.type,
    reason: opts.reason,
    ref: opts.ref ?? `admin_adjustment_${Date.now()}`,
    meta: {
      adjustedBy: opts.adminId,
      notes: opts.notes,
      timestamp: new Date().toISOString(),
    },
  });

  const updatedWallet = await Wallet.findById(wallet._id);
  return { wallet: updatedWallet!, transaction };
}
