import { Router } from "express";
import { asyncHandler } from "../middleware/asyncHandler.js";
import {
  requireShopifyStoreAuth,
  handleShopifyCreateOrder,
  handleShopifyUpdateOrder,
  handleShopifyListOrders,
  handleShopifyVerifyToken,
  handleShopifyShipmentEvent,
  handleShopifyTrackingLookup,
} from "../controllers/shopifyApp.controller.js";

const router = Router();

// ── 1. Token Verification (Public with token in payload) ──
router.post("/verify-token", asyncHandler(handleShopifyVerifyToken));

// ── 2. Orders API (Protected by Store Token) ──
// POST /api/v1/shopify-app/orders — Order Creation
router.post("/orders", requireShopifyStoreAuth, asyncHandler(handleShopifyCreateOrder));
router.get("/orders", requireShopifyStoreAuth, asyncHandler(handleShopifyListOrders));

// ── 3. Order Update Endpoints ──
// PATCH / PUT / POST for /orders/:shopifyOrderId and /orders/update
router.patch("/orders/update", requireShopifyStoreAuth, asyncHandler(handleShopifyUpdateOrder));
router.post("/orders/update", requireShopifyStoreAuth, asyncHandler(handleShopifyUpdateOrder));
router.patch("/orders/:shopifyOrderId", requireShopifyStoreAuth, asyncHandler(handleShopifyUpdateOrder));
router.put("/orders/:shopifyOrderId", requireShopifyStoreAuth, asyncHandler(handleShopifyUpdateOrder));

// ── 4. Shipment Tracking Event Push ──
// POST /api/v1/shopify-app/orders/shipment and /orders/:shopifyOrderId/shipment
router.post("/orders/shipment", requireShopifyStoreAuth, asyncHandler(handleShopifyShipmentEvent));
router.post("/orders/:shopifyOrderId/shipment", requireShopifyStoreAuth, asyncHandler(handleShopifyShipmentEvent));

// ── 5. Tracking Lookup by AWB Number ──
// GET /api/v1/shopify-app/shipments/:awbNumber
router.get("/shipments/:awbNumber", requireShopifyStoreAuth, asyncHandler(handleShopifyTrackingLookup));

export default router;
