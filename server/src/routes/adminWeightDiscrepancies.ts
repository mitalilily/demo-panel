import { Router } from "express";
import multer from "multer";
import { body, param } from "express-validator";
import { requireAdminAuth } from "../middleware/auth.js";
import { attachAdminScope } from "../middleware/adminScope.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import { validate } from "../middleware/validate.js";
import { PERMISSIONS } from "../config/permissions.js";
import { recordAudit } from "../utils/auditLog.js";
import {
  handleAdminListWeightDiscrepancies,
  handleAdminWeightStats,
  handleCreateManualWeightDiscrepancy,
  handleExportAdminWeightDiscrepancies,
  handleImportAdminWeightDiscrepancies,
  handleUpdateAdminWeightDiscrepancyStatus,
  handleWeightDiscrepancyImportTemplate,
} from "../controllers/adminWeightDiscrepancy.controller.js";

const router = Router();

const csvUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const allowed = ["text/csv", "application/csv", "application/vnd.ms-excel", "text/plain"];
    if (allowed.includes(file.mimetype) || file.originalname.toLowerCase().endsWith(".csv")) {
      cb(null, true);
    } else {
      cb(new Error("Only CSV files are allowed"));
    }
  },
});

router.use(requireAdminAuth);
router.use(attachAdminScope);

router.get("/", asyncHandler(handleAdminListWeightDiscrepancies));
router.get("/stats", asyncHandler(handleAdminWeightStats));
router.get("/export", asyncHandler(handleExportAdminWeightDiscrepancies));
router.get("/import-template", asyncHandler(handleWeightDiscrepancyImportTemplate));
router.post(
  "/import",
  csvUpload.single("file"),
  asyncHandler(async (req, res) => {
    req.adminScope!.requirePermission(PERMISSIONS.WEIGHT_DISCREPANCY_MANAGE);
    await handleImportAdminWeightDiscrepancies(req, res);
    recordAudit(req, {
      action: PERMISSIONS.WEIGHT_DISCREPANCY_MANAGE,
      targetType: "WeightDiscrepancy",
      targetId: "bulk_import",
      metadata: { event: "bulk_import", fileName: req.file?.originalname },
    });
  }),
);
router.post(
  "/",
  [
    body("orderRef").isString().trim().notEmpty().withMessage("Order number or AWB is required"),
    body("chargedWeightKg").isFloat({ min: 0.001 }).withMessage("Charged weight is required"),
    body("extraCharge").isFloat({ min: 0 }).withMessage("Extra charge is required"),
    body("priority").optional().isIn(["low", "medium", "high"]),
    body("adminNotes").optional({ values: "falsy" }).isString().trim(),
  ],
  validate,
  asyncHandler(async (req, res) => {
    req.adminScope!.requirePermission(PERMISSIONS.WEIGHT_DISCREPANCY_MANAGE);
    await handleCreateManualWeightDiscrepancy(req, res);
    const discrepancy = (res.locals as any).discrepancy;
    if (discrepancy) {
      recordAudit(req, {
        action: PERMISSIONS.WEIGHT_DISCREPANCY_MANAGE,
        targetType: "WeightDiscrepancy",
        targetId: discrepancy._id,
        sellerId: discrepancy.userId,
        metadata: { event: "manual_create", orderRef: req.body.orderRef },
      });
    }
  }),
);
router.patch(
  "/:id/status",
  [
    param("id").isMongoId().withMessage("Invalid discrepancy ID"),
    body("status").isIn(["accepted", "resolved", "rejected"]).withMessage("Invalid status"),
    body("adminNotes").optional({ values: "falsy" }).isString().trim(),
  ],
  validate,
  asyncHandler(async (req, res) => {
    req.adminScope!.requirePermission(PERMISSIONS.WEIGHT_DISCREPANCY_MANAGE);
    await handleUpdateAdminWeightDiscrepancyStatus(req, res);
    recordAudit(req, {
      action: PERMISSIONS.WEIGHT_DISCREPANCY_MANAGE,
      targetType: "WeightDiscrepancy",
      targetId: req.params.id,
      metadata: { status: req.body.status, adminNotes: req.body.adminNotes },
    });
  }),
);

export default router;
