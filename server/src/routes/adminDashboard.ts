import { Router } from "express";
import { requireAdminAuth } from "../middleware/auth.js";
import { attachAdminScope } from "../middleware/adminScope.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import { validate } from "../middleware/validate.js";
import { adminDashboardValidation } from "../validators/dashboard.validator.js";
import { handleAdminDashboard } from "../controllers/adminDashboard.controller.js";

const router = Router();

router.use(requireAdminAuth);
router.use(attachAdminScope);

router.get("/", adminDashboardValidation, validate, asyncHandler(handleAdminDashboard));

export default router;
