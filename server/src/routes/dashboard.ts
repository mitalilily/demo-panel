import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import { validate } from "../middleware/validate.js";
import { sellerDashboardValidation } from "../validators/dashboard.validator.js";
import { handleSellerDashboard } from "../controllers/dashboard.controller.js";
import { handleSellerHome } from "../controllers/home.controller.js";

const router = Router();

router.use(requireAuth);

router.get("/summary", sellerDashboardValidation, validate, asyncHandler(handleSellerDashboard));
router.get("/home", asyncHandler(handleSellerHome));

export default router;
