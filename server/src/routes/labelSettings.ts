import { Router } from "express";
import multer from "multer";
import { requireAuth } from "../middleware/auth.js";
import { renderReferenceLabel } from "../services/documents/referenceLabels.js";
import { buildReferenceDocument } from "../services/documents/referencePdf.js";
import { LabelSettings } from "../models/LabelSettings.js";
import { getLabelLogo } from "../services/documents/labelGenerator.js";
import {
  handleGetLabelSettings,
  handleUpdateLabelSettings,
  handleUploadLogo,
  handleServeLogo,
} from "../controllers/labelSettings.controller.js";

const router = Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024 }, // 2 MB
  fileFilter: (_req, file, cb) => {
    if (file.mimetype.startsWith("image/")) {
      cb(null, true);
    } else {
      cb(new Error("Only image files are allowed"));
    }
  },
});

router.use(requireAuth);

router.post("/preview", async (req, res, next) => {
  try {
  const settings = new LabelSettings({ ...req.body, userId: req.userId });
  const error = settings.validateSync();
  if (error) { res.status(400).json({ error: "Invalid label settings" }); return; }
  const saved = settings.showLogo ? await LabelSettings.findOne({ userId: req.userId }).lean() : null;
  const logo = settings.showLogo ? await getLabelLogo(saved?.logoUrl) : undefined;
  const artwork = renderReferenceLabel(settings.templateId, settings, undefined, undefined, logo);
  const count = settings.labelSize === "A4" ? settings.a4LabelsPerPage : 1;
  res.json(buildReferenceDocument(Array.from({ length: count }, () => artwork), settings));
  } catch (error) { next(error); }
});

router.get("/", handleGetLabelSettings);
router.put("/", handleUpdateLabelSettings);
router.post("/logo", upload.single("logo"), handleUploadLogo);
router.get("/logo/:userId/:filename", handleServeLogo);

export default router;
