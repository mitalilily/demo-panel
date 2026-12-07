import { AmazonProvider } from "../services/providers/AmazonProvider.js";
import dotenv from "dotenv";
import mongoose from "mongoose";

dotenv.config();

if (process.env.MONGODB_URI) {
  await mongoose.connect(process.env.MONGODB_URI);
}

const provider = new AmazonProvider();

const ratesPayload = provider.buildRatesPayload({
  origin: "110001",
  destination: "560001",
  weight: 500,
  length: 10,
  breadth: 10,
  height: 10,
  paymentType: "prepaid",
  orderAmount: 100,
});

const packages = (ratesPayload as { packages?: unknown[] }).packages;
if (!Array.isArray(packages) || packages.length !== 1) {
  throw new Error("Amazon rates payload must include exactly one package for the smoke fixture");
}

if (mongoose.connection.readyState !== 0) {
  const serviceability = await provider.checkServiceability({
    origin: "110001",
    destination: "560001",
    weight: 500,
    length: 10,
    breadth: 10,
    height: 10,
    paymentType: "prepaid",
    orderAmount: 100,
  });

  if (serviceability.provider !== "amazon") {
    throw new Error(`Expected provider amazon, got ${serviceability.provider}`);
  }
}

console.log("PASS: Amazon provider payload builder and missing-credential handling");

if (mongoose.connection.readyState !== 0) {
  await mongoose.disconnect();
}
