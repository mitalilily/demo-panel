import type { Request, Response } from "express";
import { fetchAvailableCouriers, fetchAvailableCouriersBulk } from "../services/courierAvailability.js";
import { resolveSellerPricingSource } from "../services/sellerPricing.js";
import { applyManualBulkAllocation } from "../services/courierPriority.js";
import logger from "../config/logger.js";

export async function handleFetchAvailableCouriers(req: Request, res: Response) {
  const {
    origin,
    destination,
    weight,
    length,
    breadth,
    height,
    paymentType,
    orderAmount,
    orderType,
    shipmentFlow,
    plan: requestedPlan,
  } = req.body;

  // Resolve user's plan from their profile (admins can override via body.plan).
  // Sellers on the custom plan are always rated from their own rates.
  const isSeller = req.userRole === "user";
  let plan = requestedPlan as string | undefined;
  let customPricingUserId: string | undefined;
  if (isSeller || !plan) {
    const source = await resolveSellerPricingSource(req.userId!);
    if (isSeller && source.custom) customPricingUserId = req.userId;
    if (!plan) plan = source.plan;
  }

  const couriers = await fetchAvailableCouriers({
    origin,
    destination,
    weight: Number(weight),
    length: length ? Number(length) : undefined,
    breadth: breadth ? Number(breadth) : undefined,
    height: height ? Number(height) : undefined,
    paymentType,
    orderAmount: orderAmount ? Number(orderAmount) : undefined,
    orderType: orderType || undefined,
    shipmentFlow: shipmentFlow || undefined,
    plan,
    customPricingUserId,
    userId: isSeller ? req.userId : undefined,
  });

  logger.debug(`[CourierAvailability] Responding with ${couriers.length} courier(s) for ${origin} → ${destination}`);
  res.json({ success: true, data: couriers });
}

export async function handleFetchBulkAvailableCouriers(req: Request, res: Response) {
  const rows = req.body.rows as Array<Record<string, unknown>>;

  // Resolved once for the whole batch rather than once per row, the same way as
  // the single-row handler: sellers on the custom plan use their own rates.
  const isSeller = req.userRole === "user";
  let plan = req.body.plan as string | undefined;
  let customPricingUserId: string | undefined;
  if (isSeller || !plan) {
    const source = await resolveSellerPricingSource(req.userId!);
    if (isSeller && source.custom) customPricingUserId = req.userId;
    if (!plan) plan = source.plan;
  }
  const userId = isSeller ? req.userId : undefined;

  const results = await fetchAvailableCouriersBulk(
    rows.map((row) => ({
      origin: row.origin as string,
      destination: row.destination as string,
      weight: Number(row.weight),
      length: row.length ? Number(row.length) : undefined,
      breadth: row.breadth ? Number(row.breadth) : undefined,
      height: row.height ? Number(row.height) : undefined,
      paymentType: row.paymentType as "prepaid" | "cod",
      orderAmount: row.orderAmount ? Number(row.orderAmount) : undefined,
      orderType: (row.orderType as "B2B" | "B2C") || undefined,
      shipmentFlow: (row.shipmentFlow as "forward" | "reverse") || undefined,
      plan,
      customPricingUserId,
      userId,
    })),
  );

  // Manual priority mode only: re-order each row's (already serviceability- and
  // pricing-filtered) courier list so the seller's percentage split is honoured
  // across the batch. No-op for every other mode or for admin requests.
  if (isSeller) {
    await applyManualBulkAllocation(userId, results);
  }

  res.json({ success: true, data: results });
}
