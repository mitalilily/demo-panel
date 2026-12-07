/**
 * Seeder: Xpressbees Franchise Couriers
 *
 * - Removes old generic "Xpressbees Air" and "Xpressbees Surface" couriers + their pricing
 * - Creates/updates the two actual franchise couriers with their Xpressbees API IDs
 * - Sets B2C pricing for Xpressbees Franchise B2C
 * - Sets B2B pricing for Xpressbees Franchise B2B
 *
 * Account-specific courier IDs are configured only in the deployment environment.
 */

import dotenv from "dotenv";
import mongoose from "mongoose";
import { Courier } from "../models/Courier.js";
import { B2cPricing } from "../models/B2cPricing.js";
import { B2cZone } from "../models/B2cZone.js";
import logger from "../config/logger.js";

dotenv.config();

// ── Zone ordering: must match the order zones are listed in B2cZone collection ──
const ZONE_MAP = [
  "WITHIN_CITY",    // z1
  null,             // former state column is intentionally excluded
  "WITHIN_REGION",  // z3
  "METRO_TO_METRO", // z4
  "SPECIAL_ZONE",   // z5
  "ROI",            // z6
] as const;

// ── Courier definitions ──
// metaData.franchiseCourierId is the ID sent as `courier_id` in Xpressbees order creation API
const COURIERS = [
  {
    name: "Xpressbees Franchise B2C",
    franchiseCourierId: process.env.XPRESSBEES_B2C_COURIER_ID,
    businessType: ["b2c"] as string[],
    mode: "surface" as const,
    // Format: [weightGrams, z1, z2, z3, z4, z5, z6, codFlat, codPercent]
    rates: [[500, 30, 36, 37, 41, 56, 46, 25, 1.3]] as [number, ...number[]][],
    rtoRates: [[500, 10, 20, 20, 10, 10, 20]] as [number, ...number[]][],
  },
  {
    name: "Xpressbees Franchise B2B",
    franchiseCourierId: process.env.XPRESSBEES_B2B_COURIER_ID,
    businessType: ["b2b"] as string[],
    mode: "surface" as const,
    // Format: [weightGrams, z1, z2, z3, z4, z5, z6, codFlat, codPercent]
    rates: [[500, 30, 36, 37, 41, 56, 46, 0, 0]] as [number, ...number[]][],
    rtoRates: [[500, 10, 20, 20, 10, 10, 20]] as [number, ...number[]][],
  },
] as const;

// Names to remove (old generic Xpressbees couriers)
const REMOVE_NAMES = ["Xpressbees Air", "Xpressbees Surface"];

async function seed() {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error("MONGODB_URI is not defined");

  await mongoose.connect(uri);
  logger.info("[XpressbeesFranchise] Connected to MongoDB");

  // ── 1. Load zone IDs ──
  const zones = await B2cZone.find({ isActive: true }).lean();
  const zoneIdMap: Record<string, mongoose.Types.ObjectId> = {};
  for (const z of zones) {
    zoneIdMap[z.code] = z._id;
  }
  for (const code of ZONE_MAP) {
    if (code && !zoneIdMap[code]) throw new Error(`Zone "${code}" not found — run seed:zones first`);
  }
  logger.info(`[XpressbeesFranchise] Loaded ${zones.length} zones`);

  // ── 2. Remove old couriers and their pricing ──
  const oldCouriers = await Courier.find({
    name: { $in: REMOVE_NAMES },
    serviceProvider: "xpressbees",
  }).lean();

  if (oldCouriers.length > 0) {
    const oldIds = oldCouriers.map((c) => c._id);
    const pricingDel = await B2cPricing.deleteMany({ courier: { $in: oldIds } });
    const courierDel = await Courier.deleteMany({ _id: { $in: oldIds } });
    logger.info(
      `[XpressbeesFranchise] Removed ${courierDel.deletedCount} old courier(s) (${REMOVE_NAMES.join(", ")}) and ${pricingDel.deletedCount} pricing record(s)`,
    );
  } else {
    logger.info("[XpressbeesFranchise] No old couriers to remove");
  }

  // ── 3. Upsert new franchise couriers + pricing ──
  for (const config of COURIERS) {
    // Upsert courier
    const courier = await Courier.findOneAndUpdate(
      { name: config.name, serviceProvider: "xpressbees" },
      {
        $set: {
          name: config.name,
          serviceProvider: "xpressbees",
          courierType: "delivery" as const,
          businessType: config.businessType,
          isEnabled: true,
          logo: null,
          metaData: { franchiseCourierId: config.franchiseCourierId },
        },
      },
      { upsert: true, returnDocument: "after" },
    );
    logger.info(
      `[XpressbeesFranchise] Courier upserted: "${config.name}" (id: ${config.franchiseCourierId}, businessType: ${config.businessType.join(",")})`,
    );

    // Build RTO lookup by weight
    const rtoLookup: Record<number, number[]> = {};
    for (const [weight, ...rates] of config.rtoRates) {
      rtoLookup[weight] = rates;
    }

    const rows = [...config.rates].sort((a, b) => a[0] - b[0]);
    const weightSlabs = rows.map((row, index) => ({
      minWeight: index === 0 ? 0 : rows[index - 1][0],
      maxWeight: row[0],
    }));
    const zoneRates = ZONE_MAP.flatMap((code, zoneIndex) => code ? [{
      zone: zoneIdMap[code],
      slabRates: rows.map(([weight, ...rates]) => ({
        forward: rates[zoneIndex],
        rto: (rtoLookup[weight] ?? rates)[zoneIndex],
        codCharges: rates[6],
        codPercent: rates[7],
        taxPercent: 18,
      })),
    }] : []);
    await B2cPricing.findOneAndUpdate(
      { courier: courier._id, plan: "basic", mode: config.mode },
      { $set: { courier: courier._id, plan: "basic", mode: config.mode, otherCharges: 0, weightSlabs, zoneRates } },
      { upsert: true, runValidators: true, returnDocument: "after" },
    );
    logger.info("Configured current zone and weight-slab pricing for " + config.name);
  }

  logger.info("[XpressbeesFranchise] Done");
  await mongoose.disconnect();
}

seed().catch((err) => {
  logger.error("[XpressbeesFranchise] Seed failed", err);
  process.exit(1);
});
