import { B2bPincode, type IB2bPincode } from "../models/B2bPincode.js";
import { B2bZone } from "../models/B2bZone.js";
import { B2bZoneRate } from "../models/B2bZoneRate.js";
import { B2bAdditionalCharge, type IB2bAdditionalCharge } from "../models/B2bAdditionalCharge.js";
import { Courier } from "../models/Courier.js";
import { checkServiceability } from "./serviceability.js";
import { checkManualServiceability } from "./manualCourierService.js";
import { getDisabledCourierIds } from "./courierPriority.js";
import logger from "../config/logger.js";
import { AppError } from "../utils/AppError.js";

const TAG = "[B2bRateCalculation]";

export class B2bRateError extends AppError {
  constructor(status: number, message: string) {
    super(status, message);
    this.name = "B2bRateError";
  }
}

// ── Input / Output types ──

export interface B2bPackageInput {
  weight: number; // kg
  length: number; // cm
  breadth: number; // cm
  height: number; // cm
}

export interface B2bRateParams {
  origin: string;
  destination: string;
  packages: B2bPackageInput[];
  paymentType: "prepaid" | "cod";
  orderAmount: number;
  plan?: string;
  /** Seller requesting the quote — their switched-off couriers are excluded. Omit for admin quotes. */
  userId?: string;
  declaredValue?: number;
  isInsurance?: boolean;
  isTimeSpecificDelivery?: boolean;
  isHolidayPickup?: boolean;
}

export interface B2bOverheadItem {
  code: string;
  name: string;
  type: string;
  amount: number;
}

export interface B2bRateResult {
  baseFreight: number;
  overheads: B2bOverheadItem[];
  rtoRate: number;
  total: number;
  billableWeight: number;
  packages: Array<{
    deadWeight: number;
    volumetricWeight: number;
    billableWeight: number;
  }>;
}

export interface B2bAvailableCourier {
  courierId: string;
  name: string;
  serviceProvider: string;
  serviceProviderDisplayName: string;
  logo: string | null;
  zone: { originCode: string; originName: string; destinationCode: string; destinationName: string };
  billableWeight: number;
  packages: Array<{
    deadWeight: number;
    volumetricWeight: number;
    billableWeight: number;
  }>;
  rate: B2bRateResult;
  tag?: "economy" | "fastest";
}

// ── Helpers ──

function resolveHandlingCharge(tiers: IB2bAdditionalCharge["handlingCharges"], weightKg: number): number {
  if (!tiers || tiers.length === 0) return 0;
  for (const tier of tiers) {
    if (weightKg >= tier.minWeight && weightKg <= tier.maxWeight) {
      return tier.charge;
    }
  }
  // If weight exceeds all tiers, use the highest tier
  const sorted = [...tiers].sort((a, b) => b.maxWeight - a.maxWeight);
  if (weightKg > sorted[0].maxWeight) return sorted[0].charge;
  return 0;
}

function calculateOverheads(
  charges: IB2bAdditionalCharge,
  baseFreight: number,
  billableWeight: number,
  orderAmount: number,
  destPincode: IB2bPincode,
  opts: {
    paymentType: "prepaid" | "cod";
    declaredValue?: number;
    isInsurance?: boolean;
    isTimeSpecificDelivery?: boolean;
    isHolidayPickup?: boolean;
  },
): B2bOverheadItem[] {
  const overheads: B2bOverheadItem[] = [];

  // 1. AWB charges (always applied)
  if (charges.awbCharges > 0) {
    overheads.push({ code: "AWB", name: "AWB Charges", type: "flat", amount: charges.awbCharges });
  }

  // 2. COD charges (only if COD)
  if (opts.paymentType === "cod") {
    const codByFlat = charges.codChargesFlat;
    const codByPercent = (charges.codPercent / 100) * orderAmount;
    const codAmount = Math.max(codByFlat + codByPercent, charges.codMinimum);
    if (codAmount > 0) {
      overheads.push({ code: "COD", name: "COD Charges", type: "calculated", amount: codAmount });
    }
  }

  // 3. Handling charges (weight-tiered)
  const handlingCharge = resolveHandlingCharge(charges.handlingCharges, billableWeight);
  if (handlingCharge > 0) {
    overheads.push({ code: "HANDLING", name: "Handling Charges", type: "tiered", amount: handlingCharge });
  }

  // 4. ODA charges (if destination is ODA)
  if (destPincode.flags?.isOda) {
    const odaFlat = charges.odaChargesFlat;
    const odaPerKg = charges.odaChargesPerKg * billableWeight;
    const odaAmount = Math.max(odaFlat, odaPerKg);
    if (odaAmount > 0) {
      overheads.push({ code: "ODA", name: "ODA Charges", type: "conditional", amount: odaAmount });
    }
  }

  // 5. CSD charges (if destination is CSD)
  if (destPincode.flags?.isCsd && charges.csdCharges > 0) {
    overheads.push({ code: "CSD", name: "CSD Delivery Charges", type: "flat", amount: charges.csdCharges });
  }

  // 6. Mall delivery charges (if destination is mall)
  if (destPincode.flags?.isMall && charges.mallDeliveryCharges > 0) {
    overheads.push({ code: "MALL", name: "Mall Delivery Charges", type: "flat", amount: charges.mallDeliveryCharges });
  }

  // 7. Fuel surcharge (% of base freight)
  if (charges.fuelSurchargePercent > 0) {
    const fuelAmount = (charges.fuelSurchargePercent / 100) * baseFreight;
    overheads.push({ code: "FUEL", name: "Fuel Surcharge", type: "percent", amount: Math.round(fuelAmount * 100) / 100 });
  }

  // 8. Green tax (flat)
  if (charges.greenTax > 0) {
    overheads.push({ code: "GREEN_TAX", name: "Green Tax", type: "flat", amount: charges.greenTax });
  }

  // 9. ROV / Insurance (if insurance requested)
  if (opts.isInsurance && opts.declaredValue) {
    const rovByPercent = (charges.rovPercent / 100) * opts.declaredValue;
    const rovAmount = Math.max(rovByPercent, charges.rovMinimum);
    if (rovAmount > 0) {
      overheads.push({ code: "ROV", name: "Return of Value / Insurance", type: "calculated", amount: rovAmount });
    }
  }

  // 10. Time-specific delivery
  if (opts.isTimeSpecificDelivery && charges.timeSpecificDeliveryCharge > 0) {
    overheads.push({ code: "TIME_SPECIFIC", name: "Time-Specific Delivery", type: "flat", amount: charges.timeSpecificDeliveryCharge });
  }

  // 11. Holiday pickup
  if (opts.isHolidayPickup && charges.holidayPickupCharge > 0) {
    overheads.push({ code: "HOLIDAY", name: "Holiday Pickup Charge", type: "flat", amount: charges.holidayPickupCharge });
  }

  return overheads;
}

// ── Main ──

export async function fetchB2bAvailableCouriers(
  params: B2bRateParams,
): Promise<B2bAvailableCourier[]> {
  const start = Date.now();
  const {
    origin,
    destination,
    packages,
    paymentType,
    orderAmount,
    plan = "basic",
  } = params;

  logger.info(`${TAG} Fetching B2B couriers — ${origin} → ${destination} (${packages.length} boxes, ${paymentType})`);

  if (!packages || packages.length === 0) {
    throw new B2bRateError(400, "At least one package/box is required");
  }

  // 1. Get all B2B-enabled couriers (minus any the seller switched off)
  const sellerDisabledIds = await getDisabledCourierIds(params.userId);
  const b2bCouriers = await Courier.find({
    isEnabled: true,
    businessType: "b2b",
    ...(sellerDisabledIds.length > 0 ? { _id: { $nin: sellerDisabledIds } } : {}),
  }).lean();

  if (b2bCouriers.length === 0) {
    logger.warn(`${TAG} No B2B couriers enabled`);
    return [];
  }

  // 2. Run API + manual serviceability checks in parallel
  const totalWeightG = packages.reduce((sum, p) => sum + p.weight * 1000, 0);
  const [apiServiceability, manualServiceability] = await Promise.all([
    checkServiceability({
      origin,
      destination,
      weight: totalWeightG,
      paymentType,
      orderAmount,
    }),
    checkManualServiceability({ destination }),
  ]);

  // Build provider display maps
  const spDisplayNameMap: Record<string, string> = {};
  const spLogoMap: Record<string, string> = {};
  const serviceableSlugs: string[] = [];

  for (const sp of apiServiceability.providers) {
    const svcResult = apiServiceability.serviceability.get(sp.slug);
    if (svcResult && !svcResult.serviceable) continue;
    spDisplayNameMap[sp.slug] = sp.displayName;
    if (sp.logoUrl) spLogoMap[sp.slug] = sp.logoUrl;
    serviceableSlugs.push(sp.slug);
  }

  // Filter B2B couriers to only serviceable ones (API + manual)
  const manualIds = new Set(manualServiceability.serviceableCourierIds);
  const serviceableCouriers = b2bCouriers.filter((c) => {
    if (c.courierType === "manual") return manualIds.has(c._id.toString());
    return serviceableSlugs.includes(c.serviceProvider);
  });

  if (serviceableCouriers.length === 0) {
    logger.info(`${TAG} No serviceable B2B couriers for ${origin} → ${destination}`);
    return [];
  }

  // 3. For each serviceable courier, look up B2B pincodes and compute rates
  const results: B2bAvailableCourier[] = [];

  for (const courier of serviceableCouriers) {
    try {
      // 3a. Look up origin and destination pincodes for this courier
      const [originPin, destPin] = await Promise.all([
        B2bPincode.findOne({ pincode: origin, courier: courier._id, isActive: true }).lean(),
        B2bPincode.findOne({ pincode: destination, courier: courier._id, isActive: true }).lean(),
      ]);

      if (!originPin || !destPin) {
        logger.info(`${TAG} ${courier.name}: pincode not mapped (origin: ${!!originPin}, dest: ${!!destPin})`);
        continue;
      }

      // 3b. Get zone details
      const [originZone, destZone] = await Promise.all([
        B2bZone.findById(originPin.zone).lean(),
        B2bZone.findById(destPin.zone).lean(),
      ]);

      if (!originZone || !destZone || !originZone.isActive || !destZone.isActive) continue;

      // 3c. Get zone-to-zone rate
      const zoneRate = await B2bZoneRate.findOne({
        plan,
        courier: courier._id,
        originZone: originPin.zone,
        destinationZone: destPin.zone,
        isActive: true,
        effectiveFrom: { $lte: new Date() },
        $or: [
          { effectiveTo: null },
          { effectiveTo: { $exists: false } },
          { effectiveTo: { $gte: new Date() } },
        ],
      }).lean();

      if (!zoneRate || zoneRate.ratePerKg <= 0) {
        logger.info(`${TAG} ${courier.name}: no rate configured for ${originZone.code} → ${destZone.code}`);
        continue;
      }

      // 3d. Get additional charges
      const additionalCharges = await B2bAdditionalCharge.findOne({
        plan,
        courier: courier._id,
        isActive: true,
      }).lean();

      // 3e. Calculate weight per package
      const volumetricDivisor = zoneRate.volumetricDivisor || 5000;
      const packageDetails = packages.map((pkg) => {
        const deadWeight = pkg.weight; // kg
        const volumetricWeight = (pkg.length * pkg.breadth * pkg.height) / volumetricDivisor;
        const billableWeight = Math.max(deadWeight, volumetricWeight);
        return { deadWeight, volumetricWeight, billableWeight };
      });

      let totalBillableWeight = packageDetails.reduce((sum, p) => sum + p.billableWeight, 0);

      // Apply minimum chargeable weight
      if (additionalCharges && additionalCharges.minimumChargeableWeight > 0) {
        totalBillableWeight = Math.max(totalBillableWeight, additionalCharges.minimumChargeableWeight);
      }

      // Round up to nearest 0.5 kg
      totalBillableWeight = Math.ceil(totalBillableWeight * 2) / 2;

      // 3f. Calculate base freight
      let baseFreight = zoneRate.ratePerKg * totalBillableWeight;

      // Apply minimum chargeable amount
      if (additionalCharges && additionalCharges.minimumChargeableAmount > 0) {
        baseFreight = Math.max(baseFreight, additionalCharges.minimumChargeableAmount);
      }

      baseFreight = Math.round(baseFreight * 100) / 100;

      // 3g. Calculate RTO rate
      const rtoRate = Math.round(zoneRate.rtoRatePerKg * totalBillableWeight * 100) / 100;

      // 3h. Calculate overheads
      const overheads = additionalCharges
        ? calculateOverheads(additionalCharges, baseFreight, totalBillableWeight, orderAmount, destPin, {
            paymentType,
            declaredValue: params.declaredValue,
            isInsurance: params.isInsurance,
            isTimeSpecificDelivery: params.isTimeSpecificDelivery,
            isHolidayPickup: params.isHolidayPickup,
          })
        : [];

      // 3i. Total
      const overheadTotal = overheads.reduce((sum, o) => sum + o.amount, 0);
      const total = Math.round((baseFreight + overheadTotal) * 100) / 100;

      if (total <= 0) continue;

      results.push({
        courierId: courier._id.toString(),
        name: courier.name,
        serviceProvider: courier.serviceProvider,
        serviceProviderDisplayName: spDisplayNameMap[courier.serviceProvider] ?? courier.serviceProvider,
        logo: courier.logo || spLogoMap[courier.serviceProvider] || null,
        zone: {
          originCode: originZone.code,
          originName: originZone.name,
          destinationCode: destZone.code,
          destinationName: destZone.name,
        },
        billableWeight: totalBillableWeight,
        packages: packageDetails,
        rate: {
          baseFreight,
          overheads,
          rtoRate,
          total,
          billableWeight: totalBillableWeight,
          packages: packageDetails,
        },
        tag: undefined,
      });
    } catch (err) {
      logger.warn(`${TAG} Error calculating rate for ${courier.name}: ${(err as Error).message}`);
      continue;
    }
  }

  // 4. Sort by total (economy first)
  results.sort((a, b) => a.rate.total - b.rate.total);

  // 5. Tag economy and fastest
  if (results.length > 0) {
    results[0].tag = "economy";
    if (results.length > 1) {
      results[results.length - 1].tag = "fastest";
    }
  }

  logger.info(
    `${TAG} Done — ${results.length} B2B courier(s) available${results.length > 0 ? ` [cheapest: ${results[0].name} ₹${results[0].rate.total}]` : ""} (${Date.now() - start}ms)`,
  );

  return results;
}
