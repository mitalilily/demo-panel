import { Router } from "express";
import { asyncHandler } from "../middleware/asyncHandler.js";
import {
  handleIncomingOrderCreate,
  handleIncomingFulfillmentCreate,
  handleIncomingShipmentCreate,
  handleIncomingOrderStatus,
} from "../controllers/demo-panelWebhooks.controller.js";

const router = Router();

// POST /api/webhooks/demopanel/order-create
router.post("/order-create", asyncHandler(handleIncomingOrderCreate));

// POST /api/webhooks/demopanel/fulfillment-create
router.post("/fulfillment-create", asyncHandler(handleIncomingFulfillmentCreate));

// POST /api/webhooks/demopanel/shipment
router.post("/shipment", asyncHandler(handleIncomingShipmentCreate));

// POST /api/webhooks/demopanel/order-status
router.post("/order-status", asyncHandler(handleIncomingOrderStatus));

export default router;
