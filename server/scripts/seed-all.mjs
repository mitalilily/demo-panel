import "dotenv/config";
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import mongoose from "mongoose";

const uri = process.env.MONGODB_URI;
if (!uri || new URL(uri).pathname !== "/demo_panel") throw new Error("Refusing to seed a database other than demo_panel.");
const tasks = [
  ["core", "core.ts"],
  ["providers", "serviceProviders.ts"],
  ["amazon-provider", "amazonProvider.ts"],
  ["fship-provider", "fshipProvider.ts"],
  ["courier-cleanup", "cleanupCouriers.ts"],
  ["b2c-zones", "b2cZones.ts"],
  ["couriers", "couriers.ts"],
  ["xpressbees-franchise-couriers", "xpressbeesFranchiseCouriers.ts"],
  ["b2b-zones-and-pincodes", "b2bZonesAndPincodes.ts"],
  ["locations", "locations.ts"],
  ["wallets", "wallets.ts"],
  ["delhivery-pickup-addresses", "delhiveryPickupAddresses.ts", ["DELHIVERY_TOKEN"]],
  ["ekart-pickup-addresses", "ekartPickupAddresses.ts", ["EKART_USERNAME", "EKART_PASSWORD"]],
  ["xpressbees-live-couriers", "seedXpressbeesCouriers.ts", ["XPRESSBEES_EMAIL", "XPRESSBEES_PASSWORD"]],
];
const report = [];
for (const [name, file, required = []] of tasks) {
  const missing = required.filter(key => !process.env[key]?.trim());
  if (missing.length) {
    const reason = "Awaiting fresh integration credentials: " + missing.join(", ");
    report.push({ name, status: "deferred", reason });
    console.log("DEFERRED " + name + ": " + reason);
    continue;
  }
  console.log("\nRUNNING " + name);
  const result = spawnSync(process.execPath, ["--import", "tsx", "src/seeds/" + file], { stdio: "inherit", timeout: 300_000, env: process.env });
  report.push({ name, status: result.status === 0 ? "complete" : "failed", exitCode: result.status, error: result.error?.message });
  if (result.status !== 0) console.error("FAILED " + name);
}
// Newly seeded integrations remain unconfigured until the operator supplies credentials.
await mongoose.connect(uri);
const { ServiceProvider } = await import("../src/models/ServiceProvider.ts");
await ServiceProvider.updateMany({
  $and: [{ $or: [{ "credentials.b2c.values": {} }, { "credentials.b2c.values": { $exists: false } }] },
    { $or: [{ "credentials.b2b.values": {} }, { "credentials.b2b.values": { $exists: false } }] }]
}, { $set: { isEnabled: false, status: "inactive" } });
await mongoose.disconnect();
mkdirSync(".deploy", { recursive: true });
writeFileSync(".deploy/seed-report.json", JSON.stringify({ database: "demo_panel", generatedAt: new Date().toISOString(), tasks: report }, null, 2));
console.log("\nSeed result: " + report.filter(x => x.status === "complete").length + " complete, " + report.filter(x => x.status === "deferred").length + " awaiting credentials.");
if (report.some(x => x.status === "failed")) process.exitCode = 1;
