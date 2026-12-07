import dotenv from "dotenv";
import mongoose from "mongoose";
import { User, UserRole } from "../models/User.js";
import { Wallet } from "../models/Wallet.js";
import { WalletTransaction, TransactionType } from "../models/WalletTransaction.js";
import { Order, type OrderStatus } from "../models/Order.js";
import logger from "../config/logger.js";

/**
 * Same correction as fixCancelledOrderWalletCredits.ts, run across every
 * seller (User.role === "user") instead of a single user.
 *
 * For each user: finds their wallet, scans all `credit` wallet transactions
 * whose `ref` points at an order, and for any whose linked order has reached
 * one of FLIP_STATUSES (i.e. shipped or further along — any status except the
 * pre-shipment ones: created/processing/booked/pickup_initiated), flips that
 * transaction to `debit` — with a matching -2x balance correction (the entry
 * was counted as +amount; it should've been -amount, a swing of 2x).
 *
 * Dry-run by default. Pass --apply to actually write changes.
 * Processes users in batches to avoid loading the whole platform into memory at once.
 *
 * Usage:
 *   tsx src/scripts/fixCancelledOrderWalletCreditsAllUsers.ts            # preview only
 *   tsx src/scripts/fixCancelledOrderWalletCreditsAllUsers.ts --apply    # apply changes
 */

dotenv.config();

const apply = process.argv.includes("--apply");
const BATCH_SIZE = 200;

const FLIP_STATUSES: OrderStatus[] = [
  "shipped",
  "in_transit",
  "out_for_delivery",
  "delivered",
  "ndr",
  "rto_initiated",
  "rto_in_transit",
  "rto_delivered",
  "cancelled",
  "lost",
];

interface Candidate {
  mongoId: mongoose.Types.ObjectId;
  transactionId: string;
  walletId: mongoose.Types.ObjectId;
  ref: string;
  amount: number;
}

interface UserSummary {
  userId: string;
  email?: string;
  merchantId?: string;
  walletId: string;
  candidateCount: number;
  totalAmount: number;
  balanceAdjustment: number;
  flipped?: number;
  failed?: number;
}

async function main() {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error("MONGODB_URI is not defined");

  await mongoose.connect(uri);
  logger.info("Connected to MongoDB");
  console.log(`\nMode: ${apply ? "APPLY (will write changes)" : "DRY RUN (no changes will be written)"}`);

  const userIds = await User.find({ role: UserRole.USER }).distinct("_id");
  console.log(`\nFound ${userIds.length} user(s) with role "user".`);

  const userSummaries: UserSummary[] = [];
  let usersWithoutWallet = 0;

  let grandCandidates = 0;
  let grandAmount = 0;
  let grandBalanceAdjustment = 0;
  let grandFlipped = 0;
  let grandFailed = 0;

  for (let i = 0; i < userIds.length; i += BATCH_SIZE) {
    const batchUserIds = userIds.slice(i, i + BATCH_SIZE);

    const users = await User.find({ _id: { $in: batchUserIds } })
      .select("_id email merchantId")
      .lean();
    const userById = new Map(users.map((u) => [String(u._id), u]));

    const wallets = await Wallet.find({ userId: { $in: batchUserIds } })
      .select("_id userId balance")
      .lean();
    if (wallets.length < batchUserIds.length) {
      usersWithoutWallet += batchUserIds.length - wallets.length;
    }
    const walletIds = wallets.map((w) => w._id);
    const walletByUserId = new Map(wallets.map((w) => [String(w.userId), w]));
    const userIdByWalletId = new Map(wallets.map((w) => [String(w._id), String(w.userId)]));

    if (walletIds.length === 0) continue;

    const creditTxns = await WalletTransaction.find({
      walletId: { $in: walletIds },
      type: TransactionType.CREDIT,
      ref: { $exists: true, $nin: [null, ""] },
    })
      .select("_id transactionId amount ref walletId")
      .lean();

    if (creditTxns.length === 0) continue;

    const refs = [...new Set(creditTxns.map((t) => t.ref as string))];
    const orders = await Order.find({ orderId: { $in: refs } })
      .select("orderId status")
      .lean();
    const orderByRef = new Map(orders.map((o) => [o.orderId, o]));

    const candidatesByWallet = new Map<string, Candidate[]>();
    for (const txn of creditTxns) {
      const ref = txn.ref as string;
      const order = orderByRef.get(ref);
      if (!order || !FLIP_STATUSES.includes(order.status)) continue;

      const walletKey = String(txn.walletId);
      const candidate: Candidate = {
        mongoId: txn._id,
        transactionId: txn.transactionId ?? String(txn._id),
        walletId: txn.walletId,
        ref,
        amount: txn.amount,
      };
      const list = candidatesByWallet.get(walletKey) ?? [];
      list.push(candidate);
      candidatesByWallet.set(walletKey, list);
    }

    for (const [walletKey, candidates] of candidatesByWallet) {
      const userIdKey = userIdByWalletId.get(walletKey);
      if (!userIdKey) continue;
      const user = userById.get(userIdKey);
      const wallet = walletByUserId.get(userIdKey)!;

      const totalAmount = candidates.reduce((sum, c) => sum + c.amount, 0);
      const balanceAdjustment = -2 * totalAmount;

      const summary: UserSummary = {
        userId: userIdKey,
        email: user?.email,
        merchantId: user?.merchantId,
        walletId: walletKey,
        candidateCount: candidates.length,
        totalAmount,
        balanceAdjustment,
      };

      grandCandidates += candidates.length;
      grandAmount += totalAmount;
      grandBalanceAdjustment += balanceAdjustment;

      if (apply) {
        const bulkTxnOps = candidates.map((c) => ({
          updateOne: {
            filter: { _id: c.mongoId, type: TransactionType.CREDIT },
            update: { $set: { type: TransactionType.DEBIT } },
          },
        }));
        await WalletTransaction.bulkWrite(bulkTxnOps);

        // Re-query for exactly which candidates actually flipped (and their amounts) —
        // never assume uniform amounts or infer success from modifiedCount alone.
        const flippedTxns = await WalletTransaction.find({
          _id: { $in: candidates.map((c) => c.mongoId) },
          type: TransactionType.DEBIT,
        })
          .select("amount")
          .lean();
        const flipped = flippedTxns.length;
        const failed = candidates.length - flipped;
        const flippedAmount = flippedTxns.reduce((sum, t) => sum + t.amount, 0);

        if (flipped > 0) {
          await Wallet.updateOne({ _id: wallet._id }, { $inc: { balance: -2 * flippedAmount } });
        }

        summary.flipped = flipped;
        summary.failed = failed;
        grandFlipped += flipped;
        grandFailed += failed;
      }

      userSummaries.push(summary);
    }

    console.log(`  ...processed users ${i + 1}-${Math.min(i + BATCH_SIZE, userIds.length)} of ${userIds.length}`);
  }

  console.log("\n── Per-user summary (only users with matching transactions) ──");
  for (const s of userSummaries) {
    const applySuffix = apply ? `  flipped=${s.flipped}/${s.candidateCount}${s.failed ? ` failed=${s.failed}` : ""}` : "";
    console.log(
      `  user=${s.userId} email=${s.email ?? "-"} merchant=${s.merchantId ?? "-"}  candidates=${s.candidateCount}  amount=₹${s.totalAmount}  balanceAdj=₹${s.balanceAdjustment}${applySuffix}`,
    );
  }

  console.log("\n── Grand totals ──");
  console.log(`  Users with role "user"       : ${userIds.length}`);
  console.log(`  Users without a wallet       : ${usersWithoutWallet}`);
  console.log(`  Users with matching candidates: ${userSummaries.length}`);
  console.log(
    `  Users with wallet, no candidates: ${userIds.length - usersWithoutWallet - userSummaries.length}`,
  );
  console.log(`  Total transactions to flip   : ${grandCandidates}`);
  console.log(`  Total amount                 : ₹${grandAmount}`);
  console.log(`  Total balance adjustment     : ₹${grandBalanceAdjustment}`);
  if (apply) {
    console.log(`  Total flipped                : ${grandFlipped}`);
    if (grandFailed > 0) console.log(`  Total failed                 : ${grandFailed}`);
  }

  if (!apply) {
    console.log("\nDry run only — no changes written. Re-run with --apply to apply these changes.");
  } else {
    console.log("\nDone.");
  }

  await mongoose.disconnect();
}

main().catch(async (err) => {
  logger.error("Script failed:", err);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
