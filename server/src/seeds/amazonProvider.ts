import dotenv from "dotenv";
import mongoose from "mongoose";
import { Courier } from "../models/Courier.js";
import { ServiceProvider } from "../models/ServiceProvider.js";
import logger from "../config/logger.js";

dotenv.config();

function logoDataUri(label: string, bg: string, fg: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96"><rect width="96" height="96" rx="24" fill="${bg}"/><text x="48" y="57" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="30" font-weight="800" fill="${fg}">${label}</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

const amazonProvider = {
  serviceProvider: "amazon",
  displayName: "Amazon Shipping B2C",
  description: "Amazon Shipping v2 SP-API integration.",
  logoUrl: logoDataUri("A", "#ff9900", "#111827"),
  isEnabled: true,
  status: "active" as const,
  credentials: {
    b2c: {
      fields: [
        { key: "lwaClientId", label: "LWA Client ID", type: "text" as const, required: true },
        { key: "lwaClientSecret", label: "LWA Client Secret", type: "password" as const, required: true },
      ],
      description:
        "Amazon Shipping uses Login With Amazon credentials. The production refresh token and shipping business settings remain deployment secrets; this card stores only the LWA client identifier and client secret.",
      values: {},
    },
    b2b: {
      fields: [],
      description: "B2B credentials are not configured for this B2C courier card.",
      values: {},
      sameAsB2c: false,
    },
  },
};

async function seed() {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error("MONGODB_URI is not defined");

  await mongoose.connect(uri);
  logger.info("Connected to MongoDB for Amazon provider seed");

  const existing = await ServiceProvider.findOne({ serviceProvider: amazonProvider.serviceProvider }).lean();
  await ServiceProvider.findOneAndUpdate(
    { serviceProvider: amazonProvider.serviceProvider },
    {
      $set: {
        displayName: amazonProvider.displayName,
        description: amazonProvider.description,
        logoUrl: amazonProvider.logoUrl,
        isEnabled: amazonProvider.isEnabled,
        status: amazonProvider.status,
        credentials: {
          b2c: {
            ...amazonProvider.credentials.b2c,
            values: existing?.credentials?.b2c?.values ?? {},
          },
          b2b: {
            ...amazonProvider.credentials.b2b,
            values: existing?.credentials?.b2b?.values ?? {},
            sameAsB2c: existing?.credentials?.b2b?.sameAsB2c ?? false,
          },
        },
      },
      $setOnInsert: { serviceProvider: amazonProvider.serviceProvider },
    },
    { upsert: true, returnDocument: "after" },
  );
  logger.info("Upserted provider: Amazon Shipping B2C");

  await Courier.findOneAndUpdate(
    { name: "Amazon Shipping", serviceProvider: "amazon" },
    {
      $set: {
        name: "Amazon Shipping",
        serviceProvider: "amazon",
        courierType: "delivery",
        businessType: ["b2c"],
        isEnabled: true,
        logo: null,
        metaData: { mode: "surface", integrationType: "b2c", carrierId: "AMZN" },
      },
    },
    { upsert: true, returnDocument: "after" },
  );
  logger.info("Upserted courier: Amazon Shipping");

  await mongoose.disconnect();
}

seed().catch((err) => {
  logger.error("Amazon provider seeding failed", err);
  process.exit(1);
});
