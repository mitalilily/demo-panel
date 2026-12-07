import mongoose from "mongoose";
import { CodRemittance, CodRemittanceStatus, type ICodRemittance } from "../models/CodRemittance.js";
import { CodPayoutCycle } from "../models/CodPayoutCycle.js";
import { User } from "../models/User.js";
import { Wallet } from "../models/Wallet.js";
import { TransactionType } from "../models/WalletTransaction.js";
import { BankAdvance } from "../models/BankAdvance.js";
import { createWalletTransaction } from "./wallet.js";
import type { Pagination } from "../types/index.js";
import { AppError } from "../utils/AppError.js";
import { generateRemittanceId, generateSettlementId } from "./idGenerator.js";
import logger from "../config/logger.js";

const TAG = "[CodRemittance]";
const DEFAULT_PAYOUT_DAYS = 7;

let transactionSupportCache: Promise<boolean> | null = null;
async function supportsMongoTransactions(): Promise<boolean> {
  if (!transactionSupportCache) {
    transactionSupportCache = (async () => {
      try {
        const adminDb = mongoose.connection.db?.admin();
        if (!adminDb) return false;
        const status = await adminDb.command({ replSetGetStatus: 1 });
        return Boolean(status?.ok);
      } catch {
        return false;
      }
    })();
  }
  return transactionSupportCache;
}

function expectedPayoutAtFromCycle(
  collectedAt?: Date | string | null,
  payoutCycle?: { daysAfterDelivery?: number | null } | null,
): Date | null {
  if (!collectedAt) return null;
  const date = new Date(collectedAt);
  if (Number.isNaN(date.getTime())) return null;
  const days = Number.isFinite(Number(payoutCycle?.daysAfterDelivery))
    ? Math.max(0, Number(payoutCycle?.daysAfterDelivery))
    : DEFAULT_PAYOUT_DAYS;
  date.setDate(date.getDate() + days);
  return date;
}

// ── Create COD remittance (called when order is delivered) ──

export interface CreateCodRemittanceInput {
  userId: string;
  orderId: string;
  orderType: "B2B" | "B2C";
  orderNumber: string;
  awbNumber: string;
  courierPartner: string;
  codAmount: number;
}

export async function createCodRemittance(input: CreateCodRemittanceInput): Promise<ICodRemittance> {
  const existing = await CodRemittance.findOne({ awbNumber: input.awbNumber });
  if (existing) {
    logger.info(`${TAG} Remittance already exists for AWB=${input.awbNumber}, skipping`);
    return existing;
  }

  // Find if any remittance already exists for this seller for this day to share settlementId
  const collectedAt = new Date();
  const dateStr = collectedAt.toISOString().slice(0, 10);
  const dayStart = new Date(`${dateStr}T00:00:00.000Z`);
  const dayEnd = new Date(`${dateStr}T23:59:59.999Z`);

  const existingForDay = await CodRemittance.findOne({
    userId: input.userId,
    collectedAt: { $gte: dayStart, $lte: dayEnd },
    settlementId: { $exists: true, $ne: "" },
  }).select("settlementId").lean();

  let settlementId = existingForDay?.settlementId;
  if (!settlementId) {
    const seller = await User.findById(input.userId).select("merchantId").lean();
    settlementId = await generateSettlementId(seller?.merchantId || "MER-000000", dateStr);
  }

  // No deductions — shipping is already paid from wallet at order creation
  const remittableAmount = input.codAmount;

  const remittance = await CodRemittance.create({
    userId: input.userId,
    remittanceNumber: await generateRemittanceId(),
    orderId: input.orderId,
    orderType: input.orderType,
    orderNumber: input.orderNumber,
    awbNumber: input.awbNumber,
    courierPartner: input.courierPartner,
    codAmount: input.codAmount,
    remittableAmount,
    status: CodRemittanceStatus.PENDING,
    collectedAt,
    settlementId,
  });

  logger.info(
    `${TAG} Created remittance for AWB=${input.awbNumber} codAmount=₹${input.codAmount} remittable=₹${remittableAmount}`,
  );

  return remittance;
}

// ── Settle a single remittance ──
//
// A remittance is settled exactly once, either by crediting the seller's
// wallet ("credited") or by recording a direct bank transfer ("settled_bank").
// Both paths claim the entry with a conditional update on `status: pending`,
// so concurrent requests cannot settle the same entry twice.

export type CodSettlementMode = "wallet" | "bank" | "advance";

function alreadySettledError(status: CodRemittanceStatus | string): AppError {
  if (status === CodRemittanceStatus.SETTLED_BANK) return new AppError(409, "Remittance already settled with bank");
  if (status === CodRemittanceStatus.SETTLED_ADVANCE) return new AppError(409, "Remittance already settled via advance recovery");
  return new AppError(409, "Remittance already credited to wallet");
}

async function resolveSettlementId(
  remittance: Pick<ICodRemittance, "userId" | "collectedAt" | "settlementId">,
  explicit?: string,
  date?: string,
): Promise<string> {
  if (explicit) return explicit;
  if (remittance.settlementId) return remittance.settlementId;
  const seller = await User.findById(remittance.userId).select("merchantId").lean();
  const dateToUse = date ? new Date(date) : (remittance.collectedAt || new Date());
  return generateSettlementId(seller?.merchantId || "MER-000000", dateToUse);
}

export interface CreditRemittanceInput {
  remittanceId: string;
  adminId: string;
  utrNumber?: string;
  creditDate?: string;
  amount?: number;
  notes?: string;
  settlementId?: string;
}

export async function creditCodRemittanceToWallet(
  input: CreditRemittanceInput,
): Promise<ICodRemittance> {
  const remittance = await CodRemittance.findById(input.remittanceId).lean();
  if (!remittance) throw new AppError(404, "Remittance not found");
  if (remittance.status !== CodRemittanceStatus.PENDING) {
    throw alreadySettledError(remittance.status);
  }

  const creditAmount = input.amount ?? remittance.remittableAmount;
  const wallet = await Wallet.findOne({ userId: remittance.userId });
  if (!wallet) throw new AppError(404, "Wallet not found for seller");

  const creditedAt = input.creditDate ? new Date(input.creditDate) : new Date();
  const settlementId = await resolveSettlementId(remittance, input.settlementId, input.creditDate);

  const canUseTxn = await supportsMongoTransactions();
  const session = canUseTxn ? await mongoose.startSession() : undefined;
  let claimed = false;
  try {
    session?.startTransaction();

    // Claim the entry first — only one caller can move it out of "pending".
    const claim = await CodRemittance.findOneAndUpdate(
      { _id: remittance._id, status: CodRemittanceStatus.PENDING },
      {
        $set: {
          status: CodRemittanceStatus.CREDITED,
          creditedAt,
          settledByAdminId: input.adminId,
          settlementId,
        },
      },
      { new: true, session },
    );
    if (!claim) {
      const current = await CodRemittance.findById(remittance._id).select("status").lean();
      throw alreadySettledError(current?.status ?? CodRemittanceStatus.CREDITED);
    }
    claimed = true;

    const txn = await createWalletTransaction({
      walletId: wallet._id.toString(),
      amount: creditAmount,
      type: TransactionType.CREDIT,
      reason: "COD Remittance",
      ref: remittance._id.toString(),
      meta: {
        awb: remittance.awbNumber,
        orderId: remittance.orderNumber,
        courierPartner: remittance.courierPartner,
        utrNumber: input.utrNumber,
        creditedBy: input.adminId,
      },
      session,
    });

    claim.walletTransactionId = txn._id;
    if (input.utrNumber) claim.utrNumber = input.utrNumber;
    if (input.notes) claim.notes = input.notes;
    await claim.save({ session });

    await session?.commitTransaction();

    logger.info(
      `${TAG} Credited ₹${creditAmount} to wallet for AWB=${remittance.awbNumber} userId=${remittance.userId}`,
    );

    return claim;
  } catch (err) {
    await session?.abortTransaction();
    // Without transactions, release the claim if the wallet was never credited.
    if (!session && claimed) {
      await CodRemittance.updateOne(
        {
          _id: remittance._id,
          status: CodRemittanceStatus.CREDITED,
          walletTransactionId: { $exists: false },
        },
        {
          $set: { status: CodRemittanceStatus.PENDING },
          $unset: { creditedAt: "", settledByAdminId: "" },
        },
      ).catch((revertErr) =>
        logger.error(`${TAG} Failed to release claim for ${remittance._id}: ${(revertErr as Error).message}`),
      );
    }
    throw err;
  } finally {
    session?.endSession();
  }
}

// ── Mark a single remittance as settled directly with the seller's bank ──
// Records the payout for reporting only. The wallet balance is NOT changed.

export interface SettleRemittanceWithBankInput {
  remittanceId: string;
  adminId: string;
  utrNumber?: string;
  settledDate?: string;
  amount?: number;
  notes?: string;
  settlementId?: string;
  /** Override the final status; defaults to SETTLED_BANK. Use SETTLED_ADVANCE for bank-advance recovery. */
  finalStatus?: CodRemittanceStatus.SETTLED_BANK | CodRemittanceStatus.SETTLED_ADVANCE;
}

export async function settleCodRemittanceWithBank(
  input: SettleRemittanceWithBankInput,
): Promise<ICodRemittance> {
  const remittance = await CodRemittance.findById(input.remittanceId).lean();
  if (!remittance) throw new AppError(404, "Remittance not found");
  if (remittance.status !== CodRemittanceStatus.PENDING) {
    throw alreadySettledError(remittance.status);
  }

  const settlementId = await resolveSettlementId(remittance, input.settlementId, input.settledDate);
  const bankSettledAmount = input.amount ?? remittance.remittableAmount;
  const finalStatus = input.finalStatus ?? CodRemittanceStatus.SETTLED_BANK;
  const $set: Record<string, unknown> = {
    status: finalStatus,
    bankSettledAt: input.settledDate ? new Date(input.settledDate) : new Date(),
    bankSettledAmount,
    settledByAdminId: input.adminId,
    settlementId,
  };
  if (input.utrNumber?.trim()) $set.utrNumber = input.utrNumber.trim();
  if (input.notes) $set.notes = input.notes;

  // Conditional update — fails if another request already settled this entry.
  const settled = await CodRemittance.findOneAndUpdate(
    { _id: remittance._id, status: CodRemittanceStatus.PENDING },
    { $set },
    { new: true },
  );
  if (!settled) {
    const current = await CodRemittance.findById(remittance._id).select("status").lean();
    throw alreadySettledError(current?.status ?? CodRemittanceStatus.SETTLED_BANK);
  }

  logger.info(
    `${TAG} Settled AWB=${remittance.awbNumber} with bank ₹${bankSettledAmount} userId=${remittance.userId} (wallet untouched)`,
  );

  return settled;
}

// ── Bulk credit from CSV settlement ──

export interface SettlementPreviewItem {
  awbNumber: string;
  courierAmount: number;
  remittanceId?: string;
  ourAmount?: number;
  category: "matched" | "discrepancy" | "not_found" | "already_credited" | "already_settled_bank";
  difference?: number;
}

export async function previewSettlementCsv(
  rows: Array<{ awbNumber: string; amount: number }>,
): Promise<{
  items: SettlementPreviewItem[];
  summary: {
    matched: number;
    discrepancies: number;
    notFound: number;
    alreadyCredited: number;
    alreadySettledBank: number;
  };
}> {
  const items: SettlementPreviewItem[] = [];
  const summary = { matched: 0, discrepancies: 0, notFound: 0, alreadyCredited: 0, alreadySettledBank: 0 };

  for (const row of rows) {
    const remittance = await CodRemittance.findOne({ awbNumber: row.awbNumber }).lean();

    if (!remittance) {
      items.push({ awbNumber: row.awbNumber, courierAmount: row.amount, category: "not_found" });
      summary.notFound++;
      continue;
    }

    if (remittance.status === CodRemittanceStatus.CREDITED) {
      items.push({
        awbNumber: row.awbNumber,
        courierAmount: row.amount,
        remittanceId: remittance._id.toString(),
        ourAmount: remittance.remittableAmount,
        category: "already_credited",
      });
      summary.alreadyCredited++;
      continue;
    }

    if (remittance.status === CodRemittanceStatus.SETTLED_BANK) {
      items.push({
        awbNumber: row.awbNumber,
        courierAmount: row.amount,
        remittanceId: remittance._id.toString(),
        ourAmount: remittance.remittableAmount,
        category: "already_settled_bank",
      });
      summary.alreadySettledBank++;
      continue;
    }

    const diff = Math.abs(row.amount - remittance.remittableAmount);
    if (diff <= 1) {
      items.push({
        awbNumber: row.awbNumber,
        courierAmount: row.amount,
        remittanceId: remittance._id.toString(),
        ourAmount: remittance.remittableAmount,
        category: "matched",
      });
      summary.matched++;
    } else {
      items.push({
        awbNumber: row.awbNumber,
        courierAmount: row.amount,
        remittanceId: remittance._id.toString(),
        ourAmount: remittance.remittableAmount,
        category: "discrepancy",
        difference: row.amount - remittance.remittableAmount,
      });
      summary.discrepancies++;
    }
  }

  return { items, summary };
}

export interface ConfirmSettlementResult {
  /** Entries credited to the wallet (0 in bank mode — kept for older clients). */
  credited: number;
  /** Entries settled in this call, whichever mode was used. */
  settled: number;
  failed: number;
  errors: string[];
  mode: CodSettlementMode;
  settlementId?: string;
}

export async function confirmSettlement(
  remittanceIds: string[],
  utrNumber: string | undefined,
  adminId: string,
  opts?: {
    creditDate?: string;
    notes?: string;
    amount?: number;
    settlementId?: string;
    /** "wallet" (default) credits the wallet; "bank" only records a direct bank payout. */
    mode?: CodSettlementMode;
  },
): Promise<ConfirmSettlementResult> {
  const mode: CodSettlementMode = opts?.mode ?? "wallet";
  let settled = 0;
  let failed = 0;
  const errors: string[] = [];

  // Only use a shared settlementId when the caller explicitly provides one.
  // Each remittance already carries the correct per-day/per-seller settlementId
  // assigned at creation. Deriving one from the first remittance and stamping it
  // onto every entry in the batch overwrites the IDs of orders from different
  // collection dates (the bug that appeared during advance recovery).
  const batchSettlementId = opts?.settlementId;

  let totalOriginal = 0;
  if (opts?.amount !== undefined && remittanceIds.length > 1) {
    const records = await CodRemittance.find({ _id: { $in: remittanceIds } })
      .select("remittableAmount")
      .lean();
    totalOriginal = records.reduce((sum, r) => sum + (r.remittableAmount || 0), 0);
  }

  for (const id of remittanceIds) {
    try {
      let creditAmount = opts?.amount;
      if (opts?.amount !== undefined && remittanceIds.length > 1 && totalOriginal > 0) {
        const rem = await CodRemittance.findById(id).select("remittableAmount").lean();
        if (rem) {
          creditAmount = Math.round((opts.amount * (rem.remittableAmount / totalOriginal)) * 100) / 100;
        }
      }

      if (mode === "bank" || mode === "advance") {
        await settleCodRemittanceWithBank({
          remittanceId: id,
          adminId,
          utrNumber,
          settledDate: opts?.creditDate,
          amount: creditAmount,
          notes: opts?.notes,
          settlementId: batchSettlementId,
          finalStatus: mode === "advance" ? CodRemittanceStatus.SETTLED_ADVANCE : CodRemittanceStatus.SETTLED_BANK,
        });
      } else {
        await creditCodRemittanceToWallet({
          remittanceId: id,
          adminId,
          utrNumber,
          creditDate: opts?.creditDate,
          amount: creditAmount,
          notes: opts?.notes,
          settlementId: batchSettlementId,
        });
      }
      settled++;
    } catch (err) {
      failed++;
      errors.push(`${id}: ${(err as Error).message}`);
      logger.error(`${TAG} Failed to settle remittance ${id} (mode=${mode}): ${(err as Error).message}`);
    }
  }

  return {
    credited: mode === "wallet" ? settled : 0,
    settled,
    failed,
    errors,
    mode,
    settlementId: batchSettlementId,
  };
}

export async function autoCreditPendingRemittances(input: {
  daysOld?: number;
  adminId: string;
  scopeSellerIds?: mongoose.Types.ObjectId[] | string[];
}): Promise<{ credited: number; failed: number; errors: string[] }> {
  // Auto-credit is always wallet mode and only ever picks up "pending" entries,
  // so bank-settled remittances are never credited to the wallet.
  const daysOld = Math.max(1, input.daysOld ?? 30);
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - daysOld);

  const filter: Record<string, unknown> = {
    status: CodRemittanceStatus.PENDING,
    collectedAt: { $lte: cutoff },
  };
  if (input.scopeSellerIds) filter.userId = { $in: input.scopeSellerIds };

  const remittances = await CodRemittance.find(filter).select("_id").lean();
  if (remittances.length === 0) return { credited: 0, failed: 0, errors: [] };

  return confirmSettlement(
    remittances.map((r) => r._id.toString()),
    `AUTO-COD-${new Date().toISOString().slice(0, 10)}`,
    input.adminId,
  );
}

// ── Stats ──

export async function getAdminStats(opts?: {
  scopeSellerIds?: mongoose.Types.ObjectId[] | string[];
}): Promise<{
  totalPending: number;
  todayCredited: number;
  totalCredited: number;
  totalBankSettled: number;
  usersWithPending: number;
}> {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const scopeMatch: Record<string, unknown> = opts?.scopeSellerIds
    ? { userId: { $in: opts.scopeSellerIds } }
    : {};

  const [pendingResult, todayCreditedResult, totalCreditedResult, usersResult, bankSettledResult] = await Promise.all([
    CodRemittance.aggregate([
      { $match: { ...scopeMatch, status: CodRemittanceStatus.PENDING } },
      { $group: { _id: null, total: { $sum: "$remittableAmount" } } },
    ]),
    CodRemittance.aggregate([
      { $match: { ...scopeMatch, status: CodRemittanceStatus.CREDITED, creditedAt: { $gte: today } } },
      { $group: { _id: null, total: { $sum: "$remittableAmount" } } },
    ]),
    CodRemittance.aggregate([
      { $match: { ...scopeMatch, status: CodRemittanceStatus.CREDITED } },
      { $group: { _id: null, total: { $sum: "$remittableAmount" } } },
    ]),
    CodRemittance.distinct("userId", { ...scopeMatch, status: CodRemittanceStatus.PENDING }),
    CodRemittance.aggregate([
      { $match: { ...scopeMatch, status: { $in: [CodRemittanceStatus.SETTLED_BANK, CodRemittanceStatus.SETTLED_ADVANCE] } } },
      { $group: { _id: null, total: { $sum: { $ifNull: ["$bankSettledAmount", "$remittableAmount"] } } } },
    ]),
  ]);

  return {
    totalPending: pendingResult[0]?.total ?? 0,
    todayCredited: todayCreditedResult[0]?.total ?? 0,
    totalCredited: totalCreditedResult[0]?.total ?? 0,
    totalBankSettled: bankSettledResult[0]?.total ?? 0,
    usersWithPending: usersResult.length,
  };
}

// ── Courier Account Ledger ──

export interface CourierLedgerRow {
  courierPartner: string;
  totalCodCollected: number;
  totalRemittable: number;
  pendingAmount: number;
  settledToWallet: number;
  settledToBank: number;
  totalSettled: number;
  pendingCount: number;
  totalCount: number;
}

export async function getAdminCourierLedger(opts?: {
  scopeSellerIds?: mongoose.Types.ObjectId[] | string[];
}): Promise<CourierLedgerRow[]> {
  const scopeMatch: Record<string, unknown> = opts?.scopeSellerIds
    ? { userId: { $in: opts.scopeSellerIds } }
    : {};

  return CodRemittance.aggregate([
    { $match: scopeMatch },
    {
      $group: {
        _id: "$courierPartner",
        totalCodCollected: { $sum: "$codAmount" },
        totalRemittable: { $sum: "$remittableAmount" },
        pendingAmount: {
          $sum: { $cond: [{ $eq: ["$status", CodRemittanceStatus.PENDING] }, "$remittableAmount", 0] },
        },
        settledToWallet: {
          $sum: { $cond: [{ $eq: ["$status", CodRemittanceStatus.CREDITED] }, "$remittableAmount", 0] },
        },
        settledToBank: {
          $sum: {
            $cond: [
              { $eq: ["$status", CodRemittanceStatus.SETTLED_BANK] },
              { $ifNull: ["$bankSettledAmount", "$remittableAmount"] },
              0,
            ],
          },
        },
        pendingCount: { $sum: { $cond: [{ $eq: ["$status", CodRemittanceStatus.PENDING] }, 1, 0] } },
        totalCount: { $sum: 1 },
      },
    },
    {
      $addFields: {
        courierPartner: "$_id",
        totalSettled: { $add: ["$settledToWallet", "$settledToBank"] },
      },
    },
    { $sort: { totalCodCollected: -1 } },
  ]) as Promise<CourierLedgerRow[]>;
}

export async function getSellerStats(userId: string): Promise<{
  remittedTillDate: number;
  remittedCount: number;
  lastRemittanceAmount: number;
  pendingAmount: number;
  pendingCount: number;
  bankSettledAmount: number;
  bankSettledCount: number;
  bankAdvance: number;
}> {
  const userObjId = new mongoose.Types.ObjectId(userId);

  const [credited, pending, lastRemittance, bankSettled, bankAdvance] = await Promise.all([
    CodRemittance.aggregate([
      { $match: { userId: userObjId, status: CodRemittanceStatus.CREDITED } },
      { $group: { _id: null, total: { $sum: "$remittableAmount" }, count: { $sum: 1 } } },
    ]),
    CodRemittance.aggregate([
      { $match: { userId: userObjId, status: CodRemittanceStatus.PENDING } },
      { $group: { _id: null, total: { $sum: "$remittableAmount" }, count: { $sum: 1 } } },
    ]),
    CodRemittance.findOne({ userId: userObjId, status: CodRemittanceStatus.CREDITED })
      .sort({ creditedAt: -1 })
      .lean(),
    CodRemittance.aggregate([
      { $match: { userId: userObjId, status: { $in: [CodRemittanceStatus.SETTLED_BANK, CodRemittanceStatus.SETTLED_ADVANCE] } } },
      {
        $group: {
          _id: null,
          total: { $sum: { $ifNull: ["$bankSettledAmount", "$remittableAmount"] } },
          count: { $sum: 1 },
        },
      },
    ]),
    BankAdvance.aggregate([
      { $match: { userId: userObjId, status: { $in: ["pending", "partial"] } } },
      { $group: { _id: null, total: { $sum: { $subtract: ["$amount", "$recoveredAmount"] } } } },
    ]),
  ]);

  return {
    remittedTillDate: credited[0]?.total ?? 0,
    remittedCount: credited[0]?.count ?? 0,
    lastRemittanceAmount: lastRemittance?.remittableAmount ?? 0,
    pendingAmount: pending[0]?.total ?? 0,
    pendingCount: pending[0]?.count ?? 0,
    bankSettledAmount: bankSettled[0]?.total ?? 0,
    bankSettledCount: bankSettled[0]?.count ?? 0,
    bankAdvance: bankAdvance[0]?.total ?? 0,
  };
}

// ── List remittances ──

export interface ListRemittancesResult {
  remittances: ICodRemittance[];
  pagination: Pagination;
}

export async function listRemittances(opts: {
  userId?: string;
  scopeSellerIds?: mongoose.Types.ObjectId[] | string[];
  status?: string;
  search?: string;
  dateFrom?: string;
  dateTo?: string;
  page?: number;
  limit?: number;
  sort?: Record<string, 1 | -1>;
}): Promise<ListRemittancesResult> {
  const page = opts.page ?? 1;
  const limit = opts.limit ?? 20;
  const skip = (page - 1) * limit;

  const filter: Record<string, unknown> = {};

  if (opts.scopeSellerIds) filter.userId = { $in: opts.scopeSellerIds };
  if (opts.userId) filter.userId = new mongoose.Types.ObjectId(opts.userId);
  if (opts.status) filter.status = opts.status;

  if (opts.search) {
    const regex = { $regex: opts.search, $options: "i" };
    filter.$or = [{ orderNumber: regex }, { awbNumber: regex }];
  }

  if (opts.dateFrom || opts.dateTo) {
    const dateFilter: Record<string, Date> = {};
    if (opts.dateFrom) dateFilter.$gte = new Date(opts.dateFrom);
    if (opts.dateTo) dateFilter.$lte = new Date(opts.dateTo);
    filter.collectedAt = dateFilter;
  }

  await backfillSettlementIds();

  const [total, remittances] = await Promise.all([
    CodRemittance.countDocuments(filter),
    CodRemittance.find(filter).sort(opts.sort ?? { createdAt: -1 }).skip(skip).limit(limit).lean(),
  ]);

  const userIds = [...new Set(remittances.map((r) => r.userId?.toString()).filter(Boolean))];
  const users = userIds.length
    ? await User.find({ _id: { $in: userIds } }).select("_id codPayoutCycleId").lean()
    : [];
  const cycleIds = [
    ...new Set(
      users
        .map((u) => u.codPayoutCycleId?.toString())
        .filter((id): id is string => Boolean(id)),
    ),
  ];
  const cycles = cycleIds.length
    ? await CodPayoutCycle.find({ _id: { $in: cycleIds } }).select("_id name daysAfterDelivery").lean()
    : [];
  const cycleById = new Map(cycles.map((cycle) => [cycle._id.toString(), cycle]));
  const cycleByUserId = new Map(
    users.map((user) => [
      user._id.toString(),
      user.codPayoutCycleId ? cycleById.get(user.codPayoutCycleId.toString()) ?? null : null,
    ]),
  );

  return {
    remittances: remittances.map((row) => {
      const payoutCycle = cycleByUserId.get(row.userId.toString()) ?? null;
      return {
        ...row,
        payoutCycle,
        expectedPayoutAt: expectedPayoutAtFromCycle(row.collectedAt, payoutCycle),
      };
    }) as unknown as ICodRemittance[],
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  };
}

// ── Admin list with user info (aggregation) ──

export async function listRemittancesWithUsers(opts: {
  status?: string;
  search?: string;
  dateFrom?: string;
  dateTo?: string;
  page?: number;
  limit?: number;
  sort?: Record<string, 1 | -1>;
  scopeSellerIds?: mongoose.Types.ObjectId[] | string[];
}) {
  const page = opts.page ?? 1;
  const limit = opts.limit ?? 20;
  const skip = (page - 1) * limit;

  const matchStage: Record<string, unknown> = {};
  if (opts.scopeSellerIds) matchStage.userId = { $in: opts.scopeSellerIds };
  if (opts.status) matchStage.status = opts.status;
  if (opts.dateFrom || opts.dateTo) {
    const dateFilter: Record<string, Date> = {};
    if (opts.dateFrom) dateFilter.$gte = new Date(opts.dateFrom);
    if (opts.dateTo) dateFilter.$lte = new Date(opts.dateTo);
    matchStage.collectedAt = dateFilter;
  }

  const pipeline: mongoose.PipelineStage[] = [
    ...(Object.keys(matchStage).length > 0 ? [{ $match: matchStage }] : []),
    {
      $lookup: {
        from: "demo_panel_users",
        localField: "userId",
        foreignField: "_id",
        as: "user",
      },
    },
    { $unwind: "$user" },
    {
      $lookup: {
        from: "demo_panel_cod_payout_cycles",
        localField: "user.codPayoutCycleId",
        foreignField: "_id",
        as: "payoutCycle",
      },
    },
    { $unwind: { path: "$payoutCycle", preserveNullAndEmptyArrays: true } },
  ];

  // Search across order number, AWB, user details, and merchant ID.
  if (opts.search) {
    const regex = { $regex: opts.search, $options: "i" };
    pipeline.push({
      $match: {
        $or: [
          { orderNumber: regex },
          { awbNumber: regex },
          { "user.email": regex },
          { "user.name": regex },
          { "user.businessName": regex },
          { "user.merchantId": regex },
        ],
      },
    });
  }

  pipeline.push(
    { $sort: opts.sort ?? { createdAt: -1 as const } },
    {
      $facet: {
        data: [
          { $skip: skip },
          { $limit: limit },
          {
            $project: {
              _id: 1,
              userId: 1,
              orderId: 1,
              orderType: 1,
              orderNumber: 1,
              awbNumber: 1,
              courierPartner: 1,
              codAmount: 1,
              remittableAmount: 1,
              status: 1,
              collectedAt: 1,
              creditedAt: 1,
              bankSettledAt: 1,
              bankSettledAmount: 1,
              utrNumber: 1,
              notes: 1,
              "user.email": 1,
              "user.name": 1,
              "user.businessName": 1,
              "user.merchantId": 1,
              "payoutCycle._id": 1,
              "payoutCycle.name": 1,
              "payoutCycle.daysAfterDelivery": 1,
            },
          },
        ],
        total: [{ $count: "count" }],
      },
    },
  );

  const [result] = await CodRemittance.aggregate(pipeline);
  const total = result.total[0]?.count ?? 0;

  return {
    remittances: (result.data ?? []).map((row: any) => ({
      ...row,
      expectedPayoutAt: expectedPayoutAtFromCycle(row.collectedAt, row.payoutCycle),
    })),
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  };
}

// ── Update notes ──

export async function updateRemittanceNotes(
  remittanceId: string,
  notes: string,
): Promise<ICodRemittance> {
  const remittance = await CodRemittance.findByIdAndUpdate(
    remittanceId,
    { $set: { notes } },
    { new: true },
  );
  if (!remittance) throw new AppError(404, "Remittance not found");
  return remittance;
}

// ── Export data ──

export async function getRemittancesForExport(opts: {
  userId?: string;
  scopeSellerIds?: mongoose.Types.ObjectId[] | string[];
  status?: string;
  dateFrom?: string;
  dateTo?: string;
}) {
  const filter: Record<string, unknown> = {};
  if (opts.scopeSellerIds) filter.userId = { $in: opts.scopeSellerIds };
  if (opts.userId) filter.userId = new mongoose.Types.ObjectId(opts.userId);
  if (opts.status) filter.status = opts.status;
  if (opts.dateFrom || opts.dateTo) {
    const dateFilter: Record<string, Date> = {};
    if (opts.dateFrom) dateFilter.$gte = new Date(opts.dateFrom);
    if (opts.dateTo) dateFilter.$lte = new Date(opts.dateTo);
    filter.collectedAt = dateFilter;
  }

  const pipeline: mongoose.PipelineStage[] = [
    { $match: filter },
    { $sort: { createdAt: -1 } },
    {
      $lookup: {
        from: "demo_panel_users",
        localField: "userId",
        foreignField: "_id",
        as: "user",
      },
    },
    { $unwind: { path: "$user", preserveNullAndEmptyArrays: true } },
    {
      $lookup: {
        from: "demo_panel_cod_payout_cycles",
        localField: "user.codPayoutCycleId",
        foreignField: "_id",
        as: "payoutCycle",
      },
    },
    { $unwind: { path: "$payoutCycle", preserveNullAndEmptyArrays: true } },
  ];

  const remittances = await CodRemittance.aggregate(pipeline);
  return remittances.map((row: any) => ({
    ...row,
    expectedPayoutAt: expectedPayoutAtFromCycle(row.collectedAt, row.payoutCycle),
  }));
}

// ── Seller: List Daily Consolidated Settlements ──

/**
 * Status of a group of remittances (one day, one seller).
 * - "credited":     every entry credited to wallet
 * - "settled_bank": every entry paid out by bank transfer
 * - "settled":      fully settled, mix of wallet and bank
 * - "partial":      some entries still pending
 */
export type CodSettlementGroupStatus = "pending" | "partial" | "credited" | "settled_bank" | "advance" | "settled_advance_wallet" | "settled";

function groupSettlementStatus(
  pendingCount: number,
  creditedCount: number,
  bankSettledCount: number,
  advanceSettledCount = 0,
): CodSettlementGroupStatus {
  const settledCount = creditedCount + bankSettledCount + advanceSettledCount;
  if (settledCount === 0) return "pending";
  if (pendingCount > 0) return "partial";
  if (bankSettledCount === 0 && advanceSettledCount === 0) return "credited";
  if (creditedCount === 0 && bankSettledCount === 0) return "advance";
  if (creditedCount === 0) return "settled_bank";
  if (bankSettledCount === 0 && advanceSettledCount > 0) return "settled_advance_wallet";
  return "settled";
}

export interface SellerDailySettlementOrder {
  _id: string;
  orderId: string;
  orderNumber: string;
  awbNumber: string;
  courierPartner: string;
  codAmount: number;
  remittableAmount: number;
  status: CodRemittanceStatus;
  collectedAt: Date;
  deliveredDate: Date | string;
  creditedAt?: Date | null;
  bankSettledAt?: Date | null;
  bankSettledAmount?: number | null;
  utrNumber?: string | null;
  settlementId?: string;
  notes?: string;
}

export interface SellerDailySettlement {
  _id: string;
  settlementDate: string;
  collectedDateStr: string;
  settlementId?: string;
  utrNumber?: string | null;
  couriers: string[];
  ordersCount: number;
  totalOrders: number;
  codAmount: number;
  codCollected: number;
  remittableAmount: number;
  status: CodSettlementGroupStatus;
  pendingCount: number;
  creditedCount: number;
  bankSettledCount: number;
  creditedAt?: Date | null;
  bankSettledAt?: Date | null;
  orders: SellerDailySettlementOrder[];
}

export interface ListSellerDailySettlementsResult {
  settlements: SellerDailySettlement[];
  pagination: Pagination;
}

export async function listSellerDailySettlements(opts: {
  userId: string;
  status?: string;
  dateFrom?: string;
  dateTo?: string;
  search?: string;
  page?: number;
  limit?: number;
  sort?: Record<string, 1 | -1>;
}): Promise<ListSellerDailySettlementsResult> {
  const page = opts.page ?? 1;
  const limit = opts.limit ?? 10;
  const skip = (page - 1) * limit;

  await backfillSettlementIds();

  const userObjId = new mongoose.Types.ObjectId(opts.userId);

  // Fetch user's payout cycle to compute accurate settlement dates
  const user = await User.findById(userObjId).select("codPayoutCycleId").lean();
  let cycle = null;
  if (user?.codPayoutCycleId) {
    cycle = await CodPayoutCycle.findById(user.codPayoutCycleId).lean();
  }
  if (!cycle) {
    cycle = await CodPayoutCycle.findOne({ name: "D+7", isActive: true }).lean();
  }
  const daysAfterDelivery = Math.max(0, Number(cycle?.daysAfterDelivery ?? DEFAULT_PAYOUT_DAYS));
  const cycleMs = daysAfterDelivery * 24 * 60 * 60 * 1000;

  // Strict seller isolation
  const matchStage: Record<string, unknown> = { userId: userObjId };
  if (opts.status) matchStage.status = opts.status;
  if (opts.search) {
    const regex = { $regex: opts.search, $options: "i" };
    matchStage.$or = [{ orderNumber: regex }, { awbNumber: regex }, { settlementId: regex }, { utrNumber: regex }];
  }

  const pipeline: mongoose.PipelineStage[] = [
    { $match: matchStage },
    {
      $addFields: {
        collectedDateStr: {
          $dateToString: {
            format: "%Y-%m-%d",
            date: "$collectedAt",
          },
        },
        computedSettlementDate: {
          $switch: {
            branches: [
              {
                case: {
                  $and: [
                    { $eq: ["$status", CodRemittanceStatus.CREDITED] },
                    { $ifNull: ["$creditedAt", false] },
                  ],
                },
                then: "$creditedAt",
              },
              {
                case: {
                  $and: [
                    { $eq: ["$status", CodRemittanceStatus.SETTLED_BANK] },
                    { $ifNull: ["$bankSettledAt", false] },
                  ],
                },
                then: "$bankSettledAt",
              },
            ],
            default: { $add: ["$collectedAt", cycleMs] },
          },
        },
      },
    },
    {
      $addFields: {
        settlementDateStr: {
          $dateToString: {
            format: "%Y-%m-%d",
            date: "$computedSettlementDate",
          },
        },
      },
    },
  ];

  if (opts.dateFrom || opts.dateTo) {
    const dateMatch: Record<string, string> = {};
    if (opts.dateFrom) dateMatch.$gte = opts.dateFrom.slice(0, 10);
    if (opts.dateTo) dateMatch.$lte = opts.dateTo.slice(0, 10);
    pipeline.push({ $match: { collectedDateStr: dateMatch } });
  }

  pipeline.push(
    {
      $group: {
        _id: "$collectedDateStr",
        collectedDateStr: { $first: "$collectedDateStr" },
        settlementDate: { $max: "$settlementDateStr" },
        settlementId: { $max: "$settlementId" },
        couriers: { $addToSet: "$courierPartner" },
        ordersCount: { $sum: 1 },
        codCollected: { $sum: "$codAmount" },
        remittableAmount: { $sum: "$remittableAmount" },
        minCollectedAt: { $min: "$collectedAt" },
        pendingCount: {
          $sum: { $cond: [{ $eq: ["$status", "pending"] }, 1, 0] },
        },
        creditedCount: {
          $sum: { $cond: [{ $eq: ["$status", "credited"] }, 1, 0] },
        },
        bankSettledCount: {
          $sum: { $cond: [{ $eq: ["$status", CodRemittanceStatus.SETTLED_BANK] }, 1, 0] },
        },
        advanceSettledCount: {
          $sum: { $cond: [{ $eq: ["$status", CodRemittanceStatus.SETTLED_ADVANCE] }, 1, 0] },
        },
        creditedAt: { $max: "$creditedAt" },
        bankSettledAt: { $max: "$bankSettledAt" },
        utrNumber: { $max: "$utrNumber" },
        orders: {
          $push: {
            _id: "$_id",
            orderId: "$orderId",
            orderNumber: "$orderNumber",
            awbNumber: "$awbNumber",
            courierPartner: "$courierPartner",
            codAmount: "$codAmount",
            remittableAmount: "$remittableAmount",
            status: "$status",
            collectedAt: "$collectedAt",
            deliveredDate: "$collectedDateStr",
            creditedAt: "$creditedAt",
            bankSettledAt: "$bankSettledAt",
            bankSettledAmount: "$bankSettledAmount",
            utrNumber: "$utrNumber",
            settlementId: "$settlementId",
          },
        },
      },
    },
    {
      $sort: (() => {
        if (opts.sort && Object.keys(opts.sort).length > 0) {
          // Map frontend sort field names to the actual grouped field names
          const fieldMap: Record<string, string> = {
            collectedAt: "_id",
            codAmount: "codCollected",
            remittableAmount: "remittableAmount",
            createdAt: "_id",
            creditedAt: "creditedAt",
            settlementDate: "settlementDate",
          };
          const mapped: Record<string, 1 | -1> = {};
          for (const [k, dir] of Object.entries(opts.sort)) {
            const mappedKey = fieldMap[k] ?? k;
            mapped[mappedKey] = dir;
          }
          return mapped;
        }
        return { _id: -1 };
      })(),
    },
    {
      $facet: {
        data: [{ $skip: skip }, { $limit: limit }],
        totalCount: [{ $count: "count" }],
      },
    },
  );

  const [result] = await CodRemittance.aggregate(pipeline);
  const total = result?.totalCount?.[0]?.count ?? 0;
  const rawSettlements = result?.data ?? [];

  const settlements: SellerDailySettlement[] = rawSettlements.map((s: any) => {
    const status = groupSettlementStatus(s.pendingCount, s.creditedCount, s.bankSettledCount, s.advanceSettledCount ?? 0);

    return {
      _id: s._id,
      settlementDate: s.settlementDate,
      collectedDateStr: s.collectedDateStr ?? "",
      settlementId: s.settlementId ?? (s.orders?.[0]?.settlementId || undefined),
      utrNumber: s.utrNumber ?? (s.orders?.find((o: any) => o.utrNumber)?.utrNumber || undefined),
      couriers: (s.couriers || []).filter(Boolean),
      ordersCount: s.ordersCount,
      totalOrders: s.ordersCount,
      codAmount: Number(s.codCollected.toFixed(2)),
      codCollected: Number(s.codCollected.toFixed(2)),
      remittableAmount: Number(s.remittableAmount.toFixed(2)),
      status,
      pendingCount: s.pendingCount,
      creditedCount: s.creditedCount,
      bankSettledCount: s.bankSettledCount,
      creditedAt: s.creditedAt ?? null,
      bankSettledAt: s.bankSettledAt ?? null,
      orders: (s.orders || []).map((o: any) => ({
        _id: o._id.toString(),
        orderId: o.orderId.toString(),
        orderNumber: o.orderNumber,
        awbNumber: o.awbNumber,
        courierPartner: o.courierPartner,
        codAmount: o.codAmount,
        remittableAmount: o.remittableAmount,
        status: o.status,
        collectedAt: o.collectedAt,
        deliveredDate: o.deliveredDate || o.collectedAt,
        creditedAt: o.creditedAt ?? null,
        bankSettledAt: o.bankSettledAt ?? null,
        bankSettledAmount: o.bankSettledAmount ?? null,
        utrNumber: o.utrNumber ?? null,
        settlementId: o.settlementId,
      })),
    };
  });

  return {
    settlements,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  };
}

// ── Admin: list remittances grouped by Date and Seller ──

export interface AdminDailySettlementUser {
  _id: string;
  name?: string;
  email?: string;
  businessName?: string;
  merchantId?: string;
}

export interface AdminDailySettlementPayoutCycle {
  _id?: string;
  name?: string;
  daysAfterDelivery?: number;
}

export interface AdminDailySettlement {
  _id: string;
  collectedDateStr: string;
  settlementDate: string;
  settlementId?: string;
  utrNumber?: string;
  userId: string;
  user: AdminDailySettlementUser | null;
  payoutCycle?: AdminDailySettlementPayoutCycle | null;
  couriers: string[];
  ordersCount: number;
  totalOrders: number;
  codAmount: number;
  codCollected: number;
  remittableAmount: number;
  pendingCount: number;
  creditedCount: number;
  bankSettledCount: number;
  status: CodSettlementGroupStatus;
  creditedAt?: Date | null;
  bankSettledAt?: Date | null;
  /** Seller's current wallet balance; only present when the admin may view wallets. */
  walletBalance?: number | null;
  orders: SellerDailySettlementOrder[];
}

export interface ListAdminDailySettlementsResult {
  settlements: AdminDailySettlement[];
  remittances: AdminDailySettlement[];
  pagination: Pagination;
}

interface AdminDailySettlementFilters {
  status?: string;
  dateFrom?: string;
  dateTo?: string;
  nextDateFrom?: string;
  nextDateTo?: string;
  search?: string;
  sort?: Record<string, 1 | -1>;
  scopeSellerIds?: mongoose.Types.ObjectId[] | string[];
  userId?: string;
}

/** Filtered, grouped and sorted pipeline shared by the admin list and its CSV export. */
function buildAdminDailySettlementsPipeline(opts: AdminDailySettlementFilters): mongoose.PipelineStage[] {
  const matchStage: Record<string, unknown> = {};
  if (opts.userId) {
    matchStage.userId = new mongoose.Types.ObjectId(opts.userId);
  } else if (opts.scopeSellerIds) {
    matchStage.userId = { $in: opts.scopeSellerIds };
  }
  if (
    opts.status === CodRemittanceStatus.PENDING ||
    opts.status === CodRemittanceStatus.CREDITED ||
    opts.status === CodRemittanceStatus.SETTLED_BANK ||
    opts.status === CodRemittanceStatus.SETTLED_ADVANCE
  ) {
    matchStage.status = opts.status;
  }

  const pipeline: mongoose.PipelineStage[] = [
    ...(Object.keys(matchStage).length > 0 ? [{ $match: matchStage }] : []),
    {
      $addFields: {
        collectedDateStr: {
          $dateToString: {
            format: "%Y-%m-%d",
            date: "$collectedAt",
          },
        },
      },
    },
  ];

  if (opts.dateFrom || opts.dateTo) {
    const dateMatch: Record<string, string> = {};
    if (opts.dateFrom) dateMatch.$gte = opts.dateFrom.slice(0, 10);
    if (opts.dateTo) dateMatch.$lte = opts.dateTo.slice(0, 10);
    pipeline.push({ $match: { collectedDateStr: dateMatch } });
  }

  pipeline.push(
    {
      $group: {
        _id: {
          date: "$collectedDateStr",
          userId: "$userId",
        },
        collectedDateStr: { $first: "$collectedDateStr" },
        settlementId: { $max: "$settlementId" },
        userId: { $first: "$userId" },
        couriers: { $addToSet: "$courierPartner" },
        ordersCount: { $sum: 1 },
        codCollected: { $sum: "$codAmount" },
        remittableAmount: { $sum: "$remittableAmount" },
        minCollectedAt: { $min: "$collectedAt" },
        pendingCount: {
          $sum: { $cond: [{ $eq: ["$status", "pending"] }, 1, 0] },
        },
        creditedCount: {
          $sum: { $cond: [{ $eq: ["$status", "credited"] }, 1, 0] },
        },
        bankSettledCount: {
          $sum: { $cond: [{ $eq: ["$status", CodRemittanceStatus.SETTLED_BANK] }, 1, 0] },
        },
        advanceSettledCount: {
          $sum: { $cond: [{ $eq: ["$status", CodRemittanceStatus.SETTLED_ADVANCE] }, 1, 0] },
        },
        creditedAt: { $max: "$creditedAt" },
        bankSettledAt: { $max: "$bankSettledAt" },
        utrNumber: { $max: "$utrNumber" },
        orders: {
          $push: {
            _id: "$_id",
            orderId: "$orderId",
            orderNumber: "$orderNumber",
            awbNumber: "$awbNumber",
            courierPartner: "$courierPartner",
            codAmount: "$codAmount",
            remittableAmount: "$remittableAmount",
            status: "$status",
            collectedAt: "$collectedAt",
            deliveredDate: "$collectedDateStr",
            creditedAt: "$creditedAt",
            bankSettledAt: "$bankSettledAt",
            bankSettledAmount: "$bankSettledAmount",
            utrNumber: "$utrNumber",
            notes: "$notes",
            settlementId: "$settlementId",
          },
        },
      },
    },
    {
      $lookup: {
        from: "demo_panel_users",
        localField: "userId",
        foreignField: "_id",
        as: "user",
      },
    },
    { $unwind: { path: "$user", preserveNullAndEmptyArrays: true } },
    {
      $lookup: {
        from: "demo_panel_cod_payout_cycles",
        localField: "user.codPayoutCycleId",
        foreignField: "_id",
        as: "payoutCycle",
      },
    },
    { $unwind: { path: "$payoutCycle", preserveNullAndEmptyArrays: true } },
    {
      $addFields: {
        settlementDate: {
          $cond: [
            { $ifNull: ["$minCollectedAt", false] },
            {
              $dateToString: {
                format: "%Y-%m-%d",
                timezone: "Asia/Kolkata",
                date: {
                  $add: [
                    "$minCollectedAt",
                    {
                      $multiply: [
                        { $ifNull: ["$payoutCycle.daysAfterDelivery", DEFAULT_PAYOUT_DAYS] },
                        86400000,
                      ],
                    },
                  ],
                },
              },
            },
            "$collectedDateStr",
          ],
        },
      },
    },
  );

  if (opts.nextDateFrom || opts.nextDateTo) {
    const nextDateMatch: Record<string, string> = {};
    if (opts.nextDateFrom) nextDateMatch.$gte = opts.nextDateFrom.slice(0, 10);
    if (opts.nextDateTo) nextDateMatch.$lte = opts.nextDateTo.slice(0, 10);
    pipeline.push({ $match: { settlementDate: nextDateMatch } });
  }

  if (opts.search) {
    const regex = { $regex: opts.search, $options: "i" };
    pipeline.push({
      $match: {
        $or: [
          { "user.name": regex },
          { "user.email": regex },
          { "user.businessName": regex },
          { "user.merchantId": regex },
          { "orders.orderNumber": regex },
          { "orders.awbNumber": regex },
          { settlementId: regex },
          { "orders.settlementId": regex },
          { utrNumber: regex },
          { "orders.utrNumber": regex },
        ],
      },
    });
  }

  // Filter for 'partial' status after grouping if requested
  if (opts.status === "partial") {
    pipeline.push({
      $match: {
        pendingCount: { $gt: 0 },
        $or: [{ creditedCount: { $gt: 0 } }, { bankSettledCount: { $gt: 0 } }],
      },
    });
  }

  const sortMap: Record<string, string> = {
    collectedAt: "collectedDateStr",
    collectedDateStr: "collectedDateStr",
    codAmount: "codCollected",
    remittableAmount: "remittableAmount",
    createdAt: "collectedDateStr",
    creditedAt: "creditedAt",
    settlementDate: "minCollectedAt",
  };
  const sortObj: Record<string, 1 | -1> = {};
  if (opts.sort && Object.keys(opts.sort).length > 0) {
    for (const [k, dir] of Object.entries(opts.sort)) {
      const field = sortMap[k] ?? k;
      sortObj[field] = dir;
    }
  } else {
    sortObj["collectedDateStr"] = -1;
  }

  pipeline.push({ $sort: sortObj });
  return pipeline;
}

function toAdminDailySettlement(s: any): AdminDailySettlement {
  const status = groupSettlementStatus(s.pendingCount, s.creditedCount, s.bankSettledCount, s.advanceSettledCount ?? 0);

  const daysAfterDelivery = Math.max(0, Number(s.payoutCycle?.daysAfterDelivery ?? DEFAULT_PAYOUT_DAYS));
  const cycleMs = daysAfterDelivery * 24 * 60 * 60 * 1000;
  const computedSettlementDate = s.minCollectedAt
    ? new Date(new Date(s.minCollectedAt).getTime() + cycleMs).toISOString().slice(0, 10)
    : s.collectedDateStr;

  return {
    _id: `${s.collectedDateStr}_${s.userId}`,
    collectedDateStr: s.collectedDateStr ?? "",
    settlementDate: computedSettlementDate,
    settlementId: s.settlementId ?? (s.orders?.[0]?.settlementId || undefined),
    utrNumber: s.utrNumber ?? (s.orders?.find((o: any) => o.utrNumber)?.utrNumber || undefined),
    userId: s.userId ? s.userId.toString() : "",
    user: s.user
      ? {
          _id: s.user._id.toString(),
          name: s.user.name,
          email: s.user.email,
          businessName: s.user.businessName,
          merchantId: s.user.merchantId,
        }
      : null,
    payoutCycle: s.payoutCycle
      ? {
          _id: s.payoutCycle._id?.toString(),
          name: s.payoutCycle.name,
          daysAfterDelivery: s.payoutCycle.daysAfterDelivery,
        }
      : null,
    couriers: (s.couriers || []).filter(Boolean),
    ordersCount: s.ordersCount,
    totalOrders: s.ordersCount,
    codAmount: Number(s.codCollected.toFixed(2)),
    codCollected: Number(s.codCollected.toFixed(2)),
    remittableAmount: Number(s.remittableAmount.toFixed(2)),
    pendingCount: s.pendingCount,
    creditedCount: s.creditedCount,
    bankSettledCount: s.bankSettledCount,
    status,
    creditedAt: s.creditedAt ?? null,
    bankSettledAt: s.bankSettledAt ?? null,
    orders: (s.orders || []).map((o: any) => ({
      _id: o._id.toString(),
      orderId: o.orderId.toString(),
      orderNumber: o.orderNumber,
      awbNumber: o.awbNumber,
      courierPartner: o.courierPartner,
      codAmount: o.codAmount,
      remittableAmount: o.remittableAmount,
      status: o.status,
      collectedAt: o.collectedAt,
      deliveredDate: o.deliveredDate || o.collectedAt,
      creditedAt: o.creditedAt ?? null,
      bankSettledAt: o.bankSettledAt ?? null,
      bankSettledAmount: o.bankSettledAmount ?? null,
      utrNumber: o.utrNumber ?? null,
      notes: o.notes ?? "",
      settlementId: o.settlementId,
    })),
  };
}

export async function listAdminDailySettlements(
  opts: AdminDailySettlementFilters & {
    page?: number;
    limit?: number;
    /** Attach each seller's current wallet balance (caller checks wallet.view). */
    includeWalletBalance?: boolean;
  },
): Promise<ListAdminDailySettlementsResult> {
  const page = opts.page ?? 1;
  const limit = opts.limit ?? 20;
  const skip = (page - 1) * limit;

  await backfillSettlementIds();

  const pipeline = buildAdminDailySettlementsPipeline(opts);
  pipeline.push({
    $facet: {
      data: [{ $skip: skip }, { $limit: limit }],
      totalCount: [{ $count: "count" }],
    },
  });

  const [result] = await CodRemittance.aggregate(pipeline);
  const total = result?.totalCount?.[0]?.count ?? 0;
  const settlements: AdminDailySettlement[] = (result?.data ?? []).map(toAdminDailySettlement);

  // One wallet lookup for the sellers on this page only
  if (opts.includeWalletBalance && settlements.length > 0) {
    const userIds = [...new Set(settlements.map((s) => s.userId).filter(Boolean))];
    const wallets = await Wallet.find({ userId: { $in: userIds } }).select("userId balance").lean();
    const balanceByUser = new Map(wallets.map((w) => [w.userId.toString(), w.balance]));
    for (const s of settlements) {
      s.walletBalance = balanceByUser.get(s.userId) ?? null;
    }
  }

  return {
    settlements,
    remittances: settlements,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  };
}

/** Every grouped row matching the admin list filters, unpaginated, for the CSV export. */
export async function getAdminDailySettlementsForExport(
  opts: AdminDailySettlementFilters,
): Promise<AdminDailySettlement[]> {
  await backfillSettlementIds();
  const rows = await CodRemittance.aggregate(buildAdminDailySettlementsPipeline(opts)).allowDiskUse(true);
  return rows.map(toAdminDailySettlement);
}

// ── Backfill settlement IDs for any legacy records missing them ──

export async function backfillSettlementIds(): Promise<{ updated: number }> {
  try {
    const missing = await CodRemittance.find({
      $or: [{ settlementId: { $exists: false } }, { settlementId: null }, { settlementId: "" }],
    })
      .select("_id userId collectedAt createdAt")
      .lean();

    if (missing.length === 0) return { updated: 0 };

    logger.info(`${TAG} Backfilling settlement IDs for ${missing.length} records...`);

    const groups = new Map<string, { userId: string; date: Date; dateStr: string; ids: mongoose.Types.ObjectId[] }>();

    for (const item of missing) {
      const date = item.collectedAt || item.createdAt || new Date();
      const dateStr = date.toISOString().slice(0, 10);
      const key = `${item.userId.toString()}_${dateStr}`;
      const existingGroup = groups.get(key);
      if (existingGroup) {
        existingGroup.ids.push(item._id);
      } else {
        groups.set(key, { userId: item.userId.toString(), date, dateStr, ids: [item._id] });
      }
    }

    let updated = 0;
    const sortedGroups = Array.from(groups.values()).sort((a, b) => a.date.getTime() - b.date.getTime());
    for (const group of sortedGroups) {
      const dayStart = new Date(`${group.dateStr}T00:00:00.000Z`);
      const dayEnd = new Date(`${group.dateStr}T23:59:59.999Z`);

      const existingWithId = await CodRemittance.findOne({
        userId: group.userId,
        collectedAt: { $gte: dayStart, $lte: dayEnd },
        settlementId: { $exists: true, $ne: "" },
      })
        .select("settlementId")
        .lean();

      let settlementId = existingWithId?.settlementId;
      if (!settlementId) {
        const user = await User.findById(group.userId).select("merchantId").lean();
        const merchantId = user?.merchantId || "MER-000000";
        settlementId = await generateSettlementId(merchantId, group.dateStr);
      }

      await CodRemittance.updateMany(
        { _id: { $in: group.ids } },
        { $set: { settlementId } },
      );
      updated += group.ids.length;
    }

    logger.info(`${TAG} Successfully backfilled settlement IDs for ${updated} records.`);
    return { updated };
  } catch (err) {
    logger.error(`${TAG} Error backfilling settlement IDs:`, err);
    return { updated: 0 };
  }
}
