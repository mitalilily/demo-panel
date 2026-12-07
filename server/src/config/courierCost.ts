/*
 * Courier cost configuration — loaded from the DB at startup and refreshed
 * after every admin save. Manage costs in Admin → Finance → Courier Rate Card.
 *
 * getCourierCost(slug, weight, kind, zone?)
 *   - If the config has zone-specific slabs and zone is provided, uses those.
 *   - Falls back to universal slabs (no zone set) when zone is unknown or absent.
 *
 * getCourierCodCost() — COD collection fee (not zone-dependent)
 * getCostedProviders() — slugs that have a cost config
 */

export type CostKind = "forward" | "rto";

interface CachedSlab {
  maxGrams: number;
  zone?: string;
  cost: number;
}

/** All slabs per "kind:slug", sorted by maxGrams asc. Populated from DB. */
let _dbSlabs: Map<string, CachedSlab[]> = new Map();

/** COD rates per slug. Populated from DB. */
let _dbCod: Map<string, { flat: number | null; percent: number | null }> = new Map();

/** GST percent per slug. Populated from DB. Defaults to 18 when not set. */
let _dbGst: Map<string, number> = new Map();

/**
 * Load courier costs from the DB into the in-memory cache.
 * Called at server startup and after an admin saves/deletes a config.
 */
export async function loadCourierCostsFromDb(): Promise<void> {
  try {
    const { CourierCostConfig } = await import("../models/CourierCostConfig.js");
    const docs = await CourierCostConfig.find({}).lean();

    const newSlabs: Map<string, CachedSlab[]> = new Map();
    const newCod: Map<string, { flat: number | null; percent: number | null }> = new Map();
    const newGst: Map<string, number> = new Map();

    for (const doc of docs) {
      const slug = doc.serviceProvider.toLowerCase();
      newGst.set(slug, doc.gstPercent ?? 18);
      if (doc.slabs.length > 0) {
        const fwd: CachedSlab[] = [];
        const rto: CachedSlab[] = [];
        for (const s of doc.slabs) {
          fwd.push({ maxGrams: s.maxGrams, zone: s.zone, cost: s.forward });
          rto.push({ maxGrams: s.maxGrams, zone: s.zone, cost: s.rto });
        }
        fwd.sort((a, b) => a.maxGrams - b.maxGrams);
        rto.sort((a, b) => a.maxGrams - b.maxGrams);
        newSlabs.set(`forward:${slug}`, fwd);
        newSlabs.set(`rto:${slug}`, rto);
      }
      const flat = doc.cod?.flat ?? 0;
      const percent = doc.cod?.percent ?? 0;
      newCod.set(slug, {
        flat: flat > 0 ? flat : null,
        percent: percent > 0 ? percent : null,
      });
    }

    _dbSlabs = newSlabs;
    _dbCod = newCod;
    _dbGst = newGst;
  } catch {
    // Non-fatal: DB unreachable; cache stays as-is
  }
}

/**
 * Our cost for one shipment, or null when no slab covers it.
 * Callers must treat null as "cost not set", not ₹0.
 *
 * @param weightGrams chargeable weight in grams
 * @param kind        "forward" for the delivery leg, "rto" for the return charge
 * @param zone        B2C zone code (e.g. "ROI", "WITHIN_CITY"). Optional — falls back to universal slabs.
 */
export function getCourierCost(
  serviceProvider: string | undefined,
  weightGrams: number,
  kind: CostKind = "forward",
  zone?: string,
): number | null {
  const slabs = slabsFor(serviceProvider, kind, zone);
  if (!slabs || !serviceProvider) return null;
  const weight = Math.max(weightGrams, variantMinGrams(serviceProvider));
  return slabs.find((s) => weight <= s.maxGrams)?.cost ?? null;
}

/**
 * Slabs for the exact variant or its family, filtered by zone:
 * 1. Zone-specific slabs when zone is given and found.
 * 2. Universal slabs (no zone set) as fallback.
 */
function slabsFor(serviceProvider: string | undefined, kind: CostKind, zone?: string): CachedSlab[] | undefined {
  if (!serviceProvider) return undefined;
  const slug = serviceProvider.toLowerCase();
  const family = courierFamily(slug);
  const all = _dbSlabs.get(`${kind}:${slug}`) ?? _dbSlabs.get(`${kind}:${family}`);
  if (!all) return undefined;

  if (zone) {
    const zoneSlabs = all.filter((s) => s.zone === zone);
    if (zoneSlabs.length > 0) return zoneSlabs;
  }
  // Universal slabs (zone not set) — flat-rate couriers or fallback
  const universal = all.filter((s) => !s.zone);
  return universal.length > 0 ? universal : all;
}

/**
 * Why getCourierCost returned null: the courier has no rates at all,
 * or the parcel is heavier than the largest configured slab.
 */
export function missingRateReason(serviceProvider: string | undefined, kind: CostKind = "forward"): "no_rates" | "over_weight" {
  return slabsFor(serviceProvider, kind) ? "over_weight" : "no_rates";
}

/**
 * Human-readable hint for the PnL "not costed" report.
 */
export function missingRateHint(serviceProvider: string | undefined, weightGrams: number, kind: CostKind | "cod"): string {
  const slug = (serviceProvider ?? "unknown").toLowerCase();
  const family = courierFamily(slug);
  if (kind === "cod") return `Courier Rate Card → ${family}: set COD fee`;
  const hasSlabs = !!_dbSlabs.get(`${kind}:${slug}`) || !!_dbSlabs.get(`${kind}:${family}`);
  if (!hasSlabs) return `Courier Rate Card → ${family}: no cost config`;
  const weight = Math.max(weightGrams, variantMinGrams(slug));
  return `Courier Rate Card → ${family}: add slab > ${weight}g (${kind})`;
}

/**
 * A weight in the variant name is the courier's minimum billed weight:
 * "ekart_1kg" is always charged at least the 1KG slab, never the 500G one.
 */
export function variantMinGrams(serviceProvider: string): number {
  const match = /_(\d+(?:\.\d+)?)(kg|g)(?=_|$)/i.exec(serviceProvider);
  if (!match) return 0;
  return Number(match[1]) * (match[2].toLowerCase() === "kg" ? 1000 : 1);
}

/** "ekart_1kg" → "ekart": the base courier family the variant belongs to. */
export function courierFamily(serviceProvider: string): string {
  return serviceProvider.toLowerCase().split("_")[0];
}

/**
 * The courier's COD collection fee, or null when not configured.
 * COD fee is not zone-dependent.
 */
export function getCourierCodCost(serviceProvider: string | undefined, codAmount: number): number | null {
  if (!serviceProvider) return null;
  const slug = serviceProvider.toLowerCase();
  const family = courierFamily(slug);

  const rate = _dbCod.get(slug) ?? _dbCod.get(family);
  if (!rate) return null;
  const { flat, percent } = rate;
  if (flat === null && percent === null) return null;
  const byPercent = percent === null ? 0 : (codAmount * percent) / 100;
  return Math.round(Math.max(flat ?? 0, byPercent) * 100) / 100;
}

/** Slugs that have a cost config in the DB. */
export function getCostedProviders(): string[] {
  return [...new Set([..._dbSlabs.keys()].map((k) => k.split(":")[1]))];
}

/**
 * GST percent the courier charges us (from the rate card config).
 * Falls back to the courier's family config, then to 18 when not configured.
 */
export function getCourierGstPercent(serviceProvider: string | undefined): number {
  if (!serviceProvider) return 18;
  const slug = serviceProvider.toLowerCase();
  const family = courierFamily(slug);
  return _dbGst.get(slug) ?? _dbGst.get(family) ?? 18;
}
