import dotenv from "dotenv";
import mongoose from "mongoose";
import { User } from "../models/User.js";
import { Wallet } from "../models/Wallet.js";
import { WalletTransaction, TransactionType } from "../models/WalletTransaction.js";
import { Order, type OrderStatus } from "../models/Order.js";
import logger from "../config/logger.js";

/**
 * One-off data-correction script.
 *
 * For a given user: finds their wallet, scans all `credit` wallet transactions
 * whose `ref` points at an order, and for any whose linked order has reached
 * one of FLIP_STATUSES (i.e. shipped or further along — any status except the
 * pre-shipment ones: created/processing/booked/pickup_initiated), flips that
 * transaction to `debit` — with a matching -2x balance correction (the entry
 * was counted as +amount; it should've been -amount, a swing of 2x).
 *
 * Dry-run by default. Pass --apply to actually write changes.
 *
 * Usage:
 *   tsx src/scripts/fixCancelledOrderWalletCredits.ts <userId>            # preview only
 *   tsx src/scripts/fixCancelledOrderWalletCredits.ts <userId> --apply    # apply changes
 */

dotenv.config();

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

const userId = process.argv[2];
const apply = process.argv.includes("--apply");

function usage(): never {
  console.error("Usage: tsx src/scripts/fixCancelledOrderWalletCredits.ts <userId> [--apply]");
  process.exit(1);
}

interface CandidateRow {
  transactionId: string;
  mongoId: mongoose.Types.ObjectId;
  ref: string;
  amount: number;
  orderFound: boolean;
  orderStatus?: string;
  willFlip: boolean;
}

async function main() {
  if (!userId || !mongoose.Types.ObjectId.isValid(userId)) usage();

  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error("MONGODB_URI is not defined");

  await mongoose.connect(uri);
  logger.info("Connected to MongoDB");
  console.log(`\nMode: ${apply ? "APPLY (will write changes)" : "DRY RUN (no changes will be written)"}`);

  const user = await User.findById(userId).select("_id email name merchantId").lean();
  if (!user) {
    console.error(`User not found: ${userId}`);
    await mongoose.disconnect();
    process.exit(1);
  }

  console.log("\n── User ──");
  console.log(`  _id        : ${user._id}`);
  console.log(`  Email      : ${user.email ?? "-"}`);
  console.log(`  Name       : ${user.name ?? "-"}`);
  console.log(`  MerchantId : ${user.merchantId ?? "-"}`);

  const wallet = await Wallet.findOne({ userId: user._id }).select("_id balance currency").lean();
  if (!wallet) {
    console.error(`Wallet not found for user: ${userId}`);
    await mongoose.disconnect();
    process.exit(1);
  }

  console.log("\n── Wallet (before) ──");
  console.log(`  _id     : ${wallet._id}`);
  console.log(`  Balance : ${wallet.balance} ${wallet.currency}`);

  const creditTxns = await WalletTransaction.find({
    walletId: wallet._id,
    type: TransactionType.CREDIT,
    ref: { $exists: true, $nin: [null, ""] },
  })
    .select("_id transactionId amount ref")
    .lean();

  console.log(`\nFound ${creditTxns.length} credit transaction(s) with a ref on this wallet.`);

  if (creditTxns.length === 0) {
    await mongoose.disconnect();
    return;
  }

  const refs = [...new Set(creditTxns.map((t) => t.ref as string))];
  const orders = await Order.find({ orderId: { $in: refs } })
    .select("orderId status")
    .lean();
  const orderByRef = new Map(orders.map((o) => [o.orderId, o]));

  const rows: CandidateRow[] = creditTxns.map((txn) => {
    const ref = txn.ref as string;
    const order = orderByRef.get(ref);
    return {
      transactionId: txn.transactionId ?? String(txn._id),
      mongoId: txn._id,
      ref,
      amount: txn.amount,
      orderFound: !!order,
      orderStatus: order?.status,
      willFlip: !!order && FLIP_STATUSES.includes(order.status),
    };
  });

  console.log("\n── Credit transactions vs linked order status ──");
  for (const row of rows) {
    const flag = row.willFlip
      ? "→ FLIP TO DEBIT"
      : row.orderFound
        ? "  (order status not in flip list, skip)"
        : "  (order not found, skip)";
    console.log(
      `  ${row.transactionId}  ref=${row.ref}  amount=₹${row.amount}  orderStatus=${row.orderStatus ?? "N/A"}  ${flag}`,
    );
  }

  const toFlip = rows.filter((r) => r.willFlip);
  const totalAmount = toFlip.reduce((sum, r) => sum + r.amount, 0);

  console.log(
    `\n${toFlip.length} transaction(s) linked to an order in a flip-eligible status, totalling ₹${totalAmount}.`,
  );
  console.log(
    `Each flip also applies a -2x balance correction on the wallet (was counted as +amount, should've been -amount).`,
  );

  if (!apply) {
    console.log("\nDry run only — no changes written. Re-run with --apply to apply these changes.");
    await mongoose.disconnect();
    return;
  }

  if (toFlip.length === 0) {
    console.log("\nNothing to apply.");
    await mongoose.disconnect();
    return;
  }

  console.log("\nApplying changes...");
  let flipped = 0;
  let balanceAdjusted = 0;
  const failures: { transactionId: string; error: string }[] = [];

  for (const row of toFlip) {
    try {
      const updateResult = await WalletTransaction.updateOne(
        { _id: row.mongoId, type: TransactionType.CREDIT },
        { $set: { type: TransactionType.DEBIT } },
      );
      if (updateResult.modifiedCount === 0) {
        failures.push({ transactionId: row.transactionId, error: "Not modified (already flipped?)" });
        continue;
      }
      await Wallet.updateOne({ _id: wallet._id }, { $inc: { balance: -2 * row.amount } });
      flipped++;
      balanceAdjusted += 2 * row.amount;
    } catch (err) {
      failures.push({ transactionId: row.transactionId, error: (err as Error).message });
    }
  }

  const updatedWallet = await Wallet.findById(wallet._id).select("balance").lean();

  console.log("\n── Result ──");
  console.log(`  Flipped            : ${flipped} / ${toFlip.length}`);
  console.log(`  Balance adjusted by: -₹${balanceAdjusted}`);
  console.log(`  New wallet balance : ₹${updatedWallet?.balance}`);
  if (failures.length > 0) {
    console.log("\n  Failures:");
    for (const f of failures) console.log(`    ${f.transactionId}: ${f.error}`);
  }

  await mongoose.disconnect();
  console.log("\nDone.");
}

main().catch(async (err) => {
  logger.error("Script failed:", err);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
