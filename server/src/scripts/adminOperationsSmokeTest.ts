import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import express from "express";
import mongoose from "mongoose";
import { createRequire } from "node:module";
import { User, UserRole } from "../models/User.js";
import { Wallet } from "../models/Wallet.js";
import { Order } from "../models/Order.js";
import { Courier } from "../models/Courier.js";
import { PickupRequest } from "../models/AdminOperations.js";
import { getProvider } from "../services/providers/index.js";
import { WalletTransaction } from "../models/WalletTransaction.js";
import {
  Recipient,
  RechargeRequest,
  WeightFreeze,
  OperationalSetting,
} from "../models/AdminOperations.js";
import { Webhook } from "../models/Webhook.js";
import { WebhookDelivery } from "../models/WebhookDelivery.js";
import { signAccessToken } from "../services/auth.js";
import { reviewRecharge } from "../services/adminOperations.js";
import {
  encryptSettingSecret,
  decryptSettingSecret,
  loadStatusOverrides,
} from "../services/operationalSettings.js";
import { resolveOrderStatus } from "../config/courierStatusMap.js";
import {
  isPublicWebhookIP,
  deliverNextWebhook,
  queueWebhook,
} from "../services/webhookQueue.js";
import { PERMISSIONS } from "../config/permissions.js";
import routes from "../routes/index.js";

process.env.JWT_SECRET = randomBytes(48).toString("hex");
process.env.STORAGE_DRIVER = "local";
const uri = process.env.MONGODB_URI;
if (!uri || new URL(uri).pathname !== "/demo_panel_feature_test")
  throw new Error(
    "Tests require the isolated demo_panel_feature_test database",
  );
await mongoose.connect(uri, { autoIndex: false, autoCreate: false });
assert.equal(mongoose.connection.name, "demo_panel_feature_test");
await mongoose.connection.dropDatabase();
const require = createRequire(import.meta.url),
  migration = require("../../migrations/20261208090000-admin-operations.cjs");
await migration.up(mongoose.connection.db);
await migration.up(mongoose.connection.db);
for (const model of Object.values(mongoose.models)) await model.createIndexes();
const [seller, otherSeller, admin, staff, reader] = await User.create([
  { firstName: "Seller One", email: "one@test.invalid", role: UserRole.USER },
  { firstName: "Seller Two", email: "two@test.invalid", role: UserRole.USER },
  {
    firstName: "Admin",
    email: "admin@test.invalid",
    role: UserRole.SUPERADMIN,
  },
  {
    firstName: "Scoped Staff",
    email: "staff@test.invalid",
    role: UserRole.ADMIN,
    permissions: [
      PERMISSIONS.OPERATION_MANAGE,
      PERMISSIONS.WALLET_VIEW,
      PERMISSIONS.WALLET_ADJUST,
      PERMISSIONS.ORDER_BOOK,
      PERMISSIONS.WEIGHT_DISCREPANCY_MANAGE,
      PERMISSIONS.INTERNATIONAL_MANAGE,
      PERMISSIONS.WEBHOOK_MANAGE,
      PERMISSIONS.REPORT_PREVIEW,
      PERMISSIONS.REPORT_GENERATE,
    ],
  },
  {
    firstName: "Reader",
    email: "reader@test.invalid",
    role: UserRole.ADMIN,
    permissions: [],
  },
]);
await User.updateMany(
  { _id: { $in: [staff._id, reader._id] } },
  { $set: { assignedSellerIds: [seller._id] } },
);
const tokens = {
  admin: signAccessToken(String(admin._id), admin.role),
  staff: signAccessToken(String(staff._id), staff.role),
  reader: signAccessToken(String(reader._id), reader.role),
  seller: signAccessToken(String(seller._id), seller.role),
};
const app = express();
app.use(express.json());
app.use("/api", routes);
const server = app.listen(0, "127.0.0.1");
await new Promise<void>((resolve) => server.once("listening", resolve));
const address = server.address();
assert(address && typeof address === "object");
const base = `http://127.0.0.1:${address.port}/api/admin`;
let checks = 0;
async function request(
  path: string,
  role: keyof typeof tokens | null = "admin",
  method = "GET",
  body?: any,
  expected = 200,
) {
  const result = await fetch(`${base}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(role ? { Authorization: `Bearer ${tokens[role]}` } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const data = await result.json();
  assert.equal(
    result.status,
    expected,
    `${method} ${path}: ${JSON.stringify(data)}`,
  );
  checks++;
  return data;
}
try {
  await request("/operations/recipients", null, "GET", undefined, 401);
  await request("/operations/recipients", "seller", "GET", undefined, 403);
  const recipientPayload = {
    userId: String(seller._id),
    firstName: "Customer",
    phone: "9876543210",
    email: "customer@test.invalid",
    addresses: [
      {
        addressLine1: "123 Test Street",
        pincode: "400001",
        city: "Mumbai",
        state: "Maharashtra",
        country: "India",
      },
    ],
  };
  const recipient = (
    await request(
      "/operations/recipients",
      "staff",
      "POST",
      recipientPayload,
      201,
    )
  ).row;
  await request(
    "/operations/recipients",
    "reader",
    "POST",
    recipientPayload,
    403,
  );
  await request(
    "/operations/recipients",
    "staff",
    "POST",
    { ...recipientPayload, userId: String(otherSeller._id) },
    403,
  );
  await Recipient.create({
    ...recipientPayload,
    userId: otherSeller._id,
    firstName: "Other",
  });
  const scoped = await request("/operations/recipients", "staff");
  assert.equal(scoped.rows.length, 1);
  checks++;
  await request(
    `/operations/recipients?userId=${otherSeller._id}`,
    "staff",
    "GET",
    undefined,
    403,
  );
  await request(
    "/operations/recipients",
    "staff",
    "POST",
    { ...recipientPayload, addresses: [] },
    400,
  );
  await request(`/operations/recipients/${recipient._id}`, "staff", "PUT", {
    ...recipientPayload,
    firstName: "Updated",
    userId: String(otherSeller._id),
  });
  assert.equal(
    String((await Recipient.findById(recipient._id))?.userId),
    String(seller._id),
  );
  checks++;
  await request(`/operations/recipients/${recipient._id}`, "staff", "DELETE");
  const recharge = (
    await request(
      "/operations/recharges",
      "staff",
      "POST",
      { userId: String(seller._id), amount: 500, reference: "TEST-UTR-ONE" },
      201,
    )
  ).row;
  await request(
    "/operations/recharges",
    "staff",
    "POST",
    { userId: String(seller._id), amount: 500, reference: "TEST-UTR-ONE" },
    409,
  );
  await request("/operations/recharges", "reader", "GET", undefined, 403);
  const approvals = await Promise.allSettled(
    Array.from({ length: 12 }, () =>
      reviewRecharge(recharge._id, "paid", String(admin._id), "Bank verified"),
    ),
  );
  assert(approvals.some((result) => result.status === "fulfilled"));
  await reviewRecharge(recharge._id, "paid", String(admin._id), "Retry");
  assert.equal((await Wallet.findOne({ userId: seller._id }))?.balance, 500);
  assert.equal(
    await WalletTransaction.countDocuments({
      transactionId: `recharge:${recharge._id}`,
    }),
    1,
  );
  checks += 3;
  await request(
    `/operations/recharges/${recharge._id}`,
    "staff",
    "PUT",
    { status: "rejected", reviewNote: "Attempt to change paid" },
    409,
  );
  const interrupted = await RechargeRequest.create({
    userId: seller._id,
    amount: 125,
    reference: "TEST-INTERRUPTED",
    status: "approving",
  });
  await Wallet.updateOne(
    { userId: seller._id },
    {
      $inc: { balance: 125 },
      $addToSet: { appliedRechargeIds: `recharge:${interrupted._id}` },
    },
  );
  await reviewRecharge(
    String(interrupted._id),
    "paid",
    String(admin._id),
    "Resume interrupted approval",
  );
  assert.equal((await Wallet.findOne({ userId: seller._id }))?.balance, 625);
  assert.equal(
    await WalletTransaction.countDocuments({
      transactionId: `recharge:${interrupted._id}`,
    }),
    1,
  );
  checks += 2;
  await request(
    "/operations/pickups",
    "staff",
    "POST",
    {
      userId: String(seller._id),
      warehouseId: recipient._id,
      courierId: recipient._id,
      orderIds: [recipient._id],
      packageCount: 1,
      pickupDate: "2099-01-01",
      pickupTime: "10:00",
    },
    400,
  );
  const warehouse = (
    await request(
      "/operations/warehouses",
      "staff",
      "POST",
      {
        userId: String(seller._id),
        nickname: "Test warehouse",
        contactName: "Warehouse Manager",
        phone: "9876543210",
        email: "warehouse@test.invalid",
        ...recipientPayload.addresses[0],
      },
      201,
    )
  ).row;
  await request(
    "/orders/drafts",
    "staff",
    "POST",
    {
      userId: String(seller._id),
      pickupAddressId: warehouse._id,
      buyerName: "Invalid",
    },
    400,
  );
  const draftPayload = {
    userId: String(seller._id),
    pickupAddressId: warehouse._id,
    orderType: "B2C",
    paymentType: "prepaid",
    buyerName: "Test Customer",
    buyerPhone: "9876543210",
    address: "123 Test Street",
    city: "Mumbai",
    state: "Maharashtra",
    pincode: "400001",
    weight: 500,
    length: 10,
    breadth: 10,
    height: 10,
    orderDate: "2026-12-08",
    preferredPickupDate: "2099-01-01",
    preferredPickupTime: "10:00",
    products: [{ name: "Test product", unitPrice: 100, quantity: 1 }],
    orderAmount: 100,
    codAmount: 0,
  };
  const draft = (
    await request("/orders/drafts", "staff", "POST", draftPayload, 201)
  ).row;
  await request(
    "/orders/ship-drafts",
    "staff",
    "POST",
    {
      selections: [
        { draftId: draft._id, courierId: recipient._id, totalCharge: 0 },
      ],
    },
    403,
  );
  const freeze = (
    await request(
      "/weight-management/freezes",
      "staff",
      "POST",
      {
        userId: String(seller._id),
        sku: "SKU-ONE",
        productName: "Test product",
        weightKg: 0.5,
        length: 10,
        breadth: 10,
        height: 10,
        reason: "Agreed dimensions",
      },
      201,
    )
  ).row;
  await request(
    `/weight-management/freezes/${freeze._id}/action`,
    "staff",
    "POST",
    { action: "defreeze", note: "Not accepted", revision: 1 },
    409,
  );
  await request(
    `/weight-management/freezes/${freeze._id}/action`,
    "staff",
    "POST",
    { action: "accept", note: "Evidence checked", revision: 1 },
  );
  await request(
    `/weight-management/freezes/${freeze._id}/action`,
    "staff",
    "POST",
    { action: "defreeze", note: "Stale review", revision: 1 },
    409,
  );
  await request(
    `/weight-management/freezes/${freeze._id}/action`,
    "staff",
    "POST",
    { action: "defreeze", note: "New product packaging", revision: 2 },
  );
  assert.equal((await WeightFreeze.findById(freeze._id))?.status, "defrozen");
  checks++;
  await request(
    "/operational-settings/general",
    "staff",
    "GET",
    undefined,
    403,
  );
  await request("/operational-settings/general", "admin", "PUT", {
    value: { companyName: "SearchCraft Test" },
    revision: 0,
  });
  await request(
    "/operational-settings/general",
    "admin",
    "PUT",
    { value: { companyName: "Stale" }, revision: 0 },
    409,
  );
  const encrypted = encryptSettingSecret("private-test-token");
  assert(!encrypted.includes("private-test-token"));
  assert.equal(decryptSettingSecret(encrypted), "private-test-token");
  checks += 2;
  await request("/operational-settings/whatsapp", "admin", "PUT", {
    value: {
      enabled: false,
      phoneNumberId: "123456",
      apiVersion: "v22.0",
      token: "private-test-token",
      templates: [],
    },
    revision: 0,
  });
  const settings = await request("/operational-settings/whatsapp");
  assert.equal(settings.value.hasToken, true);
  assert(!JSON.stringify(settings).includes("private-test-token"));
  assert(!JSON.stringify(settings).includes(encrypted));
  checks += 3;
  await OperationalSetting.create({
    kind: "status_mapping",
    value: { providers: { delhivery: { "CUSTOM-DELIVERED": "delivered" } } },
  });
  await loadStatusOverrides();
  assert.equal(
    resolveOrderStatus("delhivery", "CUSTOM-DELIVERED"),
    "delivered",
  );
  checks++;
  await request(
    `/international/sellers/${otherSeller._id}`,
    "staff",
    "GET",
    undefined,
    403,
  );
  const international = (
    await request(
      `/international/sellers/${seller._id}/carriers`,
      "staff",
      "PUT",
      { carriers: ["DHL"] },
    )
  ).row;
  const profile = (
    await request(
      `/international/sellers/${seller._id}/profile/kyc`,
      "staff",
      "PUT",
      {
        data: { legalName: "Test Exporter" },
        revision: international.revision,
      },
    )
  ).row;
  await request(
    `/international/sellers/${seller._id}/review/kyc`,
    "staff",
    "PUT",
    { status: "approved", revision: profile.kyc.revision },
  );
  await request(
    `/international/sellers/${seller._id}/review/kyc`,
    "staff",
    "PUT",
    { status: "rejected", note: "Stale", revision: profile.kyc.revision },
    409,
  );
  for (const ip of [
    "127.0.0.1",
    "10.0.0.2",
    "169.254.169.254",
    "172.16.0.1",
    "192.168.1.1",
    "::1",
    "::ffff:127.0.0.1",
    "fc00::1",
  ]) {
    assert.equal(isPublicWebhookIP(ip), false);
    checks++;
  }
  const webhook = await Webhook.create({
    userId: seller._id,
    url: "https://127.0.0.1/private",
    secret: "private-secret",
    events: ["order.created"],
    isActive: true,
  });
  const delivery = await queueWebhook(webhook, "order.created", { test: true });
  await deliverNextWebhook();
  const failed = await WebhookDelivery.findById(delivery._id);
  assert.equal(failed?.attempts, 1);
  assert.match(failed?.error || "", /Private/);
  assert.equal(failed?.attemptHistory.length, 1);
  checks += 3;
  const endpoints = await request("/webhooks/endpoints", "staff");
  assert(!JSON.stringify(endpoints).includes("private-secret"));
  checks++;
  await request(
    `/webhooks/deliveries/${delivery._id}/redeliver`,
    "staff",
    "POST",
    {},
    409,
  );
  await WebhookDelivery.updateOne(
    { _id: delivery._id },
    { $set: { status: "failed" } },
  );
  await request(
    `/webhooks/deliveries/${delivery._id}/redeliver`,
    "staff",
    "POST",
    {},
    202,
  );
  await request(
    `/webhooks/deliveries/${delivery._id}/redeliver`,
    "staff",
    "POST",
    {},
    409,
  );
  await Order.collection.insertMany([
    {
      userId: seller._id,
      orderId: "TEST-ORDER-1",
      status: "rto_initiated",
      serviceProvider: "test",
      orderType: "B2C",
      deliveryAddress: { pincode: "400001" },
      createdAt: new Date(),
    },
    {
      userId: otherSeller._id,
      orderId: "TEST-ORDER-2",
      status: "delivered",
      serviceProvider: "test",
      orderType: "B2C",
      deliveryAddress: { pincode: "600001" },
      createdAt: new Date(),
    },
  ]);
  const dashboard = await request("/portal/dashboard", "staff");
  assert.equal(dashboard.topClients.length, 1);
  assert.equal(dashboard.riskZones[0]._id, "400001");
  checks += 2;
  const report = await request("/portal/reports/user_wise", "staff");
  assert.equal(report.rows.length, 1);
  assert.equal(report.rows[0].total, 1);
  checks += 2;
  await request(
    "/portal/reports/shipping_charges",
    "staff",
    "GET",
    undefined,
    403,
  );
  await request(
    `/portal/reports/user_wise?userId=${otherSeller._id}`,
    "staff",
    "GET",
    undefined,
    403,
  );
  const excel = await fetch(`${base}/portal/reports/user_wise?download=1`, {
    headers: { Authorization: `Bearer ${tokens.staff}` },
  });
  assert.equal(excel.status, 200);
  assert.match(excel.headers.get("Content-Type") || "", /spreadsheet/);
  const bytes = Buffer.from(await excel.arrayBuffer());
  assert.equal(bytes.subarray(0, 2).toString(), "PK");
  checks += 3;
  const limitedBilling = await request("/portal/billing", "reader");
  const courier = await Courier.create({
    name: "Test courier",
    serviceProvider: "delhivery",
    courierType: "delivery",
    businessType: ["b2c"],
    isEnabled: true,
  });
  const testOrders = await Order.collection.insertMany(
    [1, 2].map((number) => ({
      userId: seller._id,
      orderId: `TEST-PICKUP-${number}`,
      orderType: "B2C",
      status: "booked",
      awb: `TEST-AWB-${number}`,
      courierId: courier._id,
      pickupAddressId: new mongoose.Types.ObjectId(warehouse._id),
      createdAt: new Date(),
    })),
  );
  const pickup = await PickupRequest.create({
    userId: seller._id,
    warehouseId: warehouse._id,
    courierId: courier._id,
    orderIds: Object.values(testOrders.insertedIds),
    packageCount: 2,
    pickupDate: "2099-01-01",
    pickupTime: "10:00",
  });
  const provider = getProvider("delhivery")!;
  const originalPickup = provider.requestPickup;
  let dispatches = 0;
  provider.requestPickup = async () => {
    dispatches++;
    return { success: true };
  };
  try {
    const dispatched = await request(
      `/operations/pickups/${pickup._id}/dispatch`,
      "staff",
      "POST",
      {},
    );
    assert.equal(dispatched.row.providerResult.length, 2);
    assert.equal(dispatches, 1);
    checks += 2;
    await request(
      `/operations/pickups/${pickup._id}/dispatch`,
      "staff",
      "POST",
      {},
      409,
    );
    assert.equal(dispatches, 1);
    checks++;
  } finally {
    provider.requestPickup = originalPickup;
  }
  assert.equal(limitedBilling.wallet, null);
  assert.equal(limitedBilling.invoices, null);
  checks += 2;
  await User.updateOne({ _id: seller._id }, { $set: { isDemoData: true } });
  const sampleStatus = await request("/portal/sample-data", "staff");
  assert.equal(sampleStatus.included, true);
  checks++;
  const enquiry = await request("/operations/enquiries", "admin", "POST", { name: "Test contact", email: "contact@test.invalid", message: "Test business enquiry" }, 201);
  const enquiries = await request("/operations/enquiries");
  assert.equal(enquiries.rows[0]._id, enquiry.row._id); checks++;
  await request("/operations/enquiries", "staff", "GET", undefined, 403);
  await request("/portal/shipments/export?status=invalid", "staff", "GET", undefined, 400);
  await request(`/portal/shipments/export?userId=${otherSeller._id}`, "staff", "GET", undefined, 403);
  console.log(
    `PASS: ${checks} admin feature checks; migration idempotence, seller isolation, concurrent/recovered wallet approvals, booking validation, review transitions, settings secrecy and webhook safety.`,
  );
} finally {
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
}
process.exit(0);
