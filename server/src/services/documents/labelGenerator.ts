import fs from "node:fs";
import path from "node:path";
import type { IOrder } from "../../models/Order.js";
import { PickupAddress } from "../../models/PickupAddress.js";
import { LabelSettings } from "../../models/LabelSettings.js";
import { OperationalSetting } from "../../models/AdminOperations.js";
import { Courier } from "../../models/Courier.js";
import { downloadDocument } from "../storage.js";
import logger from "../../config/logger.js";
import { renderReferenceLabel } from "./referenceLabels.js";
import { buildReferenceDocument, printReferenceDocument } from "./referencePdf.js";

const CHUNK_SIZE = 100;

export async function getLabelLogo(logoUrl?: string) {
  let buffer: Buffer | undefined;
  const match = logoUrl?.match(/\/logo\/(.+)/);
  if (match) {
    try { buffer = (await downloadDocument(`logos/${match[1]}`)).buffer; }
    catch (error) { logger.warn("[LabelGen] Could not fetch custom logo", error); }
  }
  if (!buffer) {
    try { buffer = fs.readFileSync(path.resolve(process.cwd(), "src/assets/logo.png")); }
    catch { return undefined; }
  }
  const mime = buffer[0] === 0xff ? "image/jpeg" : buffer[0] === 0x89 ? "image/png" : "image/svg+xml";
  return `data:${mime};base64,${buffer.toString("base64")}`;
}

export async function generateLabel(order: IOrder): Promise<Buffer> {
  return generateBulkLabels([order]);
}

export async function generateBulkLabels(orders: IOrder[]): Promise<Buffer> {
  if (!orders.length) return Buffer.alloc(0);
  if (orders.some(order => !order.awb)) throw new Error("A booked waybill is required to generate labels");
  if (orders.some(order => String(order.userId) !== String(orders[0].userId))) throw new Error("Labels must belong to one seller");

  const sellerSettings = await LabelSettings.findOne({ userId: orders[0].userId }).lean();
  const globalSettings = await OperationalSetting.findOne({ kind: "labels" }).lean();
  const settings = sellerSettings ?? { ...new LabelSettings({ userId: orders[0].userId }).toObject(), ...globalSettings?.value };
  const pickupIds = [...new Set(orders.map(order => String(order.pickupAddressId)))];
  const pickups = await PickupAddress.find({ _id: { $in: pickupIds }, userId: orders[0].userId }).lean();
  const byId = new Map(pickups.map(pickup => [String(pickup._id), pickup]));
  const couriers = await Courier.find({ _id: { $in: orders.map(order => order.courierId) } }).select("name").lean();
  const courierNames = new Map(couriers.map(courier => [String(courier._id), courier.name]));
  const logo = settings.showLogo ? await getLabelLogo(settings.logoUrl) : undefined;

  const labels = orders.map(order =>
    renderReferenceLabel(settings.templateId, settings, order, byId.get(String(order.pickupAddressId)), logo, courierNames.get(String(order.courierId)))
  );

  // Small batch — single render, same as before
  if (labels.length <= CHUNK_SIZE) {
    return printReferenceDocument(buildReferenceDocument(labels, settings));
  }

  // Large batch — split into chunks, render each through the concurrency limiter,
  // then merge all resulting PDFs into one. The concurrency limiter inside
  // printReferenceDocument throttles to 2 simultaneous renders, so chunks from
  // multiple sellers interleave fairly without exhausting server memory.
  const chunks: (typeof labels)[] = [];
  for (let i = 0; i < labels.length; i += CHUNK_SIZE) {
    chunks.push(labels.slice(i, i + CHUNK_SIZE));
  }

  logger.info(`[LabelGen] Bulk: ${labels.length} labels split into ${chunks.length} chunks of ${CHUNK_SIZE}`);

  const chunkBuffers = await Promise.all(
    chunks.map(chunk => printReferenceDocument(buildReferenceDocument(chunk, settings)))
  );

  // Merge all chunk PDFs into one document using pdf-lib
  const { PDFDocument } = await import("pdf-lib");
  const merged = await PDFDocument.create();
  for (const buf of chunkBuffers) {
    const src = await PDFDocument.load(buf);
    const pages = await merged.copyPages(src, src.getPageIndices());
    pages.forEach(page => merged.addPage(page));
  }

  const finalBuffer = Buffer.from(await merged.save());
  logger.info(`[LabelGen] Bulk: merged ${chunks.length} chunks into one PDF (${finalBuffer.length} bytes)`);
  return finalBuffer;
}

export { generateLabel as generateManualLabel };
