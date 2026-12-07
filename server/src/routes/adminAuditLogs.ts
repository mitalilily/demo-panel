import { Router } from "express";
import { requireAdminAuth, requireSuperadminAuth } from "../middleware/auth.js";
import { attachAdminScope } from "../middleware/adminScope.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import {
  handleListAuditLogs,
  handleSellerAuditLogs,
} from "../controllers/adminAuditLog.controller.js";

const router = Router();

// Global feed — superadmin only.
router.get("/", requireSuperadminAuth, attachAdminScope, asyncHandler(handleListAuditLogs));

// Per-seller feed — admin or superadmin (staff admin must have the seller in scope).
router.get(
  "/seller/:sellerId",
  requireAdminAuth,
  attachAdminScope,
  asyncHandler(handleSellerAuditLogs),
);

export default router;
