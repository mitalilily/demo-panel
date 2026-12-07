import type { Request, Response } from "express";
import mongoose from "mongoose";
import {
  getSalesPurchaseOverview,
  listSales,
  listCourierPurchases,
  listVendorPurchases,
  getGstSummary,
  exportSalesXlsx,
  exportPurchasesXlsx,
  exportGstSummaryXlsx,
  listCourierTaxProfiles,
  upsertCourierTaxProfile,
  type PaymentState,
  type ReconciliationState,
} from "../services/salesPurchase.js";
import {
  listCourierNotes,
  createCourierNote,
  getCourierNoteFile,
  deleteCourierNote,
} from "../services/courierNote.js";
import type { CourierNoteKind } from "../models/CourierNote.js";
import { uploadDocument, downloadDocument } from "../services/storage.js";
import { MIME_TO_EXT } from "../config/constants.js";
import { parseQuery, QType } from "../utils/parseQuery.js";
import { recordAudit } from "../utils/auditLog.js";
import { PERMISSIONS } from "../config/permissions.js";

const range = (req: Request) => parseQuery(req, { dateFrom: QType.STRING, dateTo: QType.STRING });

function salesQuery(req: Request) {
  const q = parseQuery(req, {
    dateFrom: QType.STRING,
    dateTo: QType.STRING,
    search: QType.STRING,
    taxType: QType.STRING,
    page: QType.NUMBER,
    limit: QType.NUMBER,
  });
  return { ...q, taxType: q.taxType as "intra" | "inter" | undefined };
}

function sendXlsx(res: Response, file: Buffer, name: string, req: Request) {
  const { dateFrom, dateTo } = range(req);
  const suffix = dateFrom || dateTo ? `-${dateFrom ?? "start"}-to-${dateTo ?? "today"}` : "-all-time";
  res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  res.setHeader("Content-Disposition", `attachment; filename=${name}${suffix}.xlsx`);
  res.send(file);
}

// ── Dashboard & registers ──

export async function handleGetSalesPurchaseOverview(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.SALES_PURCHASE_VIEW);
  res.json(await getSalesPurchaseOverview(range(req)));
}

export async function handleListSales(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.SALES_PURCHASE_VIEW);
  res.json(await listSales(salesQuery(req)));
}

export async function handleListCourierPurchases(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.SALES_PURCHASE_VIEW);
  const q = parseQuery(req, {
    dateFrom: QType.STRING,
    dateTo: QType.STRING,
    search: QType.STRING,
    courierSlug: QType.STRING,
    reconciliation: QType.STRING,
    paymentStatus: QType.STRING,
    page: QType.NUMBER,
    limit: QType.NUMBER,
  });
  res.json(
    await listCourierPurchases({
      ...q,
      reconciliation: q.reconciliation as ReconciliationState | undefined,
      paymentStatus: q.paymentStatus as PaymentState | undefined,
    }),
  );
}

export async function handleListVendorPurchases(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.SALES_PURCHASE_VIEW);
  const q = parseQuery(req, {
    dateFrom: QType.STRING,
    dateTo: QType.STRING,
    search: QType.STRING,
    paymentStatus: QType.STRING,
    page: QType.NUMBER,
    limit: QType.NUMBER,
  });
  res.json(await listVendorPurchases({ ...q, paymentStatus: q.paymentStatus as PaymentState | undefined }));
}

export async function handleGetGstSummary(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.SALES_PURCHASE_VIEW);
  res.json(await getGstSummary(range(req)));
}

// ── CA export (Excel) ──

export async function handleExportSales(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.SALES_PURCHASE_VIEW);
  sendXlsx(res, await exportSalesXlsx(salesQuery(req)), "sales-register", req);
}

export async function handleExportPurchases(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.SALES_PURCHASE_VIEW);
  sendXlsx(res, await exportPurchasesXlsx(range(req)), "purchase-register", req);
}

export async function handleExportGstSummary(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.SALES_PURCHASE_VIEW);
  sendXlsx(res, await exportGstSummaryXlsx(range(req)), "gst-summary", req);
}

// ── Courier GST profiles ──

export async function handleListCourierTaxProfiles(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.SALES_PURCHASE_VIEW);
  res.json(await listCourierTaxProfiles());
}

export async function handleUpsertCourierTaxProfile(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.COURIER_BILLING_MANAGE);
  const profile = await upsertCourierTaxProfile(req.params.slug, req.body, req.actorId!);
  recordAudit(req, {
    action: "courier.tax_profile_update",
    targetType: "CourierTaxProfile",
    targetId: profile!._id,
    metadata: { courierSlug: profile!.courierSlug, gstin: profile!.gstin, legalName: profile!.legalName },
  });
  res.json({ message: "Courier GST details saved", profile });
}

// ── Courier credit / debit notes ──

export async function handleListCourierNotes(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.SALES_PURCHASE_VIEW);
  const q = parseQuery(req, {
    kind: QType.STRING,
    courierSlug: QType.STRING,
    search: QType.STRING,
    dateFrom: QType.STRING,
    dateTo: QType.STRING,
    page: QType.NUMBER,
    limit: QType.NUMBER,
  });
  res.json(await listCourierNotes({ ...q, kind: q.kind as CourierNoteKind }));
}

export async function handleCreateCourierNote(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.COURIER_BILLING_MANAGE);
  if (!req.file) {
    res.status(400).json({ error: "Upload the courier's note file" });
    return;
  }
  const id = new mongoose.Types.ObjectId();
  const ext = MIME_TO_EXT[req.file.mimetype] || req.file.originalname.split(".").pop() || "bin";
  const key = `courier-notes/${id.toString()}/${new mongoose.Types.ObjectId().toString()}.${ext}`;
  await uploadDocument(key, req.file.buffer, req.file.mimetype);
  const file = { url: key, name: req.file.originalname, contentType: req.file.mimetype, size: req.file.size };

  const note = await createCourierNote(req.body, file, req.actorId!, id);
  recordAudit(req, {
    action: `courier.${note.kind}_note_create`,
    targetType: "CourierNote",
    targetId: note._id,
    metadata: { courierSlug: note.courierSlug, noteNumber: note.noteNumber, amount: note.amount, file: file.name },
  });
  res.status(201).json({ message: `${note.kind === "credit" ? "Credit" : "Debit"} note added`, note });
}

export async function handleGetCourierNoteFile(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.SALES_PURCHASE_VIEW);
  const file = await getCourierNoteFile(req.params.id);
  try {
    const { buffer, contentType } = await downloadDocument(file.url);
    res.set({
      "Content-Type": contentType || file.contentType,
      "Content-Disposition": `inline; filename="${file.name}"`,
      "Content-Length": String(buffer.length),
    });
    res.send(buffer);
  } catch {
    res.status(404).json({ error: "File not found" });
  }
}

export async function handleDeleteCourierNote(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.COURIER_BILLING_MANAGE);
  const note = await deleteCourierNote(req.params.id);
  recordAudit(req, {
    action: `courier.${note.kind}_note_delete`,
    targetType: "CourierNote",
    targetId: note._id,
    metadata: { courierSlug: note.courierSlug, noteNumber: note.noteNumber, amount: note.amount },
  });
  res.json({ message: "Note deleted" });
}
