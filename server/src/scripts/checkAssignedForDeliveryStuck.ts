import dotenv from "dotenv";
import mongoose from "mongoose";
import { Order } from "../models/Order.js";
import { TrackingEvent } from "../models/TrackingEvent.js";
import logger from "../config/logger.js";

/**
 * Diagnostic script — read-only, no writes.
 *
 * Finds all Shadowfax orders currently stuck in `in_transit` whose last
 * tracking event is `assigned_for_delivery` (or its titlecase variants).
 * These should now resolve to `out_for_delivery` after the courier status
 * map fix.
 *
 * Usage (from server/):
 *   npx tsx src/scripts/checkAssignedForDeliveryStuck.ts
 */

dotenv.config();

const ASSIGNED_FOR_DELIVERY_VARIANTS = new Set([
  "assigned_for_delivery",
  "Assigned For Delivery",
  "assigned for delivery",
  "Assigned for Customer Delivery",
  "assigned for customer delivery",
]);

const SHADOWFAX_PROVIDERS = [
  "shadowfax",
  "shadowfax_1kg",
  "shadowfax_surface",
  "shadowfax_express",
];

async function main() {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    console.error("MONGODB_URI not set in .env");
    process.exit(1);
  }

  await mongoose.connect(uri);
  console.log("Connected to MongoDB\n");

  // Step 1: find all Shadowfax orders in in_transit
  const stuckOrders = await Order.find({
    serviceProvider: { $in: SHADOWFAX_PROVIDERS },
    status: "in_transit",
  })
    .select("_id orderId awb serviceProvider status updatedAt")
    .lean();

  console.log(`Shadowfax orders currently in 'in_transit': ${stuckOrders.length}`);

  if (stuckOrders.length === 0) {
    console.log("Nothing to check.");
    await mongoose.disconnect();
    return;
  }

  const orderIds = stuckOrders.map((o) => o._id);

  // Step 2: for each order, get its most recent tracking event
  const lastEvents = await TrackingEvent.aggregate([
    { $match: { orderId: { $in: orderIds } } },
    { $sort: { orderId: 1, createdAt: -1 } },
    {
      $group: {
        _id: "$orderId",
        statusCode: { $first: "$statusCode" },
        createdAt: { $first: "$createdAt" },
        location: { $first: "$location" },
      },
    },
  ]);

  const lastEventByOrderId = new Map(
    lastEvents.map((e) => [e._id.toString(), e]),
  );

  // Step 3: filter to orders where last event is assigned_for_delivery
  const matches = stuckOrders.filter((order) => {
    const last = lastEventByOrderId.get(order._id.toString());
    return last && ASSIGNED_FOR_DELIVERY_VARIANTS.has(last.statusCode);
  });

  console.log(`\nOrders stuck with last event = 'assigned_for_delivery': ${matches.length}\n`);

  if (matches.length === 0) {
    console.log("No stuck orders found.");
    await mongoose.disconnect();
    return;
  }

  console.log(
    ["Order ID", "AWB", "Provider", "Last Event", "Last Event At"]
      .join(" | "),
  );
  console.log("-".repeat(90));

  for (const order of matches) {
    const last = lastEventByOrderId.get(order._id.toString())!;
    console.log(
      [
        order.orderId ?? order._id.toString(),
        order.awb ?? "—",
        order.serviceProvider,
        last.statusCode,
        last.createdAt.toISOString(),
      ].join(" | "),
    );
  }

  console.log(`\nTotal: ${matches.length} order(s) need status updated to 'out_for_delivery'.`);
  console.log("Run the fix script with --apply when ready.");

  await mongoose.disconnect();
}

main().catch((err) => {
  logger.error("Script failed", err);
  process.exit(1);
});
