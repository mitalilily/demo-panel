import dotenv from "dotenv";
import mongoose from "mongoose";
import { FshipProvider } from "../services/providers/FshipProvider.js";
import { normalizeFshipWebhook } from "../services/webhookProcessor.js";

dotenv.config();

if (process.env.MONGODB_URI) {
  await mongoose.connect(process.env.MONGODB_URI);
}

const provider = new FshipProvider();

const payload = provider.buildForwardOrderPayload(
  {
    orderId: "DP-ORD-TEST-000001",
    orderType: "B2C",
    shipmentFlow: "forward",
    paymentType: "cod",
    orderDate: "2026-09-09",
    pickup: {
      contactName: "SearchCraft Warehouse",
      phone: "9999999999",
      addressLine1: "Warehouse Address",
      city: "Delhi",
      state: "Delhi",
      country: "India",
      pincode: "110001",
    },
    delivery: {
      name: "Test Buyer",
      phone: "8888888888",
      addressLine1: "Buyer Address",
      city: "Bengaluru",
      state: "Karnataka",
      country: "India",
      pincode: "560001",
    },
    weight: 500,
    length: 10,
    breadth: 10,
    height: 10,
    products: [{ name: "Test Product", unitPrice: 100, quantity: 1, hsn: "6109", taxRate: 5 }],
    orderAmount: 100,
    codAmount: 100,
    metaData: { mode: "surface", fshipCourierId: "1" },
  },
  "123",
  "123",
);

if (payload.payment_Mode !== 1) throw new Error("Fship COD payment_Mode must be 1");
if (payload.express_Type !== "surface") throw new Error("Fship express_Type must default to surface");
if (!Array.isArray(payload.products) || payload.products.length !== 1) {
  throw new Error("Fship payload must include product array");
}

const webhook = normalizeFshipWebhook({
  apiorderid: 4280899,
  orderid: "DP-ORD-TEST-000001",
  waybill: "9027593495688",
  message: "Order placed successfully",
  isvalid: true,
  courierid: 0,
  couriername: "Amazon",
});

if (!webhook || webhook.provider !== "fship" || webhook.awb !== "9027593495688") {
  throw new Error("Fship webhook normalizer failed");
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

  if (serviceability.provider !== "fship") {
    throw new Error(`Expected provider fship, got ${serviceability.provider}`);
  }
}

console.log("PASS: Fship provider payload builder, serviceability shell, and webhook normalizer");

if (mongoose.connection.readyState !== 0) {
  await mongoose.disconnect();
}
