import { Router } from "express";
import {
  handleGstFilingDetails,
  handleGstFilingFrequency,
  handleHsnCodeDetails,
  handleVerifyGst,
} from "../controllers/gst.controller.js";
import { requireAnyAuth } from "../middleware/auth.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import { validate } from "../middleware/validate.js";
import {
  gstYearValidation,
  hsnCodeValidation,
  requireGstNoValidation,
} from "../validators/gst.validator.js";

const router = Router();

router.use(requireAnyAuth);

router.get("/verify", requireGstNoValidation, validate, asyncHandler(handleVerifyGst));
router.post("/verify", requireGstNoValidation, validate, asyncHandler(handleVerifyGst));

router.get("/filing-details", requireGstNoValidation, gstYearValidation, validate, asyncHandler(handleGstFilingDetails));
router.post("/filing-details", requireGstNoValidation, gstYearValidation, validate, asyncHandler(handleGstFilingDetails));

router.get("/filing-frequency", requireGstNoValidation, gstYearValidation, validate, asyncHandler(handleGstFilingFrequency));
router.post("/filing-frequency", requireGstNoValidation, gstYearValidation, validate, asyncHandler(handleGstFilingFrequency));

router.get("/hsn-code-details", hsnCodeValidation, validate, asyncHandler(handleHsnCodeDetails));
router.post("/hsn-code-details", hsnCodeValidation, validate, asyncHandler(handleHsnCodeDetails));

export default router;
