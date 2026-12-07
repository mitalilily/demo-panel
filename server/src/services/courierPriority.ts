import mongoose from "mongoose";
import { Courier, type ICourier } from "../models/Courier.js";
import {
  CourierPrioritySetting,
  type CourierPriorityMode,
  type ICourierPrioritySetting,
  type IManualAllocationEntry,
} from "../models/CourierPrioritySetting.js";
import { ServiceProvider } from "../models/ServiceProvider.js";
import type { AvailableCourier, BulkAvailabilityRowResult } from "./courierAvailability.js";
import { AppError } from "../utils/AppError.js";

const DEFAULT_MODE: CourierPriorityMode = "fastest";

type LeanCourierPriorityCourier = Pick<ICourier, "_id" | "name" | "serviceProvider" | "logo" | "businessType" | "isEnabled">;
type CourierBusinessType = "b2c" | "b2b";

export interface CourierPriorityCourier {
  id: string;
  name: string;
  serviceProvider: string;
  logo: string | null;
  businessType: CourierBusinessType[];
}

export interface ManualAllocationItem {
  courierId: string;
  percentage: number;
}

export interface CourierPriorityResponse {
  mode: CourierPriorityMode;
  /** Custom priority order — B2C couriers only (priority isn't applied to B2B quotes). */
  courierOrder: string[];
  /** Couriers this seller has switched off. */
  disabledCouriers: string[];
  /** Globally enabled couriers the seller can rank and toggle (B2C and B2B). */
  couriers: CourierPriorityCourier[];
  /** Only meaningful when mode === "manual" — percentage split per switched-on B2C courier. */
  manualAllocation: ManualAllocationItem[];
}

/** One courier's availability for a seller, as shown to admins. */
export interface SellerCourierAccessItem extends CourierPriorityCourier {
  globallyEnabled: boolean;
  enabledForSeller: boolean;
}

export class CourierPriorityError extends AppError {
  constructor(status: number, message: string) {
    super(status, message);
    this.name = "CourierPriorityError";
  }
}

function toCourierItem(doc: LeanCourierPriorityCourier): CourierPriorityCourier {
  return {
    id: doc._id.toString(),
    name: doc.name,
    serviceProvider: doc.serviceProvider,
    logo: doc.logo ?? null,
    businessType: (doc.businessType ?? ["b2c"]) as CourierBusinessType[],
  };
}

function sanitizeIds(ids: string[], allowedIds: Set<string>): string[] {
  const seen = new Set<string>();
  const clean: string[] = [];
  for (const id of ids) {
    if (!allowedIds.has(id) || seen.has(id)) continue;
    seen.add(id);
    clean.push(id);
  }
  return clean;
}

const COURIER_FIELDS = "_id name serviceProvider logo businessType isEnabled";

// B2C couriers are limited to the providers wired into B2C quoting plus manual couriers (quoted via
// manual serviceability under any provider name); B2B couriers are listed as-is.
const b2cCourierFilter = { businessType: "b2c" };
const b2bCourierFilter = { businessType: "b2b" };

/** Couriers a seller can see in settings: globally enabled B2C (quotable providers) + B2B.
 *  Couriers belonging to a disabled service provider are excluded. */
async function listSellerVisibleCourierDocs() {
  const [disabledProviders, spLogoDocs] = await Promise.all([
    ServiceProvider.find({ status: { $ne: "active" } })
      .select("serviceProvider")
      .lean<{ serviceProvider: string }[]>(),
    ServiceProvider.find({ logoUrl: { $exists: true, $ne: "" } })
      .select("serviceProvider logoUrl")
      .lean<{ serviceProvider: string; logoUrl: string }[]>(),
  ]);

  const disabledSlugs = disabledProviders.map((p) => p.serviceProvider);

  // Build brand-prefix → logoUrl map for fallback (e.g. "ekart" → url covers all ekart_* couriers)
  const spLogoMap = new Map<string, string>();
  for (const sp of spLogoDocs) {
    const prefix = sp.serviceProvider.split("_")[0];
    if (!spLogoMap.has(prefix)) spLogoMap.set(prefix, sp.logoUrl);
  }

  const filter: Record<string, unknown> = {
    isEnabled: true,
    $or: [b2cCourierFilter, b2bCourierFilter],
  };
  if (disabledSlugs.length > 0) {
    filter.serviceProvider = { $nin: disabledSlugs };
  }

  const couriers = await Courier.find(filter)
    .select(COURIER_FIELDS)
    .sort({ serviceProvider: 1, name: 1 })
    .lean<LeanCourierPriorityCourier[]>();

  // Fill missing Courier.logo from ServiceProvider.logoUrl (handles logos uploaded before the
  // upload handler was patched to also write Courier.logo)
  return couriers.map((c) => ({
    ...c,
    logo: c.logo || spLogoMap.get(c.serviceProvider.split("_")[0]) || null,
  }));
}

const isB2c = (c: LeanCourierPriorityCourier) => (c.businessType ?? ["b2c"]).includes("b2c");

/**
 * Ids of couriers the seller has switched off. Empty for admins/unknown users, so callers can
 * always spread `{ _id: { $nin: ids } }` into a courier query.
 */
export async function getDisabledCourierIds(userId?: string): Promise<mongoose.Types.ObjectId[]> {
  if (!userId || !mongoose.isValidObjectId(userId)) return [];
  const setting = await CourierPrioritySetting.findOne({ userId })
    .select("disabledCouriers")
    .lean<Pick<ICourierPrioritySetting, "disabledCouriers"> | null>();
  return setting?.disabledCouriers ?? [];
}

export async function isCourierDisabledForSeller(userId: string, courierId: string): Promise<boolean> {
  const disabled = await getDisabledCourierIds(userId);
  return disabled.some((id) => id.toString() === courierId);
}

function toManualAllocationItems(
  entries: IManualAllocationEntry[] | undefined,
  allowedIds: Set<string>,
): ManualAllocationItem[] {
  const seen = new Set<string>();
  const out: ManualAllocationItem[] = [];
  for (const entry of entries ?? []) {
    const courierId = entry.courier.toString();
    if (!allowedIds.has(courierId) || seen.has(courierId)) continue;
    seen.add(courierId);
    out.push({ courierId, percentage: entry.percentage });
  }
  return out;
}

export async function getCourierPrioritySetting(userId: string): Promise<CourierPriorityResponse> {
  const [setting, couriers] = await Promise.all([
    CourierPrioritySetting.findOne({ userId }).lean<ICourierPrioritySetting | null>(),
    listSellerVisibleCourierDocs(),
  ]);
  const visibleIds = new Set(couriers.map((c) => c._id.toString()));
  const b2cIds = new Set(couriers.filter(isB2c).map((c) => c._id.toString()));

  return {
    mode: setting?.mode ?? DEFAULT_MODE,
    courierOrder: sanitizeIds((setting?.courierOrder ?? []).map(String), b2cIds),
    disabledCouriers: sanitizeIds((setting?.disabledCouriers ?? []).map(String), visibleIds),
    couriers: couriers.map(toCourierItem),
    manualAllocation: toManualAllocationItems(setting?.manualAllocation, b2cIds),
  };
}

export async function saveCourierPrioritySetting(input: {
  userId: string;
  mode: CourierPriorityMode;
  courierOrder?: string[];
  disabledCouriers?: string[];
  manualAllocation?: ManualAllocationItem[];
}): Promise<CourierPriorityResponse> {
  const [couriers, existing] = await Promise.all([
    listSellerVisibleCourierDocs(),
    CourierPrioritySetting.findOne({ userId: input.userId })
      .select("disabledCouriers manualAllocation")
      .lean<Pick<ICourierPrioritySetting, "disabledCouriers" | "manualAllocation"> | null>(),
  ]);
  const visibleIds = new Set(couriers.map((c) => c._id.toString()));
  const b2cIds = new Set(couriers.filter(isB2c).map((c) => c._id.toString()));

  const update: Record<string, unknown> = {
    mode: input.mode,
    courierOrder: sanitizeIds(input.courierOrder ?? [], b2cIds).map((id) => new mongoose.Types.ObjectId(id)),
  };

  let finalDisabled: string[];
  if (input.disabledCouriers) {
    // The seller only sees globally enabled couriers; keep their earlier "off" choices for couriers
    // that are hidden right now (globally disabled), so those survive a later global re-enable.
    const hiddenStillDisabled = (existing?.disabledCouriers ?? [])
      .map(String)
      .filter((id) => !visibleIds.has(id));
    finalDisabled = [...sanitizeIds(input.disabledCouriers, visibleIds), ...hiddenStillDisabled];
    update.disabledCouriers = finalDisabled.map((id) => new mongoose.Types.ObjectId(id));
  } else {
    finalDisabled = (existing?.disabledCouriers ?? []).map(String);
  }

  // Manual mode only: every switched-on B2C courier needs a percentage, and they must
  // sum to exactly 100. Left untouched (existing value kept) for every other mode, so
  // switching to Fastest/Economical/Custom never requires or clobbers this data.
  if (input.mode === "manual") {
    const disabledSet = new Set(finalDisabled);
    const onB2cCouriers = couriers.filter((c) => isB2c(c) && !disabledSet.has(c._id.toString()));
    if (onB2cCouriers.length === 0) {
      throw new CourierPriorityError(400, "Switch on at least one B2C courier before using Manual mode");
    }

    const providedMap = new Map<string, number>();
    for (const entry of input.manualAllocation ?? []) {
      if (b2cIds.has(entry.courierId)) providedMap.set(entry.courierId, entry.percentage);
    }

    const missing = onB2cCouriers.filter((c) => !providedMap.has(c._id.toString()));
    if (missing.length > 0) {
      throw new CourierPriorityError(
        400,
        `Add a percentage for every switched-on courier before saving Manual mode — missing: ${missing.map((c) => c.name).join(", ")}`,
      );
    }

    const total = onB2cCouriers.reduce((sum, c) => sum + (providedMap.get(c._id.toString()) ?? 0), 0);
    if (total !== 100) {
      throw new CourierPriorityError(
        400,
        `Manual allocation percentages must add up to exactly 100% across switched-on couriers — currently ${total}%`,
      );
    }

    // Store only entries for couriers that are actually switched on; a courier the
    // seller later disables keeps its old percentage, ignored until re-enabled.
    update.manualAllocation = onB2cCouriers.map((c) => ({
      courier: c._id,
      percentage: providedMap.get(c._id.toString())!,
    }));
  }

  await CourierPrioritySetting.findOneAndUpdate(
    { userId: input.userId },
    { $set: update },
    { upsert: true, new: true },
  );

  return getCourierPrioritySetting(input.userId);
}

// ── Admin: per-seller courier access ──

/** Every B2C (quotable) and B2B courier, including globally disabled ones, with the seller's state. */
export async function listSellerCourierAccess(sellerId: string): Promise<SellerCourierAccessItem[]> {
  const [couriers, disabled] = await Promise.all([
    Courier.find({ $or: [b2cCourierFilter, b2bCourierFilter] })
      .select(COURIER_FIELDS)
      .sort({ serviceProvider: 1, name: 1 })
      .lean<LeanCourierPriorityCourier[]>(),
    getDisabledCourierIds(sellerId),
  ]);
  const disabledSet = new Set(disabled.map(String));
  return couriers.map((c) => ({
    ...toCourierItem(c),
    globallyEnabled: c.isEnabled,
    enabledForSeller: !disabledSet.has(c._id.toString()),
  }));
}

/** Switch one courier on/off for one seller. Returns the courier's name for audit/messages. */
export async function setSellerCourierEnabled(input: {
  sellerId: string;
  courierId: string;
  enabled: boolean;
}): Promise<{ courierName: string }> {
  const courier = await Courier.findById(input.courierId).select("_id name").lean<Pick<ICourier, "_id" | "name"> | null>();
  if (!courier) throw new CourierPriorityError(404, "Courier not found");

  const courierObjectId = new mongoose.Types.ObjectId(input.courierId);
  await CourierPrioritySetting.findOneAndUpdate(
    { userId: input.sellerId },
    {
      ...(input.enabled
        ? { $pull: { disabledCouriers: courierObjectId } }
        : { $addToSet: { disabledCouriers: courierObjectId } }),
      $setOnInsert: { mode: DEFAULT_MODE },
    },
    { upsert: true },
  );

  return { courierName: courier.name };
}

export async function sortAvailableCouriersByPriority(
  userId: string | undefined,
  couriers: AvailableCourier[],
): Promise<AvailableCourier[]> {
  if (couriers.length <= 1) return couriers;
  const sorted = [...couriers];
  if (!userId) {
    return sorted.sort((a, b) => a.rate.totalCharge - b.rate.totalCharge);
  }

  const setting = await CourierPrioritySetting.findOne({ userId }).lean<ICourierPrioritySetting | null>();
  const mode = setting?.mode ?? DEFAULT_MODE;

  if (mode === "custom") {
    const rank = new Map((setting?.courierOrder ?? []).map((id, index) => [id.toString(), index]));
    return sorted.sort((a, b) => {
      const aRank = rank.get(a.courierId) ?? Number.MAX_SAFE_INTEGER;
      const bRank = rank.get(b.courierId) ?? Number.MAX_SAFE_INTEGER;
      if (aRank !== bRank) return aRank - bRank;
      return a.rate.totalCharge - b.rate.totalCharge;
    });
  }

  if (mode === "fastest") {
    return sorted.sort((a, b) => {
      const modeDiff = (a.mode === "air" ? 0 : 1) - (b.mode === "air" ? 0 : 1);
      if (modeDiff !== 0) return modeDiff;
      return a.rate.totalCharge - b.rate.totalCharge;
    });
  }

  if (mode === "manual" && setting?.manualAllocation?.length) {
    // Single order, no batch to divide — simplest sensible default is "my highest
    // -weighted courier first". The real proportional split only applies to bulk
    // uploads, in applyManualBulkAllocation below.
    const weight = new Map(setting.manualAllocation.map((e) => [e.courier.toString(), e.percentage]));
    return sorted.sort((a, b) => {
      const aw = weight.get(a.courierId) ?? -1;
      const bw = weight.get(b.courierId) ?? -1;
      if (aw !== bw) return bw - aw;
      return a.rate.totalCharge - b.rate.totalCharge;
    });
  }

  return sorted.sort((a, b) => a.rate.totalCharge - b.rate.totalCharge);
}

// ── Manual mode: bulk percentage allocation ──

/**
 * This seller's manual allocation plan, only when mode === "manual" and it's a
 * valid, complete plan (every switched-on B2C courier has a percentage summing
 * to 100 — the same invariant saveCourierPrioritySetting enforces on write).
 * Returns null for every other mode, so callers can treat null as "do nothing".
 */
async function getManualAllocationPlan(userId: string): Promise<Map<string, number> | null> {
  const setting = await CourierPrioritySetting.findOne({ userId })
    .select("mode manualAllocation")
    .lean<Pick<ICourierPrioritySetting, "mode" | "manualAllocation"> | null>();
  if (!setting || setting.mode !== "manual" || !setting.manualAllocation?.length) return null;

  const plan = new Map<string, number>();
  let total = 0;
  for (const entry of setting.manualAllocation) {
    plan.set(entry.courier.toString(), entry.percentage);
    total += entry.percentage;
  }
  // Guards against a plan left over from before a courier was switched off/on again
  // without resaving — don't apply a stale or incomplete split, just skip silently.
  if (total !== 100) return null;
  return plan;
}

/**
 * Largest-remainder apportionment: splits `total` whole units across `weights`
 * (percentages) so the result always sums to exactly `total`, rounding as fairly
 * as possible. Standard method for "divide N things by percentage" problems.
 */
function apportion(total: number, weights: Map<string, number>): Map<string, number> {
  const floors = new Map<string, number>();
  const remainders: Array<{ id: string; remainder: number }> = [];
  let assigned = 0;

  for (const [id, pct] of weights) {
    const exact = (pct / 100) * total;
    const floor = Math.floor(exact);
    floors.set(id, floor);
    remainders.push({ id, remainder: exact - floor });
    assigned += floor;
  }

  remainders.sort((a, b) => b.remainder - a.remainder);
  let leftover = total - assigned;
  for (const { id } of remainders) {
    if (leftover <= 0) break;
    floors.set(id, (floors.get(id) ?? 0) + 1);
    leftover--;
  }

  return floors;
}

/**
 * Applies the seller's Manual-mode percentage split to a resolved bulk-availability
 * batch, IN PLACE — reordering each row's already-serviceability-filtered courier
 * list so the courier chosen for that row (index 0, same slot the client already
 * reads) matches the running allocation target as closely as each row's real
 * serviceability allows. Every other mode: this is a no-op, rows are left exactly
 * as fetchAvailableCouriersBulk produced them.
 *
 * Rows a row's own couriers list already excludes switched-off couriers (that
 * filtering happens earlier, in fetchAvailableCourriers), so this never has to
 * separately check on/off — only serviceability, which is already baked into
 * which couriers appear per row at all.
 */
export async function applyManualBulkAllocation(
  userId: string | undefined,
  rowResults: BulkAvailabilityRowResult[],
): Promise<void> {
  if (!userId) return;
  const plan = await getManualAllocationPlan(userId);
  if (!plan) return;

  const successRows = rowResults.filter(
    (r): r is Extract<BulkAvailabilityRowResult, { success: true }> => r.success && r.couriers.length > 0,
  );
  // Only rows where at least one plan courier is actually serviceable count toward
  // the target split — a row only Delhivery can reach, say, doesn't skew the split
  // for a plan that's 100% Ekart/Shadowfax.
  const eligibleRows = successRows.filter((r) => r.couriers.some((c) => plan.has(c.courierId)));
  if (eligibleRows.length === 0) return;

  const targets = apportion(eligibleRows.length, plan);
  const assigned = new Map<string, number>([...plan.keys()].map((id) => [id, 0]));

  for (const row of eligibleRows) {
    const candidates = row.couriers.filter((c) => plan.has(c.courierId));
    if (candidates.length === 0) continue;

    // Deficit round-robin: pick whichever candidate is currently furthest behind
    // its target share. Ties broken by plan order (stable, deterministic).
    let pick = candidates[0];
    let pickDeficit = (assigned.get(pick.courierId) ?? 0) / Math.max(1, targets.get(pick.courierId) ?? 1);
    for (const c of candidates.slice(1)) {
      const deficit = (assigned.get(c.courierId) ?? 0) / Math.max(1, targets.get(c.courierId) ?? 1);
      if (deficit < pickDeficit) {
        pick = c;
        pickDeficit = deficit;
      }
    }

    assigned.set(pick.courierId, (assigned.get(pick.courierId) ?? 0) + 1);
    if (row.couriers[0] !== pick) {
      row.couriers = [pick, ...row.couriers.filter((c) => c !== pick)];
    }
  }
}
