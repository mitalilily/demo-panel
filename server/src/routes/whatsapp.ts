import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import {
  handleGetSettings,
  handleSaveSettings,
  handleGetPerformance,
  handleWebhook,
  handleWebhookVerify,
} from "../controllers/whatsapp.controller.js";

const router = Router();

// Webhook — no auth (Meta + com.bot call these)
router.get("/webhook", asyncHandler(handleWebhookVerify));   // Meta verification challenge
router.post("/webhook", asyncHandler(handleWebhook));         // Incoming messages + delivery receipts

// Seller-authenticated routes
router.use(requireAuth);
router.get("/settings", asyncHandler(handleGetSettings));
router.put("/settings", asyncHandler(handleSaveSettings));
router.get("/performance", asyncHandler(handleGetPerformance));

export default router;
