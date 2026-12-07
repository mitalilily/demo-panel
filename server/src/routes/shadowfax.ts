import { Router } from "express";
import {
  handleShadowfaxBulkTrack,
  handleShadowfaxBulkTrackReversePickups,
  handleShadowfaxCancelOrder,
  handleShadowfaxCancelReversePickup,
  handleShadowfaxCreateMarketplaceOrder,
  handleShadowfaxCreateReversePickup,
  handleShadowfaxCreateWarehouseOrder,
  handleShadowfaxEscalation,
  handleShadowfaxGenerateAwb,
  handleShadowfaxGenerateReverseAwb,
  handleShadowfaxPodDetails,
  handleShadowfaxQrCode,
  handleShadowfaxServiceability,
  handleShadowfaxTrackOrder,
  handleShadowfaxTrackReversePickup,
  handleShadowfaxUpdateOrder,
  handleShadowfaxUpdateReverseOrder,
  handleShadowfaxUpdateReverseQc,
} from "../controllers/shadowfax.controller.js";
import { requireAdminAuth } from "../middleware/auth.js";
import { asyncHandler } from "../middleware/asyncHandler.js";

const router = Router();

router.use(requireAdminAuth);

router.get("/serviceability", asyncHandler(handleShadowfaxServiceability));
router.post("/generate-awb", asyncHandler(handleShadowfaxGenerateAwb));
router.post("/reverse/generate-awb", asyncHandler(handleShadowfaxGenerateReverseAwb));
router.post("/orders/marketplace", asyncHandler(handleShadowfaxCreateMarketplaceOrder));
router.post("/orders/warehouse", asyncHandler(handleShadowfaxCreateWarehouseOrder));
router.post("/reverse/pickups", asyncHandler(handleShadowfaxCreateReversePickup));
router.get("/orders/:awb/track", asyncHandler(handleShadowfaxTrackOrder));
router.get("/reverse/pickups/:awb/track", asyncHandler(handleShadowfaxTrackReversePickup));
router.post("/bulk-track", asyncHandler(handleShadowfaxBulkTrack));
router.post("/reverse/bulk-track", asyncHandler(handleShadowfaxBulkTrackReversePickups));
router.post("/order-update", asyncHandler(handleShadowfaxUpdateOrder));
router.post("/reverse/order-update", asyncHandler(handleShadowfaxUpdateReverseOrder));
router.put("/reverse/update-qc", asyncHandler(handleShadowfaxUpdateReverseQc));
router.post("/orders/cancel", asyncHandler(handleShadowfaxCancelOrder));
router.post("/reverse/cancel", asyncHandler(handleShadowfaxCancelReversePickup));
router.post("/support/issue", asyncHandler(handleShadowfaxEscalation));
router.post("/pod-details", asyncHandler(handleShadowfaxPodDetails));
router.post("/qr-code/generate", asyncHandler(handleShadowfaxQrCode));

export default router;
