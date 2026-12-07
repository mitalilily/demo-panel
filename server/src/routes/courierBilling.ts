import { Router } from "express";
import multer from "multer";
import { asyncHandler } from "../middleware/asyncHandler.js";
import { requireAdminAuth } from "../middleware/auth.js";
import { attachAdminScope } from "../middleware/adminScope.js";
import { MAX_UPLOAD_SIZE, KYC_ALLOWED_MIMES } from "../config/constants.js";
import {
  handleGetCourierBillingStats,
  handlePreviewExpectedCost,
  handleListCourierInvoices,
  handleGetCourierInvoice,
  handleCreateCourierInvoice,
  handleUpdateCourierInvoice,
  handleRecomputeExpectedCost,
  handleSetInvoiceStatus,
  handleAddInvoicePayment,
  handleUpdateInvoicePayment,
  handleDeleteInvoicePayment,
  handleUploadInvoiceDocuments,
  handleGetInvoiceDocument,
  handleDeleteInvoiceDocument,
  handleAddCreditNote,
  handleDeleteCourierInvoice,
  handleExportCourierInvoices,
  handleUploadInvoiceBill,
  handleGetInvoiceBill,
  handleDeleteInvoiceBill,
  handleUploadInvoiceLines,
  handleListInvoiceLines,
  handleResolveInvoiceLine,
  handleListAllInvoiceLines,
  handleListAllPayments,
  handleListAllCreditNotes,
  handleGetCourierPnl,
} from "../controllers/courierBilling.controller.js";

const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10 MB
const XLSX_MIMES = new Set([
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-excel",
]);

const lineUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_SIZE },
  fileFilter: (_req, file, cb) => {
    const ok =
      file.mimetype === "text/csv" ||
      XLSX_MIMES.has(file.mimetype) ||
      file.originalname.endsWith(".csv") ||
      file.originalname.endsWith(".xlsx") ||
      file.originalname.endsWith(".xls");
    if (ok) cb(null, true);
    else cb(new Error("Only CSV or Excel (.xlsx / .xls) files are allowed"));
  },
});

// Courier's own bill (photo / PDF) — attached as-is, never parsed
const billUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_SIZE },
  fileFilter: (_req, file, cb) => {
    if ((KYC_ALLOWED_MIMES as readonly string[]).includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error("Only image (JPEG, PNG, WebP) and PDF files are allowed"));
    }
  },
});

const router = Router();

router.use(requireAdminAuth);
router.use(attachAdminScope);

router.get("/stats", asyncHandler(handleGetCourierBillingStats));
router.get("/expected-cost", asyncHandler(handlePreviewExpectedCost));
router.get("/courier-pnl", asyncHandler(handleGetCourierPnl));

// Cross-invoice dashboards (company-wide tabs on the single Courier Billing page)
router.get("/lines", asyncHandler(handleListAllInvoiceLines));
router.get("/payments", asyncHandler(handleListAllPayments));
router.get("/credit-notes", asyncHandler(handleListAllCreditNotes));

router.get("/invoices", asyncHandler(handleListCourierInvoices));
router.get("/invoices/export", asyncHandler(handleExportCourierInvoices));
router.post("/invoices", asyncHandler(handleCreateCourierInvoice));
router.get("/invoices/:id", asyncHandler(handleGetCourierInvoice));
router.patch("/invoices/:id", asyncHandler(handleUpdateCourierInvoice));
router.delete("/invoices/:id", asyncHandler(handleDeleteCourierInvoice));
router.post("/invoices/:id/recompute-expected", asyncHandler(handleRecomputeExpectedCost));
router.patch("/invoices/:id/status", asyncHandler(handleSetInvoiceStatus));
router.post("/invoices/:id/payments", asyncHandler(handleAddInvoicePayment));
router.patch("/invoices/:id/payments/:index", asyncHandler(handleUpdateInvoicePayment));
router.delete("/invoices/:id/payments/:index", asyncHandler(handleDeleteInvoicePayment));

// Multiple document attachments (any file type)
router.post("/invoices/:id/attachments", billUpload.array("attachments", 20), asyncHandler(handleUploadInvoiceDocuments));
router.get("/invoices/:id/attachments/:index", asyncHandler(handleGetInvoiceDocument));
router.delete("/invoices/:id/attachments/:index", asyncHandler(handleDeleteInvoiceDocument));
router.post("/invoices/:id/credit-notes", asyncHandler(handleAddCreditNote));

// Courier's own bill (photo / PDF, attached as-is for manual verification)
router.post("/invoices/:id/bill", billUpload.single("bill"), asyncHandler(handleUploadInvoiceBill));
router.get("/invoices/:id/bill", asyncHandler(handleGetInvoiceBill));
router.delete("/invoices/:id/bill", asyncHandler(handleDeleteInvoiceBill));

// AWB-level reconciliation, scoped to one invoice
router.post("/invoices/:id/lines/upload", lineUpload.single("file"), asyncHandler(handleUploadInvoiceLines));
router.get("/invoices/:id/lines", asyncHandler(handleListInvoiceLines));
router.patch("/invoices/:id/lines/:lineId/resolve", asyncHandler(handleResolveInvoiceLine));

export default router;
