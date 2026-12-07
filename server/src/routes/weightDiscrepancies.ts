import { Router } from "express";
import { body, param } from "express-validator";
import { requireAuth } from "../middleware/auth.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import { validate } from "../middleware/validate.js";
import {
  handleAcceptWeightDiscrepancy,
  handleDisputeWeightDiscrepancy,
  handleExportSellerWeightDiscrepancies,
  handleGetWeightAuditSettings,
  handleListSellerWeightDiscrepancies,
  handleSellerWeightStats,
  handleUpdateWeightAuditSettings,
} from "../controllers/weightDiscrepancy.controller.js";

const router = Router();

router.use(requireAuth);

router.get("/", asyncHandler(handleListSellerWeightDiscrepancies));
router.get("/stats", asyncHandler(handleSellerWeightStats));
router.get("/export", asyncHandler(handleExportSellerWeightDiscrepancies));
router.get("/settings", asyncHandler(handleGetWeightAuditSettings));
router.put(
  "/settings",
  [
    body("autoAcceptEnabled").optional().isBoolean(),
    body("autoAcceptThresholdKg").optional().isFloat({ min: 0 }),
    body("notifyLargeDiscrepancies").optional().isBoolean(),
    body("largeDiscrepancyThresholdKg").optional().isFloat({ min: 0 }),
    body("dailySummary").optional().isBoolean(),
    body("weeklyReport").optional().isBoolean(),
  ],
  validate,
  asyncHandler(handleUpdateWeightAuditSettings),
);
router.post(
  "/:id/accept",
  [param("id").isMongoId().withMessage("Invalid discrepancy ID")],
  validate,
  asyncHandler(handleAcceptWeightDiscrepancy),
);
router.post(
  "/:id/dispute",
  [
    param("id").isMongoId().withMessage("Invalid discrepancy ID"),
    body("reason").isString().trim().notEmpty().withMessage("Reason is required"),
    body("comment").optional({ values: "falsy" }).isString().trim(),
  ],
  validate,
  asyncHandler(handleDisputeWeightDiscrepancy),
);

export default router;
