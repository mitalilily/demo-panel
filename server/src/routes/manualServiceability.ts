import { Router } from "express";
import { requireSuperadminAuth } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import {
  handleListManualPincodes,
  handleAddSinglePincode,
  handleBulkImportPincodes,
  handleDeletePincode,
  handleTogglePincode,
  handleRollbackBatch,
  handleGetPincodeStates,
  handleCreateManualOrder,
  handleGetUserPickupAddresses,
} from "../controllers/manualServiceability.controller.js";
import {
  handleGetStates,
  handleGetCities,
} from "../controllers/location.controller.js";
import {
  courierIdParam,
  listPincodesValidation,
  addSinglePincodeValidation,
  bulkImportValidation,
  pincodeIdValidation,
  rollbackBatchValidation,
  stateParam,
  createManualOrderValidation,
  userIdParam,
} from "../validators/manualServiceability.validator.js";

const router = Router();

router.use(requireSuperadminAuth);

// ── Regions (no courierId needed) ──
router.get("/regions/states", asyncHandler(handleGetStates));
router.get("/regions/cities", stateParam, validate, asyncHandler(handleGetCities));

// ── Pincodes ──
router.get("/:courierId/pincodes", listPincodesValidation, validate, asyncHandler(handleListManualPincodes));
router.get("/:courierId/pincodes/states", courierIdParam, validate, asyncHandler(handleGetPincodeStates));
router.post("/:courierId/pincodes/single", addSinglePincodeValidation, validate, asyncHandler(handleAddSinglePincode));
router.post("/:courierId/pincodes/bulk", bulkImportValidation, validate, asyncHandler(handleBulkImportPincodes));
router.delete("/pincodes/:id", pincodeIdValidation, validate, asyncHandler(handleDeletePincode));
router.patch("/pincodes/:id/toggle", pincodeIdValidation, validate, asyncHandler(handleTogglePincode));
router.delete("/pincodes/batch/:batchId", rollbackBatchValidation, validate, asyncHandler(handleRollbackBatch));

// ── Orders ──
router.post("/orders", createManualOrderValidation, validate, asyncHandler(handleCreateManualOrder));
router.get("/users/:userId/pickup-addresses", userIdParam, validate, asyncHandler(handleGetUserPickupAddresses));

export default router;
