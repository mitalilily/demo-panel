import { Router } from "express";
import { validate } from "../middleware/validate.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import {
  handleDeletePricing,
  handleGetPricingByCourier,
  handleListPricing,
  handleListPricedCouriers,
  handleUpsertPricing,
  handleBatchUpsertPricing,
  handleTogglePricing,
} from "../controllers/b2cPricing.controller.js";
import { requireSuperadminAuth } from "../middleware/auth.js";
import {
  courierIdParamValidation,
  listPricedCouriersValidation,
  listPricingValidation,
  pricingIdValidation,
  upsertPricingValidation,
  batchUpsertPricingValidation,
} from "../validators/b2cPricing.validator.js";

const router = Router();

router.use(requireSuperadminAuth);

router.get("/", listPricingValidation, validate, asyncHandler(handleListPricing));
router.get("/priced-couriers", listPricedCouriersValidation, validate, asyncHandler(handleListPricedCouriers));
router.get("/courier/:courierId", courierIdParamValidation, validate, asyncHandler(handleGetPricingByCourier));
router.post("/", upsertPricingValidation, validate, asyncHandler(handleUpsertPricing));
router.post("/batch", batchUpsertPricingValidation, validate, asyncHandler(handleBatchUpsertPricing));
router.patch("/:id/toggle", pricingIdValidation, validate, asyncHandler(handleTogglePricing));
router.delete("/:id", pricingIdValidation, validate, asyncHandler(handleDeletePricing));

export default router;
