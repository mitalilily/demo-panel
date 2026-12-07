import { Router } from "express";
import multer from "multer";
import { validate } from "../middleware/validate.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import { requireAdminAuth } from "../middleware/auth.js";
import { attachAdminScope } from "../middleware/adminScope.js";
import {
  handleGetSalesPurchaseOverview,
  handleListSales,
  handleListCourierPurchases,
  handleListVendorPurchases,
  handleGetGstSummary,
  handleExportSales,
  handleExportPurchases,
  handleExportGstSummary,
  handleListCourierTaxProfiles,
  handleUpsertCourierTaxProfile,
  handleListCourierNotes,
  handleCreateCourierNote,
  handleGetCourierNoteFile,
  handleDeleteCourierNote,
} from "../controllers/salesPurchase.controller.js";
import { MAX_UPLOAD_SIZE, KYC_ALLOWED_MIMES } from "../config/constants.js";
import {
  rangeValidation,
  salesValidation,
  courierPurchasesValidation,
  vendorPurchasesValidation,
  courierTaxProfileValidation,
  listCourierNotesValidation,
  createCourierNoteValidation,
  courierNoteIdValidation,
} from "../validators/salesPurchase.validator.js";

/** Courier notes arrive as PDF, image or spreadsheet. */
const NOTE_MIMES = [
  ...KYC_ALLOWED_MIMES,
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-excel",
  "text/csv",
];

const noteUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_SIZE },
  fileFilter: (_req, file, cb) => {
    if (NOTE_MIMES.includes(file.mimetype)) cb(null, true);
    else cb(new Error("Only PDF, image (JPEG, PNG, WebP) or Excel/CSV files are allowed"));
  },
});

// ── Admin sales & purchase routes ──

const router = Router();
router.use(requireAdminAuth);
router.use(attachAdminScope);

router.get("/overview", rangeValidation, validate, asyncHandler(handleGetSalesPurchaseOverview));
router.get("/sales", salesValidation, validate, asyncHandler(handleListSales));
router.get("/sales/export", salesValidation, validate, asyncHandler(handleExportSales));
router.get("/purchases/couriers", courierPurchasesValidation, validate, asyncHandler(handleListCourierPurchases));
router.get("/purchases/vendors", vendorPurchasesValidation, validate, asyncHandler(handleListVendorPurchases));
router.get("/purchases/export", rangeValidation, validate, asyncHandler(handleExportPurchases));
router.get("/gst-summary", rangeValidation, validate, asyncHandler(handleGetGstSummary));
router.get("/gst-summary/export", rangeValidation, validate, asyncHandler(handleExportGstSummary));

// Courier credit / debit notes
router.get("/notes", listCourierNotesValidation, validate, asyncHandler(handleListCourierNotes));
router.post("/notes", noteUpload.single("file"), createCourierNoteValidation, validate, asyncHandler(handleCreateCourierNote));
router.get("/notes/:id/file", courierNoteIdValidation, validate, asyncHandler(handleGetCourierNoteFile));
router.delete("/notes/:id", courierNoteIdValidation, validate, asyncHandler(handleDeleteCourierNote));

router.get("/courier-tax-profiles", asyncHandler(handleListCourierTaxProfiles));
router.put("/courier-tax-profiles/:slug", courierTaxProfileValidation, validate, asyncHandler(handleUpsertCourierTaxProfile));

export default router;
