import { Router } from "express";
import multer from "multer";
import { asyncHandler } from "../middleware/asyncHandler.js";
import { validate } from "../middleware/validate.js";
import { requireAuth } from "../middleware/auth.js";
import {
  handleApplyReferral,
  handleGetMyReferralDashboard,
  handleGetMySellerCode,
  handleGenerateMySellerCode,
  handleAffiliateUploadOrders,
  handleGetMyOrderUploads,
  handleDeleteMyOrderUpload,
  handleGetMySellers,
  handleVerifyMySeller,
  handleAddMySeller,
  handleLookupSellerCode,
  handleGetSellerPartnerOrders,
  handleSellerPushOrders,
  handleSellerDirectUploadChunk,
} from "../controllers/referral.controller.js";
import { handleGetReferralSettings } from "../controllers/referralSettings.controller.js";
import { applyReferralValidation } from "../validators/referral.validator.js";
import { KYC_ALLOWED_MIMES } from "../config/constants.js";

const router = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB max per document
  fileFilter: (_req, file, cb) => {
    if ((KYC_ALLOWED_MIMES as readonly string[]).includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error("Only images (JPEG, PNG, WebP) and PDF files are allowed"));
    }
  },
});

const referralUpload = upload.fields([
  { name: "panCard", maxCount: 1 },
  { name: "aadhaarFront", maxCount: 1 },
  { name: "aadhaarBack", maxCount: 1 },
  { name: "bankProof", maxCount: 1 },
  { name: "gstCertificate", maxCount: 1 },
]);

// Public application submission
router.post(
  "/apply",
  referralUpload,
  applyReferralValidation,
  validate,
  asyncHandler(handleApplyReferral),
);

// Authenticated partner dashboard
router.get(
  "/my-dashboard",
  requireAuth,
  asyncHandler(handleGetMyReferralDashboard),
);

// Seller referral code management
router.get("/seller/my-code", requireAuth, asyncHandler(handleGetMySellerCode));
router.post("/seller/my-code/generate", requireAuth, asyncHandler(handleGenerateMySellerCode));

// Commission settings (public read — used by affiliate form, dashboard, seller page)
router.get("/commission-settings", asyncHandler(handleGetReferralSettings));

// Affiliate sellers management
router.get("/my-sellers", requireAuth, asyncHandler(handleGetMySellers));
router.get("/seller/lookup-code", requireAuth, asyncHandler(handleLookupSellerCode));
router.get("/seller/public-lookup", asyncHandler(handleLookupSellerCode));
router.post("/my-sellers/verify", requireAuth, asyncHandler(handleVerifyMySeller));
router.post("/my-sellers/add", requireAuth, asyncHandler(handleAddMySeller));

// Affiliate order upload
router.post("/my-orders/upload", requireAuth, asyncHandler(handleAffiliateUploadOrders));
router.get("/my-orders", requireAuth, asyncHandler(handleGetMyOrderUploads));
router.delete("/my-orders/:uploadId", requireAuth, asyncHandler(handleDeleteMyOrderUpload));

// Seller views and pushes partner orders
router.get("/seller/partner-orders", requireAuth, asyncHandler(handleGetSellerPartnerOrders));
router.post("/seller/push-orders/:uploadId", requireAuth, asyncHandler(handleSellerPushOrders));

// Seller direct chunked upload for a referral partner
router.post("/seller/direct-upload/chunk", requireAuth, asyncHandler(handleSellerDirectUploadChunk));

export default router;
