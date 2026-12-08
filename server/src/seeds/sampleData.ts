/** Persisted, connected preview data. Idempotent: never overwrites real records or edited samples. */
import dotenv from "dotenv";
import mongoose, { type Model } from "mongoose";
import { createHash } from "node:crypto";
import { connectDB } from "../config/db.js";
import { User, UserRole } from "../models/User.js";
import { Order } from "../models/Order.js";
import { Courier } from "../models/Courier.js";
import { PickupAddress } from "../models/PickupAddress.js";
import { Wallet } from "../models/Wallet.js";
import { BankAccount, BankAccountStatus } from "../models/BankAccount.js";
import {
  WalletTransaction,
  TransactionType,
} from "../models/WalletTransaction.js";
import {
  BillingInvoice,
  InvoiceStatus,
  InvoiceType,
} from "../models/BillingInvoice.js";
import {
  CreditBillingSetting,
  CreditStatement,
} from "../models/CreditBilling.js";
import { CodRemittance, CodRemittanceStatus } from "../models/CodRemittance.js";
import { KycDocument, KycStatus } from "../models/KycDocument.js";
import { TrackingEvent } from "../models/TrackingEvent.js";
import { NdrEvent } from "../models/NdrEvent.js";
import { SupportTicket } from "../models/SupportTicket.js";
import { Webhook } from "../models/Webhook.js";
import { WebhookDelivery } from "../models/WebhookDelivery.js";
import { WeightDiscrepancy } from "../models/WeightDiscrepancy.js";
import { AdminAuditLog } from "../models/AdminAuditLog.js";
import {
  Recipient,
  PickupRequest,
  ContactEnquiry,
  RechargeRequest,
  OperationalSetting,
  ShipmentDraft,
  WeightFreeze,
  InternationalAccount,
} from "../models/AdminOperations.js";

dotenv.config();
await connectDB();
if (mongoose.connection.name !== "demo_panel")
  throw new Error("Sample seed targets only the Demo Panel database");
const seed = "searchcraft-preview-v1";
const id = (key: string) =>
  new mongoose.Types.ObjectId(
    createHash("sha256").update(`${seed}:${key}`).digest("hex").slice(0, 24),
  );
const daysAgo = (days: number, hour = 10) => {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() - days);
  date.setUTCHours(hour, 15, 0, 0);
  if (date > new Date()) date.setUTCHours(0, 15);
  return date;
};
const iso = (date: Date) => date.toISOString().slice(0, 10);
const counts: Record<string, number> = {};
const sampleSellerIds: mongoose.Types.ObjectId[] = [];
async function sample(model: Model<any>, key: string, payload: any) {
  const _id = id(key),
    exists = await model.exists({ _id });
  if (exists) return model.findById(_id);
  const document = new model({
    ...payload,
    _id,
    createdAt: payload.createdAt || daysAgo(2),
    updatedAt: payload.updatedAt || new Date(),
  });
  await document.validate();
  await model.collection.updateOne(
    { _id },
    { $setOnInsert: { ...document.toObject(), demoSeedKey: seed } },
    { upsert: true },
  );
  counts[model.modelName] = (counts[model.modelName] || 0) + 1;
  return document;
}
try {
  const admin = await User.findOne({ role: UserRole.SUPERADMIN }).lean();
  if (!admin) throw new Error("Create the administrator before sample data");
  if (
    admin.name === "Demo Panel Admin" ||
    (admin.firstName === "Demo" &&
      ["Admin", "Panel"].includes(admin.lastName || ""))
  )
    await User.updateOne(
      { _id: admin._id },
      {
        $set: {
          name: "SearchCraft Admin",
          firstName: "SearchCraft",
          lastName: "Admin",
        },
      },
    );
  const couriers = await Courier.find({ isEnabled: true })
    .sort({ name: 1 })
    .limit(6)
    .lean();
  if (!couriers.length) throw new Error("Run the courier seed first");
  const cities = [
    { city: "Mumbai", state: "Maharashtra", pincode: "400001" },
    { city: "Delhi", state: "Delhi", pincode: "110001" },
    { city: "Bengaluru", state: "Karnataka", pincode: "560001" },
    { city: "Jaipur", state: "Rajasthan", pincode: "302001" },
    { city: "Pune", state: "Maharashtra", pincode: "411001" },
    { city: "Chennai", state: "Tamil Nadu", pincode: "600001" },
  ];
  const businesses = [
    "Cedar Lifestyle (Sample)",
    "Northstar Stationery (Sample)",
    "Lumen Accessories (Sample)",
    "Fieldnote Store (Sample)",
  ];
  const states = [
    "delivered",
    "delivered",
    "in_transit",
    "booked",
    "pickup_initiated",
    "out_for_delivery",
    "delivered",
    "ndr",
    "rto_initiated",
    "rto_delivered",
    "shipped",
    "created",
  ];
  for (let s = 0; s < 4; s++) {
    let seller: any;
    if (s === 0 && process.env.DEMO_SELLER_EMAIL) {
      const existing = await User.findOne({
        email: process.env.DEMO_SELLER_EMAIL,
      });
      if (
        existing &&
        !(await Order.exists({
          userId: existing._id,
          isDemoData: { $ne: true },
        }))
      ) {
        existing.isDemoData = true;
        existing.businessName = businesses[s];
        existing.contactNumber ||= "9990001000";
        existing.set({
          name: "Aanya Sample",
          firstName: "Aanya",
          lastName: "Sample",
          brandName: "Cedar Lifestyle (Sample)",
          address: "101 Sample Business Park, Fort (Demo address)",
          city: "Mumbai",
          state: "Maharashtra",
          pincode: "400001",
          supportEmail: "support@sample.searchcraft.invalid",
          website: "https://app.searchcraftdigital.tech",
          sellsOn: ["Website", "Marketplace"],
          monthlyShipmentVolume: "100-500",
          integrationsOfInterest: ["Shopify", "WooCommerce"],
          onboardingComplete: true,
          isVerified: true,
        });
        await existing.save();
        seller = existing;
      }
    }
    seller ||= await sample(User, `seller-${s}`, {
      role: UserRole.USER,
      firstName: ["Aanya", "Rohan", "Meera", "Kabir"][s],
      lastName: "Sample",
      email: `seller${s + 1}@sample.searchcraft.invalid`,
      businessName: businesses[s],
      isDemoData: true,
      isActive: true,
      onboardingComplete: s !== 3,
      isVerified: s !== 3,
      plan: "basic",
      createdAt: daysAgo(50 + s * 7),
    });
    const userId = seller._id;
    sampleSellerIds.push(userId);
    await sample(BankAccount, `bank-${s}`, {
      userId,
      type: "bank_account",
      accountHolderName: `${businesses[s]} - DEMO ONLY`,
      accountNumber: `00000000000${s}`,
      ifscCode: "DEMO0000000",
      bankName: "Sample Bank (Fictitious)",
      branchName: "Demo Branch - not a real bank account",
      accountType: "current",
      isPrimary: true,
      status: BankAccountStatus.PENDING,
    });
    await KycDocument.updateOne(
      { userId },
      {
        $setOnInsert: {
          userId,
          businessStructure: "individual",
          status: s === 3 ? KycStatus.PENDING : KycStatus.VERIFIED,
          demoSeedKey: seed,
          createdAt: daysAgo(35),
          updatedAt: daysAgo(3),
        },
      },
      { upsert: true, timestamps: false },
    );
    const location = cities[s],
      warehouse = await sample(PickupAddress, `warehouse-${s}`, {
        userId,
        nickname: `${businesses[s]} warehouse`,
        contactName: "Sample Warehouse Team",
        phone: `999000100${s}`,
        email: `warehouse${s}@sample.searchcraft.invalid`,
        role: "warehouse_manager",
        addressLine1: "Sample Warehouse, Preview Business Park",
        addressLine2: "Synthetic address for product demonstration",
        ...location,
        country: "India",
        isPrimary: true,
        isActive: true,
      });
    let wallet = await Wallet.findOne({ userId });
    if (!wallet) wallet = await Wallet.create({ userId });
    let walletDelta = 0;
    for (let t = 0; t < 3; t++) {
      const amount = 10000 + s * 2500;
      await sample(WalletTransaction, `wallet-credit-${s}-${t}`, {
        walletId: wallet._id,
        transactionId: `SC-SAMPLE-CREDIT-${s}-${t}`,
        amount,
        currency: "INR",
        type: TransactionType.CREDIT,
        reason: "Sample wallet recharge",
        ref: `SC-SAMPLE-UTR-${s}-${t}`,
        meta: { isDemoData: true },
        createdAt: daysAgo(t * 8),
      });
      walletDelta += amount;
    }
    const orders: any[] = [];
    for (let n = 0; n < 48; n++) {
      const courier = couriers[(n + s) % couriers.length],
        destination = cities[(n + 2) % cities.length],
        createdAt = daysAgo(n < 6 ? 0 : (n + s) % 28, n < 6 ? 0 : 8 + (n % 8));
      const status = states[(n + s) % states.length],
        paymentType = n % 3 === 0 ? "prepaid" : "cod",
        amount = 399 + (n % 8) * 125,
        freight = 42 + (n % 6) * 11,
        codCharges = paymentType === "cod" ? 25 : 0,
        tax = Math.round((freight + codCharges) * 18) / 100,
        totalCharge = freight + codCharges + tax;
      const orderId = `SC-SAMPLE-${s + 1}-${String(n + 1).padStart(4, "0")}`,
        awb = `SCDEMO${s + 1}${String(n + 1).padStart(7, "0")}`;
      const order = await sample(Order, `order-${s}-${n}`, {
        userId,
        orderId,
        clientOrderId: `SAMPLE-REF-${s}-${n}`,
        isDemoData: true,
        orderDate: iso(createdAt),
        orderType: n % 10 === 0 ? "B2B" : "B2C",
        shipmentFlow: "forward",
        paymentType,
        status,
        courierId: courier._id,
        serviceProvider: courier.serviceProvider,
        awb,
        pickupAddressId: warehouse._id,
        deliveryAddress: {
          contactName: `${["Aarav", "Diya", "Ishaan", "Tara"][n % 4]} Sample`,
          phone: "9990000000",
          email: "recipient@sample.searchcraft.invalid",
          addressLine1: "Sample Recipient Address",
          addressLine2: "Synthetic preview data",
          ...destination,
          country: "India",
        },
        weight: 500 + (n % 4) * 250,
        length: 20,
        breadth: 15,
        height: 10,
        chargeableWeight: 600 + (n % 4) * 250,
        products: [
          {
            name: [
              "Canvas organizer (sample)",
              "Stationery set (sample)",
              "Desk pouch (sample)",
            ][n % 3],
            quantity: 1,
            unitPrice: amount,
            sku: `SAMPLE-SKU-${n % 3}`,
          },
        ],
        orderAmount: amount,
        codAmount: paymentType === "cod" ? amount : 0,
        rate: {
          forward: freight,
          rto: freight,
          codCharges,
          otherCharges: 0,
          taxCharges: tax,
          freightCharge: freight,
          totalCharge,
          zone: ["A", "B", "C", "D", "E"][n % 5],
        },
        preferredPickupDate: iso(createdAt),
        preferredPickupTime: "10:00",
        ...(status === "delivered"
          ? {
              deliveredAt: new Date(
                Math.min(
                  createdAt.valueOf() + 2 * 86400000,
                  Date.now() - 3600000,
                ),
              ),
            }
          : {}),
        ...(status.startsWith("rto")
          ? {
              rtoStatus: status === "rto_delivered" ? "delivered" : "initiated",
              rtoCharges: freight,
            }
          : {}),
        ...(status === "ndr"
          ? {
              ndrReason: "Sample recipient unavailable",
              ndrAttemptedAt: daysAgo(1),
              ndrAttemptCount: 1,
            }
          : {}),
        createdAt,
      });
      orders.push(order);
      if (status !== "created") {
        await sample(WalletTransaction, `wallet-debit-${s}-${n}`, {
          walletId: wallet._id,
          transactionId: `SC-SAMPLE-SHIP-${s}-${n}`,
          amount: totalCharge,
          currency: "INR",
          type: TransactionType.DEBIT,
          reason: "Sample shipping charge",
          ref: orderId,
          meta: { isDemoData: true, orderId: order._id },
          createdAt,
        });
        walletDelta -= totalCharge;
      }
      await sample(TrackingEvent, `tracking-${s}-${n}`, {
        orderId: order._id,
        userId,
        awb,
        statusCode: status,
        statusText: status.replace(/_/g, " "),
        location: destination.city,
        remarks: "Synthetic tracking event for SearchCraft preview",
        source: "system",
        eventTimestamp: createdAt,
        createdAt,
      });
      if (status === "ndr")
        await sample(NdrEvent, `ndr-${s}-${n}`, {
          orderId: order._id,
          userId,
          awb,
          status: "ndr",
          reason: "Sample recipient unavailable",
          attemptCount: 1,
          source: "system",
          attemptDate: daysAgo(1),
          createdAt,
        });
      if (status === "delivered" && paymentType === "cod")
        await sample(CodRemittance, `cod-${s}-${n}`, {
          userId,
          remittanceNumber: `SC-SAMPLE-COD-${s}-${n}`,
          orderId: order._id,
          orderType: order.orderType,
          orderNumber: orderId,
          awbNumber: awb,
          courierPartner: courier.serviceProvider,
          codAmount: amount,
          remittableAmount: amount,
          status: CodRemittanceStatus.PENDING,
          collectedAt: new Date(
            Math.min(createdAt.valueOf() + 2 * 86400000, Date.now() - 60000),
          ),
          notes: "Sample COD collection; no real funds",
          createdAt,
        });
    }
    await Wallet.collection.updateOne(
      { _id: wallet._id, appliedSampleSeeds: { $ne: seed } },
      {
        $inc: { balance: Math.round(walletDelta * 100) / 100 },
        $addToSet: { appliedSampleSeeds: seed },
      },
    );
    for (let i = 0; i < 3; i++) {
      const group = orders.filter(
          (order) =>
            order.status !== "created" &&
            order.createdAt >= daysAgo(28 - i * 7) &&
            order.createdAt <= daysAgo(22 - i * 7),
        ),
        taxableValue = group.reduce(
          (sum, order) =>
            sum + order.rate.freightCharge + order.rate.codCharges,
          0,
        ),
        gst = Math.round(taxableValue * 18) / 100;
      await sample(BillingInvoice, `invoice-${s}-${i}`, {
        userId,
        invoiceNumber: `SC-SAMPLE-INV-${s + 1}-${i + 1}`,
        periodStart: daysAgo(28 - i * 7),
        periodEnd: daysAgo(22 - i * 7),
        status: InvoiceStatus.GENERATED,
        type: InvoiceType.WEEKLY,
        seller: {
          name: seller.firstName,
          businessName: businesses[s],
          email: seller.email,
          ...location,
        },
        taxableValue,
        cgst: gst / 2,
        sgst: gst / 2,
        igst: 0,
        gstRate: 18,
        totalAmount: taxableValue + gst,
        orderCount: group.length,
        orderNumbers: group.map((order) => order.orderId),
        remarks: "Sample invoice. Not valid for payment or tax filing.",
        createdAt: daysAgo(20 - i * 7),
      });
      await sample(Recipient, `recipient-${s}-${i}`, {
        userId,
        firstName: ["Aarav", "Diya", "Tara"][i],
        lastName: "Sample",
        phone: `99900020${s}${i}`,
        email: `recipient${s}${i}@sample.searchcraft.invalid`,
        addresses: [
          {
            addressLine1: "Sample Customer Address",
            ...cities[(s + i) % cities.length],
            country: "India",
          },
        ],
        isActive: true,
      });
    }
    await sample(CreditBillingSetting, `credit-setting-${s}`, {
      scope: "seller",
      userId,
      creditLimit: 15000 + s * 5000,
      statementFrequency: "weekly",
      settlementModes: ["manual", "cod"],
      createdByAdminId: admin._id,
    });
    await sample(CreditStatement, `statement-${s}`, {
      userId,
      statementNumber: `SC-SAMPLE-ST-${s + 1}`,
      periodStart: daysAgo(14),
      periodEnd: daysAgo(7),
      dueDate: daysAgo(s % 2 ? 2 : -5),
      creditLimit: 15000 + s * 5000,
      openingBalance: 0,
      creditUsed: 4200 + s * 750,
      amountDue: 4200 + s * 750,
      settledByCod: 0,
      settledByRazorpay: 0,
      settledManually: 0,
      pendingBalance: 4200 + s * 750,
      status: s % 2 ? "overdue" : "open",
      generatedByAdminId: admin._id,
      notes: "Sample credit statement, no real credit facility",
    });
    for (let i = 0; i < 2; i++)
      await sample(SupportTicket, `ticket-${s}-${i}`, {
        userId,
        ticketNumber: `SC-SAMPLE-TKT-${s}-${i}`,
        subject: i ? "Sample invoice clarification" : "Sample pickup follow-up",
        category: i ? "payment" : "order",
        priority: s % 2 ? "high" : "medium",
        status: i ? "resolved" : "open",
        messages: [
          {
            fromRole: "seller",
            fromUserId: userId,
            body: "Sample ticket to preview the support workflow.",
            createdAt: daysAgo(1),
          },
        ],
        lastMessageAt: daysAgo(1),
      });
    await sample(RechargeRequest, `recharge-${s}`, {
      userId,
      amount: 2500 + s * 1000,
      reference: `SC-SAMPLE-PENDING-UTR-${s}`,
      status: "pending",
      notes: "Sample bank transfer review. No real transfer was made.",
    });
    const booked = orders
      .filter((order) => order.status === "booked")
      .slice(0, 2);
    if (booked.length)
      await sample(PickupRequest, `pickup-${s}`, {
        userId,
        warehouseId: warehouse._id,
        courierId: booked[0].courierId,
        orderIds: [booked[0]._id],
        packageCount: 1,
        pickupDate: iso(new Date(Date.now() + 86400000)),
        pickupTime: "10:00",
        status: "open",
        reviewNote:
          "Sample request. Live dispatch is disabled for sample accounts.",
      });
    await sample(WeightFreeze, `freeze-${s}`, {
      userId,
      sku: `SAMPLE-SKU-${s}`,
      productName: "Sample canvas organizer",
      weightKg: 0.5,
      length: 20,
      breadth: 15,
      height: 10,
      reason: "Sample weight agreement review",
      status: s % 2 ? "accepted" : "requested",
    });
    const order = orders[5];
    await sample(WeightDiscrepancy, `weight-${s}`, {
      userId,
      discrepancyNumber: `SC-SAMPLE-WD-${s}`,
      orderId: order._id,
      orderNumber: order.orderId,
      awbNumber: order.awb,
      courierPartner: order.serviceProvider,
      declaredWeightKg: order.weight / 1000,
      chargedWeightKg: order.weight / 1000 + 0.3,
      differenceKg: 0.3,
      extraCharge: 24,
      status: s % 2 ? "disputed" : "pending",
      priority: "medium",
      hasDispute: Boolean(s % 2),
      adminNotes: "Sample weight discrepancy; no actual charge",
      source: "manual",
    });
    await sample(InternationalAccount, `international-${s}`, {
      userId,
      carriers: ["DHL", "FedEx"],
      kyc: {
        status: "pending",
        revision: 1,
        data: {
          legalName: businesses[s],
          iec: "SAMPLE-NOT-VALID",
          countryISO: "IN",
        },
      },
      bank: { status: "not_submitted", data: {} },
      rates: [
        {
          carrier: "DHL",
          countryISO: "US",
          service: "Sample express",
          baseWeight: 0.5,
          basePrice: 1450,
          stepWeight: 0.5,
          stepPrice: 380,
          maxWeight: 20,
          transitDays: "4–7 days (sample)",
        },
      ],
    });
    const payload = {
      userId,
      orderType: "B2C",
      shipmentFlow: "forward",
      paymentType: "prepaid",
      orderDate: iso(new Date()),
      buyerName: "Sample Recipient",
      buyerPhone: "9990000000",
      address: "Sample Customer Address",
      ...cities[(s + 1) % cities.length],
      weight: 500,
      length: 20,
      breadth: 15,
      height: 10,
      products: [{ name: "Sample organizer", quantity: 1, unitPrice: 499 }],
      orderAmount: 499,
      codAmount: 0,
      pickupAddressId: String(warehouse._id),
      preferredPickupDate: iso(new Date(Date.now() + 86400000)),
      preferredPickupTime: "10:00",
    };
    await sample(ShipmentDraft, `draft-${s}`, {
      userId,
      createdBy: admin._id,
      payload: { ...payload, orderId: `SC-SAMPLE-DRAFT-${s}` },
    });
    const webhook = await sample(Webhook, `webhook-${s}`, {
      userId,
      url: `https://hooks${s}.sample.searchcraft.invalid/events`,
      secret: createHash("sha256").update(`${seed}:${s}`).digest("hex"),
      events: ["order.created", "order.delivered"],
      isActive: false,
      description: "Sample endpoint, paused; no real delivery",
    });
    await sample(WebhookDelivery, `webhook-delivery-${s}`, {
      webhookId: webhook._id,
      userId,
      webhookDeliveryNumber: `SC-SAMPLE-WH-${s}`,
      event: "order.delivered",
      url: webhook.url,
      payload: { sample: true, orderId: orders[0].orderId },
      attempts: 5,
      status: s % 2 ? "success" : "failed",
      responseStatus: s % 2 ? 200 : 503,
      error: s % 2 ? "" : "Sample response: service unavailable",
      attemptHistory: [
        {
          attempt: 1,
          at: daysAgo(1),
          durationMs: 240,
          status: s % 2 ? 200 : 503,
        },
      ],
    });
  }
  for (let i = 0; i < 2; i++)
    await sample(User, `staff-${i}`, {
      role: UserRole.ADMIN,
      firstName: i ? "Nisha" : "Arjun",
      lastName: "Sample",
      email: `staff${i}@sample.searchcraft.invalid`,
      name: `${i ? "Nisha" : "Arjun"} Sample`,
      isDemoData: true,
      isActive: true,
      designation: "Sample operations coordinator",
      permissions: ["operation.manage", "report.preview", "wallet.view"],
      assignedSellerIds: sampleSellerIds.slice(i * 2, i * 2 + 2),
    });
  for (let i = 0; i < sampleSellerIds.length; i++)
    await sample(AdminAuditLog, `audit-${i}`, {
      actorAdminId: admin._id,
      actorRole: admin.role,
      actorName: "SearchCraft Preview (Sample)",
      action: "sample.preview",
      targetType: "User",
      targetId: sampleSellerIds[i],
      sellerId: sampleSellerIds[i],
      sellerName: businesses[i],
      metadata: {
        sample: true,
        description: "Sample seller onboarding activity for preview",
      },
      createdAt: daysAgo(i),
    });
  for (let i = 0; i < 5; i++)
    await sample(ContactEnquiry, `enquiry-${i}`, {
      name: `${["Priya", "Arjun", "Nisha", "Dev", "Ira"][i]} Sample`,
      email: `enquiry${i}@sample.searchcraft.invalid`,
      company: `Sample Commerce ${i + 1}`,
      monthlyVolume: ["100–500", "500–1000", "1000+"][i % 3],
      businessModel: "D2C",
      subject: "Sample shipping partnership enquiry",
      message: "Synthetic enquiry to demonstrate lead follow-up.",
      status: ["new", "in_progress", "resolved"][i % 3],
    });
  await OperationalSetting.updateOne(
    { kind: "general" },
    {
      $setOnInsert: {
        kind: "general",
        revision: 1,
        value: {
          companyName: "SearchCraft",
          website: "https://searchcraftdigital.com/",
          email: "",
          phone: "",
          address: "",
          gstin: "",
        },
      },
    },
    { upsert: true },
  );
  await OperationalSetting.updateOne(
    { kind: "dimensions" },
    {
      $setOnInsert: {
        kind: "dimensions",
        revision: 1,
        value: {
          rows: [
            {
              name: "Small parcel",
              length: 20,
              breadth: 15,
              height: 10,
              weight: 500,
            },
            {
              name: "Medium box",
              length: 30,
              breadth: 25,
              height: 15,
              weight: 1500,
            },
          ],
        },
      },
    },
    { upsert: true },
  );
  console.log("SearchCraft sample seed complete:", JSON.stringify(counts));
} finally {
  await mongoose.disconnect();
}
