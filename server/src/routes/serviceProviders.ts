import { Router } from "express";
import multer from "multer";
import { validate } from "../middleware/validate.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import {
  handleGetCredentials,
  handleGetProvider,
  handleListProviders,
  handleUpdateCredentials,
  handleUpdateProvider,
  handleRegisterEkartWebhook,
  handleListEkartWebhooks,
  handleUploadBrandLogo,
  handleServeBrandLogo,
} from "../controllers/serviceProvider.controller.js";
import { requireSuperadminAuth } from "../middleware/auth.js";
import {
  getByIdValidation,
  listProvidersValidation,
  updateCredentialsValidation,
  updateProviderValidation,
} from "../validators/serviceProvider.validator.js";

const router = Router();

const logoUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype.startsWith("image/")) cb(null, true);
    else cb(new Error("Only image files are allowed"));
  },
});

// Brand logo — public serve, no auth needed
router.get("/brand-logo/:filename", asyncHandler(handleServeBrandLogo));

router.use(requireSuperadminAuth);

// CRUD
router.get("/", listProvidersValidation, validate, asyncHandler(handleListProviders));
router.get("/:id", getByIdValidation, validate, asyncHandler(handleGetProvider));
router.put("/:id", updateProviderValidation, validate, asyncHandler(handleUpdateProvider));

// Credential management
router.patch("/:id/credentials", updateCredentialsValidation, validate, asyncHandler(handleUpdateCredentials));
router.get("/:id/credentials", getByIdValidation, validate, asyncHandler(handleGetCredentials));

// Brand logo upload
router.post("/brand-logo", logoUpload.single("logo"), asyncHandler(handleUploadBrandLogo));

// Ekart webhook management
router.post("/:id/ekart-webhook", getByIdValidation, validate, asyncHandler(handleRegisterEkartWebhook));
router.get("/:id/ekart-webhook", getByIdValidation, validate, asyncHandler(handleListEkartWebhooks));

export default router;
