import { Router } from "express";
import { asyncHandler } from "../middleware/asyncHandler.js";
import { requireAdminAuth } from "../middleware/auth.js";
import { attachAdminScope } from "../middleware/adminScope.js";
import {
  csvUpload,
  handleGetCourierArStats,
  handleUploadCourierAr,
  handleListCourierArBatches,
  handleGetCourierArBatch,
  handleListCourierArEntries,
  handleResolveArEntry,
  handleDeleteCourierArBatch,
} from "../controllers/courierAr.controller.js";

const router = Router();

router.use(requireAdminAuth);
router.use(attachAdminScope);

// Stats
router.get("/stats", asyncHandler(handleGetCourierArStats));

// Batches
router.get("/batches", asyncHandler(handleListCourierArBatches));
router.post("/batches/upload", csvUpload.single("file"), asyncHandler(handleUploadCourierAr));
router.get("/batches/:id", asyncHandler(handleGetCourierArBatch));
router.delete("/batches/:id", asyncHandler(handleDeleteCourierArBatch));

// Entries for a batch
router.get("/batches/:id/entries", asyncHandler(handleListCourierArEntries));
router.patch("/batches/:id/entries/:entryId/resolve", asyncHandler(handleResolveArEntry));

export default router;
