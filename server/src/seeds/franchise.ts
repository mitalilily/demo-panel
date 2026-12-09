/** Idempotent fictional demo data. Existing partner edits and real records are preserved. */
import "dotenv/config";
import mongoose from "mongoose";
import bcrypt from "bcrypt";
import { createHash } from "node:crypto";
import { connectDB } from "../config/db.js";
import { User } from "../models/User.js";
import { PickupAddress } from "../models/PickupAddress.js";
import {
  FranchiseApplication,
  FranchisePartner,
  FranchiseDocument,
  FranchiseSupport,
  FranchiseSettlement,
} from "../models/Franchise.js";
import { TransportBooking } from "../models/TransportBooking.js";
import {
  reconcileFranchiseCommissions,
  buildFranchiseSettlement,
  changeFranchiseSettlement,
} from "../services/franchise.js";
import { portalPdf } from "../services/portalDocuments.js";
import { uploadDocument } from "../services/storage.js";
await connectDB();
if (mongoose.connection.name !== "demo_panel")
  throw new Error("Demo seed requires demo_panel database");
const oid = (key: string) =>
  new mongoose.Types.ObjectId(
    createHash("sha256")
      .update("franchise-demo-v1:" + key)
      .digest("hex")
      .slice(0, 24),
  );
const ago = (days: number) => new Date(Date.now() - days * 86400000),
  partnerId = oid("mumbai-partner"),
  applicationId = oid("mumbai-application");
const email = process.env.DEMO_FRANCHISE_EMAIL || "franchise@demo-panel.local",
  password = process.env.DEMO_FRANCHISE_PASSWORD;
const seller = await User.findOne({
  email: process.env.DEMO_SELLER_EMAIL || "seller@demo-panel.local",
  isDemoData: true,
});
if (!seller) throw new Error("Run the seller sample seed first");
const pickup = await PickupAddress.findOne({
  userId: seller._id,
  isActive: true,
});
if (!pickup) throw new Error("Demo seller needs a warehouse");
if (!(await FranchisePartner.exists({ _id: partnerId }))) {
  if (!password || password.length < 16)
    throw new Error(
      "Provide a private DEMO_FRANCHISE_PASSWORD of at least 16 characters",
    );
  await FranchiseApplication.updateOne(
    { _id: applicationId },
    {
      $setOnInsert: {
        reference: "DP-FRA-DEMO-001",
        name: "Rohan Mehta (Demo)",
        email,
        phone: "9990003000",
        businessName: "Harbour Logistics (Demo)",
        preferredTerritory: "Maharashtra",
        experience: "Fictional regional delivery partner",
        message: "Demo franchise application — no commercial agreement",
        status: "approved",
        partnerId,
        isDemoData: true,
      },
    },
    { upsert: true },
  );
  await FranchisePartner.create({
    _id: partnerId,
    applicationId,
    code: "DP-FRN-DEMO-001",
    name: "Rohan Mehta (Demo)",
    businessName: "Harbour Logistics (Demo)",
    email,
    phone: "9990003000",
    address: "42 Demo Harbour Road, Mumbai 400001 (fictional)",
    taxId: "DEMO-NOT-A-TAX-ID",
    status: "active",
    passwordHash: await bcrypt.hash(password, 12),
    activatedAt: ago(90),
    termsHistory: [
      {
        version: 1,
        startsAt: ago(90),
        endsAt: null,
        territories: [
          {
            kind: "state",
            name: pickup.state,
            state: pickup.state,
            pincodes: [],
          },
        ],
        attribution: "territory",
        sellerIds: [],
        rates: {
          parcel: { type: "flat", value: 1500 },
          international: { type: "percentage", value: 800 },
          ftl: { type: "percentage", value: 500 },
        },
        holdDays: 3,
      },
    ],
    bank: {
      accountName: "Harbour Logistics (Demo only)",
      bankName: "Fictional Demo Bank",
      accountNumber: "000000123456",
      ifsc: "DEMO0000001",
      status: "verified",
      verifiedAt: ago(80),
    },
    isDemoData: true,
    notes:
      "Fictional sample. Do not transfer funds or treat documents as binding.",
  });
}
for (const kind of ["identity", "signed_agreement"] as const) {
  const documentId = oid(kind);
  if (await FranchiseDocument.exists({ _id: documentId })) continue;
  const key = `franchise/${partnerId}/demo-${kind}.pdf`,
    buffer = await portalPdf("Fictional demo document", kind, [
      ["Partner", "Harbour Logistics (Demo)"],
      [
        "Purpose",
        "Product demonstration only. Not an identity record or legal agreement.",
      ],
      [
        "Status",
        "Sample verification only; no real signature or consent is represented.",
      ],
    ]);
  await uploadDocument(key, buffer, "application/pdf");
  await FranchiseDocument.create({
    _id: documentId,
    partnerId,
    kind,
    name: `Demo ${kind.replace(/_/g, " ")}.pdf`,
    key,
    contentType: "application/pdf",
    version: 1,
    verifiedAt: ago(80),
    isDemoData: true,
  });
}
for (let i = 0; i < 4; i++) {
  const appid = oid("application-" + i);
  await FranchiseApplication.updateOne(
    { _id: appid },
    {
      $setOnInsert: {
        reference: `DP-FRA-DEMO-00${i + 2}`,
        name:
          ["Priya Nair", "Kabir Shah", "Meera Rao", "Arjun Singh"][i] +
          " (Demo)",
        email: `partner${i + 2}@sample.searchcraft.invalid`,
        phone: `99900030${10 + i}`,
        businessName:
          [
            "Deccan Dispatch",
            "Western Cargo",
            "Coastal Connect",
            "Northline Express",
          ][i] + " (Demo)",
        preferredTerritory: [
          "Bengaluru Urban",
          "Pune 411001",
          "Chennai",
          "Jaipur",
        ][i],
        experience: "Sample application for review",
        message: "Fictional enquiry for demonstration",
        status: ["new", "contacted", "under_review", "agreement_pending"][i],
        isDemoData: true,
      },
    },
    { upsert: true },
  );
}
const origin = {
  contactName: pickup.contactName,
  phone: pickup.phone,
  email: pickup.email,
  address: pickup.addressLine1,
  city: pickup.city,
  state: pickup.state,
  country: "IN",
  pincode: pickup.pincode,
};
for (const kind of ["international", "ftl"] as const)
  for (let i = 0; i < 8; i++) {
    const _id = oid(kind + "-" + i);
    if (await TransportBooking.exists({ _id })) continue;
    const status = (
        [
          "requested",
          "reviewing",
          "quoted",
          "confirmed",
          "in_transit",
          "delivered",
          "delivered",
          "cancelled",
        ] as const
      )[i],
      bookedAt = ago(30 - i * 2),
      amountPaise =
        kind === "international" ? 480000 + i * 25000 : 2400000 + i * 150000;
    const destination =
      kind === "international"
        ? {
            contactName: "Alex Sample",
            phone: "+12025550120",
            email: "alex@sample.searchcraft.invalid",
            address: "100 Demo Avenue (fictional)",
            city: ["New York", "London", "Dubai", "Singapore"][i % 4],
            state: "Demo province",
            country: ["US", "GB", "AE", "SG"][i % 4],
            pincode: ["10001", "SW1A 1AA", "00000", "018956"][i % 4],
          }
        : {
            contactName: "Demo Warehouse Team",
            phone: "9990004000",
            email: "warehouse@sample.searchcraft.invalid",
            address: "25 Sample Industrial Road (fictional)",
            city: ["Pune", "Bengaluru", "Delhi", "Chennai"][i % 4],
            state: ["Maharashtra", "Karnataka", "Delhi", "Tamil Nadu"][i % 4],
            country: "IN",
            pincode: ["411001", "560001", "110001", "600001"][i % 4],
          };
    const cargo = {
      description:
        kind === "ftl"
          ? "Packaged homeware (demo cargo)"
          : "Cotton accessories (demo cargo)",
      pieces: kind === "ftl" ? 240 : 4,
      weightKg: kind === "ftl" ? 4500 : 18,
      lengthCm: 45,
      widthCm: 35,
      heightCm: 30,
      declaredValue: kind === "ftl" ? 180000 : 12000,
      currency: "INR",
      hsCode: "630790",
      invoiceNumber: `DEMO-INV-${i + 1}`,
      purpose: "commercial",
      incoterm: "DAP",
      vehicleType: "17 ft truck",
      loadType: "general",
    };
    await TransportBooking.create({
      _id,
      reference: `DP-BKG-DEMO-${kind === "ftl" ? "T" : "I"}${String(i + 1).padStart(3, "0")}`,
      userId: seller._id,
      kind,
      status,
      origin,
      destination,
      cargo,
      pickupDate: new Date(Date.now() + (i + 2) * 86400000)
        .toISOString()
        .slice(0, 10),
      quote:
        i >= 2
          ? {
              amountPaise,
              taxPaise: Math.round(amountPaise * 0.18),
              validUntil: new Date(Date.now() + 14 * 86400000),
              transitDays: kind === "ftl" ? 3 : 7,
              carrier:
                kind === "ftl"
                  ? "SearchCraft demo fleet"
                  : "Demo international carrier",
              notes: "Sample quote. No live carrier booking.",
              version: 1,
            }
          : undefined,
      billing: {
        status: i >= 5 && i <= 6 ? "paid" : "unpaid",
        ...(i >= 5 && i <= 6
          ? { reference: `DEMO-RECEIPT-${kind}-${i}`, paidAt: ago(10) }
          : {}),
      },
      bookedAt: i >= 3 && i <= 6 ? bookedAt : undefined,
      quoteAcceptedAt: i >= 3 && i <= 6 ? bookedAt : undefined,
      deliveredAt: i === 5 || i === 6 ? ago(8 - (i % 2)) : undefined,
      carrierReference: i >= 4 ? `DEMO-${kind.toUpperCase()}-${i}` : undefined,
      vehicleNumber: kind === "ftl" && i >= 4 ? "DEMO VEHICLE" : undefined,
      driverName: kind === "ftl" ? "Demo Driver" : undefined,
      driverPhone: "9990005000",
      notes: "Fictional demo booking. No carrier service or real payment.",
      timeline: [
        {
          status: "requested",
          message: "Demo quote request",
          actor: "Sample seller",
          at: ago(35),
        },
        {
          status,
          message: "Sample fulfilment state",
          actor: "SearchCraft demo team",
          at: ago(6),
        },
      ],
      isDemoData: true,
    });
  }
await FranchiseSupport.updateOne(
  { _id: oid("support") },
  {
    $setOnInsert: {
      partnerId,
      reference: "DP-TKT-FRN-DEMO-001",
      subject: "How is international commission calculated?",
      status: "open",
      messages: [
        {
          body: "Can you confirm whether tax is included in my commission base?",
          actor: "Rohan (Demo)",
          from: "partner",
          at: ago(2),
        },
        {
          body: "Your agreement uses 8% of freight, excluding tax. The rate is fixed when a booking is accepted. The current rules are in Overview.",
          actor: "SearchCraft demo team",
          from: "admin",
          at: ago(1),
        },
      ],
    },
  },
  { upsert: true },
);
await reconcileFranchiseCommissions();
if (!(await FranchiseSettlement.exists({ partnerId }))) {
  const statement = await buildFranchiseSettlement(
    String(partnerId),
    ago(90),
    ago(6),
    "Demo seed",
  );
  await changeFranchiseSettlement(
    String(statement._id),
    "approve",
    "",
    "Demo seed",
  );
  await changeFranchiseSettlement(
    String(statement._id),
    "paid",
    "DEMO-NO-TRANSFER-001",
    "Demo seed",
  );
}
console.log(
  "Franchise demo seed complete: partner, enquiries, agreements, support, 16 transport bookings and commission statement.",
);
await mongoose.disconnect();
