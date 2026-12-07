import type { Request, Response } from "express";
import { fetchB2bAvailableCouriers } from "../services/b2bRateCalculation.js";
import { User } from "../models/User.js";
import { CUSTOM_PLAN_SLUG } from "../services/sellerPricing.js";
import logger from "../config/logger.js";

export async function handleFetchB2bAvailableCouriers(req: Request, res: Response) {
  const {
    origin,
    destination,
    packages,
    paymentType,
    orderAmount,
    declaredValue,
    isInsurance,
    isTimeSpecificDelivery,
    isHolidayPickup,
    plan: requestedPlan,
  } = req.body;

  // Resolve user's plan from their profile (admins can override via body.plan)
  let plan = requestedPlan as string | undefined;
  if (!plan) {
    const user = await User.findById((req as unknown as { userId: string }).userId)
      .select("plan")
      .lean();
    plan = user?.plan ?? "basic";
  }
  // Custom pricing covers B2C only, and B2B rates are never set for the custom
  // plan — rate those sellers' B2B shipments at the default plan instead.
  if (plan === CUSTOM_PLAN_SLUG) plan = "basic";

  const couriers = await fetchB2bAvailableCouriers({
    origin,
    destination,
    packages,
    paymentType,
    orderAmount: Number(orderAmount),
    plan,
    // Only sellers get their switched-off couriers excluded; admins quote the full list
    userId: req.userRole === "user" ? req.userId : undefined,
    declaredValue: declaredValue ? Number(declaredValue) : undefined,
    isInsurance: isInsurance ?? false,
    isTimeSpecificDelivery: isTimeSpecificDelivery ?? false,
    isHolidayPickup: isHolidayPickup ?? false,
  });

  logger.info(`[B2bRateAvailability] Responding with ${couriers.length} B2B courier(s) for ${origin} → ${destination}`);
  res.json({ success: true, data: couriers });
}
