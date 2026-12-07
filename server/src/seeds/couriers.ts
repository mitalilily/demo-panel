import dotenv from "dotenv";
import mongoose from "mongoose";
import { Courier } from "../models/Courier.js";
import { B2cPricing } from "../models/B2cPricing.js";
import { B2cZone } from "../models/B2cZone.js";
import logger from "../config/logger.js";

dotenv.config();

function direct(
  name: string,
  serviceProvider: string,
  mode: "surface" | "air" | "regular" | "reverse" | "same_day" | "next_day",
  metaData: Record<string, unknown> = {},
) {
  return {
    name,
    serviceProvider,
    courierType: "delivery" as const,
    businessType: ["b2c"],
    isEnabled: true,
    logo: null,
    metaData: { mode, integrationType: "b2c", ...metaData },
  };
}

const couriers = [
  // Amazon
  direct("Amazon Shipping 500g", "amazon", "surface", { carrierId: "AMZN" }),
  direct("Amazon Shipping 1kg", "amazon_1kg", "regular", { carrierId: "AMZN" }),
  direct("Amazon Shipping Zonewise", "amazon_surface", "surface", { carrierId: "AMZN" }),
  direct("Amazon Shipping Express/Air", "amazon_express", "air", { carrierId: "AMZN" }),
  // Delhivery
  direct("Delhivery 500g", "delhivery", "surface"),
  direct("Delhivery 1kg", "delhivery_1kg", "regular"),
  direct("Delhivery Zonewise", "delhivery_surface", "surface"),
  direct("Delhivery Express/Air", "delhivery_express", "air"),
  // Ekart
  direct("Ekart 500g", "ekart", "surface"),
  direct("Ekart 1kg", "ekart_1kg", "regular"),
  direct("Ekart Zonewise", "ekart_surface", "surface"),
  direct("Ekart Express/Air", "ekart_express", "air"),
  // Shadowfax
  direct("Shadowfax 500g", "shadowfax", "regular"),
  direct("Shadowfax 500g Surface", "shadowfax", "surface"),
  direct("Shadowfax 1kg", "shadowfax_1kg", "regular"),
  direct("Shadowfax 1kg Surface", "shadowfax_1kg", "surface"),
  direct("Shadowfax Zonewise", "shadowfax_surface", "surface"),
  direct("Shadowfax Express/Air", "shadowfax_express", "air"),
  // Fship
  direct("F_BD 500g", "fship", "surface"),
  direct("F_BD 1kg", "fship_1kg", "regular"),
  direct("F_BD Zonewise", "fship_surface", "surface"),
  direct("F_BD Express/Air", "fship_express", "air"),
  // Xpressbees
  direct("Xpressbees 500g Surface", "xpressbees", "surface", { franchiseCourierId: "1" }),
  direct("Xpressbees 500g Air", "xpressbees", "air", { franchiseCourierId: "6" }),
  direct("Xpressbees 1kg", "xpressbees_1kg", "regular", { franchiseCourierId: "12298" }),
  direct("Xpressbees Zonewise", "xpressbees_surface", "surface", { franchiseCourierId: "2" }),
  direct("Xpressbees Express/Air", "xpressbees_express", "air", { franchiseCourierId: "6" }),
  direct("Xpressbees 5kg", "xpressbees", "surface", { franchiseCourierId: "3" }),
  direct("Xpressbees 10kg", "xpressbees", "surface", { franchiseCourierId: "4" }),
  direct("Xpressbees Same Day", "xpressbees", "same_day", { franchiseCourierId: "12938" }),
  direct("Xpressbees Next Day", "xpressbees", "next_day", { franchiseCourierId: "12939" }),
  direct("Xpressbees Reverse", "xpressbees", "reverse", { franchiseCourierId: "8" }),
];

const xpressbeesRates: Record<string, { mode: "air" | "surface"; minWeight: number; forward: number[]; rto: number[]; codFlat: number; codPercent: number }> = {
  "Xpressbees 500g Surface": { mode: "surface", minWeight: 500, forward: [30, 36, 37, 41, 56, 46], rto: [10, 20, 20, 10, 10, 20], codFlat: 25, codPercent: 1.3 },
  "Xpressbees 500g Air": { mode: "air", minWeight: 500, forward: [45, 52, 58, 62, 78, 70], rto: [22, 26, 29, 31, 39, 35], codFlat: 25, codPercent: 1.3 },
  "Xpressbees 1kg": { mode: "surface", minWeight: 1000, forward: [45, 54, 60, 66, 88, 78], rto: [18, 25, 30, 33, 44, 39], codFlat: 25, codPercent: 1.3 },
  "Xpressbees Zonewise": { mode: "surface", minWeight: 2000, forward: [70, 84, 92, 104, 135, 120], rto: [30, 38, 46, 52, 65, 60], codFlat: 25, codPercent: 1.3 },
  "Xpressbees 5kg": { mode: "surface", minWeight: 5000, forward: [135, 160, 180, 205, 265, 240], rto: [65, 78, 90, 102, 132, 120], codFlat: 25, codPercent: 1.3 },
  "Xpressbees 10kg": { mode: "surface", minWeight: 10000, forward: [245, 295, 330, 370, 470, 430], rto: [120, 145, 165, 185, 235, 215], codFlat: 25, codPercent: 1.3 },
  "Xpressbees Same Day": { mode: "surface", minWeight: 500, forward: [65, 80, 90, 100, 130, 120], rto: [32, 40, 45, 50, 65, 60], codFlat: 25, codPercent: 1.3 },
  "Xpressbees Next Day": { mode: "surface", minWeight: 500, forward: [55, 68, 75, 84, 110, 100], rto: [28, 34, 38, 42, 55, 50], codFlat: 25, codPercent: 1.3 },
  "Xpressbees Reverse": { mode: "surface", minWeight: 500, forward: [40, 48, 55, 62, 80, 72], rto: [0, 0, 0, 0, 0, 0], codFlat: 0, codPercent: 0 },
  "Xpressbees Express/Air": { mode: "air", minWeight: 500, forward: [45, 52, 58, 62, 78, 70], rto: [22, 26, 29, 31, 39, 35], codFlat: 25, codPercent: 1.3 },
};

// One entry per column of the rate arrays above. The second column was the
// removed "Within State" zone, so it is skipped.
const zoneOrder = ["WITHIN_CITY", null, "WITHIN_REGION", "METRO_TO_METRO", "SPECIAL_ZONE", "ROI"] as const;
const zoneCodes = zoneOrder.filter((code) => code !== null);

async function seed() {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error("MONGODB_URI is not defined");

  await mongoose.connect(uri);
  logger.info("Connected to MongoDB for courier seeding");

  const validKeys = couriers.map((c) => `${c.name}::${c.serviceProvider}`);
  const allExisting = await Courier.find().lean();
  const toRemove = allExisting.filter(
    (c) => !validKeys.includes(`${c.name}::${c.serviceProvider}`),
  );
  if (toRemove.length > 0) {
    await Courier.deleteMany({ _id: { $in: toRemove.map((c) => c._id) } });
    logger.info(`Removed ${toRemove.length} old courier(s)`);
  }

  for (const c of couriers) {
    const courier = await Courier.findOneAndUpdate(
      { name: c.name, serviceProvider: c.serviceProvider },
      { $set: c },
      { upsert: true, returnDocument: "after" },
    );
    logger.info(`Seeded courier: ${c.name} (${c.serviceProvider})`);

    const rate = xpressbeesRates[c.name];
    if (rate) {
      const zones = await B2cZone.find({ code: { $in: zoneCodes }, isActive: true }).lean();
      const zoneIdByCode = new Map(zones.map((zone) => [zone.code, zone._id]));
      const zoneRates = zoneOrder
        .map((code, index) => {
          const zoneId = code ? zoneIdByCode.get(code) : undefined;
          if (!zoneId) return null;
          return {
            zone: zoneId,
            slabRates: [
              {
                forward: rate.forward[index],
                rto: rate.rto[index],
                codCharges: rate.codFlat,
                codPercent: rate.codPercent,
              },
            ],
          };
        })
        .filter((item): item is NonNullable<typeof item> => Boolean(item));

      if (zoneRates.length === zoneCodes.length) {
        await B2cPricing.findOneAndUpdate(
          { courier: courier._id, plan: "basic", mode: rate.mode },
          {
            $set: {
              courier: courier._id,
              plan: "basic",
              mode: rate.mode,
              otherCharges: 0,
              weightSlabs: [{ minWeight: 0, maxWeight: rate.minWeight }],
              zoneRates,
            },
          },
          { upsert: true, returnDocument: "after" },
        );
        logger.info(`Seeded pricing: ${c.name} (${rate.mode}, basic)`);
      }
    }
  }

  logger.info(`Courier seeding complete - ${couriers.length} couriers`);
  await mongoose.disconnect();
}

seed().catch((err) => {
  logger.error("Courier seeding failed", err);
  process.exit(1);
});
