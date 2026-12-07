import { Router } from "express";
import { validate } from "../middleware/validate.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import { requireAdminAuth } from "../middleware/auth.js";
import { attachAdminScope } from "../middleware/adminScope.js";
import {
  handleGetSellerPricing,
  handleUpsertSellerPricing,
  handleImportSellerPricing,
  handleToggleSellerPricing,
  handleDeleteSellerPricing,
} from "../controllers/sellerPricing.controller.js";
import {
  sellerIdParamValidation,
  sellerPricingIdValidation,
  upsertSellerPricingValidation,
  importSellerPricingValidation,
} from "../validators/sellerPricing.validator.js";

const router = Router();

// Staff admins need `seller.update_plan` and access to the seller; checked in the controller.
router.use(requireAdminAuth);
router.use(attachAdminScope);

router.get("/:userId", sellerIdParamValidation, validate, asyncHandler(handleGetSellerPricing));
router.post("/:userId", upsertSellerPricingValidation, validate, asyncHandler(handleUpsertSellerPricing));
router.post("/:userId/import", importSellerPricingValidation, validate, asyncHandler(handleImportSellerPricing));
router.patch("/:userId/:pricingId/toggle", sellerPricingIdValidation, validate, asyncHandler(handleToggleSellerPricing));
router.delete("/:userId/:pricingId", sellerPricingIdValidation, validate, asyncHandler(handleDeleteSellerPricing));

export default router;
