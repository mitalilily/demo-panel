import assert from "node:assert/strict";
import crypto from "node:crypto";
import { createRequire } from "node:module";
import express from "express";
import cookieParser from "cookie-parser";
import mongoose from "mongoose";
import bcrypt from "bcrypt";
import { User, UserRole } from "../models/User.js";
import { PickupAddress } from "../models/PickupAddress.js";
import {
  FranchiseApplication,
  FranchisePartner,
  FranchiseDocument,
  FranchiseCommission,
  FranchiseSettlement,
} from "../models/Franchise.js";
import { TransportBooking } from "../models/TransportBooking.js";
import { franchiseRouter, adminFranchiseRouter } from "../routes/franchise.js";
import {
  sellerTransportRouter,
  adminTransportRouter,
} from "../routes/transportBookings.js";
import { signAccessToken } from "../services/auth.js";
import { franchiseLogin, franchiseRefresh } from "../services/franchiseAuth.js";
import {
  parseTerms,
  franchiseOwner,
  updateFranchiseTerms,
  activateFranchise,
  suspendFranchise,
  reconcileFranchiseCommissions,
  buildFranchiseSettlement,
  changeFranchiseSettlement,
} from "../services/franchise.js";
import {
  createTransportBooking,
  quoteTransportBooking,
  acceptTransportQuote,
  moveTransportBooking,
} from "../services/transportBooking.js";
import { portalPdf, csv } from "../services/portalDocuments.js";
const uri = process.env.MONGODB_URI;
if (!uri || new URL(uri).pathname !== "/demo_panel_franchise_test")
  throw new Error("Use isolated demo_panel_franchise_test only");
process.env.JWT_SECRET = crypto.randomBytes(48).toString("hex");
process.env.STORAGE_DRIVER = "local";
process.env.LOCAL_STORAGE_DIR = "/tmp/demo-panel-franchise-test-uploads";
await mongoose.connect(uri, { autoIndex: false, autoCreate: false });
await mongoose.connection.dropDatabase();
const require = createRequire(import.meta.url),
  migration = require("../../migrations/20261209000100-franchise-transport.cjs");
await migration.up(mongoose.connection.db);
await migration.up(mongoose.connection.db);
for (const model of Object.values(mongoose.models)) await model.createIndexes();
const [seller, other, admin, reader] = await User.create([
  {
    firstName: "Seller",
    email: "seller@test.invalid",
    role: UserRole.USER,
    isActive: true,
  },
  {
    firstName: "Other",
    email: "other@test.invalid",
    role: UserRole.USER,
    isActive: true,
  },
  {
    firstName: "Admin",
    email: "admin@test.invalid",
    role: UserRole.SUPERADMIN,
    isActive: true,
  },
  {
    firstName: "Reader",
    email: "reader@test.invalid",
    role: UserRole.ADMIN,
    isActive: true,
    permissions: [],
  },
]);
const warehouse = await PickupAddress.create({
  userId: seller._id,
  nickname: "Test warehouse",
  contactName: "Test pickup",
  phone: "9990000000",
  email: "pickup@test.invalid",
  role: "warehouse_manager",
  addressLine1: "10 Test Road",
  city: "Mumbai",
  state: "Maharashtra",
  country: "India",
  pincode: "400001",
  addressType: "pickup",
  isSameAsRto: true,
  isActive: true,
});
const app = express();
app.use(express.json(), cookieParser());
app.use("/franchise", franchiseRouter);
app.use("/admin/franchises", adminFranchiseRouter);
app.use("/transport-bookings", sellerTransportRouter);
app.use("/admin/transport-bookings", adminTransportRouter);
app.use((e: any, _q: any, r: any, _n: any) =>
  r.status(e.status || 500).json({ error: e.message }),
);
const http = app.listen(0, "127.0.0.1");
await new Promise<void>((resolve) => http.once("listening", resolve));
const address = http.address();
assert(address && typeof address === "object");
const base = `http://127.0.0.1:${address.port}`;
let checks = 0;
function check(value: any, message: string) {
  assert(value, message);
  checks++;
}
async function reject(work: () => Promise<any>, status?: number) {
  await assert.rejects(work, (e: any) => !status || e.status === status);
  checks++;
}
const tokens = {
  seller: signAccessToken(String(seller._id), seller.role),
  other: signAccessToken(String(other._id), other.role),
  admin: signAccessToken(String(admin._id), admin.role),
  reader: signAccessToken(String(reader._id), reader.role),
};
async function request(
  path: string,
  token?: string,
  method = "GET",
  body?: any,
  status = 200,
) {
  const r = await fetch(base + path, {
    method,
    headers: {
      ...(token ? { Authorization: "Bearer " + token } : {}),
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await r.json();
  assert.equal(r.status, status, `${method} ${path}: ${JSON.stringify(data)}`);
  checks++;
  return data;
}
try {
  await request("/franchise/summary", undefined, "GET", undefined, 401);
  await request(
    "/admin/franchises/summary",
    tokens.reader,
    "GET",
    undefined,
    403,
  );
  await request("/franchise/summary", tokens.seller, "GET", undefined, 401);
  const enquiry = await request(
    "/franchise/applications",
    undefined,
    "POST",
    {
      name: "Partner",
      email: "partner@test.invalid",
      phone: "9990003000",
      businessName: "Test Partner",
      preferredTerritory: "Maharashtra",
      contactConsent: true,
    },
    201,
  );
  check(enquiry.reference, "application reference");
  const application = await FranchiseApplication.findOne({
    email: "partner@test.invalid",
  });
  assert(application);
  const onboarding = await request(
    `/admin/franchises/applications/${application._id}/onboard`,
    tokens.admin,
    "POST",
    {},
  );
  const partnerId = onboarding.partner._id;
  const terms = {
    territories: [
      {
        kind: "state",
        name: "Maharashtra",
        state: "Maharashtra",
        pincodes: [],
      },
    ],
    attribution: "territory",
    sellerIds: [],
    rates: {
      parcel: { type: "flat", value: 1000 },
      international: { type: "percentage", value: 1000 },
      ftl: { type: "percentage", value: 500 },
    },
    holdDays: 0,
  };
  await updateFranchiseTerms(partnerId, terms, "test");
  await reject(() => activateFranchise(partnerId, "test"), 409);
  for (const kind of ["identity", "signed_agreement"] as const)
    await FranchiseDocument.create({
      partnerId,
      kind,
      name: "Test.pdf",
      key: crypto.randomUUID(),
      contentType: "application/pdf",
      verifiedAt: new Date(),
    });
  const activated = await activateFranchise(partnerId, "test");
  check(!!activated.password, "activation returns a one-time password");
  check(
    !activated.partner.toObject().termsHistory[0].endsAt === false,
    "draft terms closed",
  );
  let auth = await franchiseLogin("partner@test.invalid", activated.password!);
  await request(
    "/admin/franchises/summary",
    auth.accessToken,
    "GET",
    undefined,
    403,
  );
  await request("/transport-bookings", auth.accessToken, "GET", undefined, 403);
  const own = await request("/franchise/summary", auth.accessToken);
  check(
    !("passwordHash" in own.partner) && !("notes" in own.partner),
    "private fields removed",
  );
  const oldRefresh = auth.refreshToken;
  auth = await franchiseRefresh(oldRefresh);
  await reject(() => franchiseRefresh(oldRefresh), 401);
  const duplicateApp = await FranchiseApplication.create({
    reference: "TEST-APP-2",
    name: "Other",
    email: "partner2@test.invalid",
    phone: "9990003001",
    businessName: "Partner Two",
    preferredTerritory: "Mumbai",
  });
  const second = await FranchisePartner.create({
    applicationId: duplicateApp._id,
    code: "TEST-FRN-2",
    name: "Other",
    email: "partner2@test.invalid",
    phone: "9990003001",
    businessName: "Partner Two",
  });
  await reject(
    () => updateFranchiseTerms(String(second._id), terms, "test"),
    409,
  );
  const district = parseTerms(
    {
      ...terms,
      territories: [
        {
          kind: "district",
          name: "Mumbai",
          state: "Maharashtra",
          pincodes: ["400001"],
        },
      ],
    },
    1,
    new Date(0),
  );
  const state = parseTerms(terms, 1, new Date(0));
  const owner = franchiseOwner(
    [
      { _id: "a", termsHistory: [state], isDemoData: false },
      { _id: "b", termsHistory: [district], isDemoData: false },
    ],
    { state: "Maharashtra", pincode: "400001" },
    String(seller._id),
    new Date(),
    false,
  );
  check(owner?.partner._id === "b", "district beats state");
  check(
    !franchiseOwner(
      [{ _id: "a", termsHistory: [state], isDemoData: true }],
      { state: "Maharashtra" },
      String(seller._id),
      new Date(),
      false,
    ),
    "demo partner cannot receive real commission",
  );
  const input = {
    requestKey: crypto.randomUUID(),
    kind: "ftl",
    pickupAddressId: String(warehouse._id),
    pickupDate: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
    destination: {
      contactName: "Test buyer",
      phone: "9990004000",
      address: "20 Test Street",
      city: "Pune",
      state: "Maharashtra",
      country: "IN",
      pincode: "411001",
    },
    cargo: {
      description: "Test goods",
      pieces: 3,
      weightKg: 500,
      declaredValue: 20000,
      vehicleType: "17 ft truck",
      loadType: "general",
    },
  };
  await reject(
    () => createTransportBooking(String(other._id), input, "test"),
    400,
  );
  const booking = await createTransportBooking(
      String(seller._id),
      input,
      "test",
    ),
    again = await createTransportBooking(String(seller._id), input, "test");
  check(String(booking._id) === String(again._id), "idempotent requests");
  await request(
    `/transport-bookings/${booking._id}`,
    tokens.other,
    "GET",
    undefined,
    404,
  );
  const quote = {
    version: 0,
    amount: 10000,
    tax: 1800,
    validUntil: new Date(Date.now() + 86400000).toISOString(),
    transitDays: 3,
    carrier: "Test fleet",
  };
  await quoteTransportBooking(String(booking._id), quote, "test");
  await reject(
    () => quoteTransportBooking(String(booking._id), quote, "test"),
    409,
  );
  await reject(
    () => acceptTransportQuote(String(booking._id), String(other._id), 1),
    409,
  );
  await acceptTransportQuote(String(booking._id), String(seller._id), 1);
  await reject(
    () => acceptTransportQuote(String(booking._id), String(seller._id), 1),
    409,
  );
  await reject(
    () =>
      moveTransportBooking(
        String(booking._id),
        { status: "delivered", message: "bad jump" },
        "test",
      ),
    409,
  );
  await moveTransportBooking(
    String(booking._id),
    {
      status: "in_transit",
      carrierReference: "TEST-CARRIER-001",
      vehicleNumber: "MH01TEST1234",
      driverName: "Test Driver",
      driverPhone: "9990005000",
      message: "Assigned vehicle",
    },
    "test",
  );
  await moveTransportBooking(
    String(booking._id),
    { status: "delivered", message: "Test delivery complete" },
    "test",
  );
  await reconcileFranchiseCommissions();
  await reconcileFranchiseCommissions();
  let line = await FranchiseCommission.findOne({ sourceId: booking._id });
  assert(line);
  check(
    line.amountPaise === 50000 && line.state === "eligible",
    "5% freight commission excludes tax",
  );
  check(
    (await FranchiseCommission.countDocuments({ sourceId: booking._id })) === 1,
    "reconciliation idempotent",
  );
  await updateFranchiseTerms(
    partnerId,
    {
      ...terms,
      rates: { ...terms.rates, ftl: { type: "flat", value: 99000 } },
    },
    "test",
  );
  await reconcileFranchiseCommissions();
  line = await FranchiseCommission.findById(line._id);
  check(line?.amountPaise === 50000, "historical rate frozen");
  await reject(
    () => buildFranchiseSettlement(partnerId, new Date(0), new Date(), "test"),
    400,
  );
  await reject(
    () =>
      buildFranchiseSettlement(
        partnerId,
        new Date(Date.now() - 86400000),
        new Date(Date.now() + 86400000),
        "test",
      ),
    409,
  );
  await FranchisePartner.updateOne(
    { _id: partnerId },
    {
      $set: {
        bank: {
          accountName: "Test",
          bankName: "Test",
          accountNumber: "0000123456",
          ifsc: "TEST0000001",
          status: "verified",
          verifiedAt: new Date(),
        },
      },
    },
  );
  const concurrent = await Promise.allSettled([
    buildFranchiseSettlement(
      partnerId,
      new Date(Date.now() - 86400000),
      new Date(Date.now() + 86400000),
      "test",
    ),
    buildFranchiseSettlement(
      partnerId,
      new Date(Date.now() - 86400000),
      new Date(Date.now() + 86400000),
      "test",
    ),
  ]);
  check(
    concurrent.filter((x) => x.status === "fulfilled").length === 1,
    "one statement wins concurrent claim",
  );
  const statement = await FranchiseSettlement.findOne({
    partnerId,
    status: "ready",
  });
  assert(statement);
  check(statement.amountPaise === 50000, "statement total correct");
  await reject(
    () =>
      changeFranchiseSettlement(
        String(statement._id),
        "paid",
        "TEST-PAY-1",
        "test",
      ),
    409,
  );
  await changeFranchiseSettlement(String(statement._id), "approve", "", "test");
  await changeFranchiseSettlement(
    String(statement._id),
    "paid",
    "TEST-PAY-1",
    "test",
  );
  await changeFranchiseSettlement(
    String(statement._id),
    "paid",
    "TEST-PAY-1",
    "test",
  );
  check(
    (await FranchiseSettlement.countDocuments({
      partnerId,
      status: "paid",
    })) === 1,
    "paid replay safe",
  );
  await TransportBooking.updateOne(
    { _id: booking._id },
    { $set: { status: "cancelled" } },
  );
  await reconcileFranchiseCommissions();
  await reconcileFranchiseCommissions();
  const adjustment = await FranchiseCommission.findOne({
    reversalOf: line!._id,
  });
  check(adjustment?.amountPaise === -50000, "paid reversal creates a debit");
  check(
    (await FranchiseCommission.countDocuments({ reversalOf: line!._id })) === 1,
    "reversal idempotent",
  );
  await reject(
    () => changeFranchiseSettlement(String(statement._id), "void", "", "test"),
    409,
  );
  const intl = {
    ...input,
    requestKey: crypto.randomUUID(),
    kind: "international",
    destination: { ...input.destination, country: "US", pincode: "10001" },
    cargo: {
      ...input.cargo,
      currency: "USD",
      lengthCm: 30,
      widthCm: 20,
      heightCm: 10,
      purpose: "commercial",
      hsCode: "630790",
      invoiceNumber: "TEST-INV",
    },
  };
  const international = await createTransportBooking(
    String(seller._id),
    intl,
    "test",
  );
  await quoteTransportBooking(String(international._id), quote, "test");
  await acceptTransportQuote(String(international._id), String(seller._id), 1);
  await reject(
    () =>
      moveTransportBooking(
        String(international._id),
        { status: "in_transit", message: "Test", carrierReference: "INTL-1" },
        "test",
      ),
    409,
  );
  await reject(
    () =>
      createTransportBooking(
        String(seller._id),
        {
          ...intl,
          requestKey: crypto.randomUUID(),
          destination: { ...intl.destination, country: "IN" },
        },
        "test",
      ),
    400,
  );
  const buffer = await portalPdf("Test statement", "TEST-1", [
    ["Total", "INR 500.00"],
  ]);
  check(buffer.subarray(0, 4).toString() === "%PDF", "valid PDF output");
  check(
    csv([["=HYPERLINK(1)", "safe"]]).includes("'=HYPERLINK"),
    "CSV formula escaped",
  );
  await suspendFranchise(partnerId, "test");
  await request("/franchise/summary", auth.accessToken, "GET", undefined, 401);
  await reject(() => franchiseRefresh(auth.refreshToken), 401);
  console.log(
    `PASS ${checks} franchise and transport checks: migration, role isolation, onboarding, refresh replay, territory, idempotency, quote lifecycle, commission history, concurrent settlement, payment replay, reversal, PDF, CSV, suspension.`,
  );
} finally {
  await new Promise<void>((resolve) => http.close(() => resolve()));
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
}
