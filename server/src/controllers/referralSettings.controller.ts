import type { Request, Response } from "express";
import ReferralConfig from "../models/ReferralConfig.js";
import logger from "../config/logger.js";

const TAG = "[ReferralSettings]";

async function getOrCreateConfig() {
  let config = await ReferralConfig.findOne();
  if (!config) {
    config = await ReferralConfig.create({
      perOrderCommission: { enabled: false, rate: 0 },
      perReferralCommission: { enabled: false, rate: 0 },
      billingCommission: { enabled: false, rate: 0 },
    });
  }
  return config;
}

export async function handleGetReferralSettings(_req: Request, res: Response) {
  const config = await getOrCreateConfig();
  res.json({ success: true, settings: config });
}

export async function handleUpdateReferralSettings(req: Request, res: Response) {
  const { perOrderCommission, perReferralCommission, billingCommission } = req.body;

  const config = await getOrCreateConfig();

  function applyCommission(
    target: { enabled: boolean; rate: number; commissionUnit: "percent" | "inr" },
    src: { enabled?: boolean; rate?: number; commissionUnit?: string },
  ) {
    if (typeof src.enabled === "boolean") target.enabled = src.enabled;
    if (typeof src.rate === "number") target.rate = Math.max(0, src.rate);
    if (src.commissionUnit === "percent" || src.commissionUnit === "inr") target.commissionUnit = src.commissionUnit;
  }

  if (perOrderCommission !== undefined) applyCommission(config.perOrderCommission, perOrderCommission);
  if (perReferralCommission !== undefined) applyCommission(config.perReferralCommission, perReferralCommission);
  if (billingCommission !== undefined) applyCommission(config.billingCommission, billingCommission);

  await config.save();
  logger.info(`${TAG} Commission settings updated`);
  res.json({ success: true, settings: config });
}
