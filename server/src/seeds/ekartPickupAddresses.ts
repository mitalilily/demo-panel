/**
 * Seeder: Fetch all pickup addresses from Ekart and upsert into our pickup_addresses collection.
 *
 * Usage:
 *   SEED_USER_ID=<mongoId> npm run seed:ekart-pickup-addresses
 *
 * If SEED_USER_ID is not set, the seeder falls back to the first active user in the DB.
 */

import dotenv from "dotenv";
import mongoose from "mongoose";
import axios from "axios";
import { PickupAddress } from "../models/PickupAddress.js";
import { ServiceProvider } from "../models/ServiceProvider.js";
import { User } from "../models/User.js";
import { externalUrls } from "../config/externalUrls.js";
import logger from "../config/logger.js";

dotenv.config();

// ── Types ──

interface EkartAddress {
  alias: string;
  phone: number;
  address_line1: string;
  address_line2?: string;
  pincode: number;
  city: string;
  state: string;
  country: string;
  geo?: { lat?: number; lon?: number };
}

// ── Auth ──

async function getEkartToken(): Promise<string> {
  const sp = await ServiceProvider.findOne({
    serviceProvider: "ekart",
    isEnabled: true,
    status: "active",
  }).lean();

  if (!sp) throw new Error("Ekart service provider not found or disabled in DB");

  const creds = sp.credentials.b2c.values as Record<string, string>;
  const clientId = creds.clientId;
  const username = creds.username || process.env.EKART_USERNAME;
  const password = creds.password || process.env.EKART_PASSWORD;

  if (!clientId || !username || !password) {
    throw new Error("Missing Ekart credentials (clientId, username, password)");
  }

  logger.info(`[Ekart Seeder] Fetching auth token for client ${clientId}`);
  const { data } = await axios.post(
    `${externalUrls.ekart.authUrl}/${clientId}`,
    { username, password },
    { timeout: 10_000 },
  );

  const token = data?.token || data?.data?.token || data?.access_token;
  if (!token) throw new Error(`Auth response has no token — ${JSON.stringify(data)}`);

  logger.info("[Ekart Seeder] Auth token obtained");
  return token;
}

// ── Fetch addresses from Ekart ──

async function fetchEkartAddresses(token: string): Promise<EkartAddress[]> {
  logger.info("[Ekart Seeder] Fetching pickup addresses from Ekart");

  const { data } = await axios.get(externalUrls.ekart.listPickupAddresses, {
    headers: { Authorization: `Bearer ${token}` },
    timeout: 15_000,
  });

  // Handle various response shapes: array, { data: [] }, { addresses: [] }, { result: [] }
  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.data)) return data.data;
  if (Array.isArray(data?.addresses)) return data.addresses;
  if (Array.isArray(data?.result)) return data.result;

  logger.warn(`[Ekart Seeder] Unexpected response shape: ${JSON.stringify(data)}`);
  return [];
}

// ── Resolve target user ──

async function resolveUserId(): Promise<mongoose.Types.ObjectId> {
  const envId = process.env.SEED_USER_ID;
  if (envId) {
    if (!mongoose.Types.ObjectId.isValid(envId)) {
      throw new Error(`SEED_USER_ID "${envId}" is not a valid ObjectId`);
    }
    const user = await User.findById(envId).lean();
    if (!user) throw new Error(`User with id "${envId}" not found`);
    logger.info(`[Ekart Seeder] Using user from SEED_USER_ID: ${envId}`);
    return new mongoose.Types.ObjectId(envId);
  }

  // Fallback: first active user
  const first = await User.findOne({ isActive: true }).sort({ createdAt: 1 }).lean();
  if (!first) throw new Error("No active user found in DB — set SEED_USER_ID");
  logger.info(`[Ekart Seeder] Falling back to first active user: ${first._id}`);
  return first._id as mongoose.Types.ObjectId;
}

// ── Seed ──

async function seed() {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error("MONGODB_URI is not defined");

  await mongoose.connect(uri);
  logger.info("[Ekart Seeder] Connected to MongoDB");

  const token = await getEkartToken();
  const ekartAddresses = await fetchEkartAddresses(token);

  if (ekartAddresses.length === 0) {
    logger.info("[Ekart Seeder] No addresses returned from Ekart — nothing to seed");
    await mongoose.disconnect();
    return;
  }

  logger.info(`[Ekart Seeder] Found ${ekartAddresses.length} address(es) on Ekart`);

  const userId = await resolveUserId();

  // Check if any address exists to determine isPrimary for first upsert
  const existingCount = await PickupAddress.countDocuments({ userId, isActive: true });
  let primaryAssigned = existingCount > 0;

  let upserted = 0;
  let skipped = 0;

  for (const addr of ekartAddresses) {
    const alias = addr.alias?.trim();
    if (!alias) {
      logger.warn("[Ekart Seeder] Skipping address with no alias");
      skipped++;
      continue;
    }

    const phone = String(addr.phone ?? "").replace(/\D/g, "").slice(-10);
    const pincode = String(addr.pincode ?? "").padStart(6, "0").slice(-6);

    // Auto-set first address as primary if none exist yet
    const isPrimary = !primaryAssigned;
    if (!primaryAssigned) primaryAssigned = true;

    await PickupAddress.findOneAndUpdate(
      { userId, nickname: alias },
      {
        $set: {
          userId,
          nickname: alias,
          contactName: alias,
          // Store phone as-is (may not pass regex for placeholder numbers like 1000000000)
          phone: phone || "9999999999",
          email: process.env.SEED_DEFAULT_EMAIL || "noreply@placeholder.com",
          role: "warehouse_manager" as const,
          addressLine1: addr.address_line1 || " ",
          ...(addr.address_line2 && { addressLine2: addr.address_line2 }),
          city: addr.city || " ",
          state: addr.state || " ",
          country: addr.country || "India",
          pincode: pincode || "000000",
          addressType: "pickup" as const,
          isSameAsRto: true,
          isActive: true,
          isPrimary,
          ...(addr.geo?.lat != null && { latitude: addr.geo.lat }),
          ...(addr.geo?.lon != null && { longitude: addr.geo.lon }),
        },
      },
      { upsert: true, returnDocument: "after", runValidators: false },
    );

    logger.info(`[Ekart Seeder] Upserted: "${alias}" (${addr.city}, ${addr.state})`);
    upserted++;
  }

  logger.info(`[Ekart Seeder] Done — ${upserted} upserted, ${skipped} skipped`);
  await mongoose.disconnect();
}

seed().catch((err) => {
  logger.error("[Ekart Seeder] Failed", err);
  process.exit(1);
});
