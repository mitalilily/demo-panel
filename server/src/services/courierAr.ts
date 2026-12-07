import mongoose from "mongoose";
import * as XLSX from "xlsx";
import { CourierArBatch } from "../models/CourierArBatch.js";
import { CourierArEntry, type ArMatchStatus, type ArRemittanceStatus } from "../models/CourierArEntry.js";
import { CodRemittance, CodRemittanceStatus, SETTLED_COD_REMITTANCE_STATUSES } from "../models/CodRemittance.js";
import { Order } from "../models/Order.js";
import { AppError } from "../utils/AppError.js";
import logger from "../config/logger.js";

const TAG = "[CourierAr]";
const AMOUNT_TOLERANCE = 0.5; // ₹0.50 tolerance for floating-point noise

// ── CSV helpers ──

function splitCsvRow(line: string): string[] {
  const result: string[] = [];
  let current = "";
  let inQuotes = false;
  for (const c of line) {
    if (c === '"') { inQuotes = !inQuotes; continue; }
    if (c === "," && !inQuotes) { result.push(current); current = ""; continue; }
    current += c;
  }
  result.push(current);
  return result;
}

function parseCsvBuffer(buffer: Buffer): Record<string, string>[] {
  const text = buffer.toString("utf-8").replace(/^﻿/, "").replace(/\r/g, "");
  const lines = text.split("\n").filter(l => l.trim());
  if (lines.length < 2) return [];
  const headers = splitCsvRow(lines[0]).map(h => h.trim().toUpperCase().replace(/\s+/g, "_"));
  return lines.slice(1).map(line => {
    const values = splitCsvRow(line);
    const row: Record<string, string> = {};
    headers.forEach((h, i) => { row[h] = (values[i] ?? "").trim(); });
    return row;
  });
}

function parseDate(s: string): Date | null {
  if (!s || s === "-" || s.toUpperCase() === "N/A" || s.toUpperCase() === "NULL") return null;
  // ISO: "2025-11-15"
  let d = new Date(s);
  if (!isNaN(d.getTime())) return d;
  // DD/MM/YYYY or D/M/YYYY
  const dmy = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (dmy) {
    d = new Date(`${dmy[3]}-${dmy[2].padStart(2, "0")}-${dmy[1].padStart(2, "0")}T00:00:00.000Z`);
    if (!isNaN(d.getTime())) return d;
  }
  return null;
}

function parseAmount(s: string): number {
  const n = parseFloat((s ?? "").replace(/[₹,\s]/g, ""));
  return isNaN(n) ? 0 : n;
}

function parseXlsxBuffer(buffer: Buffer): Record<string, string>[] {
  const wb = XLSX.read(buffer, { type: "buffer", cellDates: false });
  const sheet = wb.Sheets[wb.SheetNames[0]];
  if (!sheet) return [];

  // sheet_to_json with header:1 gives rows as arrays; first row = headers
  const raw = XLSX.utils.sheet_to_json<string[]>(sheet, { header: 1, defval: "" });
  if (raw.length < 2) return [];

  const headers = (raw[0] as string[]).map(h =>
    String(h ?? "").trim().toUpperCase().replace(/\s+/g, "_"),
  );

  return (raw.slice(1) as string[][]).map(row => {
    const record: Record<string, string> = {};
    headers.forEach((h, i) => { record[h] = String(row[i] ?? "").trim(); });
    return record;
  });
}

function parseFileBuffer(buffer: Buffer, fileName: string): Record<string, string>[] {
  const ext = fileName.toLowerCase().split(".").pop();
  if (ext === "xlsx" || ext === "xls") return parseXlsxBuffer(buffer);
  return parseCsvBuffer(buffer);
}

// ── Per-courier column extractors ──

type RowExtractor = {
  awb: (r: Record<string, string>) => string;
  codAmount: (r: Record<string, string>) => number;
  deliveryDate: (r: Record<string, string>) => string;
  dueRemittanceDate: (r: Record<string, string>) => string;
  actualRemittanceDate: (r: Record<string, string>) => string;
  bankName: (r: Record<string, string>) => string;
  bankRef: (r: Record<string, string>) => string;
  totalBatchAmount: (r: Record<string, string>) => string;
  invoiceDate: (r: Record<string, string>) => string;
  transactionMode: (r: Record<string, string>) => string;
  mpId: (r: Record<string, string>) => string;
  remittanceStatus: (r: Record<string, string>) => ArRemittanceStatus;
  skip?: (r: Record<string, string>) => boolean;
};

// Ekart: Settlement ID | Settlement Type | Charge Date | Actual Settlement date |
//        Settlement Status | Order Number | Shipment ID | Courier WBN | Order Amount |
//        Charge Type | Description | Credit Amount | Debit Amount | Transaction ID
const ekartExtractor: RowExtractor = {
  awb: r => r["SHIPMENT_ID"] ?? r["COURIER_WBN"] ?? "",
  codAmount: r => parseAmount(r["CREDIT_AMOUNT"]),
  deliveryDate: r => r["CHARGE_DATE"] ?? "",
  dueRemittanceDate: () => "",
  actualRemittanceDate: r => r["ACTUAL_SETTLEMENT_DATE"] ?? "",
  bankName: () => "",
  bankRef: r => r["TRANSACTION_ID"] ?? "",
  totalBatchAmount: () => "",
  invoiceDate: () => "",
  transactionMode: r => r["SETTLEMENT_TYPE"] ?? "",
  mpId: r => r["ORDER_NUMBER"] ?? "",
  remittanceStatus: r => {
    const d = (r["ACTUAL_SETTLEMENT_DATE"] ?? "").trim();
    if (d && d !== "-" && d.toUpperCase() !== "N/A") return "remitted";
    const s = (r["SETTLEMENT_STATUS"] ?? "").toLowerCase();
    if (s.includes("paid") || s.includes("settled") || s.includes("success")) return "remitted";
    return "pending";
  },
  skip: r => parseAmount(r["CREDIT_AMOUNT"]) <= 0,
};

// Delhivery: Description | Payment Mode | Client | Pincode | Amount Payable |
//            City | Status | COD Amount | Waybill Number | Order Number
const delhiveryExtractor: RowExtractor = {
  awb: r => r["WAYBILL_NUMBER"] ?? "",
  codAmount: r => parseAmount(r["COD_AMOUNT"]),
  deliveryDate: () => "",
  dueRemittanceDate: () => "",
  actualRemittanceDate: () => "",
  bankName: () => "",
  bankRef: () => "",
  totalBatchAmount: () => "",
  invoiceDate: () => "",
  transactionMode: r => r["PAYMENT_MODE"] ?? "",
  mpId: r => r["ORDER_NUMBER"] ?? "",
  remittanceStatus: r => {
    const s = (r["STATUS"] ?? "").toLowerCase();
    if (s.includes("paid") || s.includes("settled") || s.includes("success") || s.includes("remit")) return "remitted";
    return "pending";
  },
  skip: r => parseAmount(r["COD_AMOUNT"]) <= 0,
};

// Shadowfax: Awb Number | Order Id | Order Date | Delivered Date |
//            Amount Collected | Status | UTR Number
const shadowfaxExtractor: RowExtractor = {
  awb: r => r["AWB_NUMBER"] ?? "",
  codAmount: r => parseAmount(r["AMOUNT_COLLECTED"]),
  deliveryDate: r => r["DELIVERED_DATE"] ?? "",
  dueRemittanceDate: () => "",
  actualRemittanceDate: r => r["UTR_NUMBER"] ? new Date().toISOString() : "",
  bankName: () => "",
  bankRef: r => r["UTR_NUMBER"] ?? "",
  totalBatchAmount: () => "",
  invoiceDate: () => "",
  transactionMode: () => "",
  mpId: r => r["ORDER_ID"] ?? "",
  remittanceStatus: r => ((r["UTR_NUMBER"] ?? "").trim() ? "remitted" : "pending"),
  skip: r => parseAmount(r["AMOUNT_COLLECTED"]) <= 0,
};

// Generic fallback: original expected column names
const genericExtractor: RowExtractor = {
  awb: r => r["SHIPMENT_ID"] ?? r["TRACKING_ID"] ?? r["AWB_NUMBER"] ?? r["WAYBILL_NUMBER"] ?? "",
  codAmount: r => parseAmount(r["COD_AMOUNT"] ?? r["CREDIT_AMOUNT"] ?? r["AMOUNT_COLLECTED"] ?? ""),
  deliveryDate: r => r["DELIVERY_DATE"] ?? r["DELIVERED_DATE"] ?? "",
  dueRemittanceDate: r => r["DUE_DATE_OF_REMITTANCE"] ?? "",
  actualRemittanceDate: r => r["ACTUAL_DATE_OF_REMITTANCE"] ?? r["ACTUAL_SETTLEMENT_DATE"] ?? "",
  bankName: r => r["BANK_NAME"] ?? "",
  bankRef: r => r["BANK_REFERENCE_NO"] ?? r["TRANSACTION_ID"] ?? r["UTR_NUMBER"] ?? "",
  totalBatchAmount: r => r["TOTAL_AMOUNT_OF_BATCH"] ?? "",
  invoiceDate: r => r["INVOICE_DATE"] ?? "",
  transactionMode: r => r["TRANSACTION_MODE"] ?? r["PAYMENT_MODE"] ?? "",
  mpId: r => r["MP_ID"] ?? r["ORDER_NUMBER"] ?? r["ORDER_ID"] ?? "",
  remittanceStatus: r => {
    const d = (r["ACTUAL_DATE_OF_REMITTANCE"] ?? r["ACTUAL_SETTLEMENT_DATE"] ?? "").trim();
    return (d && d !== "-" && d.toUpperCase() !== "N/A") ? "remitted" : "pending";
  },
};

function getExtractor(courierSlug: string): RowExtractor {
  const slug = courierSlug.toLowerCase();
  if (slug.startsWith("ekart")) return ekartExtractor;
  if (slug.startsWith("delhivery")) return delhiveryExtractor;
  if (slug.startsWith("shadowfax")) return shadowfaxExtractor;
  return genericExtractor;
}

// Detect which extractor to use from the file's actual column headers.
// The user's courier selection is used as a label; the file format decides the extractor.
function detectExtractor(headers: string[], courierSlug: string): RowExtractor {
  const h = new Set(headers);
  // Ekart: has SETTLEMENT_STATUS + CREDIT_AMOUNT
  if (h.has("SETTLEMENT_STATUS") && h.has("CREDIT_AMOUNT")) return ekartExtractor;
  // Delhivery: has WAYBILL_NUMBER but NOT AWB_NUMBER / SHIPMENT_ID
  if (h.has("WAYBILL_NUMBER") && !h.has("AWB_NUMBER") && !h.has("SHIPMENT_ID")) return delhiveryExtractor;
  // Shadowfax: has AWB_NUMBER + AMOUNT_COLLECTED but NOT SHIPMENT_ID / COD_AMOUNT
  if (h.has("AWB_NUMBER") && h.has("AMOUNT_COLLECTED") && !h.has("SHIPMENT_ID") && !h.has("COD_AMOUNT")) return shadowfaxExtractor;
  // File has SHIPMENT_ID or TRACKING_ID or COD_AMOUNT → use generic (handles any format)
  if (h.has("SHIPMENT_ID") || h.has("TRACKING_ID") || h.has("COD_AMOUNT")) return genericExtractor;
  // No recognisable AWB column → still try slug-based, then generic
  return getExtractor(courierSlug);
}

// ── Main upload service ──

export async function processCourierArCsv(opts: {
  buffer: Buffer;
  fileName: string;
  courierSlug: string;
  batchLabel: string;
  uploadedBy: string;
}): Promise<{ batchId: string }> {
  const { buffer, fileName, courierSlug, batchLabel, uploadedBy } = opts;

  const batch = await CourierArBatch.create({
    courierSlug,
    batchLabel,
    fileName,
    uploadedBy: new mongoose.Types.ObjectId(uploadedBy),
    status: "processing",
  });

  // Process async so the HTTP response returns immediately with the batch id
  setImmediate(async () => {
    try {
      const rows = parseFileBuffer(buffer, fileName);
      if (!rows.length) {
        await CourierArBatch.findByIdAndUpdate(batch._id, { status: "error", errorMessage: "CSV has no data rows" });
        return;
      }

      const headers = rows.length ? Object.keys(rows[0]) : [];
      const ex = detectExtractor(headers, courierSlug);

      // Filter out rows the extractor says to skip (e.g. debit/fee rows in Ekart)
      const validRows = ex.skip ? rows.filter(r => !ex.skip!(r)) : rows;

      // Collect all AWBs and look them up in one query
      const awbs = validRows.map(r => ex.awb(r)).filter(Boolean);

      // Duplicate check: reject if any AWB already exists in a previous batch
      // Include lowercase variants to catch case differences
      const awbsDupCheck = [...new Set([...awbs, ...awbs.map(a => a.toLowerCase())])];
      const existing = await CourierArEntry.find({ awbNumber: { $in: awbsDupCheck } })
        .select("awbNumber")
        .lean();
      if (existing.length > 0) {
        const dupes = existing.slice(0, 5).map(e => e.awbNumber).join(", ");
        const more = existing.length > 5 ? ` and ${existing.length - 5} more` : "";
        await CourierArBatch.findByIdAndUpdate(batch._id, {
          status: "error",
          errorMessage: `Duplicate AWBs already uploaded: ${dupes}${more}`,
        });
        return;
      }
      // Chunk large AWB lists to avoid massive $in queries (500 at a time)
      const CHUNK = 500;
      async function findInChunks<T>(list: string[], fn: (chunk: string[]) => Promise<T[]>): Promise<T[]> {
        const out: T[] = [];
        for (let i = 0; i < list.length; i += CHUNK) out.push(...await fn(list.slice(i, i + CHUNK)));
        return out;
      }

      // Collect mpIds for rows that have no AWB, to enable fallback matching
      const mpIds = validRows
        .filter(r => !ex.awb(r))
        .map(r => ex.mpId(r))
        .filter(Boolean);

      // Include lowercase variants so the DB query catches case mismatches (e.g. CSV has
      // uppercase AWB but provider stored it lowercase, or vice versa)
      const awbsNormalized = [...new Set([...awbs, ...awbs.map(a => a.toLowerCase())])];

      const [orders, mpIdOrders, settledRemittances] = await Promise.all([
        findInChunks(awbsNormalized, c => Order.find({ awb: { $in: c } }).select("_id awb codAmount orderId channelOrderId providerOrderId").lean()),
        // Fallback: match rows with no AWB by orderId or channelOrderId
        mpIds.length
          ? Order.find({ $or: [{ orderId: { $in: mpIds } }, { channelOrderId: { $in: mpIds } }] })
              .select("_id awb codAmount orderId channelOrderId providerOrderId")
              .lean()
          : Promise.resolve([]),
        // AWBs already settled to sellers (wallet or bank) — courier must have remitted
        findInChunks(awbs, c =>
          CodRemittance.find({ awbNumber: { $in: c }, status: { $in: SETTLED_COD_REMITTANCE_STATUSES } })
            .select("awbNumber status bankSettledAt creditedAt")
            .lean()
        ),
      ]);
      // Key by lowercase awb so lookup is always case-insensitive
      const awbMap = new Map(orders.map(o => [(o.awb ?? "").toLowerCase(), o]));
      // Also index by providerOrderId (some couriers put their own ref there instead of awb)
      const providerOrderIdMap = new Map(
        orders.filter(o => o.providerOrderId).map(o => [(o.providerOrderId as string).toLowerCase(), o]),
      );
      // Build mpId → order map; a single order may appear under both orderId and channelOrderId
      const mpIdMap = new Map<string, typeof mpIdOrders[number]>();
      for (const o of mpIdOrders) {
        if (o.orderId) mpIdMap.set(o.orderId, o);
        if (o.channelOrderId) mpIdMap.set(o.channelOrderId, o);
      }
      const settledAwbs = new Map(settledRemittances.map(r => [
        (r.awbNumber ?? "").toLowerCase(),
        r.bankSettledAt ?? r.creditedAt ?? new Date(),
      ]));

      const entries = validRows.map(row => {
        const awb = ex.awb(row);
        const mpId = ex.mpId(row);
        const courierCodAmount = ex.codAmount(row);
        // 1. Try AWB (case-insensitive)
        // 2. If AWB present but unmatched, try it as providerOrderId
        // 3. If AWB blank, fall back to mpId → orderId / channelOrderId
        const awbKey = awb.toLowerCase();
        const order = awb
          ? (awbMap.get(awbKey) ?? providerOrderIdMap.get(awbKey))
          : (mpId ? mpIdMap.get(mpId) : undefined);

        let matchStatus: ArMatchStatus;
        let orderId: mongoose.Types.ObjectId | null = null;
        let ourCodAmount: number | null = null;

        if (!order) {
          matchStatus = "unmatched";
        } else {
          orderId = order._id;
          ourCodAmount = order.codAmount ?? 0;
          matchStatus = Math.abs(courierCodAmount - ourCodAmount) <= AMOUNT_TOLERANCE
            ? "matched"
            : "amount_discrepancy";
        }

        // If the COD has already been settled to the seller (bank or wallet),
        // the courier must have remitted it to us — override to "remitted"
        // When AWB was blank, fall back to the matched order's AWB for the settled-check
        const effectiveAwb = (awb || order?.awb || "").toLowerCase();
        const alreadySettled = effectiveAwb ? settledAwbs.get(effectiveAwb) : undefined;
        const actualRemittanceDateStr = ex.actualRemittanceDate(row);
        const actualRemittanceDate = alreadySettled
          ? (alreadySettled instanceof Date ? alreadySettled : new Date(alreadySettled))
          : parseDate(actualRemittanceDateStr);
        const remittanceStatus: ArRemittanceStatus = alreadySettled ? "remitted" : ex.remittanceStatus(row);

        return {
          batchId: batch._id,
          courierSlug,
          awbNumber: awb || order?.awb || "",
          deliveryDate: parseDate(ex.deliveryDate(row)),
          courierCodAmount,
          dueRemittanceDate: parseDate(ex.dueRemittanceDate(row)),
          actualRemittanceDate,
          bankName: ex.bankName(row),
          bankReferenceNo: ex.bankRef(row),
          totalBatchAmount: parseAmount(ex.totalBatchAmount(row)),
          invoiceDate: parseDate(ex.invoiceDate(row)),
          transactionMode: ex.transactionMode(row),
          mpId,
          orderId,
          ourCodAmount,
          matchStatus,
          remittanceStatus,
        };
      });

      await CourierArEntry.insertMany(entries);

      const matchedCount = entries.filter(e => e.matchStatus === "matched").length;
      const discrepancyCount = entries.filter(e => e.matchStatus === "amount_discrepancy").length;
      const unmatchedCount = entries.filter(e => e.matchStatus === "unmatched").length;
      const totalCodAmount = entries.reduce((s, e) => s + e.courierCodAmount, 0);

      await CourierArBatch.findByIdAndUpdate(batch._id, {
        status: "done",
        totalRows: entries.length,
        matchedCount,
        unmatchedCount,
        discrepancyCount,
        totalCodAmount,
      });

      logger.info(`${TAG} Processed batch ${batch._id}: ${entries.length} rows, ${matchedCount} matched, ${discrepancyCount} discrepancies, ${unmatchedCount} unmatched`);
    } catch (err) {
      logger.error(`${TAG} Failed to process batch ${batch._id}`, err);
      await CourierArBatch.findByIdAndUpdate(batch._id, {
        status: "error",
        errorMessage: err instanceof Error ? err.message : "Unknown error",
      }).catch(() => null);
    }
  });

  return { batchId: batch._id.toString() };
}

// ── Global stats ──

export async function getCourierArStats(opts: {
  scopeSellerIds?: string[];
  dateFrom?: Date;
  dateTo?: Date;
} = {}) {
  const { scopeSellerIds, dateFrom, dateTo } = opts;

  const orderFilter: Record<string, unknown> = {
    paymentType: "cod",
    status: "delivered",
    codAmount: { $gt: 0 },
  };
  if (scopeSellerIds?.length) {
    orderFilter.userId = { $in: scopeSellerIds.map(id => new mongoose.Types.ObjectId(id)) };
  }
  if (dateFrom || dateTo) {
    const createdAt: Record<string, Date> = {};
    if (dateFrom) createdAt.$gte = dateFrom;
    if (dateTo) createdAt.$lte = dateTo;
    orderFilter.createdAt = createdAt;
  }

  // Courier COD Pending = delivered COD orders whose AWB has no entry in CourierArEntry
  // Single aggregation: group orders into pending (no AR entry) vs received (has AR entry)
  // Both use Order.codAmount so pending + received = total delivered COD
  const [result] = await Order.aggregate([
    { $match: orderFilter },
    {
      $lookup: {
        from: "demo_panel_courier_ar_entries",
        localField: "awb",
        foreignField: "awbNumber",
        as: "arEntries",
      },
    },
    {
      $group: {
        _id: null,
        courierCodPending: {
          $sum: { $cond: [{ $eq: [{ $size: "$arEntries" }, 0] }, "$codAmount", 0] },
        },
        codReceived: {
          $sum: { $cond: [{ $gt: [{ $size: "$arEntries" }, 0] }, "$codAmount", 0] },
        },
        pendingCount: {
          $sum: { $cond: [{ $eq: [{ $size: "$arEntries" }, 0] }, 1, 0] },
        },
        receivedCount: {
          $sum: { $cond: [{ $gt: [{ $size: "$arEntries" }, 0] }, 1, 0] },
        },
      },
    },
  ]);

  return {
    courierCodPending: result?.courierCodPending ?? 0,
    codReceived: result?.codReceived ?? 0,
    pendingCount: result?.pendingCount ?? 0,
    receivedCount: result?.receivedCount ?? 0,
  };
}

// ── List batches ──

export async function listCourierArBatches(opts: {
  page?: number;
  limit?: number;
  courierSlug?: string;
}): Promise<{ batches: ICourierArBatch[]; total: number }> {
  const page = opts.page ?? 1;
  const limit = opts.limit ?? 20;
  const filter: Record<string, unknown> = {};
  if (opts.courierSlug) filter.courierSlug = opts.courierSlug;

  const [batches, total] = await Promise.all([
    CourierArBatch.find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    CourierArBatch.countDocuments(filter),
  ]);

  return { batches, total };
}

// ── Get batch with entries ──

export async function getCourierArBatch(batchId: string): Promise<{ batch: ICourierArBatch; summary: Record<string, number> }> {
  const batch = await CourierArBatch.findById(batchId).lean();
  if (!batch) throw new AppError(404, "Batch not found");

  const [pendingCount, remittedCount] = await Promise.all([
    CourierArEntry.countDocuments({ batchId, remittanceStatus: "pending" }),
    CourierArEntry.countDocuments({ batchId, remittanceStatus: "remitted" }),
  ]);

  return {
    batch,
    summary: {
      pending: pendingCount,
      remitted: remittedCount,
      matched: batch.matchedCount,
      discrepancy: batch.discrepancyCount,
      unmatched: batch.unmatchedCount,
    },
  };
}

// ── List entries for a batch ──

export async function listCourierArEntries(opts: {
  batchId: string;
  matchStatus?: string;
  remittanceStatus?: string;
  page?: number;
  limit?: number;
}) {
  const page = opts.page ?? 1;
  const limit = opts.limit ?? 50;
  const filter: Record<string, unknown> = { batchId: new mongoose.Types.ObjectId(opts.batchId) };
  if (opts.matchStatus) filter.matchStatus = opts.matchStatus;
  if (opts.remittanceStatus) filter.remittanceStatus = opts.remittanceStatus;

  const [entries, total] = await Promise.all([
    CourierArEntry.find(filter)
      .sort({ createdAt: 1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .populate("orderId", "orderId awb")
      .lean(),
    CourierArEntry.countDocuments(filter),
  ]);

  return { entries, total };
}

// ── Resolve an entry ──

export async function resolveArEntry(entryId: string, adminId: string, notes: string) {
  const entry = await CourierArEntry.findByIdAndUpdate(
    entryId,
    { resolvedAt: new Date(), resolvedBy: new mongoose.Types.ObjectId(adminId), notes },
    { new: true },
  );
  if (!entry) throw new AppError(404, "Entry not found");
  return entry;
}

// ── Delete a batch and all its entries ──

export async function deleteCourierArBatch(batchId: string) {
  const batch = await CourierArBatch.findById(batchId);
  if (!batch) throw new AppError(404, "Batch not found");
  await Promise.all([
    CourierArEntry.deleteMany({ batchId: batch._id }),
    CourierArBatch.findByIdAndDelete(batch._id),
  ]);
}

// Type re-export for controller use
import type { ICourierArBatch } from "../models/CourierArBatch.js";
