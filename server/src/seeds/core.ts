import "dotenv/config";
import mongoose from "mongoose";
import { connectDB } from "../config/db.js";
import { seedAdminUser } from "./adminUser.js";
import { seedAdminRolePresets } from "./rolePresets.js";
import { seedPlans } from "../services/plan.js";
import { User, UserRole } from "../models/User.js";
import { Wallet } from "../models/Wallet.js";
import { hashPassword } from "../services/auth.js";
import { generateMerchantId } from "../services/idGenerator.js";

await connectDB();
try {
  if (mongoose.connection.name !== "demo_panel") throw new Error("Seed target must be demo_panel");
  await seedAdminUser();
  await seedAdminRolePresets();
  await seedPlans();
  const email = process.env.DEMO_SELLER_EMAIL?.trim().toLowerCase();
  const password = process.env.DEMO_SELLER_PASSWORD;
  if (!email || !password) throw new Error("DEMO_SELLER_EMAIL and DEMO_SELLER_PASSWORD are required");
  let seller = await User.findOne({ email });
  if (!seller) {
    seller = await User.create({
      email, passwordHash: await hashPassword(password), role: UserRole.USER,
      firstName: "Demo", lastName: "Seller", name: "Demo Seller",
      businessName: "SearchCraft", merchantId: await generateMerchantId(),
      isVerified: true, isActive: true, onboardingComplete: true,
    });
  }
  await Wallet.updateOne({ userId: seller._id }, { $setOnInsert: { userId: seller._id, balance: 0, currency: "INR" } }, { upsert: true });
  console.log("SearchCraft administrator, roles, plans, seller, and wallet are ready.");
} finally {
  await mongoose.disconnect();
}
