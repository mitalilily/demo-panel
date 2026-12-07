/**
 * One-off migration: fix eventTimestamp on TrackingEvent records for couriers
 * that send IST timestamps without timezone info (Delhivery, Xpressbees, Fship).
 *
 * Before the fix in webhookProcessor.ts, new Date("2024-01-15T14:30:00") on a
 * UTC server treated these as UTC, storing them 5h30m too late. This script
 * subtracts 5h30m (19800000 ms) from all affected records.
 *
 * Couriers whose timestamps are already correct are left untouched:
 *   - ekart    : epoch ms → always UTC
 *   - shadowfax: sends +05:30 offset
 *   - amazon   : ISO 8601 with Z
 *
 * Run:  npx tsx server/src/scripts/fixTrackingTimestamps.ts
 * Dry run (no writes): DRY_RUN=true npx tsx server/src/scripts/fixTrackingTimestamps.ts
 */

import dotenv from "dotenv";
import path from "path";
import { fileURLToPath } from "url";
import mongoose from "mongoose";
import { TrackingEvent } from "../models/TrackingEvent.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, "../../.env") });

// Couriers that sent IST timestamps without TZ info → stored 5:30 h too late.
const AFFECTED_PROVIDERS = ["delhivery", "delhivery_b2b", "xpressbees", "xpressbees_b2b", "fship"];

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000; // 19 800 000 ms
const DRY_RUN = process.env.DRY_RUN === "true";
const BATCH_SIZE = 500;

async function run() {
  await mongoose.connect(process.env.MONGODB_URI!);
  console.log("Connected to MongoDB");
  console.log(DRY_RUN ? "[DRY RUN — no writes]" : "[LIVE RUN — will write]");

  // Find all affected orderId sets by joining through orders.
  const affectedOrderIds = await mongoose
    .connection.db!
    .collection("demo_panel_orders")
    .distinct("_id", { serviceProvider: { $in: AFFECTED_PROVIDERS } });

  console.log(`Orders on affected couriers: ${affectedOrderIds.length}`);

  if (affectedOrderIds.length === 0) {
    console.log("Nothing to fix.");
    await mongoose.disconnect();
    return;
  }

  // Count records to fix
  const total = await TrackingEvent.countDocuments({
    orderId: { $in: affectedOrderIds },
    eventTimestamp: { $exists: true, $ne: null },
  });

  console.log(`TrackingEvent records with eventTimestamp to fix: ${total}`);

  if (total === 0) {
    console.log("Nothing to fix.");
    await mongoose.disconnect();
    return;
  }

  if (DRY_RUN) {
    console.log("DRY RUN — exiting without changes.");
    await mongoose.disconnect();
    return;
  }

  // Process in batches using bulkWrite for efficiency
  let fixed = 0;
  const cursor = TrackingEvent
    .find({
      orderId: { $in: affectedOrderIds },
      eventTimestamp: { $exists: true, $ne: null },
    })
    .select("_id eventTimestamp")
    .lean()
    .cursor();

  let batch: mongoose.mongo.AnyBulkWriteOperation[] = [];

  for await (const doc of cursor) {
    const original = doc.eventTimestamp as Date;
    const corrected = new Date(original.getTime() - IST_OFFSET_MS);

    batch.push({
      updateOne: {
        filter: { _id: doc._id },
        update: { $set: { eventTimestamp: corrected } },
      },
    });

    if (batch.length >= BATCH_SIZE) {
      await TrackingEvent.bulkWrite(batch);
      fixed += batch.length;
      console.log(`  fixed ${fixed} / ${total}`);
      batch = [];
    }
  }

  if (batch.length > 0) {
    await TrackingEvent.bulkWrite(batch);
    fixed += batch.length;
  }

  console.log(`Done — fixed ${fixed} records.`);
  await mongoose.disconnect();
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
