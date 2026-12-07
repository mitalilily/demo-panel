import { Router } from "express";
import { validate } from "../middleware/validate.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import { requireSuperadminAuth } from "../middleware/auth.js";
import {
  handleGetSellerPnl,
  handleGetSellerPnlDetail,
  handleGetNotCostedOrders,
} from "../controllers/sellerPnl.controller.js";
import {
  sellerPnlValidation,
  sellerPnlDetailValidation,
  notCostedOrdersValidation,
} from "../validators/sellerPnl.validator.js";

// ── Admin seller P&L routes (superadmin only) ──

const router = Router();
router.use(requireSuperadminAuth);

router.get("/", sellerPnlValidation, validate, asyncHandler(handleGetSellerPnl));
router.get("/not-costed", notCostedOrdersValidation, validate, asyncHandler(handleGetNotCostedOrders));
router.get("/:userId", sellerPnlDetailValidation, validate, asyncHandler(handleGetSellerPnlDetail));

export default router;
