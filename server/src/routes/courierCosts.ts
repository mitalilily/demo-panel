import { Router } from "express";
import { requireSuperadminAuth } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import {
  handleListCourierCosts,
  handleGetCourierCost,
  handleUpsertCourierCost,
  handleDeleteCourierCost,
} from "../controllers/courierCost.controller.js";
import { upsertCourierCostValidation } from "../validators/courierCost.validator.js";

const router = Router();

router.use(requireSuperadminAuth);

router.get("/", asyncHandler(handleListCourierCosts));
router.get("/:serviceProvider", asyncHandler(handleGetCourierCost));
router.put("/:serviceProvider", upsertCourierCostValidation, validate, asyncHandler(handleUpsertCourierCost));
router.delete("/:serviceProvider", asyncHandler(handleDeleteCourierCost));

export default router;
