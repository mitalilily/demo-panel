import { createOrder, calculateB2bChargeableWeight, type CreateOrderInput } from "./orderCreation.js";
import type { IOrder } from "../models/Order.js";
import { Order } from "../models/Order.js";
import { Courier } from "../models/Courier.js";
import { PickupAddress } from "../models/PickupAddress.js";
import { generateOrderId } from "./idGenerator.js";
import { isCourierDisabledForSeller } from "./courierPriority.js";
import { AppError } from "../utils/AppError.js";
import logger from "../config/logger.js";

const TAG = "[BulkOrderCreation]";

export interface BulkCreateRowResult {
  rowNumber: number;
  orderId?: string;
  success: boolean;
  order?: IOrder;
  error?: string;
}

export interface BulkCreateResult {
  total: number;
  successCount: number;
  failedCount: number;
  results: BulkCreateRowResult[];
}

function calculateChargeableWeight(weightG: number, length: number, breadth: number, height: number): number {
  return Math.ceil(Math.max(weightG, (length * breadth * height) / 5));
}

export async function persistPendingBulkOrder(
  row: Omit<CreateOrderInput, "userId">,
  userId: string,
  error: string,
): Promise<IOrder | undefined> {
  if (!row.orderId || !row.courierId || !row.pickupAddressId || !row.rate) return undefined;

  const [courier, pickupAddr, existing] = await Promise.all([
    Courier.findById(row.courierId).lean(),
    PickupAddress.findOne({ _id: row.pickupAddressId, userId, isActive: true }).lean(),
    Order.exists({
      userId,
      status: { $ne: "cancelled" },
      $or: [{ clientOrderId: row.orderId }, { orderId: row.orderId }],
    }),
  ]);
  if (!courier || !pickupAddr || existing) return undefined;
  // Never park a pending order on a courier that is switched off globally or for this seller
  if (!courier.isEnabled || (await isCourierDisabledForSeller(userId, String(courier._id)))) return undefined;

  const rtoAddr = pickupAddr.isSameAsRto
    ? {
        contactName: pickupAddr.contactName,
        phone: pickupAddr.phone,
        addressLine1: pickupAddr.addressLine1,
        addressLine2: pickupAddr.addressLine2,
        city: pickupAddr.city,
        state: pickupAddr.state,
        country: pickupAddr.country,
        pincode: pickupAddr.pincode,
      }
    : pickupAddr.rtoAddress || undefined;

  const orderId = await generateOrderId(row.orderDate ? new Date(`${row.orderDate}T00:00:00`) : new Date());
  const pendingOrder = await Order.create({
    userId,
    orderId,
    clientOrderId: row.orderId,
    orderDate: row.orderDate,
    orderType: row.orderType,
    shipmentFlow: row.shipmentFlow || "forward",
    paymentType: row.paymentType,
    status: "created",
    courierId: row.courierId,
    serviceProvider: courier.serviceProvider,
    pickupAddressId: row.pickupAddressId,
    deliveryAddress: {
      contactName: row.buyerName,
      phone: row.buyerPhone,
      email: row.buyerEmail,
      addressLine1: row.address,
      addressLine2: row.address2,
      city: row.city,
      state: row.state,
      country: "India",
      pincode: row.pincode,
    },
    rtoAddress: rtoAddr,
    weight: row.weight,
    length: row.length,
    breadth: row.breadth,
    height: row.height,
    // Same rule as a booked order (see createOrder): B2B is charged on the sum
    // of its boxes, so the aggregate B2C formula would understate it.
    chargeableWeight: row.orderType === "B2B" && row.packages?.length
      ? calculateB2bChargeableWeight(row.packages)
      : calculateChargeableWeight(row.weight, row.length, row.breadth, row.height),
    products: row.products,
    orderAmount: row.orderAmount,
    codAmount: row.codAmount,
    rate: row.rate,
    preferredPickupDate: row.preferredPickupDate,
    preferredPickupTime: row.preferredPickupTime,
    // B2B details. Without these the order is unbookable on reassignment — a
    // B2B courier needs the boxes and invoices — so they are kept as uploaded.
    // companyGstVerification is deliberately not copied: it comes from a live
    // GST check, which createOrder redoes from companyGst when this is booked.
    companyName: row.companyName,
    companyGst: row.companyGst,
    packages: row.packages,
    invoices: row.invoices,
    chargesBreakdown: row.chargesBreakdown,
    cancellationError: error,
  });

  logger.debug(`${TAG} Saved failed bulk row as pending order ${pendingOrder.orderId} userId=${userId}`);
  return pendingOrder;
}

/**
 * Creates an order in Pending (status: "created") for the referral flow.
 * No courier booking occurs — the seller assigns a courier from the Orders page.
 */
export async function createReferralPendingOrder(
  row: Omit<CreateOrderInput, "userId">,
  userId: string,
): Promise<IOrder | undefined> {
  if (!row.courierId || !row.pickupAddressId || !row.rate) return undefined;

  const [courier, pickupAddr] = await Promise.all([
    Courier.findById(row.courierId).lean(),
    PickupAddress.findOne({ _id: row.pickupAddressId, userId, isActive: true }).lean(),
  ]);
  if (!courier || !pickupAddr) return undefined;
  if (!courier.isEnabled || (await isCourierDisabledForSeller(userId, String(courier._id)))) return undefined;

  const rtoAddr = pickupAddr.isSameAsRto
    ? {
        contactName: pickupAddr.contactName,
        phone: pickupAddr.phone,
        addressLine1: pickupAddr.addressLine1,
        addressLine2: pickupAddr.addressLine2,
        city: pickupAddr.city,
        state: pickupAddr.state,
        country: pickupAddr.country,
        pincode: pickupAddr.pincode,
      }
    : pickupAddr.rtoAddress || undefined;

  const orderId = await generateOrderId(row.orderDate ? new Date(`${row.orderDate}T00:00:00`) : new Date());
  const order = await Order.create({
    userId,
    orderId,
    clientOrderId: row.orderId,
    orderDate: row.orderDate,
    orderType: row.orderType,
    shipmentFlow: row.shipmentFlow || "forward",
    paymentType: row.paymentType,
    status: "created",
    courierId: row.courierId,
    serviceProvider: courier.serviceProvider,
    pickupAddressId: row.pickupAddressId,
    deliveryAddress: {
      contactName: row.buyerName,
      phone: row.buyerPhone,
      email: row.buyerEmail,
      addressLine1: row.address,
      addressLine2: row.address2,
      city: row.city,
      state: row.state,
      country: "India",
      pincode: row.pincode,
    },
    rtoAddress: rtoAddr,
    weight: row.weight,
    length: row.length,
    breadth: row.breadth,
    height: row.height,
    chargeableWeight: row.orderType === "B2B" && row.packages?.length
      ? calculateB2bChargeableWeight(row.packages)
      : calculateChargeableWeight(row.weight, row.length, row.breadth, row.height),
    products: row.products,
    orderAmount: row.orderAmount,
    codAmount: row.codAmount,
    rate: row.rate,
    preferredPickupDate: row.preferredPickupDate,
    preferredPickupTime: row.preferredPickupTime,
    companyName: row.companyName,
    companyGst: row.companyGst,
    packages: row.packages,
    invoices: row.invoices,
    chargesBreakdown: row.chargesBreakdown,
  });

  logger.debug(`${TAG} Saved referral order as pending ${order.orderId} userId=${userId}`);
  return order;
}

/**
 * Sequential bulk creation. Per-row error isolation — a failed row never blocks
 * subsequent rows. Sequential (not parallel) to keep wallet debits race-free.
 * Duplicates are detected both within the request (in-memory Map) and against
 * the DB (handled inside createOrder).
 */
async function bulkCreate(
  rows: Array<Omit<CreateOrderInput, "userId">>,
  userId: string,
  flow: "B2C" | "B2B",
): Promise<BulkCreateResult> {
  const start = Date.now();
  logger.info(`${TAG} Starting bulk ${flow} create — userId=${userId}, rows=${rows.length}`);

  const results: BulkCreateRowResult[] = [];
  const seen = new Map<string, number>(); // normalized orderId → rowNumber

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const rowNumber = i + 1;
    const normalizedId = (row.orderId || "").trim().toLowerCase();

    // In-request duplicate detection
    if (normalizedId && seen.has(normalizedId)) {
      results.push({
        rowNumber,
        orderId: row.orderId,
        success: false,
        error: `Duplicate of row ${seen.get(normalizedId)} in this upload`,
      });
      continue;
    }
    if (normalizedId) seen.set(normalizedId, rowNumber);

    try {
      const order = await createOrder({ ...row, userId });
      results.push({ rowNumber, orderId: order.orderId, success: true, order });
    } catch (err) {
      const message = err instanceof AppError ? err.message : (err as Error).message || "Unknown error";
      logger.warn(`${TAG} Row ${rowNumber} (${row.orderId}) failed — ${message}`);
      const pendingOrder = await persistPendingBulkOrder(row, userId, message).catch((pendingErr) => {
        logger.warn(`${TAG} Could not save row ${rowNumber} as pending order - ${(pendingErr as Error).message}`);
        return undefined;
      });
      results.push({
        rowNumber,
        orderId: row.orderId,
        success: false,
        order: pendingOrder,
        error: pendingOrder ? `${message}. Saved under Pending so courier can be reassigned.` : message,
      });
    }
  }

  const successCount = results.filter((r) => r.success).length;
  const failedCount = results.length - successCount;
  logger.info(
    `${TAG} Bulk ${flow} complete — ${successCount}/${rows.length} succeeded in ${Date.now() - start}ms`,
  );

  return { total: rows.length, successCount, failedCount, results };
}

export function bulkCreateB2COrders(rows: Array<Omit<CreateOrderInput, "userId">>, userId: string) {
  return bulkCreate(rows, userId, "B2C");
}

export function bulkCreateB2BOrders(rows: Array<Omit<CreateOrderInput, "userId">>, userId: string) {
  return bulkCreate(rows, userId, "B2B");
}
