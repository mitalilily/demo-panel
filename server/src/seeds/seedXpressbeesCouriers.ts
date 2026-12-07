import dotenv from "dotenv";
import mongoose from "mongoose";
import axios from "axios";
import { Courier } from "../models/Courier.js";
import { B2cPricing } from "../models/B2cPricing.js";
import { ServiceProvider } from "../models/ServiceProvider.js";
import { externalUrls } from "../config/externalUrls.js";
import logger from "../config/logger.js";

dotenv.config();

const TAG = "[SeedXpressbeesCouriers]";

interface XpressbeesCourier {
  id: string;
  name: string;
}

async function getToken(email: string, password: string): Promise<string> {
  const { data } = await axios.post(externalUrls.xpressbees.franchiseLogin, {
    email,
    password,
  });

  if (!data.status || !data.data) {
    throw new Error(`Login failed: ${data.message || "Unknown error"}`);
  }

  return data.data;
}

async function fetchCouriers(token: string): Promise<XpressbeesCourier[]> {
  const { data } = await axios.get(externalUrls.xpressbees.couriers, {
    headers: { Authorization: `Bearer ${token}` },
  });

  if (!data.status || !Array.isArray(data.data)) {
    throw new Error(`Failed to fetch couriers: ${data.message || "Unknown error"}`);
  }

  return data.data;
}

async function seed() {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error("MONGODB_URI is not defined");

  await mongoose.connect(uri);
  logger.info(`${TAG} Connected to MongoDB`);

  // 1. Get Xpressbees credentials from service_providers collection
  const sp = await ServiceProvider.findOne({
    serviceProvider: "xpressbees",
    isEnabled: true,
    status: "active",
  }).lean();

  if (!sp) throw new Error("Xpressbees service provider not found or disabled");

  const email = sp.credentials.b2c.values?.email;
  const password = sp.credentials.b2c.values?.password;
  if (!email || !password) throw new Error("Xpressbees B2C email/password not configured");

  // 2. Login and fetch couriers from Xpressbees API
  logger.info(`${TAG} Logging in as ${email}...`);
  const token = await getToken(email, password);
  logger.info(`${TAG} Login successful, fetching couriers...`);

  const apiCouriers = await fetchCouriers(token);
  logger.info(`${TAG} Fetched ${apiCouriers.length} courier(s) from Xpressbees API`);

  // 3. Delete existing Xpressbees couriers and their pricing
  const oldCouriers = await Courier.find({ serviceProvider: "xpressbees" }).lean();
  if (oldCouriers.length > 0) {
    const oldIds = oldCouriers.map((c) => c._id);
    const pricingDeleted = await B2cPricing.deleteMany({ courier: { $in: oldIds } });
    const courierDeleted = await Courier.deleteMany({ serviceProvider: "xpressbees" });
    logger.info(
      `${TAG} Deleted ${courierDeleted.deletedCount} old courier(s) and ${pricingDeleted.deletedCount} pricing doc(s)`,
    );
  }

  // 4. Seed fetched couriers
  for (const apiCourier of apiCouriers) {
    const businessType = apiCourier.name.toLowerCase().includes("b2b") ? ["b2b"] : ["b2c"];

    await Courier.create({
      name: apiCourier.name,
      serviceProvider: "xpressbees",
      courierType: "delivery",
      businessType,
      isEnabled: true,
      logo: null,
      metaData: {
        xpressbeesId: apiCourier.id,
      },
    });

    logger.info(`${TAG} Seeded: ${apiCourier.name} (id: ${apiCourier.id}, ${businessType.join(",")})`);
  }

  logger.info(`${TAG} Done — ${apiCouriers.length} Xpressbees courier(s) seeded`);
  await mongoose.disconnect();
}

seed().catch((err) => {
  logger.error(`${TAG} Seed failed`, err);
  process.exit(1);
});
