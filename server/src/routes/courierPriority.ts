import { Router } from "express";
import { validate } from "../middleware/validate.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import { requireAuth } from "../middleware/auth.js";
import {
  handleGetCourierPriority,
  handleUpdateCourierPriority,
} from "../controllers/courierPriority.controller.js";
import { updateCourierPriorityValidation } from "../validators/courierPriority.validator.js";

const router = Router();

router.use(requireAuth);

router.get("/", asyncHandler(handleGetCourierPriority));
router.put("/", updateCourierPriorityValidation, validate, asyncHandler(handleUpdateCourierPriority));

export default router;
