import crypto from "crypto";
import mongoose from "mongoose";
import { getRazorpay, getRazorpayKeyId } from "../config/razorpay.js";
import {
  CreditBillingSetting,
  CreditSettlement,
  CreditStatement,
  type CreditSettlementMethod,
  type CreditStatementFrequency,
  type CreditStatementStatus,
  type ICreditBillingSetting,
  type ICreditStatement,
} from "../models/CreditBilling.js";
import { CodRemittance, CodRemittanceStatus } from "../models/CodRemittance.js";
import { BankAdvance, type BankAdvanceStatus } from "../models/BankAdvance.js";
import { confirmSettlement } from "./codRemittance.js";
import { TransactionType } from "../models/WalletTransaction.js";
import { Wallet } from "../models/Wallet.js";
import { User } from "../models/User.js";
import type { Pagination } from "../types/index.js";
import { AppError } from "../utils/AppError.js";
import { createWalletTransaction, createWallet, getWalletByUserId } from "./wallet.js";
import { notifyAdmins, notifyAsync } from "./notificationService.js";
import { generatePaymentId, generateSettlementId, generateAdvanceId } from "./idGenerator.js";

const DEFAULT_SETTING = {
  creditLimit: 0,
  statementFrequency: "monthly" as CreditStatementFrequency,
  statementGenerationDay: 1,
  creditDueDate: null as Date | null,
  settlementModes: ["cod", "razorpay", "manual"] as CreditSettlementMethod[],
  usageAlertThresholdPercent: 80,
};

function normalizeAmount(amount: number): number {
  return Math.round(Number(amount) * 100) / 100;
}

function daysFromNow(days: number): Date {
  const date = new Date();
  date.setDate(date.getDate() + days);
  date.setHours(23, 59, 59, 999);
  return date;
}

function previousPeriod() {
  const end = new Date();
  end.setHours(23, 59, 59, 999);
  const start = new Date(end);
  start.setMonth(start.getMonth() - 1);
  start.setHours(0, 0, 0, 0);
  return { start, end };
}

function statementNumber(userId: string): string {
  return `CR-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}-${userId.slice(-6)}-${Date.now().toString(36).toUpperCase()}`;
}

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

export function computeCreditSummary(balance: number, creditLimit: number) {
  const usedCredit = Math.max(0, -balance);
  return {
    balance,
    creditLimit,
    usedCredit,
    availableCredit: Math.max(0, creditLimit - usedCredit),
    availableBalance: Math.max(0, balance + creditLimit),
  };
}

export async function getEffectiveCreditSetting(userId: string) {
  const sellerSetting = await CreditBillingSetting.findOne({ scope: "seller", userId });
  const setting = sellerSetting ?? {
    _id: undefined,
    ...DEFAULT_SETTING,
  };

  return {
    source: sellerSetting ? "seller" : "none",
    _id: setting._id,
    creditLimit: setting.creditLimit,
    statementFrequency: setting.statementFrequency,
    statementGenerationDay: setting.statementGenerationDay,
    creditDueDate: setting.creditDueDate ?? null,
    settlementModes: setting.settlementModes,
    usageAlertThresholdPercent: setting.usageAlertThresholdPercent,
  };
}

export async function updateCreditSetting(opts: {
  scope: "global" | "seller";
  userId?: string;
  creditLimit: number;
  statementFrequency: CreditStatementFrequency;
  statementGenerationDay: number;
  creditDueDate?: string;
  settlementModes: CreditSettlementMethod[];
  usageAlertThresholdPercent: number;
  adminId: string;
}) {
  if (opts.scope === "seller" && !opts.userId) {
    throw new AppError(400, "Seller userId is required");
  }
  if (opts.scope === "global" && opts.userId) {
    throw new AppError(400, "Global settings cannot include a seller userId");
  }
  if (opts.scope === "global") {
    throw new AppError(400, "Global credit limit is disabled. Assign credit per seller.");
  }
  const wallet = opts.userId ? await getWalletByUserId(opts.userId) : null;
  const usedCredit = wallet ? Math.max(0, -wallet.balance) : 0;
  if (opts.creditLimit < usedCredit) {
    throw new AppError(400, `Credit limit cannot be lower than current used credit Rs ${usedCredit}`);
  }
  const creditDueDate = opts.creditDueDate ? new Date(opts.creditDueDate) : null;
  if (opts.creditLimit > 0 && !creditDueDate) {
    throw new AppError(400, "Credit due date is required when assigning a credit limit");
  }

  const setting = await CreditBillingSetting.findOneAndUpdate(
    { scope: opts.scope, userId: opts.scope === "seller" ? opts.userId : null },
    {
      $set: {
        creditLimit: opts.creditLimit,
        statementFrequency: opts.statementFrequency,
        statementGenerationDay: opts.statementGenerationDay,
        creditDueDate,
        settlementModes: opts.settlementModes,
        usageAlertThresholdPercent: opts.usageAlertThresholdPercent,
        updatedByAdminId: opts.adminId,
      },
      $setOnInsert: { createdByAdminId: opts.adminId },
    },
    { upsert: true, returnDocument: "after" },
  );

  if (opts.scope === "seller" && opts.userId) {
    notifyAsync({
      userId: opts.userId,
      event: "credit.limit_updated",
      data: { creditLimit: opts.creditLimit, statementGenerationDay: opts.statementGenerationDay },
    });
  }

  return setting;
}

export async function getCreditSummary(userId: string) {
  await createWallet(userId);
  const [wallet, setting, openStatements] = await Promise.all([
    getWalletByUserId(userId),
    getEffectiveCreditSetting(userId),
    CreditStatement.find({ userId, status: { $in: ["open", "partially_settled", "overdue"] } })
      .sort({ dueDate: 1 })
      .lean(),
  ]);

  const summary = computeCreditSummary(wallet.balance, setting.creditLimit);
  return {
    ...summary,
    currency: wallet.currency,
    setting,
    unsettledStatementAmount: openStatements.reduce((sum, s) => sum + (s.pendingBalance ?? 0), 0),
    nextDueDate: openStatements[0]?.dueDate ?? null,
  };
}

export interface AssignedCreditSummary {
  userId: string;
  merchantId: string | null;
  name: string | null;
  email: string | null;
  businessName: string | null;
  balance: number;
  creditLimit: number;
  usedCredit: number;
  availableCredit: number;
  unsettledStatementAmount: number;
  nextDueDate: Date | null;
}

export async function listAssignedCreditSummaries(opts?: {
  scopeSellerIds?: mongoose.Types.ObjectId[] | string[];
}): Promise<AssignedCreditSummary[]> {
  const filter: Record<string, unknown> = {
    scope: "seller",
    creditLimit: { $gt: 0 },
  };
  if (opts?.scopeSellerIds?.length) {
    filter.userId = { $in: opts.scopeSellerIds };
  }

  const settings = await CreditBillingSetting.find(filter)
    .sort({ updatedAt: -1 })
    .lean();
  const userIds = settings
    .map((setting) => setting.userId)
    .filter(Boolean) as mongoose.Types.ObjectId[];

  if (userIds.length === 0) return [];

  const [users, wallets, openStatements] = await Promise.all([
    User.find({ _id: { $in: userIds } })
      .select("name email businessName merchantId")
      .lean(),
    Wallet.find({ userId: { $in: userIds } }).select("userId balance").lean(),
    CreditStatement.find({
      userId: { $in: userIds },
      status: { $in: ["open", "partially_settled", "overdue"] },
    })
      .sort({ dueDate: 1 })
      .select("userId pendingBalance dueDate")
      .lean(),
  ]);

  const userMap = new Map(users.map((user) => [user._id.toString(), user]));
  const walletMap = new Map(wallets.map((wallet) => [wallet.userId.toString(), wallet]));
  const statementMap = new Map<string, { total: number; nextDueDate: Date | null }>();
  for (const statement of openStatements) {
    const key = statement.userId.toString();
    const current = statementMap.get(key) ?? { total: 0, nextDueDate: null };
    current.total += Number(statement.pendingBalance ?? 0);
    if (!current.nextDueDate || statement.dueDate < current.nextDueDate) {
      current.nextDueDate = statement.dueDate;
    }
    statementMap.set(key, current);
  }

  return settings.map((setting) => {
    const userId = setting.userId!.toString();
    const user = userMap.get(userId);
    const wallet = walletMap.get(userId);
    const balance = Number(wallet?.balance ?? 0);
    const summary = computeCreditSummary(balance, Number(setting.creditLimit ?? 0));
    const statements = statementMap.get(userId) ?? { total: 0, nextDueDate: null };

    return {
      userId,
      merchantId: user?.merchantId ?? null,
      name: user?.name ?? null,
      email: user?.email ?? null,
      businessName: user?.businessName ?? null,
      balance: summary.balance,
      creditLimit: summary.creditLimit,
      usedCredit: summary.usedCredit,
      availableCredit: summary.availableCredit,
      unsettledStatementAmount: normalizeAmount(statements.total),
      nextDueDate: statements.nextDueDate,
    };
  });
}

export async function listCreditStatements(opts: {
  userId?: string;
  status?: CreditStatementStatus;
  search?: string;
  dateFrom?: string;
  dateTo?: string;
  page?: number;
  limit?: number;
  scopeSellerIds?: mongoose.Types.ObjectId[] | string[];
}): Promise<{
  statements: Array<Record<string, unknown>>;
  pagination: Pagination;
}> {
  const page = opts.page ?? 1;
  const limit = opts.limit ?? 20;
  const skip = (page - 1) * limit;
  const match: Record<string, unknown> = {};

  if (opts.scopeSellerIds) match.userId = { $in: opts.scopeSellerIds };
  if (opts.userId) match.userId = new mongoose.Types.ObjectId(opts.userId);
  if (opts.status) match.status = opts.status;
  if (opts.dateFrom || opts.dateTo) {
    const range: Record<string, Date> = {};
    if (opts.dateFrom) range.$gte = new Date(opts.dateFrom);
    if (opts.dateTo) range.$lte = new Date(opts.dateTo);
    match.createdAt = range;
  }

  const pipeline: mongoose.PipelineStage[] = [
    { $match: match },
    {
      $lookup: {
        from: "demo_panel_users",
        localField: "userId",
        foreignField: "_id",
        as: "user",
      },
    },
    { $unwind: { path: "$user", preserveNullAndEmptyArrays: true } },
  ];

  if (opts.search) {
    const regex = { $regex: opts.search, $options: "i" };
    pipeline.push({
      $match: {
        $or: [
          { statementNumber: regex },
          { "user.name": regex },
          { "user.email": regex },
          { "user.businessName": regex },
          { "user.merchantId": regex },
        ],
      },
    });
  }

  pipeline.push(
    { $sort: { createdAt: -1 } },
    {
      $facet: {
        data: [{ $skip: skip }, { $limit: limit }],
        total: [{ $count: "count" }],
      },
    },
  );

  const [result] = await CreditStatement.aggregate(pipeline);
  return {
    statements: result?.data ?? [],
    pagination: {
      page,
      limit,
      total: result?.total?.[0]?.count ?? 0,
      totalPages: Math.ceil((result?.total?.[0]?.count ?? 0) / limit),
    },
  };
}

export async function listCreditSettlements(opts: { statementId?: string; userId?: string }) {
  const filter: Record<string, unknown> = {};
  if (opts.statementId) filter.statementId = opts.statementId;
  if (opts.userId) filter.userId = opts.userId;
  return CreditSettlement.find(filter).sort({ createdAt: -1 }).lean();
}

export async function generateCreditStatement(opts: {
  userId: string;
  periodStart?: string;
  periodEnd?: string;
  dueDate?: string;
  notes?: string;
  adminId?: string;
}): Promise<ICreditStatement> {
  const wallet = await getWalletByUserId(opts.userId);
  const setting = await getEffectiveCreditSetting(opts.userId);
  const period = previousPeriod();
  const periodStart = opts.periodStart ? new Date(opts.periodStart) : period.start;
  const periodEnd = opts.periodEnd ? new Date(opts.periodEnd) : period.end;
  const dueDate = opts.dueDate
    ? new Date(opts.dueDate)
    : setting.creditDueDate
      ? new Date(setting.creditDueDate)
      : daysFromNow(7);
  const usedCredit = normalizeAmount(Math.max(0, -wallet.balance));

  if (usedCredit <= 0) {
    throw new AppError(400, "Seller has no used credit to bill");
  }

  const existing = await CreditStatement.findOne({
    userId: opts.userId,
    status: { $in: ["open", "partially_settled", "overdue"] },
  });
  if (existing) {
    throw new AppError(400, "Seller already has an unsettled credit statement");
  }

  const statement = await CreditStatement.create({
    userId: opts.userId,
    statementNumber: statementNumber(opts.userId),
    periodStart,
    periodEnd,
    dueDate,
    creditLimit: setting.creditLimit,
    openingBalance: wallet.balance,
    creditUsed: usedCredit,
    amountDue: usedCredit,
    pendingBalance: usedCredit,
    generatedByAdminId: opts.adminId,
    notes: opts.notes,
  });

  notifyAsync({
    userId: opts.userId,
    event: "credit.statement_generated",
    data: {
      statementNumber: statement.statementNumber,
      amount: statement.amountDue,
      dueDate: statement.dueDate.toISOString().slice(0, 10),
    },
  });

  return statement;
}

export async function generateStatementsForEligibleSellers(opts: {
  adminId: string;
  dueDate?: string;
  periodStart?: string;
  periodEnd?: string;
}) {
  const wallets = await Wallet.find({ balance: { $lt: 0 } }).select("userId").lean();
  const results: Array<{ userId: string; status: "generated" | "skipped"; message?: string; statementId?: string }> = [];

  for (const wallet of wallets) {
    try {
      const statement = await generateCreditStatement({
        userId: wallet.userId.toString(),
        adminId: opts.adminId,
        dueDate: opts.dueDate,
        periodStart: opts.periodStart,
        periodEnd: opts.periodEnd,
      });
      results.push({ userId: wallet.userId.toString(), status: "generated", statementId: statement._id.toString() });
    } catch (err) {
      results.push({ userId: wallet.userId.toString(), status: "skipped", message: (err as Error).message });
    }
  }

  return results;
}

function nextStatementStatus(statement: ICreditStatement): CreditStatementStatus {
  if (statement.pendingBalance <= 0) return "settled";
  if (statement.settledByCod + statement.settledByRazorpay + statement.settledManually > 0) {
    return "partially_settled";
  }
  return statement.dueDate < new Date() ? "overdue" : "open";
}

async function assertSettlementAllowed(userId: string, method: CreditSettlementMethod) {
  const setting = await getEffectiveCreditSetting(userId);
  if (!setting.settlementModes.includes(method)) {
    throw new AppError(400, `${method.toUpperCase()} settlement is not enabled for this seller`);
  }
}

async function applySettlement(opts: {
  statement: ICreditStatement;
  method: CreditSettlementMethod;
  amount: number;
  adminId?: string;
  remittanceId?: string;
  walletTransactionId?: mongoose.Types.ObjectId;
  razorpayOrderId?: string;
  razorpayPaymentId?: string;
  utrNumber?: string;
  notes?: string;
  session?: mongoose.ClientSession;
}) {
  const amount = normalizeAmount(opts.amount);
  if (amount <= 0) throw new AppError(400, "Settlement amount must be positive");
  if (opts.statement.status === "settled" || opts.statement.pendingBalance <= 0) {
    throw new AppError(400, "Credit statement is already settled");
  }
  if (amount > opts.statement.pendingBalance + 0.01) {
    throw new AppError(400, "Settlement amount exceeds pending statement balance");
  }

  if (opts.method === "cod") opts.statement.settledByCod = normalizeAmount(opts.statement.settledByCod + amount);
  if (opts.method === "razorpay") {
    opts.statement.settledByRazorpay = normalizeAmount(opts.statement.settledByRazorpay + amount);
  }
  if (opts.method === "manual") {
    opts.statement.settledManually = normalizeAmount(opts.statement.settledManually + amount);
  }

  opts.statement.pendingBalance = normalizeAmount(Math.max(0, opts.statement.pendingBalance - amount));
  opts.statement.status = nextStatementStatus(opts.statement);
  if (opts.statement.status === "settled") opts.statement.paidAt = new Date();
  if (opts.razorpayOrderId) opts.statement.razorpayOrderId = opts.razorpayOrderId;
  if (opts.razorpayPaymentId) opts.statement.razorpayPaymentId = opts.razorpayPaymentId;
  await opts.statement.save({ session: opts.session });

  const [settlement] = await CreditSettlement.create(
    [
      {
        statementId: opts.statement._id,
        userId: opts.statement.userId,
        method: opts.method,
        amount,
        remittanceId: opts.remittanceId,
        walletTransactionId: opts.walletTransactionId,
        razorpayOrderId: opts.razorpayOrderId,
        razorpayPaymentId: opts.razorpayPaymentId,
        utrNumber: opts.utrNumber,
        notes: opts.notes,
        createdByAdminId: opts.adminId,
      },
    ],
    { session: opts.session },
  );

  notifyAsync({
    userId: opts.statement.userId.toString(),
    event: "credit.settlement_applied",
    data: {
      statementNumber: opts.statement.statementNumber,
      amount,
      method: opts.method,
      pendingBalance: opts.statement.pendingBalance,
    },
  });

  if (opts.method === "razorpay") {
    const seller = await User.findById(opts.statement.userId).select("name firstName email").lean();
    notifyAdmins("admin.credit_payment_received", {
      sellerName: seller?.name ?? seller?.firstName ?? "A seller",
      amount,
      statementNumber: opts.statement.statementNumber,
    });
  }

  return { statement: opts.statement, settlement };
}

export async function settleStatementManually(opts: {
  statementId: string;
  amount: number;
  adminId: string;
  utrNumber?: string;
  notes?: string;
}) {
  const statement = await CreditStatement.findById(opts.statementId);
  if (!statement) throw new AppError(404, "Credit statement not found");
  await assertSettlementAllowed(statement.userId.toString(), "manual");
  const wallet = await getWalletByUserId(statement.userId.toString());
  const canUseTxn = await supportsMongoTransactions();
  const session = canUseTxn ? await mongoose.startSession() : undefined;

  try {
    session?.startTransaction();
    const txn = await createWalletTransaction({
      walletId: wallet._id.toString(),
      amount: opts.amount,
      type: TransactionType.CREDIT,
      reason: "Credit billing manual settlement",
      ref: statement._id.toString(),
      meta: { statementNumber: statement.statementNumber, utrNumber: opts.utrNumber, notes: opts.notes },
      session,
    });
    const result = await applySettlement({
      statement,
      method: "manual",
      amount: opts.amount,
      adminId: opts.adminId,
      walletTransactionId: txn._id,
      utrNumber: opts.utrNumber,
      notes: opts.notes,
      session,
    });
    await session?.commitTransaction();
    return result;
  } catch (err) {
    await session?.abortTransaction();
    throw err;
  } finally {
    session?.endSession();
  }
}

export async function settleStatementFromCodRemittance(opts: {
  statementId: string;
  remittanceId?: string;
  remittanceIds?: string[];
  amount?: number;
  adminId: string;
  notes?: string;
}) {
  const statement = await CreditStatement.findById(opts.statementId);
  if (!statement) throw new AppError(404, "Credit statement not found");
  await assertSettlementAllowed(statement.userId.toString(), "cod");

  const targetIds = opts.remittanceIds && opts.remittanceIds.length > 0
    ? opts.remittanceIds
    : opts.remittanceId
    ? [opts.remittanceId]
    : [];

  if (targetIds.length === 0) {
    throw new AppError(400, "At least one COD remittance is required");
  }

  const remittances = await CodRemittance.find({ _id: { $in: targetIds } });
  if (remittances.length === 0) throw new AppError(404, "No COD remittances found");

  for (const rem of remittances) {
    if (rem.status === CodRemittanceStatus.SETTLED_BANK) {
      throw new AppError(400, `Remittance ${rem.awbNumber || rem._id} is already settled with bank`);
    }
    if (rem.status !== CodRemittanceStatus.PENDING) {
      throw new AppError(400, `Remittance ${rem.awbNumber || rem._id} is already credited`);
    }
    if (rem.userId.toString() !== statement.userId.toString()) {
      throw new AppError(400, `Remittance ${rem.awbNumber || rem._id} belongs to a different seller`);
    }
  }

  const totalRemittable = normalizeAmount(
    remittances.reduce((sum, r) => sum + (r.remittableAmount || 0), 0)
  );
  if (totalRemittable <= 0) {
    throw new AppError(400, "Selected COD remittances have zero remittable amount");
  }

  const wallet = await getWalletByUserId(statement.userId.toString());
  const requestedAmount = opts.amount !== undefined ? normalizeAmount(Number(opts.amount)) : statement.pendingBalance;
  const settlementAmount = normalizeAmount(
    Math.min(requestedAmount, statement.pendingBalance, totalRemittable)
  );

  if (settlementAmount <= 0) {
    throw new AppError(400, "Settlement amount must be positive");
  }

  const canUseTxn = await supportsMongoTransactions();
  const session = canUseTxn ? await mongoose.startSession() : undefined;

  try {
    session?.startTransaction();

    const settlementTxn = await createWalletTransaction({
      walletId: wallet._id.toString(),
      amount: settlementAmount,
      type: TransactionType.CREDIT,
      reason: "Credit billing settled via COD remittance",
      ref: statement._id.toString(),
      meta: {
        statementNumber: statement.statementNumber,
        remittanceCount: remittances.length,
        remittanceIds: targetIds,
      },
      session,
    });

    let remainingDeduction = settlementAmount;
    const seller = await User.findById(statement.userId).select("merchantId").lean();
    const defaultSettlementId = await generateSettlementId(
      seller?.merchantId || "MER-000000",
      new Date(),
    );

    for (const rem of remittances) {
      const remAmount = rem.remittableAmount || 0;
      const deductFromThis = normalizeAmount(Math.min(remainingDeduction, remAmount));
      const remainingCodAmount = normalizeAmount(Math.max(0, remAmount - deductFromThis));
      remainingDeduction = normalizeAmount(Math.max(0, remainingDeduction - deductFromThis));

      let sellerCodTxnId: mongoose.Types.ObjectId | undefined;
      if (remainingCodAmount > 0) {
        const sellerTxn = await createWalletTransaction({
          walletId: wallet._id.toString(),
          amount: remainingCodAmount,
          type: TransactionType.CREDIT,
          reason: "COD Remittance",
          ref: rem._id.toString(),
          meta: {
            awb: rem.awbNumber,
            orderId: rem.orderNumber,
            courierPartner: rem.courierPartner,
            creditStatementId: statement._id.toString(),
          },
          session,
        });
        sellerCodTxnId = sellerTxn._id;
      }

      rem.status = CodRemittanceStatus.CREDITED;
      rem.creditedAt = new Date();
      rem.walletTransactionId = sellerCodTxnId ?? settlementTxn._id;
      if (!rem.settlementId) {
        rem.settlementId = defaultSettlementId;
      }
      rem.notes = [
        rem.notes,
        opts.notes,
        deductFromThis > 0
          ? `Credit statement ${statement.statementNumber} settled by Rs ${deductFromThis}`
          : undefined,
      ]
        .filter(Boolean)
        .join(" | ");

      // Conditional write: if another request settled this entry (wallet or
      // bank) in the meantime, abort instead of settling it twice.
      const claim = await CodRemittance.updateOne(
        { _id: rem._id, status: CodRemittanceStatus.PENDING },
        {
          $set: {
            status: rem.status,
            creditedAt: rem.creditedAt,
            walletTransactionId: rem.walletTransactionId,
            settlementId: rem.settlementId,
            notes: rem.notes,
          },
        },
        { session },
      );
      if (claim.matchedCount === 0) {
        throw new AppError(409, `Remittance ${rem.awbNumber || rem._id} was already settled`);
      }
    }

    const result = await applySettlement({
      statement,
      method: "cod",
      amount: settlementAmount,
      adminId: opts.adminId,
      remittanceId: targetIds[0],
      walletTransactionId: settlementTxn._id,
      notes: opts.notes,
      session,
    });

    await session?.commitTransaction();

    if (settlementAmount < statement.amountDue) {
      notifyAdmins("admin.credit_cod_insufficient", {
        statementNumber: statement.statementNumber,
        settledAmount: settlementAmount,
        pendingBalance: result.statement.pendingBalance,
      });
    }

    return result;
  } catch (err) {
    await session?.abortTransaction();
    throw err;
  } finally {
    session?.endSession();
  }
}

export async function createCreditSettlementRazorpayOrder(opts: {
  userId: string;
  statementId: string;
  amount?: number;
}) {
  const statement = await CreditStatement.findOne({ _id: opts.statementId, userId: opts.userId });
  if (!statement) throw new AppError(404, "Credit statement not found");
  await assertSettlementAllowed(opts.userId, "razorpay");
  if (statement.pendingBalance <= 0) throw new AppError(400, "Statement already settled");

  const amount = normalizeAmount(opts.amount ?? statement.pendingBalance);
  if (amount <= 0 || amount > statement.pendingBalance) throw new AppError(400, "Invalid payment amount");

  const rzp = getRazorpay();
  const paymentId = await generatePaymentId();
  const order = await rzp.orders.create({
    amount: Math.round(amount * 100),
    currency: "INR",
    receipt: paymentId,
    notes: {
      userId: opts.userId,
      statementId: opts.statementId,
      paymentId,
      purpose: "credit_statement_settlement",
    },
  });

  statement.razorpayOrderId = order.id;
  await statement.save();

  return { orderId: order.id, amount, currency: "INR", keyId: getRazorpayKeyId() };
}

export async function verifyCreditSettlementRazorpay(opts: {
  userId: string;
  statementId: string;
  razorpayOrderId: string;
  razorpayPaymentId: string;
  razorpaySignature: string;
}) {
  const expectedSignature = crypto
    .createHmac("sha256", process.env.RAZORPAY_KEY_SECRET!)
    .update(`${opts.razorpayOrderId}|${opts.razorpayPaymentId}`)
    .digest("hex");
  if (expectedSignature !== opts.razorpaySignature) {
    throw new AppError(400, "Payment verification failed");
  }

  const statement = await CreditStatement.findOne({ _id: opts.statementId, userId: opts.userId });
  if (!statement) throw new AppError(404, "Credit statement not found");
  await assertSettlementAllowed(opts.userId, "razorpay");
  const payment = await getRazorpay().payments.fetch(opts.razorpayPaymentId);
  if (payment.status !== "captured" && payment.status !== "authorized") {
    throw new AppError(400, `Payment not completed (status: ${payment.status})`);
  }

  const amount = normalizeAmount(Number(payment.amount) / 100);
  const paymentId =
    typeof payment.notes?.paymentId === "string" && payment.notes.paymentId
      ? payment.notes.paymentId
      : await generatePaymentId();
  const wallet = await getWalletByUserId(opts.userId);
  const canUseTxn = await supportsMongoTransactions();
  const session = canUseTxn ? await mongoose.startSession() : undefined;

  try {
    session?.startTransaction();
    const txn = await createWalletTransaction({
      walletId: wallet._id.toString(),
      amount,
      type: TransactionType.CREDIT,
      reason: "Credit billing Razorpay settlement",
      ref: statement._id.toString(),
      meta: { razorpayOrderId: opts.razorpayOrderId, razorpayPaymentId: opts.razorpayPaymentId, paymentId },
      session,
    });
    const result = await applySettlement({
      statement,
      method: "razorpay",
      amount,
      razorpayOrderId: opts.razorpayOrderId,
      razorpayPaymentId: opts.razorpayPaymentId,
      walletTransactionId: txn._id,
      session,
    });
    await session?.commitTransaction();
    return result;
  } catch (err) {
    await session?.abortTransaction();
    throw err;
  } finally {
    session?.endSession();
  }
}

export async function exportCreditStatementsCsv(opts: Parameters<typeof listCreditStatements>[0]) {
  const { statements } = await listCreditStatements({ ...opts, page: 1, limit: 10000 });
  const rows = [
    ["Statement", "Merchant ID", "Seller", "Email", "Amount Due", "Pending", "Status", "Due Date", "Generated At"],
    ...statements.map((s: any) => [
      s.statementNumber,
      s.user?.merchantId || "",
      s.user?.businessName || s.user?.name || "",
      s.user?.email || "",
      String(s.amountDue ?? 0),
      String(s.pendingBalance ?? 0),
      s.status,
      s.dueDate ? new Date(s.dueDate).toISOString().slice(0, 10) : "",
      s.createdAt ? new Date(s.createdAt).toISOString() : "",
    ]),
  ];
  return rows
    .map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(","))
    .join("\n");
}

export async function getCreditBillingStats(opts: { scopeSellerIds?: string[] } = {}) {
  const { scopeSellerIds } = opts;
  const stmtFilter: Record<string, unknown> = {};
  if (scopeSellerIds?.length) {
    stmtFilter.userId = { $in: scopeSellerIds.map(id => new mongoose.Types.ObjectId(id)) };
  }

  const settingFilter: Record<string, unknown> = { scope: "seller", creditLimit: { $gt: 0 } };
  if (scopeSellerIds?.length) {
    settingFilter.userId = { $in: scopeSellerIds.map(id => new mongoose.Types.ObjectId(id)) };
  }

  const walletFilter: Record<string, unknown> = { balance: { $lt: 0 } };
  if (scopeSellerIds?.length) {
    walletFilter.userId = { $in: scopeSellerIds.map(id => new mongoose.Types.ObjectId(id)) };
  }

  const [creditLimitResult, totalsResult, negativeWalletCount, overdueResult, pendingResult] = await Promise.all([
    // Total Advances Issued = sum of all sellers' credit limits
    CreditBillingSetting.aggregate([
      { $match: settingFilter },
      { $group: { _id: null, totalIssued: { $sum: "$creditLimit" } } },
    ]),
    // Recovered and outstanding from statements
    CreditStatement.aggregate([
      { $match: stmtFilter },
      {
        $group: {
          _id: null,
          totalRecovered: { $sum: { $subtract: ["$amountDue", "$pendingBalance"] } },
          outstanding: { $sum: "$pendingBalance" },
        },
      },
    ]),
    // Active Advance Sellers = sellers with negative wallet balance
    Wallet.aggregate([
      { $match: walletFilter },
      { $count: "count" },
    ]),
    // Overdue advances
    CreditStatement.aggregate([
      { $match: { ...stmtFilter, status: "overdue" } },
      { $group: { _id: null, amount: { $sum: "$pendingBalance" }, count: { $sum: 1 } } },
    ]),
    // Pending (open) statements count
    CreditStatement.aggregate([
      { $match: { ...stmtFilter, status: "open" } },
      { $group: { _id: null, count: { $sum: 1 } } },
    ]),
  ]);

  const [totalBankAdvance] = await Promise.all([
    getBankAdvanceTotal(scopeSellerIds),
  ]);

  return {
    totalIssued: creditLimitResult[0]?.totalIssued ?? 0,
    totalRecovered: totalsResult[0]?.totalRecovered ?? 0,
    outstanding: totalsResult[0]?.outstanding ?? 0,
    overdueAmount: overdueResult[0]?.amount ?? 0,
    overdueCount: overdueResult[0]?.count ?? 0,
    pendingCount: pendingResult[0]?.count ?? 0,
    activeSellersCount: negativeWalletCount[0]?.count ?? 0,
    totalBankAdvance,
  };
}

export async function getAdvanceSellerRegister(opts?: { scopeSellerIds?: string[] }) {
  const settingFilter: Record<string, unknown> = { scope: "seller", creditLimit: { $gt: 0 } };
  if (opts?.scopeSellerIds?.length) {
    settingFilter.userId = { $in: opts.scopeSellerIds.map(id => new mongoose.Types.ObjectId(id)) };
  }

  const settings = await CreditBillingSetting.find(settingFilter).select("userId creditLimit").lean();
  const userIds = settings.map(s => s.userId).filter(Boolean) as mongoose.Types.ObjectId[];
  if (!userIds.length) return { sellers: [], totals: { pendingCod: 0, negativeWalletBalance: 0, outstanding: 0, bankAdvance: 0 } };

  const [users, wallets, codSettlements, bankAdvanceAgg] = await Promise.all([
    User.find({ _id: { $in: userIds } }).select("name businessName email merchantId").lean(),
    Wallet.find({ userId: { $in: userIds } }).select("userId balance").lean(),
    CodRemittance.aggregate([
      { $match: { userId: { $in: userIds }, status: CodRemittanceStatus.PENDING } },
      { $group: { _id: "$userId", pendingCod: { $sum: "$remittableAmount" } } },
    ]),
    BankAdvance.aggregate([
      { $match: { userId: { $in: userIds } } },
      { $group: { _id: "$userId", bankAdvance: { $sum: "$amount" } } },
    ]),
  ]);

  const userMap = new Map(users.map(u => [u._id.toString(), u]));
  const walletMap = new Map(wallets.map(w => [w.userId.toString(), w]));
  const codMap = new Map(codSettlements.map((s: any) => [s._id.toString(), s]));
  const bankAdvanceMap = new Map(bankAdvanceAgg.map((b: any) => [b._id.toString(), b]));

  const sellers = settings.map(setting => {
    const userId = setting.userId!.toString();
    const user = userMap.get(userId);
    const walletBalance = Number(walletMap.get(userId)?.balance ?? 0);
    const negativeWalletBalance = walletBalance < 0 ? Math.abs(walletBalance) : 0;
    const pendingCod = Number(codMap.get(userId)?.pendingCod ?? 0);
    const bankAdvance = Number(bankAdvanceMap.get(userId)?.bankAdvance ?? 0);
    const outstanding = pendingCod - bankAdvance - negativeWalletBalance;
    return {
      userId,
      sellerName: (user as any)?.businessName || (user as any)?.name || (user as any)?.email || "Unknown",
      merchantId: (user as any)?.merchantId ?? null,
      creditLimit: Number(setting.creditLimit),
      pendingCod,
      negativeWalletBalance,
      outstanding,
      bankAdvance,
    };
  });

  const totals = sellers.reduce(
    (acc, s) => ({
      pendingCod: acc.pendingCod + s.pendingCod,
      negativeWalletBalance: acc.negativeWalletBalance + s.negativeWalletBalance,
      outstanding: acc.outstanding + s.outstanding,
      bankAdvance: acc.bankAdvance + s.bankAdvance,
    }),
    { pendingCod: 0, negativeWalletBalance: 0, outstanding: 0, bankAdvance: 0 }
  );

  return { sellers, totals };
}

// ── Bank Advance ──────────────────────────────────────────────────────────────

export async function createBankAdvance(opts: {
  userId: string;
  amount: number;
  bankReferenceNumber?: string;
  bankName?: string;
  ourBankName?: string;
  notes?: string;
  adminId: string;
}) {
  const advanceId = await generateAdvanceId();
  const advance = await BankAdvance.create({
    advanceId,
    userId: new mongoose.Types.ObjectId(opts.userId),
    amount: opts.amount,
    bankReferenceNumber: opts.bankReferenceNumber,
    bankName: opts.bankName,
    ourBankName: opts.ourBankName,
    notes: opts.notes,
    createdByAdminId: new mongoose.Types.ObjectId(opts.adminId),
  });
  return advance;
}

export async function listBankAdvances(opts: {
  userId?: string;
  scopeSellerIds?: string[];
  page?: number;
  limit?: number;
}) {
  const filter: Record<string, unknown> = {};
  if (opts.userId) filter.userId = new mongoose.Types.ObjectId(opts.userId);
  if (opts.scopeSellerIds?.length) filter.userId = { $in: opts.scopeSellerIds.map(id => new mongoose.Types.ObjectId(id)) };

  const page = opts.page ?? 1;
  const limit = opts.limit ?? 50;
  const skip = (page - 1) * limit;

  const [advances, total] = await Promise.all([
    BankAdvance.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .populate<{ userId: { _id: mongoose.Types.ObjectId; name: string; businessName: string; email: string; merchantId: string } }>("userId", "name businessName email merchantId")
      .lean(),
    BankAdvance.countDocuments(filter),
  ]);

  return { advances, total, page, limit };
}

const WALLET_TRANSFER_THRESHOLD = 10_000;

export async function recoverBankAdvanceWithCod(opts: {
  advanceId: string;
  remittanceIds: string[];
  /** IDs whose total exceeds the advance — handled separately based on amount. */
  excessRemittanceIds?: string[];
  /** Total remittable amount of excess IDs. */
  excessAmount?: number;
  amount: number;
  notes?: string;
  adminId: string;
}) {
  const advance = await BankAdvance.findById(opts.advanceId);
  if (!advance) throw new AppError(404, "Bank advance not found");
  if (advance.status === "recovered") throw new AppError(400, "Bank advance is already fully recovered");

  // IDs that directly cover the advance are always settled as bank
  const advanceIds = opts.remittanceIds.filter(
    (id) => !(opts.excessRemittanceIds ?? []).includes(id),
  );

  let settled = 0;
  let credited = 0;
  let failed = 0;
  const errors: string[] = [];

  if (advanceIds.length > 0) {
    const r = await confirmSettlement(advanceIds, undefined, opts.adminId, { mode: "advance", notes: opts.notes });
    settled += r.settled ?? 0;
    failed += r.failed;
    errors.push(...r.errors);
  }

  // Excess IDs: credit to wallet when ≤ threshold, otherwise bank
  if ((opts.excessRemittanceIds ?? []).length > 0) {
    const excessMode = (opts.excessAmount ?? 0) > WALLET_TRANSFER_THRESHOLD ? "bank" : "wallet";
    const r = await confirmSettlement(opts.excessRemittanceIds!, undefined, opts.adminId, { mode: excessMode, notes: opts.notes });
    settled += r.settled ?? 0;
    credited += r.credited ?? 0;
    failed += r.failed;
    errors.push(...r.errors);
  }

  const newRecovered = Math.min(advance.recoveredAmount + opts.amount, advance.amount);
  const newStatus: BankAdvanceStatus = newRecovered >= advance.amount ? "recovered" : newRecovered > 0 ? "partial" : advance.status;

  const updated = await BankAdvance.findByIdAndUpdate(
    advance._id,
    { $set: { recoveredAmount: newRecovered, status: newStatus, ...(opts.notes ? { notes: opts.notes } : {}) } },
    { new: true },
  );

  return { advance: updated, settlement: { settled, credited, failed, errors } };
}

export async function getBankAdvanceTotal(scopeSellerIds?: string[]) {
  const filter: Record<string, unknown> = {};
  if (scopeSellerIds?.length) filter.userId = { $in: scopeSellerIds.map(id => new mongoose.Types.ObjectId(id)) };
  const [result] = await BankAdvance.aggregate([
    { $match: filter },
    { $group: { _id: null, total: { $sum: "$amount" } } },
  ]);
  return result?.total ?? 0;
}

export async function notifyCreditUsageIfNeeded(userId: string, orderId: string, debitAmount: number) {
  const summary = await getCreditSummary(userId);
  if (summary.usedCredit <= 0) return;

  notifyAsync({
    userId,
    event: "credit.used",
    data: {
      orderId,
      amount: debitAmount,
      usedCredit: summary.usedCredit,
      availableCredit: summary.availableCredit,
    },
  });

  const thresholdAmount = summary.creditLimit * (summary.setting.usageAlertThresholdPercent / 100);
  if (summary.creditLimit > 0 && summary.usedCredit >= thresholdAmount) {
    const seller = await User.findById(userId).select("name firstName email businessName").lean();
    notifyAdmins("admin.credit_usage_threshold", {
      sellerName: seller?.businessName ?? seller?.name ?? seller?.firstName ?? "A seller",
      usedCredit: summary.usedCredit,
      creditLimit: summary.creditLimit,
      threshold: summary.setting.usageAlertThresholdPercent,
    });
  }
}
