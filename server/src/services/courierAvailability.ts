import { Location } from "../models/Location.js";
import { B2cZone } from "../models/B2cZone.js";
import { B2cPricing } from "../models/B2cPricing.js";
import { SellerB2cPricing } from "../models/SellerB2cPricing.js";
import { Courier } from "../models/Courier.js";
import { determineB2CZone } from "../utils/determineB2CZone.js";
import { CUSTOM_PLAN_SLUG } from "./sellerPricing.js";
import { checkServiceability } from "./serviceability.js";
import { checkManualServiceability } from "./manualCourierService.js";
import { calculateCodCharges, calculateTaxCharges } from "./b2cPricing.js";
import { getDisabledCourierIds, sortAvailableCouriersByPriority } from "./courierPriority.js";
import logger from "../config/logger.js";
import { AppError } from "../utils/AppError.js";
import { runWithConcurrency } from "../utils/concurrency.js";

const TAG = "[CourierAvailability]";

// Courier calls in flight across one bulk request. Matches the per-row
// concurrency the browser used to apply, so batching reduces HTTP and DB
// overhead without increasing load on courier APIs.
const BULK_AVAILABILITY_CONCURRENCY = Math.max(1, Number(process.env.BULK_AVAILABILITY_CONCURRENCY) || 8);

export class CourierAvailabilityError extends AppError {
  constructor(status: number, message: string) {
    super(status, message);
    this.name = "CourierAvailabilityError";
  }
}

export interface AvailableCourierParams {
  origin: string;
  destination: string;
  weight: number; // in grams
  length?: number; // cm
  breadth?: number; // cm
  height?: number; // cm
  paymentType: "prepaid" | "cod";
  orderAmount?: number;
  orderType?: "B2B" | "B2C";
  shipmentFlow?: "forward" | "reverse";
  plan?: string;
  userId?: string;
  /** Rate from this seller's custom pricing instead of plan pricing. */
  customPricingUserId?: string;
}

export interface CourierRate {
  forward: number;
  rto: number;
  codCharges: number;
  otherCharges: number;
  /** Tax on freight + COD + other charges; already included in totalCharge. */
  taxCharges: number;
  freightCharge: number;
  totalCharge: number;
}

export interface AvailableCourier {
  courierId: string;
  name: string;
  serviceProvider: string;
  serviceProviderDisplayName: string;
  logo: string | null;
  mode: "air" | "surface";
  zone: { code: string; name: string };
  chargeableWeight: number; // grams
  minWeight: number; // grams (slab size)
  rate: CourierRate;
  tag?: "economy" | "fastest";
}

function calculateChargeableWeight(
  actualWeightG: number,
  length?: number,
  breadth?: number,
  height?: number,
): number {
  const volumetricG =
    length && breadth && height ? (length * breadth * height) / 5 : 0;
  return Math.max(actualWeightG, volumetricG);
}

/**
 * Slab match uses an *inclusive* upper bound: a weight of exactly 500 g falls
 * into a `[0, 500]` slab. Slabs touch at the boundary (slab[i+1].minWeight ===
 * slab[i].maxWeight is enforced) so a boundary weight technically matches both
 * — `findIndex` picks the lower slab, which matches user intuition ("0 to 500"
 * includes 500).
 */
function findSlabIndex(
  chargeableWeightG: number,
  slabs: { minWeight: number; maxWeight: number | null }[],
): number {
  return slabs.findIndex(
    (s) =>
      chargeableWeightG >= s.minWeight &&
      (s.maxWeight === null || chargeableWeightG <= s.maxWeight),
  );
}

function getTailStepCount(
  chargeableWeightG: number,
  slabs: { minWeight: number; maxWeight: number | null }[],
  tailRate?: { stepWeight?: number; forward?: number; rto?: number },
): { slabIdx: number; steps: number } | null {
  const lastIdx = slabs.length - 1;
  const lastSlab = slabs[lastIdx];
  if (!lastSlab || lastSlab.maxWeight === null || chargeableWeightG <= lastSlab.maxWeight) return null;
  if (!tailRate?.stepWeight || tailRate.stepWeight <= 0) return null;
  return {
    slabIdx: lastIdx,
    steps: Math.ceil((chargeableWeightG - lastSlab.maxWeight) / tailRate.stepWeight),
  };
}

export async function fetchAvailableCouriers(
  params: AvailableCourierParams,
): Promise<AvailableCourier[]> {
  const start = Date.now();
  const {
    origin,
    destination,
    weight,
    length,
    breadth,
    height,
    paymentType,
    orderAmount = 0,
    plan = "basic",
  } = params;
  // Callers that only pass the seller's plan (bulk availability, courier fallback)
  // still get custom rates when that plan is "custom".
  const customPricingUserId = params.customPricingUserId
    ?? (plan === CUSTOM_PLAN_SLUG ? params.userId : undefined);

  logger.debug(
    `${TAG} Fetching couriers — ${origin} → ${destination} (${weight}g, ${paymentType}${orderAmount ? `, ₹${orderAmount}` : ""})`,
  );

  // 1. Look up origin and destination locations
  const [originLoc, destLoc] = await Promise.all([
    Location.findOne({ pincode: origin, isActive: true }).lean(),
    Location.findOne({ pincode: destination, isActive: true }).lean(),
  ]);

  if (!originLoc) {
    logger.debug(`${TAG} Origin pincode ${origin} not found in coverage`);
    throw new CourierAvailabilityError(400, `Origin pincode ${origin} not found in our coverage`);
  }
  if (!destLoc) {
    logger.debug(`${TAG} Destination pincode ${destination} not found in coverage`);
    throw new CourierAvailabilityError(400, `Destination pincode ${destination} not found in our coverage`);
  }

  // 2. Determine zone
  const zoneCode = determineB2CZone(originLoc, destLoc);
  const zone = await B2cZone.findOne({ code: zoneCode, isActive: true }).lean();

  if (!zone) {
    logger.debug(`${TAG} Zone ${zoneCode} is not active`);
    throw new CourierAvailabilityError(400, `Zone ${zoneCode} is not active`);
  }

  logger.debug(`${TAG} Zone resolved — ${zoneCode} (${zone.name})`);

  // 3. Run API + manual serviceability checks in parallel
  const [apiServiceability, manualServiceability] = await Promise.all([
    checkServiceability({
      origin,
      destination,
      weight,
      length,
      breadth,
      height,
      paymentType,
      orderAmount,
    }),
    checkManualServiceability({ destination }),
  ]);

  // 4. Build provider lookup maps from API serviceability result
  const spDisplayNameMap: Record<string, string> = {};
  const spLogoMap: Record<string, string> = {};
  const serviceableSlugs: string[] = [];
  // Map of provider slug → set of serviceable courier names (for aggregators like ShipEx)
  const spServiceableCouriers = new Map<string, Set<string>>();

  for (const sp of apiServiceability.providers) {
    const svcResult = apiServiceability.serviceability.get(sp.slug);
    if (svcResult && !svcResult.serviceable) continue;

    spDisplayNameMap[sp.slug] = sp.displayName;
    if (sp.logoUrl) spLogoMap[sp.slug] = sp.logoUrl;
    serviceableSlugs.push(sp.slug);

    // Store per-courier serviceability if the provider returned it
    if (svcResult?.serviceableCouriers?.length) {
      spServiceableCouriers.set(sp.slug, new Set(svcResult.serviceableCouriers.map((n) => n.toLowerCase())));
    }
  }

  logger.debug(`${TAG} Serviceable providers: ${serviceableSlugs.join(", ") || "none"}`);

  // 5. Calculate chargeable weight
  const chargeableWeight = calculateChargeableWeight(weight, length, breadth, height);
  logger.debug(`${TAG} Chargeable weight: ${Math.ceil(chargeableWeight)}g (actual: ${weight}g)`);

  // 6. Fetch all serviceable couriers (both API and manual) and their unified B2cPricing
  // Filter by businessType when orderType is specified (e.g. only show B2B couriers for B2B orders)
  const businessTypeFilter = params.orderType
    ? { businessType: params.orderType.toLowerCase() }
    : {};

  // Couriers the seller switched off are never quoted (userId is only set for sellers)
  const sellerDisabledIds = await getDisabledCourierIds(params.userId);
  const sellerDisabledFilter = sellerDisabledIds.length > 0 ? { _id: { $nin: sellerDisabledIds } } : {};

  const [apiCouriers, manualCouriers] = await Promise.all([
    serviceableSlugs.length > 0
      ? Courier.find({
          serviceProvider: { $in: serviceableSlugs },
          courierType: "delivery",
          isEnabled: true,
          ...businessTypeFilter,
          ...sellerDisabledFilter,
        })
          .select("_id name serviceProvider logo")
          .lean()
      : Promise.resolve([]),
    manualServiceability.serviceableCourierIds.length > 0
      ? Courier.find({
          _id: {
            $in: manualServiceability.serviceableCourierIds,
            ...(sellerDisabledIds.length > 0 ? { $nin: sellerDisabledIds } : {}),
          },
          courierType: "manual",
          isEnabled: true,
          ...businessTypeFilter,
        })
          .select("_id name serviceProvider logo")
          .lean()
      : Promise.resolve([]),
  ]);

  logger.debug(
    `${TAG} Couriers from DB — api: ${apiCouriers.length} [${apiCouriers.map((c) => c.name).join(", ") || "—"}], manual: ${manualCouriers.length}`,
  );

  // Filter out couriers not serviceable at courier level (e.g. ShipEx returns which specific couriers are available)
  const filteredApiCouriers = apiCouriers.filter((c) => {
    const allowedNames = spServiceableCouriers.get(c.serviceProvider);
    if (!allowedNames) return true; // provider didn't return courier-level data — allow all
    const ok = allowedNames.has(c.name.toLowerCase());
    if (!ok) {
      logger.debug(
        `${TAG} ${c.name} (${c.serviceProvider}) dropped — not in aggregator's serviceable list [${[...allowedNames].join(", ")}]`,
      );
    }
    return ok;
  });

  const allCouriers = [...filteredApiCouriers, ...manualCouriers];

  if (allCouriers.length === 0) {
    logger.debug(`${TAG} No couriers passed pre-pricing filters — pricing lookup will be empty`);
  }

  // Sellers on custom pricing are rated only from their own rows — plan pricing is not a fallback.
  const pricingFilter = {
    courier: { $in: allCouriers.map((c) => c._id) },
    isActive: { $ne: false },
    "zoneRates.zone": zone._id,
  };
  const pricingDocs = allCouriers.length === 0
    ? []
    : customPricingUserId
      ? await SellerB2cPricing.find({ ...pricingFilter, user: customPricingUserId }).lean()
      : await B2cPricing.find({ ...pricingFilter, plan }).lean();

  logger.debug(
    `${TAG} Found ${pricingDocs.length} pricing entries for zone ${zoneCode} (plan=${customPricingUserId ? "custom" : plan}, couriers=${allCouriers.length})`,
  );
  if (pricingDocs.length === 0 && allCouriers.length > 0) {
    logger.debug(
      `${TAG} Pricing lookup miss — looked up courier IDs [${allCouriers.map((c) => c._id.toString()).join(", ")}] for plan="${plan}" + zone=${zone._id.toString()} (${zone.code})`,
    );
  }

  // 7. Build results from unified B2cPricing
  const courierMap = new Map(allCouriers.map((c) => [c._id.toString(), c]));
  const results: AvailableCourier[] = [];

  for (const pricing of pricingDocs) {
    const courier = courierMap.get(pricing.courier.toString());
    if (!courier) continue;

    const zoneRate = pricing.zoneRates.find(
      (zr) => zr.zone.toString() === zone._id.toString(),
    );
    if (!zoneRate) continue;

    const directSlabIdx = findSlabIndex(chargeableWeight, pricing.weightSlabs);
    const tailMatch = directSlabIdx === -1
      ? getTailStepCount(chargeableWeight, pricing.weightSlabs, zoneRate.tailRate)
      : null;
    const slabIdx = directSlabIdx === -1 ? tailMatch?.slabIdx ?? -1 : directSlabIdx;
    if (slabIdx === -1) {
      logger.debug(
        `${TAG} Skipping ${courier.name} — chargeable weight ${chargeableWeight}g out of slab range`,
      );
      continue;
    }
    const slab = pricing.weightSlabs[slabIdx];
    const slabRate = zoneRate.slabRates[slabIdx];
    if (!slabRate) {
      logger.debug(
        `${TAG} Skipping ${courier.name} — slab rate missing for slab ${slabIdx + 1}`,
      );
      continue;
    }

    const tailForwardCharge = tailMatch ? (zoneRate.tailRate?.forward ?? 0) * tailMatch.steps : 0;
    const tailRtoCharge = tailMatch ? (zoneRate.tailRate?.rto ?? 0) * tailMatch.steps : 0;
    const freightCharge = slabRate.forward + tailForwardCharge;
    const codCharges = calculateCodCharges(paymentType, slabRate.codCharges, slabRate.codPercent, orderAmount);
    const otherCharges = pricing.otherCharges;
    const taxCharges = calculateTaxCharges(freightCharge + codCharges + otherCharges);
    const totalCharge = freightCharge + codCharges + otherCharges + taxCharges;

    // Skip couriers with zero or negative total charge (unconfigured pricing)
    if (totalCharge <= 0) {
      logger.debug(`${TAG} Skipping ${courier.name} — zero/negative total charge (fwd=${slabRate.forward}, slab=${slab.minWeight}-${slab.maxWeight ?? "∞"})`);
      continue;
    }

    results.push({
      courierId: courier._id.toString(),
      name: courier.name,
      serviceProvider: courier.serviceProvider,
      serviceProviderDisplayName: spDisplayNameMap[courier.serviceProvider] ?? courier.serviceProvider,
      logo: courier.logo || spLogoMap[courier.serviceProvider] || null,
      mode: pricing.mode,
      zone: { code: zone.code, name: zone.name },
      chargeableWeight: Math.ceil(chargeableWeight),
      minWeight: slab.minWeight,
      rate: {
        forward: freightCharge,
        rto: slabRate.rto + tailRtoCharge,
        codCharges,
        otherCharges,
        taxCharges,
        freightCharge,
        totalCharge,
      },
    });
  }

  // 9. Rank according to seller courier-priority setting.
  const rankedResults = await sortAvailableCouriersByPriority(params.userId, results);

  // 10. Tag actual economical and fastest options without changing ranking.
  if (rankedResults.length > 0) {
    const economyCourier = rankedResults.reduce((best, c) =>
      c.rate.totalCharge < best.rate.totalCharge ? c : best,
    rankedResults[0]);
    economyCourier.tag = "economy";

    const fastestCourier = [...rankedResults].sort((a, b) => {
      const modeDiff = (a.mode === "air" ? 0 : 1) - (b.mode === "air" ? 0 : 1);
      if (modeDiff !== 0) return modeDiff;
      return a.rate.totalCharge - b.rate.totalCharge;
    })[0];
    if (fastestCourier && fastestCourier !== economyCourier) {
      fastestCourier.tag = "fastest";
    }
  }

  logger.debug(
    `${TAG} Done - ${rankedResults.length} courier(s) available${rankedResults.length > 0 ? ` [top: ${rankedResults[0].name} INR ${rankedResults[0].rate.totalCharge}]` : ""} (${Date.now() - start}ms)`,
  );

  return rankedResults;
}

/** One row of a bulk availability lookup — success or a per-row error, never a whole-batch failure. */
export type BulkAvailabilityRowResult =
  | { index: number; success: true; couriers: AvailableCourier[] }
  | { index: number; success: false; error: string };

/**
 * Resolves availability for many rows in one request.
 *
 * Rows are independent, so one bad row returns its own error instead of failing
 * the batch — the caller renders status per row. Concurrency is capped here
 * rather than by the number of HTTP requests the browser makes, keeping the load
 * on courier APIs the same as the old one-request-per-row flow.
 */
export async function fetchAvailableCouriersBulk(
  rows: AvailableCourierParams[],
  concurrency = BULK_AVAILABILITY_CONCURRENCY,
): Promise<BulkAvailabilityRowResult[]> {
  const start = Date.now();
  const results = new Array<BulkAvailabilityRowResult>(rows.length);

  await runWithConcurrency(rows, concurrency, async (row, index) => {
    try {
      results[index] = { index, success: true, couriers: await fetchAvailableCouriers(row) };
    } catch (err) {
      const error = err instanceof AppError ? err.message : (err as Error).message || "Could not fetch couriers";
      results[index] = { index, success: false, error };
    }
  });

  const ok = results.filter((r) => r.success).length;
  logger.debug(
    `${TAG} Bulk availability — ${ok}/${rows.length} rows resolved in ${Date.now() - start}ms (concurrency ${concurrency})`,
  );

  return results;
}
