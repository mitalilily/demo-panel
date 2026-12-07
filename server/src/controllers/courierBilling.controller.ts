import type { Request, Response } from "express";
import { PERMISSIONS } from "../config/permissions.js";
import { parseQuery, QType } from "../utils/parseQuery.js";
import { getCourierPnlReport } from "../services/sellerPnl.js";
import { downloadDocument } from "../services/storage.js";
import {
  createCourierInvoice,
  updateCourierInvoice,
  recomputeExpectedCost,
  previewExpectedCost,
  setInvoiceStatus,
  addInvoicePayment,
  updateInvoicePayment,
  deleteInvoicePayment,
  addInvoiceCreditNote,
  attachInvoiceDocuments,
  getInvoiceDocumentByIndex,
  removeInvoiceDocumentByIndex,
  deleteCourierInvoice,
  listCourierInvoices,
  getCourierInvoice,
  getCourierBillingStats,
  exportCourierInvoicesCsv,
  attachInvoiceBill,
  getInvoiceBillAttachment,
  removeInvoiceBill,
  uploadInvoiceLines,
  listInvoiceLines,
  resolveInvoiceLine,
  listAllInvoiceLines,
  listAllPayments,
  listAllCreditNotes,
  type CreateInvoicePayload,
  type UpdateInvoicePayload,
  type AddPaymentPayload,
  type AddCreditNotePayload,
} from "../services/courierBilling.js";

export async function handleGetCourierBillingStats(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.COURIER_BILLING_MANAGE);
  const { from, to } = parseQuery(req, { from: QType.STRING, to: QType.STRING });
  const stats = await getCourierBillingStats({ from, to });
  res.json({ stats });
}

export async function handlePreviewExpectedCost(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.COURIER_BILLING_MANAGE);
  const { courierSlug, from, to } = parseQuery(req, {
    courierSlug: QType.STRING,
    from: QType.STRING,
    to: QType.STRING,
  });
  if (!courierSlug || !from || !to) {
    res.status(400).json({ error: "courierSlug, from and to are required" });
    return;
  }
  const expected = await previewExpectedCost(courierSlug, from, to);
  res.json({ expected });
}

export async function handleListCourierInvoices(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.COURIER_BILLING_MANAGE);
  const { courierSlug, status, from, to, search, page, limit } = parseQuery(req, {
    courierSlug: QType.STRING,
    status: QType.STRING,
    from: QType.STRING,
    to: QType.STRING,
    search: QType.STRING,
    page: QType.NUMBER,
    limit: QType.NUMBER,
  });
  const result = await listCourierInvoices({ courierSlug, status, from, to, search, page, limit });
  res.json(result);
}

export async function handleGetCourierInvoice(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.COURIER_BILLING_MANAGE);
  const invoice = await getCourierInvoice(req.params.id);
  res.json({ invoice });
}

export async function handleCreateCourierInvoice(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.COURIER_BILLING_MANAGE);
  const invoice = await createCourierInvoice(req.body as CreateInvoicePayload, req.adminScope!.adminId);
  res.status(201).json({ message: "Invoice recorded", invoice });
}

export async function handleUpdateCourierInvoice(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.COURIER_BILLING_MANAGE);
  const invoice = await updateCourierInvoice(req.params.id, req.body as UpdateInvoicePayload);
  res.json({ message: "Invoice updated", invoice });
}

export async function handleRecomputeExpectedCost(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.COURIER_BILLING_MANAGE);
  const invoice = await recomputeExpectedCost(req.params.id);
  res.json({ message: "Expected cost recomputed", invoice });
}

export async function handleSetInvoiceStatus(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.COURIER_BILLING_MANAGE);
  const { status, disputeReason, notes } = req.body as { status?: string; disputeReason?: string; notes?: string };
  if (!status) {
    res.status(400).json({ error: "status is required" });
    return;
  }
  const invoice = await setInvoiceStatus(req.params.id, status, req.adminScope!.adminId, { disputeReason, notes });
  res.json({ message: "Status updated", invoice });
}

export async function handleAddInvoicePayment(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.COURIER_BILLING_MANAGE);
  const invoice = await addInvoicePayment(req.params.id, req.body as AddPaymentPayload, req.adminScope!.adminId);
  res.json({ message: "Payment recorded", invoice });
}

export async function handleUpdateInvoicePayment(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.COURIER_BILLING_MANAGE);
  const index = Number(req.params.index);
  if (!Number.isInteger(index) || index < 0) {
    res.status(400).json({ error: "Invalid payment index" });
    return;
  }
  const invoice = await updateInvoicePayment(req.params.id, index, req.body as AddPaymentPayload, req.adminScope!.adminId);
  res.json({ message: "Payment updated", invoice });
}

export async function handleDeleteInvoicePayment(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.COURIER_BILLING_MANAGE);
  const index = Number(req.params.index);
  if (!Number.isInteger(index) || index < 0) {
    res.status(400).json({ error: "Invalid payment index" });
    return;
  }
  const invoice = await deleteInvoicePayment(req.params.id, index);
  res.json({ message: "Payment removed", invoice });
}

export async function handleDeleteCourierInvoice(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.COURIER_BILLING_MANAGE);
  await deleteCourierInvoice(req.params.id);
  res.json({ message: "Invoice deleted" });
}

export async function handleAddCreditNote(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.COURIER_BILLING_MANAGE);
  const invoice = await addInvoiceCreditNote(req.params.id, req.body as AddCreditNotePayload, req.adminScope!.adminId);
  res.json({ message: "Credit note recorded", invoice });
}

export async function handleExportCourierInvoices(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.COURIER_BILLING_MANAGE);
  const { courierSlug, status, from, to, search } = parseQuery(req, {
    courierSlug: QType.STRING,
    status: QType.STRING,
    from: QType.STRING,
    to: QType.STRING,
    search: QType.STRING,
  });
  const csv = await exportCourierInvoicesCsv({ courierSlug, status, from, to, search });
  res.setHeader("Content-Type", "text/csv");
  res.setHeader("Content-Disposition", "attachment; filename=courier-invoices.csv");
  res.send(csv);
}

// ── Courier's bill (photo / PDF) ──

export async function handleUploadInvoiceBill(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.COURIER_BILLING_MANAGE);
  const file = req.file;
  if (!file) {
    res.status(400).json({ error: "No file uploaded" });
    return;
  }
  const attachment = await attachInvoiceBill(req.params.id, file);
  res.status(201).json({ message: "Bill attached", attachment });
}

export async function handleGetInvoiceBill(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.COURIER_BILLING_MANAGE);
  const attachment = await getInvoiceBillAttachment(req.params.id);
  try {
    const { buffer, contentType } = await downloadDocument(attachment.url);
    res.set({
      "Content-Type": contentType || attachment.contentType,
      "Content-Disposition": `inline; filename="${attachment.name}"`,
      "Content-Length": String(buffer.length),
    });
    res.send(buffer);
  } catch {
    res.status(404).json({ error: "File not found" });
  }
}

export async function handleDeleteInvoiceBill(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.COURIER_BILLING_MANAGE);
  await removeInvoiceBill(req.params.id);
  res.json({ message: "Bill removed" });
}

// ── Multiple attachments ──

export async function handleUploadInvoiceDocuments(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.COURIER_BILLING_MANAGE);
  const files = req.files as Express.Multer.File[] | undefined;
  if (!files || files.length === 0) {
    res.status(400).json({ error: "No files uploaded" });
    return;
  }
  const added = await attachInvoiceDocuments(req.params.id, files);
  res.status(201).json({ message: `${added.length} document(s) attached`, attachments: added });
}

export async function handleGetInvoiceDocument(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.COURIER_BILLING_MANAGE);
  const index = Number(req.params.index);
  if (!Number.isInteger(index) || index < 0) { res.status(400).json({ error: "Invalid index" }); return; }
  const attachment = await getInvoiceDocumentByIndex(req.params.id, index);
  try {
    const { buffer, contentType } = await downloadDocument(attachment.url);
    res.set({
      "Content-Type": contentType || attachment.contentType,
      "Content-Disposition": `inline; filename="${encodeURIComponent(attachment.name)}"`,
      "Content-Length": String(buffer.length),
    });
    res.send(buffer);
  } catch {
    res.status(404).json({ error: "File not found in storage" });
  }
}

export async function handleDeleteInvoiceDocument(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.COURIER_BILLING_MANAGE);
  const index = Number(req.params.index);
  if (!Number.isInteger(index) || index < 0) { res.status(400).json({ error: "Invalid index" }); return; }
  await removeInvoiceDocumentByIndex(req.params.id, index);
  res.json({ message: "Attachment removed" });
}

// ── AWB-level reconciliation ──

export async function handleUploadInvoiceLines(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.COURIER_BILLING_MANAGE);
  const file = req.file;
  if (!file) {
    res.status(400).json({ error: "No file uploaded" });
    return;
  }
  const result = await uploadInvoiceLines(req.params.id, file.buffer, file.originalname);
  res.status(201).json({ message: "Shipment file processed", ...result });
}

export async function handleListInvoiceLines(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.COURIER_BILLING_MANAGE);
  const { matchStatus, page, limit } = parseQuery(req, {
    matchStatus: QType.STRING,
    page: QType.NUMBER,
    limit: QType.NUMBER,
  });
  const result = await listInvoiceLines(req.params.id, { matchStatus, page, limit });
  res.json(result);
}

export async function handleResolveInvoiceLine(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.COURIER_BILLING_MANAGE);
  const { notes } = req.body as { notes?: string };
  const line = await resolveInvoiceLine(req.params.id, req.params.lineId, req.adminScope!.adminId, notes ?? "");
  res.json({ message: "Line resolved", line });
}

// ── Cross-invoice dashboards (the single Courier Billing page's other tabs) ──

export async function handleListAllInvoiceLines(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.COURIER_BILLING_MANAGE);
  const { matchStatus, courierSlug, page, limit } = parseQuery(req, {
    matchStatus: QType.STRING,
    courierSlug: QType.STRING,
    page: QType.NUMBER,
    limit: QType.NUMBER,
  });
  const result = await listAllInvoiceLines({ matchStatus, courierSlug, page, limit });
  res.json(result);
}

export async function handleListAllPayments(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.COURIER_BILLING_MANAGE);
  const { courierSlug, from, to, page, limit } = parseQuery(req, {
    courierSlug: QType.STRING,
    from: QType.STRING,
    to: QType.STRING,
    page: QType.NUMBER,
    limit: QType.NUMBER,
  });
  const result = await listAllPayments({ courierSlug, from, to, page, limit });
  res.json(result);
}

export async function handleListAllCreditNotes(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.COURIER_BILLING_MANAGE);
  const { courierSlug, page, limit } = parseQuery(req, {
    courierSlug: QType.STRING,
    page: QType.NUMBER,
    limit: QType.NUMBER,
  });
  const result = await listAllCreditNotes({ courierSlug, page, limit });
  res.json(result);
}

// ── Courier-wise P&L (company-wide; superadmin only, same sensitivity as Seller P&L) ──

export async function handleGetCourierPnl(req: Request, res: Response) {
  if (!req.adminScope!.isSuperadmin) {
    res.status(403).json({ error: "Superadmin access required" });
    return;
  }
  const { month, from, to } = parseQuery(req, { month: QType.STRING, from: QType.STRING, to: QType.STRING });
  const report = await getCourierPnlReport({ month, from, to });
  res.json(report);
}
