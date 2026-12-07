import { B2cPricing, type IB2cPricing } from "../models/B2cPricing.js";
import { Courier, type ICourier } from "../models/Courier.js";
import type { Pagination } from "../types/index.js";
import { AppError } from "../utils/AppError.js";
import { GST_PERCENT } from "../config/constants.js";

export class B2cPricingError extends AppError {
  constructor(status: number, message: string) {
    super(status, message);
    this.name = "B2cPricingError";
  }
}

export interface ListPricingResult {
  pricing: IB2cPricing[];
  pagination: Pagination;
}

export interface PricedCourierItem {
  id: string;
  name: string;
  serviceProvider: string;
}

export interface WeightSlabInput {
  minWeight: number;
  maxWeight: number | null;
}

export interface ZoneRateInput {
  zone: string;
  slabRates: {
    forward: number;
    rto: number;
    codCharges: number;
    codPercent: number;
    taxPercent?: number;
  }[];
  tailRate?: {
    stepWeight: number;
    forward: number;
    rto: number;
  };
}

/**
 * COD charge for a B2C order: the flat amount or the percentage of the order
 * amount, whichever is higher. Prepaid orders pay no COD charge.
 */
export function calculateCodCharges(
  paymentType: "prepaid" | "cod",
  codChargesFlat: number,
  codPercent: number,
  orderAmount: number,
): number {
  if (paymentType !== "cod") return 0;
  const byPercent = Math.round(orderAmount * codPercent) / 100;
  return Math.max(codChargesFlat, byPercent);
}

/** GST charged on the pre-tax total at booking, rounded to paise. */
export function calculateTaxCharges(preTaxTotal: number): number {
  return Math.round(preTaxTotal * GST_PERCENT) / 100;
}

export async function listPricing(opts?: {
  page?: number;
  limit?: number;
  plan?: string;
  courier?: string;
  serviceProvider?: string;
  mode?: string;
  minWeight?: number;
}): Promise<ListPricingResult> {
  const page = opts?.page ?? 1;
  const limit = opts?.limit ?? 50;
  const skip = (page - 1) * limit;

  const filter: Record<string, unknown> = {};
  if (opts?.plan) filter.plan = opts.plan;
  if (opts?.mode) filter.mode = opts.mode;
  if (opts?.minWeight !== undefined) {
    filter["weightSlabs.0.minWeight"] = { $gte: opts.minWeight };
  }

  if (opts?.courier) {
    filter.courier = opts.courier;
  } else if (opts?.serviceProvider) {
    const courierIds = await Courier.find(
      { serviceProvider: opts.serviceProvider },
      { _id: 1 },
    ).lean();
    filter.courier = { $in: courierIds.map((c) => c._id) };
  }

  const [total, docs] = await Promise.all([
    B2cPricing.countDocuments(filter),
    B2cPricing.find(filter)
      .populate("courier", "name serviceProvider")
      .populate("zoneRates.zone", "name code")
      .sort({ updatedAt: -1 })
      .skip(skip)
      .limit(limit)
      .select("-__v"),
  ]);

  return {
    pricing: docs,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit) || 1,
    },
  };
}

export async function getPricingByCourier(
  courierId: string,
  plan?: string,
): Promise<IB2cPricing | IB2cPricing[] | null> {
  if (plan) {
    const doc = await B2cPricing.findOne({ courier: courierId, plan })
      .populate("zoneRates.zone", "name code")
      .select("-__v");
    return doc;
  }
  const docs = await B2cPricing.find({ courier: courierId })
    .populate("zoneRates.zone", "name code")
    .select("-__v");
  return docs;
}

export async function upsertPricing(data: {
  courierId: string;
  plan: string;
  mode: "air" | "surface";
  otherCharges: number;
  weightSlabs: WeightSlabInput[];
  zoneRates: ZoneRateInput[];
}): Promise<IB2cPricing> {
  validateZoneSlabAlignment(data.weightSlabs.length, data.zoneRates);
  const doc = await B2cPricing.findOneAndUpdate(
    { courier: data.courierId, plan: data.plan },
    {
      $set: {
        courier: data.courierId,
        plan: data.plan,
        mode: data.mode,
        otherCharges: data.otherCharges,
        weightSlabs: data.weightSlabs,
        zoneRates: data.zoneRates,
      },
      $setOnInsert: { isActive: true },
    },
    { upsert: true, new: true, runValidators: true },
  );
  return doc;
}

export async function batchUpsertPricing(data: {
  courierId: string;
  mode: "air" | "surface";
  otherCharges: number;
  weightSlabs: WeightSlabInput[];
  planRates: Record<string, ZoneRateInput[]>;
}): Promise<{ saved: number }> {
  const planSlugs = Object.keys(data.planRates);
  let saved = 0;

  for (const plan of planSlugs) {
    await upsertPricing({
      courierId: data.courierId,
      plan,
      mode: data.mode,
      otherCharges: data.otherCharges,
      weightSlabs: data.weightSlabs,
      zoneRates: data.planRates[plan],
    });
    saved++;
  }

  return { saved };
}

export async function deletePricing(id: string): Promise<void> {
  const doc = await B2cPricing.findByIdAndDelete(id);
  if (!doc) throw new B2cPricingError(404, "Pricing entry not found");
}

export async function togglePricing(id: string): Promise<IB2cPricing> {
  const doc = await B2cPricing.findById(id);
  if (!doc) throw new B2cPricingError(404, "Pricing entry not found");
  doc.isActive = !doc.isActive;
  await doc.save();
  return doc;
}

export function validateZoneSlabAlignment(
  slabCount: number,
  zoneRates: ZoneRateInput[],
): void {
  for (const zr of zoneRates) {
    if (zr.slabRates.length !== slabCount) {
      throw new B2cPricingError(
        400,
        `Zone rate must have ${slabCount} slab rate(s) — got ${zr.slabRates.length}`,
      );
    }
    if (zr.tailRate) {
      const { stepWeight, forward, rto } = zr.tailRate;
      const hasTailCharge = forward > 0 || rto > 0;
      if (hasTailCharge && stepWeight <= 0) {
        throw new B2cPricingError(400, "Tail step weight is required when tail charges are configured");
      }
      if (stepWeight < 0 || forward < 0 || rto < 0) {
        throw new B2cPricingError(400, "Tail step weight and charges cannot be negative");
      }
    }
  }
}

export async function listPricedCouriers(opts?: {
  plan?: string;
  serviceProvider?: string;
  mode?: string;
}): Promise<PricedCourierItem[]> {
  const pricingFilter: Record<string, unknown> = {};
  if (opts?.plan) pricingFilter.plan = opts.plan;
  if (opts?.mode) pricingFilter.mode = opts.mode;

  const pricedCourierIds = await B2cPricing.distinct("courier", pricingFilter);
  const courierFilter: Record<string, unknown> = {
    _id: { $in: pricedCourierIds },
    businessType: "b2c",
  };
  if (opts?.serviceProvider) courierFilter.serviceProvider = opts.serviceProvider;

  const couriers = await Courier.find(courierFilter)
    .sort({ serviceProvider: 1, name: 1 })
    .select("name serviceProvider")
    .lean<ICourier[]>();

  return couriers.map((courier) => ({
    id: courier._id.toString(),
    name: courier.name,
    serviceProvider: courier.serviceProvider,
  }));
}
