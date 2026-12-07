import dotenv from "dotenv";
import mongoose from "mongoose";
import { B2cZone } from "../models/B2cZone.js";
import { B2cPricing } from "../models/B2cPricing.js";
import { SellerB2cPricing } from "../models/SellerB2cPricing.js";
import logger from "../config/logger.js";

dotenv.config();

// The codes are what `determineB2CZone` returns — rename the display name freely,
// but keep the codes in sync with that function.
const zones = [
  { name: "Zone A - Within City", code: "WITHIN_CITY", description: "Origin and destination are in the same city" },
  { name: "Zone B - Within Region", code: "WITHIN_REGION", description: "Origin and destination are in the same region (North/South/East/West)" },
  { name: "Zone C - Metro to Metro", code: "METRO_TO_METRO", description: "Shipment between two different metro cities" },
  { name: "Zone D - ROI", code: "ROI", description: "Rest of India — default zone when no other zone matches" },
  { name: "Zone E - Special Zone", code: "SPECIAL_ZONE", description: "Origin or destination is in a special zone (e.g. remote/restricted areas)" },
];

async function seed() {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error("MONGODB_URI is not defined");

  await mongoose.connect(uri);
  logger.info("Connected to MongoDB for B2C zone seeding");

  for (const z of zones) {
    await B2cZone.findOneAndUpdate(
      { code: z.code },
      { $set: z },
      { upsert: true, returnDocument: "after" },
    );
    logger.info(`Seeded zone: ${z.name} (${z.code})`);
  }

  // Remove zones that are no longer in the list, along with the rates saved
  // for them in plan pricing and per-seller pricing.
  const extraZones = await B2cZone.find({ code: { $nin: zones.map((z) => z.code) } }).lean();
  if (extraZones.length > 0) {
    const extraIds = extraZones.map((z) => z._id);
    const pullRates = { $pull: { zoneRates: { zone: { $in: extraIds } } } };
    const [plan, seller] = await Promise.all([
      B2cPricing.updateMany({ "zoneRates.zone": { $in: extraIds } }, pullRates),
      SellerB2cPricing.updateMany({ "zoneRates.zone": { $in: extraIds } }, pullRates),
    ]);
    await B2cZone.deleteMany({ _id: { $in: extraIds } });
    logger.info(
      `Removed ${extraZones.length} extra zone(s) [${extraZones.map((z) => z.code).join(", ")}] and their rates from ${plan.modifiedCount} plan and ${seller.modifiedCount} seller pricing entries`,
    );
  }

  logger.info(`B2C zone seeding complete — ${zones.length} zones`);
  await mongoose.disconnect();
}

seed().catch((err) => {
  logger.error("B2C zone seeding failed", err);
  process.exit(1);
});
