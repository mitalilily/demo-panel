import { Router } from "express";
import { requireAdminAuth } from "../middleware/auth.js";
import { attachAdminScope } from "../middleware/adminScope.js";
import { validate } from "../middleware/validate.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import {
  adminListReferralsValidation,
  referralIdValidation,
  updateReferralStatusValidation,
} from "../validators/referral.validator.js";
import {
  handleAdminListReferrals,
  handleAdminGetReferralById,
  handleAdminUpdateReferralStatus,
  handleAdminToggleReferralActive,
  handleAdminDeleteReferral,
  handleServeReferralDocument,
} from "../controllers/referral.controller.js";
import {
  handleGetReferralSettings,
  handleUpdateReferralSettings,
} from "../controllers/referralSettings.controller.js";

const router = Router();

router.use(requireAdminAuth);
router.use(attachAdminScope);

// Commission settings
router.get("/settings", asyncHandler(handleGetReferralSettings));
router.put("/settings", asyncHandler(handleUpdateReferralSettings));

router.get("/", adminListReferralsValidation, validate, asyncHandler(handleAdminListReferrals));
router.get("/:id", referralIdValidation, validate, asyncHandler(handleAdminGetReferralById));
router.patch("/:id/status", updateReferralStatusValidation, validate, asyncHandler(handleAdminUpdateReferralStatus));
router.patch("/:id/toggle-active", referralIdValidation, validate, asyncHandler(handleAdminToggleReferralActive));
router.delete("/:id", referralIdValidation, validate, asyncHandler(handleAdminDeleteReferral));
router.get("/:id/document/:docKey", referralIdValidation, validate, asyncHandler(handleServeReferralDocument));

export default router;
