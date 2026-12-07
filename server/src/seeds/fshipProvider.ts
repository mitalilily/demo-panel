import dotenv from "dotenv";
import mongoose from "mongoose";
import { ServiceProvider } from "../models/ServiceProvider.js";
import { syncFshipCouriers } from "../services/fshipCourierSync.js";
import logger from "../config/logger.js";

dotenv.config();

const TAG = "[SeedFshipProvider]";

function logoDataUri(label: string, bg: string, fg: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96"><rect width="96" height="96" rx="24" fill="${bg}"/><text x="48" y="58" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="28" font-weight="800" fill="${fg}">${label}</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

async function upsertProvider() {
  const existing = await ServiceProvider.findOne({ serviceProvider: "fship" }).lean();
  await ServiceProvider.findOneAndUpdate(
    { serviceProvider: "fship" },
    {
      $set: {
        displayName: "F_BD 500g",
        description: "F_BD forward shipment aggregator integration.",
        logoUrl: logoDataUri("FS", "#0f766e", "#ffffff"),
        isEnabled: true,
        status: "active",
        credentials: {
          b2c: {
            fields: [
              {
                key: "signature",
                label: "Security Token / Signature",
                type: "password",
                required: true,
              },
            ],
            description: "Fship APIs are authorized with the signature header using the security token key supplied by Fship.",
            values: existing?.credentials?.b2c?.values ?? {},
          },
          b2b: {
            fields: [],
            description: "B2B credentials are not configured for this B2C courier card.",
            values: existing?.credentials?.b2b?.values ?? {},
            sameAsB2c: existing?.credentials?.b2b?.sameAsB2c ?? false,
          },
        },
      },
      $setOnInsert: { serviceProvider: "fship" },
    },
    { upsert: true, returnDocument: "after" },
  );
}

async function seed() {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error("MONGODB_URI is not defined");

  await mongoose.connect(uri);
  logger.info(`${TAG} Connected to MongoDB`);

  await upsertProvider();
  await syncFshipCouriers();
  await mongoose.disconnect();
}

seed().catch((err) => {
  logger.error(`${TAG} failed`, err);
  process.exit(1);
});
