import { Router } from "express";
import { validate } from "../middleware/validate.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import { requireSuperadminAuth } from "../middleware/auth.js";
import { handleGetSellerPerformance, handleGetSellerTopProducts } from "../controllers/sellerPerformance.controller.js";
import { sellerPnlDetailValidation, sellerPnlValidation } from "../validators/sellerPnl.validator.js";

// ── Admin seller performance routes (superadmin only) ──

const router = Router();
router.use(requireSuperadminAuth);

router.get("/", sellerPnlValidation, validate, asyncHandler(handleGetSellerPerformance));
router.get("/:userId/top-products", sellerPnlDetailValidation, validate, asyncHandler(handleGetSellerTopProducts));

export default router;
