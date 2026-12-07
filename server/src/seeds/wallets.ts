import dotenv from "dotenv";
import mongoose from "mongoose";
import { User } from "../models/User.js";
import { Wallet } from "../models/Wallet.js";
import logger from "../config/logger.js";

dotenv.config();

async function seed() {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error("MONGODB_URI is not defined");

  await mongoose.connect(uri);
  logger.info("Connected to MongoDB for wallet seeding");

  // Get all user IDs
  const users = await User.find({}, { _id: 1 }).lean();
  logger.info(`Found ${users.length} users`);

  let created = 0;
  let skipped = 0;

  for (const user of users) {
    const existing = await Wallet.findOne({ userId: user._id });
    if (existing) {
      skipped++;
      continue;
    }

    await Wallet.create({ userId: user._id, balance: 0, currency: "INR" });
    created++;
  }

  logger.info(
    `Wallet seeding complete: ${created} created, ${skipped} already existed (${users.length} total users)`,
  );

  await mongoose.disconnect();
  process.exit(0);
}

seed().catch((err) => {
  logger.error("Wallet seeding failed:", err);
  process.exit(1);
});
