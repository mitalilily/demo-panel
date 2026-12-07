import { Courier } from "../models/Courier.js";
import { ManualCourierPincode } from "../models/ManualCourierPincode.js";
import logger from "../config/logger.js";
import type {
  ServiceabilityParams,
  ServiceabilityResult,
  OrderCreationParams,
  OrderCreationResult,
} from "../types/provider.js";

const TAG = "[ManualCourier]";

interface ManualCourierInfo {
  _id: string;
  name: string;
  serviceProvider: string;
  logo: string | null;
}

interface ManualServiceabilityResult extends ServiceabilityResult {
  /** Courier IDs that service the destination pincode */
  serviceableCourierIds: string[];
  /** All enabled manual couriers (for logo/display lookups) */
  couriers: ManualCourierInfo[];
}

/**
 * Check which manual couriers can service the given destination pincode.
 * Mirrors the provider.checkServiceability() pattern but uses our own
 * pincode DB instead of an external API.
 */
export async function checkManualServiceability(
  params: Pick<ServiceabilityParams, "destination">,
): Promise<ManualServiceabilityResult> {
  const { destination } = params;

  const couriers = await Courier.find({ courierType: "manual", isEnabled: true })
    .select("_id name serviceProvider logo")
    .lean();

  if (couriers.length === 0) {
    logger.debug(`${TAG} No enabled manual couriers found`);
    return { provider: "manual", serviceable: false, serviceableCourierIds: [], couriers: [] };
  }

  const courierIds = couriers.map((c) => c._id);

  const serviceablePincodes = await ManualCourierPincode.find({
    courier: { $in: courierIds },
    pincode: destination,
    isActive: true,
  }).lean();

  const serviceableCourierIds = serviceablePincodes.map((p) => p.courier.toString());

  logger.debug(
    `${TAG} Serviceability check for ${destination}: ${serviceableCourierIds.length}/${couriers.length} couriers serviceable`,
  );

  return {
    provider: "manual",
    serviceable: serviceableCourierIds.length > 0,
    serviceableCourierIds,
    couriers: couriers.map((c) => ({
      _id: c._id.toString(),
      name: c.name,
      serviceProvider: c.serviceProvider,
      logo: c.logo || null,
    })),
  };
}

/* ───────────────────────────────────────────────────────────
 * Order Creation — mirrors BaseProvider.createOrder()
 *
 * Unlike API providers there is no external call.
 * Serviceability, zone, and rate resolution are already done
 * by the orchestrator before calling this. We just generate
 * AWB + orderId locally and return OrderCreationResult.
 * ─────────────────────────────────────────────────────────── */

function generateAwb(): string {
  return `MAN${Date.now()}${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
}

function generateOrderId(): string {
  return `MO-${Date.now()}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
}

/**
 * Create a manual courier order.
 * Generates AWB and orderId locally — no external API call needed.
 */
export async function createOrder(
  params: OrderCreationParams,
): Promise<OrderCreationResult> {
  const awb = generateAwb();
  const orderId = generateOrderId();

  logger.debug(`${TAG} Order created — AWB: ${awb}, orderId: ${orderId}`);

  return {
    success: true,
    provider: "manual",
    awb,
    providerOrderId: orderId,
  };
}
