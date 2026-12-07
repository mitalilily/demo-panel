import dotenv from "dotenv";
import mongoose from "mongoose";
import { User, UserRole } from "../models/User.js";
import { Order } from "../models/Order.js";
import { BillingInvoice } from "../models/BillingInvoice.js";
import { CodRemittance } from "../models/CodRemittance.js";
import { Wallet } from "../models/Wallet.js";
import { WalletTransaction } from "../models/WalletTransaction.js";
import { SupportTicket } from "../models/SupportTicket.js";
import { Webhook } from "../models/Webhook.js";
import { WebhookDelivery } from "../models/WebhookDelivery.js";
import { WeightDiscrepancy } from "../models/WeightDiscrepancy.js";
import { IdSequence } from "../models/IdSequence.js";
import {
  generateMerchantId,
  generateOrderId,
  generateInvoiceId,
  generateRemittanceId,
  generateWalletTransactionId,
  generateTicketId,
  generateWebhookId,
  generateWebhookDeliveryId,
  generateDisputeId,
  generateLabelId,
} from "../services/idGenerator.js";

dotenv.config();

const patterns = {
  merchant: /^DP-MER-\d{6}$/,
  order: /^DP-ORD-\d{8}-\d{6}$/,
  invoice: /^DP-INV-\d{6}-\d{6}$/,
  remittance: /^DP-REM-\d{6}-\d{6}$/,
  wallet: /^DP-WLT-\d{8}-\d{6}$/,
  ticket: /^DP-TKT-\d{8}-\d{6}$/,
  webhook: /^DP-WHK-\d{8}-\d{6}$/,
  label: /^DP-LBL-\d{8}-\d{6}$/,
  dispute: /^DP-DSP-\d{8}-\d{6}$/,
};

function normalizeDate(value: unknown): Date {
  const date = value instanceof Date ? value : new Date(String(value || Date.now()));
  return Number.isNaN(date.getTime()) ? new Date() : date;
}

async function migrateUsers() {
  let updated = 0;
  const users = await User.find({
    role: UserRole.USER,
    parentUserId: null,
    $or: [{ merchantId: { $exists: false } }, { merchantId: null }, { merchantId: "" }],
  }).sort({ createdAt: 1, _id: 1 });

  for (const user of users) {
    user.merchantId = await generateMerchantId(normalizeDate(user.createdAt));
    await user.save();
    updated++;
  }

  return updated;
}

async function migrateOrders() {
  let updated = 0;
  const orderNumberMap = new Map<string, string>();
  const orders = await Order.find({}).sort({ createdAt: 1, _id: 1 });

  for (const order of orders) {
    const oldOrderId = order.orderId;
    if (!patterns.order.test(oldOrderId)) {
      const newOrderId = await generateOrderId(normalizeDate(order.orderDate || order.createdAt));
      order.orderId = newOrderId;
      if (!order.clientOrderId) order.clientOrderId = oldOrderId;
      await order.save();
      orderNumberMap.set(`${order.userId.toString()}:${oldOrderId}`, newOrderId);
      updated++;
    } else if (order.clientOrderId) {
      orderNumberMap.set(`${order.userId.toString()}:${order.clientOrderId}`, order.orderId);
    }
  }

  for (const [compound, newOrderId] of orderNumberMap.entries()) {
    const [userId, oldOrderId] = compound.split(":");
    const wallet = await Wallet.findOne({ userId }).select("_id").lean();
    await Promise.all([
      BillingInvoice.updateMany(
        { userId, orderNumbers: oldOrderId },
        { $set: { "orderNumbers.$[item]": newOrderId } },
        { arrayFilters: [{ item: oldOrderId }] },
      ),
      CodRemittance.updateMany({ userId, orderNumber: oldOrderId }, { $set: { orderNumber: newOrderId } }),
      WeightDiscrepancy.updateMany({ userId, orderNumber: oldOrderId }, { $set: { orderNumber: newOrderId } }),
      SupportTicket.updateMany({ userId, relatedOrderId: oldOrderId }, { $set: { relatedOrderId: newOrderId } }),
      ...(wallet
        ? [
            WalletTransaction.updateMany(
              { walletId: wallet._id, ref: oldOrderId },
              { $set: { ref: newOrderId } },
            ),
            WalletTransaction.updateMany(
              {
                walletId: wallet._id,
                $or: [
                  { ref: oldOrderId },
                  { "meta.orderId": oldOrderId },
                  { "meta.order_number": oldOrderId },
                ],
              },
              {
                $set: {
                  "meta.orderId": newOrderId,
                  "meta.order_number": newOrderId,
                  "meta.client_order_id": oldOrderId,
                },
              },
            ),
          ]
        : []),
    ]);
  }

  return updated;
}

async function migrateInvoices() {
  let updated = 0;
  const invoices = await BillingInvoice.find({}).sort({ createdAt: 1, _id: 1 });
  for (const invoice of invoices) {
    if (patterns.invoice.test(invoice.invoiceNumber)) continue;
    invoice.invoiceNumber = await generateInvoiceId(normalizeDate(invoice.periodEnd || invoice.createdAt));
    await invoice.save();
    updated++;
  }
  return updated;
}

async function migrateRemittances() {
  let updated = 0;
  const remittances = await CodRemittance.find({
    $or: [{ remittanceNumber: { $exists: false } }, { remittanceNumber: null }, { remittanceNumber: "" }],
  }).sort({ collectedAt: 1, createdAt: 1, _id: 1 });

  for (const remittance of remittances) {
    remittance.remittanceNumber = await generateRemittanceId(normalizeDate(remittance.collectedAt || remittance.createdAt));
    await remittance.save();
    updated++;
  }
  return updated;
}

async function migrateWalletTransactions() {
  let updated = 0;
  const transactions = await WalletTransaction.find({
    $or: [{ transactionId: { $exists: false } }, { transactionId: null }, { transactionId: "" }],
  }).sort({ createdAt: 1, _id: 1 });

  for (const transaction of transactions) {
    transaction.transactionId = await generateWalletTransactionId(normalizeDate(transaction.createdAt));
    await transaction.save();
    updated++;
  }
  return updated;
}

async function migrateTickets() {
  let updated = 0;
  const tickets = await SupportTicket.find({}).sort({ createdAt: 1, _id: 1 });
  for (const ticket of tickets) {
    if (patterns.ticket.test(ticket.ticketNumber)) continue;
    ticket.ticketNumber = await generateTicketId(normalizeDate(ticket.createdAt));
    await ticket.save();
    updated++;
  }
  return updated;
}

async function migrateWebhooks() {
  let webhooksUpdated = 0;
  let deliveriesUpdated = 0;

  const webhooks = await Webhook.find({
    $or: [{ webhookNumber: { $exists: false } }, { webhookNumber: null }, { webhookNumber: "" }],
  }).sort({ createdAt: 1, _id: 1 });
  for (const webhook of webhooks) {
    webhook.webhookNumber = await generateWebhookId(normalizeDate(webhook.createdAt));
    await webhook.save();
    webhooksUpdated++;
  }

  const deliveries = await WebhookDelivery.find({
    $or: [{ webhookDeliveryNumber: { $exists: false } }, { webhookDeliveryNumber: null }, { webhookDeliveryNumber: "" }],
  }).sort({ createdAt: 1, _id: 1 });
  for (const delivery of deliveries) {
    delivery.webhookDeliveryNumber = await generateWebhookDeliveryId(normalizeDate(delivery.createdAt));
    await delivery.save();
    deliveriesUpdated++;
  }

  return { webhooksUpdated, deliveriesUpdated };
}

async function migrateDiscrepancies() {
  let updated = 0;
  const discrepancies = await WeightDiscrepancy.find({
    $or: [{ discrepancyNumber: { $exists: false } }, { discrepancyNumber: null }, { discrepancyNumber: "" }],
  }).sort({ createdAt: 1, _id: 1 });

  for (const discrepancy of discrepancies) {
    discrepancy.discrepancyNumber = await generateDisputeId(normalizeDate(discrepancy.createdAt));
    await discrepancy.save();
    updated++;
  }
  return updated;
}

async function migrateLabels() {
  let updated = 0;
  const orders = await Order.find({
    labelUrl: { $exists: true, $ne: "" },
    $or: [{ labelNumber: { $exists: false } }, { labelNumber: null }, { labelNumber: "" }],
  }).sort({ createdAt: 1, _id: 1 });

  for (const order of orders) {
    order.labelNumber = await generateLabelId(normalizeDate(order.createdAt));
    await order.save();
    updated++;
  }
  return updated;
}

async function main() {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error("MONGODB_URI is not configured");

  await mongoose.connect(uri);

  const summary = {
    users: await migrateUsers(),
    orders: await migrateOrders(),
    invoices: await migrateInvoices(),
    remittances: await migrateRemittances(),
    walletTransactions: await migrateWalletTransactions(),
    tickets: await migrateTickets(),
    webhooks: await migrateWebhooks(),
    weightDiscrepancies: await migrateDiscrepancies(),
    labels: await migrateLabels(),
    sequences: await IdSequence.countDocuments(),
  };

  console.log(JSON.stringify(summary, null, 2));
  await mongoose.disconnect();
}

main().catch(async (err) => {
  console.error(err);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
