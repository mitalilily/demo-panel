import type { Request, Response } from "express";
import {
  listInvoices,
  generateInvoiceForUser,
  getDayRangePeriod,
  getInvoiceOrders,
  getInvoiceDocument,
  getOrCreateBillingPreference,
  updateBillingPreference,
} from "../services/billingInvoice.js";
import { BillingInvoice } from "../models/BillingInvoice.js";
import { parseSortParams } from "../utils/parseQuery.js";
import { KycDocument } from "../models/KycDocument.js";
import { AppError } from "../utils/AppError.js";

const INVOICE_SORT_FIELDS = ["createdAt", "totalAmount", "netPayable", "periodStart"];

async function getGstInvoiceProfile(userId: string) {
  const kyc = await KycDocument.findOne({ userId })
    .select("gstin gstVerificationStatus gstVerifiedAt gstVerificationMessage gstVerificationData")
    .lean();
  const data = kyc?.gstVerificationData as any;
  const taxpayer = data?.taxpayerInfo || data?.data?.taxpayerInfo || data?.data || data;
  return {
    status: kyc?.gstVerificationStatus || "skipped",
    gstin: kyc?.gstin,
    legalName: taxpayer?.lgnm,
    tradeName: taxpayer?.tradeNam,
    taxpayerStatus: taxpayer?.sts,
    verifiedAt: kyc?.gstVerifiedAt,
    message: kyc?.gstVerificationMessage,
  };
}

// ── Helper: verify ownership ──

async function verifyOwnership(invoiceId: string, userId: string): Promise<boolean> {
  const invoice = await BillingInvoice.findById(invoiceId).select("userId").lean();
  return invoice?.userId.toString() === userId;
}

// ── Seller: list invoices ──

export async function handleGetMyInvoices(req: Request, res: Response) {
  const sort = parseSortParams(req, INVOICE_SORT_FIELDS);
  const result = await listInvoices({
    userId: req.userId!,
    page: req.query.page ? Number(req.query.page) : undefined,
    limit: req.query.limit ? Number(req.query.limit) : undefined,
    sort,
  });
  res.json(result);
}

// ── Seller: get invoice orders ──

export async function handleGetMyInvoiceOrders(req: Request, res: Response) {
  if (!(await verifyOwnership(req.params.id, req.userId!))) {
    res.status(403).json({ error: "Access denied" });
    return;
  }

  const result = await getInvoiceOrders(req.params.id);
  res.json(result);
}

// ── Seller: download invoice document (PDF/CSV) ──

export async function handleDownloadInvoiceDoc(req: Request, res: Response) {
  if (!(await verifyOwnership(req.params.id, req.userId!))) {
    res.status(403).json({ error: "Access denied" });
    return;
  }

  const type = req.params.type as "pdf" | "csv";
  const invoice = await BillingInvoice.findById(req.params.id).select("pdfUrl csvUrl invoiceNumber").lean();
  if (!invoice) { res.status(404).json({ error: "Invoice not found" }); return; }

  const { buffer, contentType } = await getInvoiceDocument(req.params.id, type);
  const filename = `${invoice.invoiceNumber}.${type}`;
  res.setHeader("Content-Type", contentType);
  res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
  res.send(buffer);
}

// ── Seller: generate manual invoice ──

export async function handleGenerateMyInvoice(req: Request, res: Response) {
  const { periodStart, periodEnd } = req.body;
  const invoice = await generateInvoiceForUser(
    req.userId!,
    getDayRangePeriod(new Date(periodStart), new Date(periodEnd)),
  );
  res.json({ message: "Invoice generated", invoice });
}

// ── Seller: get billing preference ──

export async function handleGetBillingPreference(req: Request, res: Response) {
  const [pref, gstVerification] = await Promise.all([
    getOrCreateBillingPreference(req.userId!),
    getGstInvoiceProfile(req.userId!),
  ]);
  res.json({ ...pref, gstVerification });
}

// ── Seller: update billing preference ──

export async function handleUpdateBillingPreference(req: Request, res: Response) {
  const { frequency, autoGenerate, customFrequencyDays, gstInvoiceEnabled } = req.body;
  const gstVerification = await getGstInvoiceProfile(req.userId!);
  if (gstInvoiceEnabled === true && gstVerification.status !== "verified") {
    throw new AppError(400, "A verified active GSTIN is required to enable GST invoices");
  }
  const pref = await updateBillingPreference(req.userId!, {
    frequency,
    autoGenerate,
    customFrequencyDays,
    gstInvoiceEnabled,
  });
  res.json({ message: "Billing preference updated", ...pref, gstVerification });
}
