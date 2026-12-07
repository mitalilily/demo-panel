import mongoose from "mongoose";
import { Order, type IOrder } from "../../models/Order.js";
import { generateBulkLabels, generateLabel } from "./labelGenerator.js";
import { generateInvoice } from "./invoiceGenerator.js";
import { generateManifest as buildManifestPdf } from "./manifestGenerator.js";
import { uploadDocument, downloadDocument, buildDocumentKey } from "../storage.js";
import { isStorageConfigured } from "../../config/storage.js";
import logger from "../../config/logger.js";
import { AppError } from "../../utils/AppError.js";
import { generateLabelId } from "../idGenerator.js";

const TAG = "[Documents]";

/**
 * Caches a freshly generated document, best effort.
 *
 * The seller asked for a PDF and we have it in hand; a storage problem must not
 * turn that into an error page. So an upload failure — storage not configured
 * on this environment, expired keys, an S3 outage — is logged and the document
 * is still served, just uncached. `persist` only runs once the upload has
 * actually succeeded, so an order never points at an object that is not there.
 *
 * Returns true when the document was cached, which callers use to avoid
 * spending a document number on a cache that did not happen.
 */
async function tryCacheDocument(
  what: string,
  key: string,
  buffer: Buffer,
  contentType: string,
  persist: () => Promise<unknown>,
): Promise<boolean> {
  try {
    await uploadDocument(key, buffer, contentType);
    await persist();
    return true;
  } catch (err) {
    logger.warn(
      `${TAG} Could not cache ${what} — serving it uncached (${(err as Error).message})`,
    );
    return false;
  }
}

/**
 * Generate (or return cached) shipping label for an order.
 */
export async function getOrderLabel(
  order: IOrder,
): Promise<{ buffer: Buffer; contentType: string }> {
  if (order.labelUrl?.endsWith("-reference-v2.pdf")) {
    try {
      return await downloadDocument(order.labelUrl);
    } catch {
      logger.warn(`${TAG} Cached label not found for ${order.awb}, regenerating`);
    }
  }

  const buffer = await generateLabel(order);
  const contentType = "application/pdf";
  logger.debug(`${TAG} Label generated for AWB ${order.awb} (${buffer.length} bytes)`);

  // Only reserve a label number when it can actually be cached: generateLabelId
  // consumes one from the shared counter, and doing that on every view while
  // storage is down would leave permanent gaps in the sequence.
  if (isStorageConfigured()) {
    const labelNumber = order.labelNumber || await generateLabelId(order.createdAt ?? new Date());
    const key = buildDocumentKey(order.userId.toString(), labelNumber, "label").replace(/\.pdf$/, "-reference-v2.pdf");
    await tryCacheDocument(`label for ${order.awb}`, key, buffer, contentType, () =>
      Order.updateOne({ _id: order._id }, { $set: { labelUrl: key, labelNumber } }));
  } else {
    logger.warn(`${TAG} Storage is not configured — serving the label for ${order.awb} uncached`);
  }

  return { buffer, contentType };
}

/**
 * Generate one merged label PDF for a seller's selected orders.
 */
export async function getBulkOrderLabels(
  orderIds: string[],
  userId: string,
): Promise<{ buffer: Buffer; contentType: string; count: number }> {
  const validObjectIds = orderIds.filter((id) => mongoose.Types.ObjectId.isValid(id));
  const orders = await Order.find({
    userId,
    $or: [
      { _id: { $in: validObjectIds } },
      { orderId: { $in: orderIds } },
      { clientOrderId: { $in: orderIds } },
      { channelOrderId: { $in: orderIds } },
    ],
  }).sort({ createdAt: 1 });
  if (orders.length === 0) throw new AppError(400, "No orders found for labels");
  if (orders.length !== orderIds.length) throw new AppError(400, "Some selected orders were not found");

  const missingAwb = orders.find((order) => !order.awb);
  if (missingAwb) throw new AppError(400, `Order ${missingAwb.orderId} does not have an AWB yet`);

  const buffer = await generateBulkLabels(orders);
  logger.info(`${TAG} Bulk labels generated for ${orders.length} orders (${buffer.length} bytes)`);

  return { buffer, contentType: "application/pdf", count: orders.length };
}

/**
 * Generate (or return cached) invoice for an order.
 */
export async function getOrderInvoice(
  order: IOrder,
): Promise<{ buffer: Buffer; contentType: string }> {
  if (order.invoiceUrl) {
    try {
      return await downloadDocument(order.invoiceUrl);
    } catch {
      logger.warn(`${TAG} Cached invoice not found for ${order.awb}, regenerating`);
    }
  }

  const buffer = await generateInvoice(order);
  const contentType = "application/pdf";

  const key = buildDocumentKey(order.userId.toString(), order._id.toString(), "invoice");
  await tryCacheDocument(`invoice for ${order.orderId}`, key, buffer, contentType, () =>
    Order.updateOne({ _id: order._id }, { $set: { invoiceUrl: key } }));

  logger.debug(`${TAG} Invoice generated for order ${order.orderId} (${buffer.length} bytes)`);
  return { buffer, contentType };
}

/**
 * Generate a pickup manifest PDF for a batch of orders.
 */
export async function generateManifest(
  orderIds: string[],
  userId: string,
): Promise<{ buffer: Buffer; contentType: string }> {
  const orders = await Order.find({ _id: { $in: orderIds }, userId }).lean();
  if (orders.length === 0) throw new AppError(400, "No orders found for manifest");

  const buffer = await buildManifestPdf(orders);
  const contentType = "application/pdf";

  const key = buildDocumentKey(userId, `manifest_${Date.now()}`, "manifest");
  await tryCacheDocument(`manifest for ${orders.length} order(s)`, key, buffer, contentType, () =>
    Order.updateMany({ _id: { $in: orderIds }, userId }, { $set: { manifestUrl: key } }));

  logger.debug(`${TAG} Manifest generated for ${orders.length} orders (${buffer.length} bytes)`);
  return { buffer, contentType };
}
