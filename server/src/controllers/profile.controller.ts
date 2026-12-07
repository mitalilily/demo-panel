import type { Request, Response } from "express";
import { User } from "../models/User.js";
import logger from "../config/logger.js";

const TAG = "[ProfileController]";

const PROFILE_FIELDS = [
  "firstName",
  "lastName",
  "email",
  "phone",
  "businessName",
  "brandName",
  "website",
  "supportEmail",
  "contactNumber",
  "address",
  "pincode",
  "city",
  "state",
  "plan",
  "codPayoutCycleId",
] as const;

/**
 * GET /profile — Return the current user's company profile fields.
 */
export async function handleGetProfile(req: Request, res: Response) {
  const user = await User.findById(req.userId!)
    .select(PROFILE_FIELDS.join(" "))
    .populate("codPayoutCycleId", "name daysAfterDelivery description")
    .lean();
  if (!user) {
    res.status(404).json({ success: false, error: "User not found" });
    return;
  }
  res.json({ success: true, profile: user });
}

/** Fields the user is allowed to update (plan and COD cycle are admin-managed) */
const UPDATABLE_FIELDS = [
  "businessName",
  "brandName",
  "website",
  "supportEmail",
  "contactNumber",
  "address",
  "pincode",
  "city",
  "state",
] as const;

/**
 * PUT /profile — Update the current user's company profile.
 * plan and COD payout cycle are read-only (set by admin).
 */
export async function handleUpdateProfile(req: Request, res: Response) {
  const updates: Record<string, unknown> = {};

  for (const field of UPDATABLE_FIELDS) {
    if (req.body[field] !== undefined) {
      updates[field] = req.body[field];
    }
  }

  if (
    updates.businessName !== undefined &&
    (typeof updates.businessName !== "string" || !updates.businessName.trim())
  ) {
    res.status(400).json({ success: false, error: "Business name is required" });
    return;
  }

  if (Object.keys(updates).length === 0) {
    res.status(400).json({ success: false, error: "No valid fields to update" });
    return;
  }

  const user = await User.findByIdAndUpdate(req.userId!, { $set: updates }, { new: true })
    .select(PROFILE_FIELDS.join(" "))
    .populate("codPayoutCycleId", "name daysAfterDelivery description")
    .lean();

  if (!user) {
    res.status(404).json({ success: false, error: "User not found" });
    return;
  }

  logger.info(`${TAG} Profile updated — userId=${req.userId}`);
  res.json({ success: true, profile: user });
}
