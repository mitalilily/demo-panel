import fs from "node:fs";
import mongoose from "mongoose";
import dotenv from "dotenv";
import { Order } from "../models/Order.js";
import { PickupAddress } from "../models/PickupAddress.js";
import { TrackingEvent } from "../models/TrackingEvent.js";
import { User } from "../models/User.js";
import { Wallet } from "../models/Wallet.js";
import { TransactionType, WalletTransaction } from "../models/WalletTransaction.js";
import { getProvider } from "../services/providers/index.js";

dotenv.config();

const merchantId = process.env.RECOVER_MERCHANT_ID || process.argv[2];
const startOrderId = process.env.RECOVER_START_ORDER_ID || process.argv[3];
const endOrderId = process.env.RECOVER_END_ORDER_ID || process.argv[4];
const dryRun = process.env.RECOVER_DRY_RUN === "true" || process.argv.includes("--dry-run");
const logFiles = (process.env.RECOVER_LOG_FILES || "/root/.pm2/logs/demopanel-api-out.log,/root/.pm2/logs/demopanel-api-error.log")
  .split(",")
  .map((file) => file.trim())
  .filter(Boolean);

type ParsedAttempt = {
  orderId: string;
  rowNumber?: number;
  clientOrderId?: string;
  courierId?: string;
  provider?: string;
  awb?: string;
  walletDebited?: boolean;
};

function usage(): never {
  throw new Error(
    "Usage: tsx src/scripts/recoverOrphanedMerchantOrders.ts <merchantId> <startOrderId> <endOrderId> [--dry-run]",
  );
}

function readLogLines(): string[] {
  return logFiles.flatMap((file) => {
    if (!fs.existsSync(file)) return [];
    return fs.readFileSync(file, "utf8").split(/\r?\n/);
  });
}

function parseAttempts(): ParsedAttempt[] {
  const rows = new Map<string, ParsedAttempt>();
  let currentOrderId: string | null = null;
  const get = (orderId: string) => {
    if (!rows.has(orderId)) rows.set(orderId, { orderId });
    return rows.get(orderId)!;
  };

  for (const line of readLogLines()) {
    let match = line.match(/Starting order creation .*?(DP-ORD-\d{8}-\d+) \(clientOrderId: ([^,]+), courier: ([^)]+)\)/);
    if (match) {
      currentOrderId = match[1];
      Object.assign(get(currentOrderId), { clientOrderId: match[2], courierId: match[3] });
      continue;
    }

    match = line.match(/Calling ([a-z0-9_]+) API .*?(DP-ORD-\d{8}-\d+)/i);
    if (match) {
      currentOrderId = match[2];
      get(currentOrderId).provider = match[1].toLowerCase();
      continue;
    }

    match = line.match(/Provider confirmed .*?AWB: ([A-Z0-9-]+)/);
    if (match && currentOrderId) {
      get(currentOrderId).awb = match[1];
      continue;
    }

    match = line.match(/Wallet debited .*? for order (DP-ORD-\d{8}-\d+)/);
    if (match) {
      get(match[1]).walletDebited = true;
      continue;
    }

    match = line.match(/Row (\d+) \(([^)]+)\) failed/);
    if (match) {
      for (const attempt of rows.values()) {
        if (attempt.clientOrderId === match[2] && attempt.rowNumber === undefined) {
          attempt.rowNumber = Number(match[1]);
          break;
        }
      }
    }
  }

  return [...rows.values()]
    .filter((row) => row.orderId >= startOrderId! && row.orderId <= endOrderId!)
    .filter((row) => row.awb && row.walletDebited)
    .filter((row) => row.courierId && mongoose.Types.ObjectId.isValid(row.courierId))
    .sort((a, b) => a.orderId.localeCompare(b.orderId));
}

function getNested(obj: unknown, path: string): any {
  return path.split(".").reduce<any>((acc, key) => (acc && typeof acc === "object" ? acc[key] : undefined), obj as any);
}

function cleanPhone(value: unknown): string {
  const phone = String(value || "").replace(/\D/g, "").slice(-10);
  return /^[1-9]\d{9}$/.test(phone) ? phone : "9999999999";
}

function pincode(value: unknown, fallback: string): string {
  const pin = String(value || "").replace(/\D/g, "").slice(-6);
  return /^\d{6}$/.test(pin) ? pin : fallback;
}

function money(value: unknown, fallback = 0): number {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

function parseJsonObject(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "string") return {};
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

async function getTracking(providerSlug: string, awb: string): Promise<unknown> {
  const provider = getProvider(providerSlug);
  if (!provider) return null;
  if (providerSlug.startsWith("ekart") && "trackRawElite" in provider && typeof provider.trackRawElite === "function") {
    const result = await provider.trackRawElite(awb);
    return result?.rawResponse;
  }
  return provider.trackOrder(awb);
}

function trackingSnapshot(provider: string, awb: string, tracking: unknown, fallbackPincode: string) {
  if (provider === "shadowfax") {
    const details = getNested(tracking, "order_details") || {};
    const delivery = details.delivery_details || {};
    const product = Array.isArray(details.product_details) ? details.product_details[0] || {} : {};
    const extra = parseJsonObject(product.additional_details);
    return {
      providerOrderId: details.id ? String(details.id) : undefined,
      status: String(details.status || "new").toLowerCase() === "cancelled" ? "cancelled" : "booked",
      orderDate: String(details.order_date || new Date().toISOString().slice(0, 10)),
      paymentType: String(details.payment_mode || "cod").toLowerCase() === "prepaid" ? "prepaid" : "cod",
      orderAmount: money(details.product_value || product.price, 0),
      codAmount: money(details.cod_amount, 0),
      weight: money(details.actual_weight, 200),
      delivery: {
        contactName: String(delivery.name || "Recovered Customer"),
        phone: cleanPhone(delivery.contact),
        addressLine1: String(delivery.address_line_1 || "Recovered courier booking - address unavailable"),
        addressLine2: String(delivery.address_line_2 || ""),
        city: String(delivery.city || "Unknown"),
        state: String(delivery.state || "Unknown"),
        country: "India",
        pincode: pincode(delivery.pincode, fallbackPincode),
      },
      product: {
        name: String(product.sku_name || product.category || "Recovered shipment item"),
        unitPrice: money(product.price, money(details.product_value, 0)),
        quantity: Math.max(1, Number(extra.quantity) || 1),
        hsn: product.hsn_code ? String(product.hsn_code) : undefined,
      },
      trackingEvent: Array.isArray((tracking as any)?.tracking_details) ? (tracking as any).tracking_details[0] : undefined,
    };
  }

  const byAwb = tracking && typeof tracking === "object" ? (tracking as Record<string, any>)[awb] : undefined;
  const latest = Array.isArray(byAwb?.history) ? byAwb.history[0] : undefined;
  const item = Array.isArray(byAwb?.items) ? byAwb.items[0] || {} : {};
  const hub = byAwb?.assigned_hub || byAwb?.current_hub || {};
  return {
    providerOrderId: byAwb?.order_id ? String(byAwb.order_id) : undefined,
    status: latest?.status === "out_for_pickup" ? "pickup_initiated" : "booked",
    orderDate: "2026-09-02",
    paymentType: String(byAwb?.shipment_type || "cod").toLowerCase() === "prepaid" ? "prepaid" : "cod",
    orderAmount: money(byAwb?.shipment_value || item.item_price, 0),
    codAmount: money(byAwb?.cod_amount, 0),
    weight: Math.max(1, Math.round(money(byAwb?.weight, 0.2) * 1000)),
    delivery: {
      contactName: "Recovered Customer",
      phone: "9999999999",
      addressLine1: "Recovered courier booking - address unavailable",
      addressLine2: "",
      city: String(hub.city || "Unknown"),
      state: String(hub.state || "Unknown"),
      country: "India",
      pincode: pincode(hub.pincode, fallbackPincode),
    },
    product: {
      name: String(item.item_description || item.item_type || "Recovered shipment item"),
      unitPrice: money(item.item_price || byAwb?.shipment_value, 0),
      quantity: 1,
      hsn: undefined,
    },
    trackingEvent: latest,
  };
}

async function main() {
  if (!merchantId || !startOrderId || !endOrderId) usage();
  await mongoose.connect(process.env.MONGODB_URI || "mongodb://localhost:27017/demopanel");

  const user = await User.findOne({ merchantId }).lean();
  if (!user) throw new Error(`Merchant not found: ${merchantId}`);
  const wallet = await Wallet.findOne({ userId: user._id }).lean();
  if (!wallet) throw new Error(`Wallet not found for merchant: ${merchantId}`);
  const pickup = await PickupAddress.findOne({ userId: user._id, isActive: true }).sort({ isPrimary: -1, createdAt: 1 }).lean();
  if (!pickup) throw new Error(`Pickup address not found for merchant: ${merchantId}`);

  const attempts = parseAttempts();
  let created = 0;
  let skipped = 0;

  for (const attempt of attempts) {
    const existing = await Order.exists({ $or: [{ orderId: attempt.orderId }, { awb: attempt.awb }] });
    if (existing) {
      skipped++;
      continue;
    }
    const txn = await WalletTransaction.findOne({
      walletId: wallet._id,
      ref: attempt.orderId,
      type: TransactionType.DEBIT,
    }).lean();
    if (!txn) {
      skipped++;
      continue;
    }

    const tracking = await getTracking(attempt.provider || String(txn.meta?.service_provider || ""), attempt.awb!);
    const snapshot = trackingSnapshot(
      attempt.provider || String(txn.meta?.service_provider || ""),
      attempt.awb!,
      tracking,
      pickup.pincode,
    );
    const totalCharge = money(txn.amount, 0);
    const freightCharge = money(txn.meta?.freight_charges, totalCharge);
    const codCharges = money(txn.meta?.cod_charges, 0);
    const otherCharges = money(txn.meta?.other_charges, 0);

    const order = new Order({
      userId: user._id,
      orderId: attempt.orderId,
      clientOrderId: attempt.clientOrderId,
      orderDate: snapshot.orderDate,
      orderType: "B2C",
      shipmentFlow: "forward",
      paymentType: snapshot.paymentType,
      status: snapshot.status,
      courierId: new mongoose.Types.ObjectId(String(attempt.courierId)),
      serviceProvider: attempt.provider || String(txn.meta?.service_provider || "manual"),
      awb: attempt.awb,
      providerOrderId: snapshot.providerOrderId,
      pickupAddressId: pickup._id,
      deliveryAddress: snapshot.delivery,
      rtoAddress: pickup.isSameAsRto || !pickup.rtoAddress
        ? {
            contactName: pickup.contactName,
            phone: pickup.phone,
            addressLine1: pickup.addressLine1,
            addressLine2: pickup.addressLine2,
            city: pickup.city,
            state: pickup.state,
            country: pickup.country,
            pincode: pickup.pincode,
          }
        : {
            contactName: pickup.rtoAddress.contactName,
            phone: pickup.rtoAddress.phone,
            addressLine1: pickup.rtoAddress.addressLine1,
            addressLine2: pickup.rtoAddress.addressLine2,
            city: pickup.rtoAddress.city,
            state: pickup.rtoAddress.state,
            country: pickup.rtoAddress.country,
            pincode: pickup.rtoAddress.pincode,
          },
      weight: snapshot.weight,
      length: 10,
      breadth: 10,
      height: 10,
      chargeableWeight: Math.max(snapshot.weight, 200),
      products: [snapshot.product],
      orderAmount: snapshot.orderAmount,
      codAmount: snapshot.codAmount,
      rate: {
        forward: freightCharge,
        rto: 0,
        codCharges,
        otherCharges,
        freightCharge,
        totalCharge,
        zone: String(txn.meta?.zone || "RECOVERED"),
      },
      preferredPickupDate: snapshot.orderDate,
      preferredPickupTime: "10:00",
      createdAt: txn.createdAt,
      updatedAt: new Date(),
    });

    if (!dryRun) {
      await order.save();
      await TrackingEvent.create({
        orderId: order._id,
        userId: user._id,
        awb: attempt.awb,
        statusCode: "recovered",
        statusText: "Recovered courier booking",
        location: String((snapshot.trackingEvent as any)?.location || (snapshot.trackingEvent as any)?.city || ""),
        remarks: "Recovered from 2026-09-02 bulk upload persistence failure",
        source: "system",
        rawPayload: {
          recovery: {
            merchantId,
            rowNumber: attempt.rowNumber,
            originalOrderId: attempt.orderId,
            originalClientOrderId: attempt.clientOrderId,
            walletTransactionId: txn.transactionId,
          },
          courierTracking: tracking,
        },
        eventTimestamp: txn.createdAt,
      });
    }
    created++;
  }

  console.log(JSON.stringify({ dryRun, merchantId, scanned: attempts.length, created, skipped }, null, 2));
  await mongoose.disconnect();
}

main().catch(async (err) => {
  console.error(err);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
