import dotenv from "dotenv";
import mongoose from "mongoose";
import { Courier } from "../models/Courier.js";
import { B2cPricing } from "../models/B2cPricing.js";
import logger from "../config/logger.js";

dotenv.config();

const TAG = "[CleanupCouriers]";

// Delhivery couriers to KEEP — everything else under "delhivery" gets deleted
const DELHIVERY_KEEP = ["Delhivery Surface", "Delhivery Express"];

async function cleanup() {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error("MONGODB_URI is not defined");

  await mongoose.connect(uri);
  logger.info(`${TAG} Connected to MongoDB`);

  // ── 1. Remove extra Delhivery couriers ──
  const extraDelhivery = await Courier.find({
    serviceProvider: "delhivery",
    name: { $nin: DELHIVERY_KEEP },
  }).lean();

  if (extraDelhivery.length > 0) {
    const ids = extraDelhivery.map((c) => c._id);
    const pricingDeleted = await B2cPricing.deleteMany({ courier: { $in: ids } });
    const courierDeleted = await Courier.deleteMany({ _id: { $in: ids } });

    logger.info(
      `${TAG} Removed ${courierDeleted.deletedCount} extra Delhivery courier(s): ${extraDelhivery.map((c) => c.name).join(", ")}`,
    );
    logger.info(`${TAG} Removed ${pricingDeleted.deletedCount} associated pricing doc(s)`);
  } else {
    logger.info(`${TAG} No extra Delhivery couriers to remove`);
  }

  // ── 2. Remove ALL old Xpressbees couriers + pricing ──
  const oldXpressbees = await Courier.find({ serviceProvider: "xpressbees" }).lean();

  if (oldXpressbees.length > 0) {
    const ids = oldXpressbees.map((c) => c._id);
    const pricingDeleted = await B2cPricing.deleteMany({ courier: { $in: ids } });
    const courierDeleted = await Courier.deleteMany({ _id: { $in: ids } });

    logger.info(
      `${TAG} Removed ${courierDeleted.deletedCount} old Xpressbees courier(s)`,
    );
    logger.info(`${TAG} Removed ${pricingDeleted.deletedCount} associated pricing doc(s)`);
  } else {
    logger.info(`${TAG} No old Xpressbees couriers to remove`);
  }

  logger.info(`${TAG} Cleanup complete`);
  await mongoose.disconnect();
}

cleanup().catch((err) => {
  logger.error(`${TAG} Cleanup failed`, err);
  process.exit(1);
});
