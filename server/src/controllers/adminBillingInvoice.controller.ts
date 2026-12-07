import type { Request, Response } from "express";
import {
  listInvoicesWithUsers,
  generateInvoiceForUser,
  generateInvoicesForPeriod,
  getDayRangePeriod,
  voidInvoice,
  getInvoiceOrders,
  getInvoiceDocument,
} from "../services/billingInvoice.js";
import { BillingInvoice, type IBillingInvoice } from "../models/BillingInvoice.js";
import { parseSortParams } from "../utils/parseQuery.js";
import { recordAudit } from "../utils/auditLog.js";
import { PERMISSIONS } from "../config/permissions.js";

const INVOICE_SORT_FIELDS = ["createdAt", "totalAmount", "netPayable", "periodStart"];

// ── List all invoices ──

export async function handleListInvoices(req: Request, res: Response) {
  const scope = req.adminScope!;
  scope.requirePermission(PERMISSIONS.INVOICE_VIEW);
  const sort = parseSortParams(req, INVOICE_SORT_FIELDS);
  const result = await listInvoicesWithUsers({
    search: req.query.search as string | undefined,
    page: req.query.page ? Number(req.query.page) : undefined,
    limit: req.query.limit ? Number(req.query.limit) : undefined,
    sort,
    scopeSellerIds: scope.canAccessAllSellers ? undefined : scope.scopedSellerIds,
  });
  res.json(result);
}

// ── Get invoice orders ──

export async function handleGetInvoiceOrders(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.INVOICE_VIEW);
  const invoice = await BillingInvoice.findById(req.params.id).select("userId").lean();
  if (!invoice) { res.status(404).json({ error: "Invoice not found" }); return; }
  req.adminScope!.assertCanAccessSeller(invoice.userId.toString());
  const result = await getInvoiceOrders(req.params.id);
  res.json(result);
}

// ── Download invoice document ──

export async function handleDownloadInvoiceDoc(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.INVOICE_DOWNLOAD);
  const type = req.params.type as "pdf" | "csv";
  const invoice = await BillingInvoice.findById(req.params.id).select("pdfUrl csvUrl invoiceNumber userId").lean();
  if (!invoice) { res.status(404).json({ error: "Invoice not found" }); return; }
  req.adminScope!.assertCanAccessSeller(invoice.userId.toString());

  const { buffer, contentType } = await getInvoiceDocument(req.params.id, type);
  const filename = `${invoice.invoiceNumber}.${type}`;
  res.setHeader("Content-Type", contentType);
  res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
  res.send(buffer);
}

// ── Void invoice ──

export async function handleVoidInvoice(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.INVOICE_VOID);
  const existing = await BillingInvoice.findById(req.params.id).select("userId invoiceNumber").lean();
  if (!existing) { res.status(404).json({ error: "Invoice not found" }); return; }
  req.adminScope!.assertCanAccessSeller(existing.userId.toString());
  const invoice = await voidInvoice(req.params.id);
  recordAudit(req, {
    action: PERMISSIONS.INVOICE_VOID,
    targetType: "Invoice",
    targetId: req.params.id,
    sellerId: existing.userId,
    metadata: { invoiceNumber: existing.invoiceNumber },
  });
  res.json({ message: "Invoice voided", invoice });
}

// ── Generate an invoice for a period — one seller, or every seller with billable orders ──

export async function handleGenerateInvoice(req: Request, res: Response) {
  const scope = req.adminScope!;
  scope.requirePermission(PERMISSIONS.INVOICE_GENERATE);
  const { userId, periodStart, periodEnd } = req.body as {
    userId?: string;
    periodStart: string;
    periodEnd: string;
  };
  const period = getDayRangePeriod(new Date(periodStart), new Date(periodEnd));

  let result: { invoices: IBillingInvoice[]; skipped: number; errors: string[] };
  if (userId) {
    scope.assertCanAccessSeller(userId);
    result = { invoices: [await generateInvoiceForUser(userId, period)], skipped: 0, errors: [] };
  } else {
    result = await generateInvoicesForPeriod(
      period,
      scope.canAccessAllSellers ? undefined : scope.scopedSellerIds,
    );
  }

  for (const invoice of result.invoices) {
    recordAudit(req, {
      action: PERMISSIONS.INVOICE_GENERATE,
      targetType: "Invoice",
      targetId: invoice._id,
      sellerId: invoice.userId,
      metadata: { periodStart, periodEnd, taxRate: invoice.gstRate, invoiceNumber: invoice.invoiceNumber },
    });
  }
  res.json({ message: `${result.invoices.length} invoice(s) generated`, ...result });
}
