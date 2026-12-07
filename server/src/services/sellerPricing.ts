import { SellerB2cPricing, type ISellerB2cPricing } from "../models/SellerB2cPricing.js";
import { Courier, type ICourier } from "../models/Courier.js";
import { B2cZone } from "../models/B2cZone.js";
import { User, UserRole } from "../models/User.js";
import { AppError } from "../utils/AppError.js";
import {
  validateZoneSlabAlignment,
  type WeightSlabInput,
  type ZoneRateInput,
} from "./b2cPricing.js";

import { GST_PERCENT } from "../config/constants.js";

/** Sellers on this plan are rated from their own SellerB2cPricing rows instead of plan pricing. */
export const CUSTOM_PLAN_SLUG = "custom";

export class SellerPricingError extends AppError {
  constructor(status: number, message: string) {
    super(status, message);
    this.name = "SellerPricingError";
  }
}

// ── Pricing source ──

export interface SellerPricingSource {
  /** True when the seller is charged from SellerB2cPricing instead of plan pricing. */
  custom: boolean;
  /** The seller's plan slug. */
  plan: string;
}

/** Decide whether a seller is rated from their plan or from their custom pricing. */
export async function resolveSellerPricingSource(userId: string): Promise<SellerPricingSource> {
  const user = await User.findById(userId).select("plan").lean();
  const plan = user?.plan ?? "basic";
  return { custom: plan === CUSTOM_PLAN_SLUG, plan };
}

async function requireSeller(userId: string) {
  const user = await User.findById(userId).select("role parentUserId plan");
  if (!user || user.role !== UserRole.USER) throw new SellerPricingError(404, "Seller not found");
  if (user.parentUserId) {
    throw new SellerPricingError(400, "Custom pricing is set on the seller account, not on a team member");
  }
  return user;
}

// ── Read ──

export async function getSellerPricing(userId: string) {
  const user = await requireSeller(userId);
  const docs = await SellerB2cPricing.find({ user: userId })
    .populate("courier", "name serviceProvider")
    .populate("zoneRates.zone", "name code")
    .sort({ updatedAt: -1 })
    .select("-__v")
    .lean();

  return {
    // True when the seller is on the custom plan, i.e. these rates are in use.
    enabled: user.plan === CUSTOM_PLAN_SLUG,
    plan: user.plan ?? "basic",
    // Rows whose courier was deleted are dropped; `plan` is added so the admin
    // UI can reuse the plan-pricing components unchanged.
    pricing: docs.filter((d) => d.courier).map((d) => ({ ...d, plan: CUSTOM_PLAN_SLUG })),
  };
}

/** Whether the seller already has a custom rate for this courier (an upsert would then be an edit). */
export async function sellerPricingExists(userId: string, courierId: string): Promise<boolean> {
  return (await SellerB2cPricing.exists({ user: userId, courier: courierId })) !== null;
}

// ── Write ──

export interface SellerPricingInput {
  courierId: string;
  mode: "air" | "surface";
  otherCharges: number;
  weightSlabs: WeightSlabInput[];
  zoneRates: ZoneRateInput[];
}

async function saveSellerPricing(userId: string, data: SellerPricingInput): Promise<ISellerB2cPricing> {
  return SellerB2cPricing.findOneAndUpdate(
    { user: userId, courier: data.courierId },
    {
      $set: {
        mode: data.mode,
        otherCharges: data.otherCharges,
        weightSlabs: data.weightSlabs,
        zoneRates: data.zoneRates,
      },
      $setOnInsert: { isActive: true },
    },
    { upsert: true, new: true, runValidators: true },
  );
}

export async function upsertSellerPricing(
  userId: string,
  data: SellerPricingInput,
): Promise<ISellerB2cPricing> {
  await requireSeller(userId);
  const courier = await Courier.findOne({ _id: data.courierId, businessType: "b2c" }).select("_id").lean();
  if (!courier) throw new SellerPricingError(400, "B2C courier not found");
  validateZoneSlabAlignment(data.weightSlabs.length, data.zoneRates);
  return saveSellerPricing(userId, data);
}

export async function deleteSellerPricing(userId: string, pricingId: string): Promise<void> {
  const doc = await SellerB2cPricing.findOneAndDelete({ _id: pricingId, user: userId });
  if (!doc) throw new SellerPricingError(404, "Pricing entry not found");
}

export async function toggleSellerPricing(userId: string, pricingId: string): Promise<ISellerB2cPricing> {
  const doc = await SellerB2cPricing.findOne({ _id: pricingId, user: userId });
  if (!doc) throw new SellerPricingError(404, "Pricing entry not found");
  doc.isActive = !doc.isActive;
  await doc.save();
  return doc;
}

// ── CSV import ──

/** One CSV line: the rate of one courier in one zone for one weight slab. */
export interface SellerPricingImportRow {
  courier: string;
  serviceProvider?: string;
  mode: string;
  otherCharges?: number | null;
  zone: string;
  minWeight: number;
  maxWeight: number | null;
  forward: number;
  rto: number;
  codCharges?: number | null;
  codPercent?: number | null;
  taxPercent?: number | null;
  tailStepWeight?: number | null;
  tailForward?: number | null;
  tailRto?: number | null;
}

export interface ImportRowError {
  /** 1-based CSV line number (the header is line 1); 0 when not tied to one line. */
  row: number;
  message: string;
}

export interface ImportSellerPricingResult {
  saved: number;
  errors: ImportRowError[];
}

const isAmount = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0;
const slabKey = (min: number, max: number | null) => `${min}-${max ?? "open"}`;

/**
 * Build one pricing entry per courier from flat CSV rows and save them.
 * All-or-nothing: if any row is invalid nothing is written. Couriers that are
 * not in the file keep their existing custom pricing.
 */
export async function importSellerPricing(
  userId: string,
  rows: SellerPricingImportRow[],
): Promise<ImportSellerPricingResult> {
  await requireSeller(userId);

  const [couriers, zones] = await Promise.all([
    Courier.find({ businessType: "b2c" }).select("name serviceProvider").lean<ICourier[]>(),
    B2cZone.find({ isActive: true }).select("code").lean(),
  ]);
  const zoneIdByCode = new Map(zones.map((z) => [z.code.toUpperCase(), z._id.toString()]));

  const errors: ImportRowError[] = [];
  // CSV line of data row i: +1 for the header, +1 for 1-based numbering.
  const lineOf = (i: number) => i + 2;

  // 1. Group rows by courier (name + optional service provider)
  const groups = new Map<string, { index: number; row: SellerPricingImportRow }[]>();
  rows.forEach((row, index) => {
    const name = String(row.courier ?? "").trim();
    if (!name) {
      errors.push({ row: lineOf(index), message: "Courier name is required" });
      return;
    }
    const key = `${name.toLowerCase()}|${String(row.serviceProvider ?? "").trim().toLowerCase()}`;
    const group = groups.get(key) ?? [];
    group.push({ index, row });
    groups.set(key, group);
  });

  // 2. Turn each group into one pricing entry
  const entries: SellerPricingInput[] = [];
  const seenCourierIds = new Set<string>();

  for (const group of groups.values()) {
    const first = group[0];
    const firstLine = lineOf(first.index);
    const name = String(first.row.courier).trim();
    const provider = String(first.row.serviceProvider ?? "").trim().toLowerCase();
    const errorsBefore = errors.length;

    const matches = couriers.filter(
      (c) => c.name.toLowerCase() === name.toLowerCase() && (!provider || c.serviceProvider === provider),
    );
    if (matches.length === 0) {
      errors.push({ row: firstLine, message: `B2C courier "${name}" not found` });
      continue;
    }
    if (matches.length > 1) {
      errors.push({
        row: firstLine,
        message: `More than one courier is named "${name}" — fill the service_provider column`,
      });
      continue;
    }
    const courierId = matches[0]._id.toString();
    if (seenCourierIds.has(courierId)) {
      errors.push({
        row: firstLine,
        message: `Courier "${name}" appears with and without a service provider — use one spelling`,
      });
      continue;
    }
    seenCourierIds.add(courierId);

    const mode = String(first.row.mode ?? "").trim().toLowerCase();
    if (mode !== "air" && mode !== "surface") {
      errors.push({ row: firstLine, message: `Mode must be air or surface (got "${first.row.mode ?? ""}")` });
    }
    const otherCharges = first.row.otherCharges ?? 0;
    if (!isAmount(otherCharges)) {
      errors.push({ row: firstLine, message: "other_charges must be a non-negative number" });
    }

    // Validate each row and collect slabs + per-zone rates
    const slabMap = new Map<string, WeightSlabInput>();
    const zoneRows = new Map<string, Map<string, SellerPricingImportRow>>();

    for (const { index, row } of group) {
      const line = lineOf(index);
      const rowMode = String(row.mode ?? "").trim().toLowerCase();
      if (rowMode !== mode) {
        errors.push({ row: line, message: `Mode differs from the first row of courier "${name}"` });
      }
      if ((row.otherCharges ?? 0) !== otherCharges) {
        errors.push({ row: line, message: `other_charges differs from the first row of courier "${name}"` });
      }

      const zoneCode = String(row.zone ?? "").trim().toUpperCase();
      const zoneId = zoneIdByCode.get(zoneCode);
      if (!zoneId) {
        errors.push({ row: line, message: `Zone "${row.zone ?? ""}" not found or inactive` });
        continue;
      }

      if (!isAmount(row.minWeight)) {
        errors.push({ row: line, message: "min_weight must be a non-negative number" });
        continue;
      }
      if (row.maxWeight !== null && !(isAmount(row.maxWeight) && row.maxWeight > row.minWeight)) {
        errors.push({ row: line, message: "max_weight must be empty or greater than min_weight" });
        continue;
      }
      if (!isAmount(row.forward) || !isAmount(row.rto)) {
        errors.push({ row: line, message: "forward and rto must be non-negative numbers" });
        continue;
      }
      if (!isAmount(row.codCharges ?? 0)) {
        errors.push({ row: line, message: "cod_charges must be a non-negative number" });
        continue;
      }
      const codPercent = row.codPercent ?? 0;
      if (!isAmount(codPercent) || codPercent > 100) {
        errors.push({ row: line, message: "cod_percent must be between 0 and 100" });
        continue;
      }
      const tail = [row.tailStepWeight ?? 0, row.tailForward ?? 0, row.tailRto ?? 0];
      if (!tail.every(isAmount)) {
        errors.push({ row: line, message: "Tail step weight and charges must be non-negative numbers" });
        continue;
      }
      if ((tail[1] > 0 || tail[2] > 0) && tail[0] <= 0) {
        errors.push({ row: line, message: "tail_step_weight is required when tail charges are set" });
        continue;
      }

      const key = slabKey(row.minWeight, row.maxWeight);
      slabMap.set(key, { minWeight: row.minWeight, maxWeight: row.maxWeight });
      const bySlab = zoneRows.get(zoneId) ?? new Map<string, SellerPricingImportRow>();
      if (bySlab.has(key)) {
        errors.push({ row: line, message: `Duplicate row for zone ${zoneCode} and this weight slab` });
        continue;
      }
      bySlab.set(key, row);
      zoneRows.set(zoneId, bySlab);
    }

    if (errors.length > errorsBefore) continue;

    // Slabs must be contiguous, and only the last one may be open-ended
    const weightSlabs = [...slabMap.values()].sort((a, b) => a.minWeight - b.minWeight);
    let slabsValid = true;
    for (let i = 1; i < weightSlabs.length; i++) {
      const prev = weightSlabs[i - 1];
      if (prev.maxWeight === null || weightSlabs[i].minWeight !== prev.maxWeight) {
        errors.push({
          row: firstLine,
          message: `Courier "${name}": weight slabs must be continuous — each slab starts where the previous one ends, and only the last can have an empty max_weight`,
        });
        slabsValid = false;
        break;
      }
    }
    if (!slabsValid) continue;

    // Every zone in the file needs a rate for every slab
    const zoneRates: ZoneRateInput[] = [];
    for (const [zoneId, bySlab] of zoneRows) {
      const zoneCode = [...zoneIdByCode].find(([, id]) => id === zoneId)?.[0] ?? "";
      const missing = weightSlabs.filter((s) => !bySlab.has(slabKey(s.minWeight, s.maxWeight)));
      if (missing.length > 0) {
        errors.push({
          row: firstLine,
          message: `Courier "${name}", zone ${zoneCode}: missing ${missing.length} of ${weightSlabs.length} weight slab row(s)`,
        });
        continue;
      }
      const zoneRowList = [...bySlab.values()];
      const tailRow = zoneRowList.find(
        (r) => (r.tailStepWeight ?? 0) > 0 || (r.tailForward ?? 0) > 0 || (r.tailRto ?? 0) > 0,
      );
      zoneRates.push({
        zone: zoneId,
        slabRates: weightSlabs.map((s) => {
          const r = bySlab.get(slabKey(s.minWeight, s.maxWeight))!;
          return {
            forward: r.forward,
            rto: r.rto,
            codCharges: r.codCharges ?? 0,
            codPercent: r.codPercent ?? 0,
            taxPercent: GST_PERCENT,
          };
        }),
        tailRate: {
          stepWeight: tailRow?.tailStepWeight ?? 0,
          forward: tailRow?.tailForward ?? 0,
          rto: tailRow?.tailRto ?? 0,
        },
      });
    }
    if (errors.length > errorsBefore) continue;

    entries.push({
      courierId,
      mode: mode as "air" | "surface",
      otherCharges,
      weightSlabs,
      zoneRates,
    });
  }

  if (errors.length > 0) {
    return { saved: 0, errors: errors.sort((a, b) => a.row - b.row) };
  }
  if (entries.length === 0) {
    return { saved: 0, errors: [{ row: 0, message: "The file has no pricing rows" }] };
  }

  for (const entry of entries) {
    await saveSellerPricing(userId, entry);
  }
  return { saved: entries.length, errors: [] };
}
