import type { Request, Response } from "express";
import { LabelSettings } from "../models/LabelSettings.js";
import { OperationalSetting } from "../models/AdminOperations.js";
import { Order } from "../models/Order.js";
import { uploadDocument } from "../services/storage.js";
import logger from "../config/logger.js";

const UPDATABLE_FIELDS = [
  "templateId",
  "labelSize",
  "a4LabelsPerPage",
  "showLogo",
  "logoUrl",
  "hideCustomerMobile",
  "hideCustomerOrderBarcode",
  "hideGstNumber",
  "hidePickupAddress",
  "hideRtoAddress",
  "hideRtoName",
  "hidePickupMobile",
  "hideRtoMobile",
  "hidePickupName",
  "hideHsn",
  "hideSku",
  "hideQty",
  "hideTotalAmount",
  "hideOrderAmount",
  "hideProduct",
] as const;

/**
 * GET /label-settings — Fetch the current user's label settings
 * Creates a default document if none exists.
 */
export async function handleGetLabelSettings(req: Request, res: Response) {
  let settings = await LabelSettings.findOne({ userId: req.userId! }).lean();

  if (!settings) {
    const defaults = await OperationalSetting.findOne({ kind: "labels" }).lean();
    settings = await LabelSettings.create({ ...defaults?.value, userId: req.userId! });
    settings = settings.toObject();
  }

  res.json({ settings });
}

/**
 * PUT /label-settings — Update the current user's label settings
 */
export async function handleUpdateLabelSettings(req: Request, res: Response) {
  const update: Record<string, unknown> = {};
  for (const field of UPDATABLE_FIELDS) {
    if (req.body[field] !== undefined) {
      update[field] = req.body[field];
    }
  }

  const settings = await LabelSettings.findOneAndUpdate(
    { userId: req.userId! },
    { $set: update },
    { new: true, upsert: true, runValidators: true },
  ).lean();

  // Invalidate cached labels so they regenerate with new settings
  const result = await Order.updateMany(
    { userId: req.userId!, labelUrl: { $exists: true, $ne: null } },
    { $unset: { labelUrl: "" } },
  );
  if (result.modifiedCount > 0) {
    logger.info(`[LabelSettings] Invalidated ${result.modifiedCount} cached labels for user ${req.userId}`);
  }

  res.json({ settings });
}

/**
 * POST /label-settings/logo — Upload a logo image for the shipping label
 * Expects multipart/form-data with a "logo" file field.
 */
export async function handleUploadLogo(req: Request, res: Response) {
  if (!req.file) {
    res.status(400).json({ success: false, error: "No file uploaded" });
    return;
  }

  const ext = req.file.originalname.split(".").pop() || "png";
  const key = `logos/${req.userId!}/label-logo.${ext}`;
  await uploadDocument(key, req.file.buffer, req.file.mimetype);

  // Build the URL that the client can use to display the logo
  const logoUrl = `/api/label-settings/logo/${req.userId!}/label-logo.${ext}`;

  await LabelSettings.findOneAndUpdate(
    { userId: req.userId! },
    { $set: { logoUrl, showLogo: true } },
    { upsert: true },
  );

  res.json({ logoUrl });
}

/**
 * GET /label-settings/logo/:userId/:filename — Serve a stored logo image
 */
export async function handleServeLogo(req: Request, res: Response) {
  const { downloadDocument } = await import("../services/storage.js");
  const key = `logos/${req.params.userId}/${req.params.filename}`;

  try {
    const { buffer, contentType } = await downloadDocument(key);
    res.set("Content-Type", contentType);
    res.set("Cache-Control", "public, max-age=86400");
    res.send(buffer);
  } catch {
    res.status(404).json({ success: false, error: "Logo not found" });
  }
}
