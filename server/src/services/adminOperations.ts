import mongoose from "mongoose";
import {
  Recipient,
  PickupRequest,
  ContactEnquiry,
  RechargeRequest,
} from "../models/AdminOperations.js";
import { PickupAddress } from "../models/PickupAddress.js";
import { User, UserRole } from "../models/User.js";
import { Order } from "../models/Order.js";
import { Courier } from "../models/Courier.js";
import { Wallet } from "../models/Wallet.js";
import {
  WalletTransaction,
  TransactionType,
} from "../models/WalletTransaction.js";
import { AppError } from "../utils/AppError.js";
import {
  getProviderForOrder,
  DelhiveryProvider,
  DelhiveryB2bProvider,
} from "./providers/index.js";

export const operationModels = {
  recipients: Recipient,
  warehouses: PickupAddress,
  pickups: PickupRequest,
  enquiries: ContactEnquiry,
  recharges: RechargeRequest,
};
export type OperationResource = keyof typeof operationModels;
export function objectId(value: unknown, label = "Record") {
  if (typeof value !== "string" || !/^[a-f\d]{24}$/i.test(value))
    throw new AppError(400, `${label} ID is invalid`);
  return new mongoose.Types.ObjectId(value);
}
export function cleanText(
  value: unknown,
  label: string,
  required = false,
  max = 250,
): string {
  if (value == null && !required) return "";
  if (
    typeof value !== "string" ||
    (required && !value.trim()) ||
    value.length > max
  )
    throw new AppError(400, `${label} is invalid`);
  return value.trim();
}
export function positiveNumber(
  value: unknown,
  label: string,
  min = 0,
  max = 1000000,
) {
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    value < min ||
    value > max
  )
    throw new AppError(400, `${label} must be between ${min} and ${max}`);
  return value;
}
export function bool(value: unknown, fallback = true) {
  if (value === undefined) return fallback;
  if (typeof value !== "boolean") throw new AppError(400, "Expected a boolean");
  return value;
}
function phone(value: unknown, required = true) {
  const result = cleanText(value, "Phone", required, 20);
  if (result && !/^\+?[\d ()-]{10,20}$/.test(result))
    throw new AppError(400, "Enter a valid phone number");
  return result;
}
function email(value: unknown, required = false) {
  const result = cleanText(value, "Email", required);
  if (result && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(result))
    throw new AppError(400, "Enter a valid email address");
  return result.toLowerCase();
}
function location(input: any) {
  if (!input || typeof input !== "object")
    throw new AppError(400, "Address is required");
  const country = cleanText(input.country || "India", "Country", true, 80);
  const pincode = cleanText(input.pincode, "Pincode", true, 12);
  if (country.toLowerCase() === "india" && !/^[1-9]\d{5}$/.test(pincode))
    throw new AppError(400, "A valid six digit pincode is required");
  return {
    addressLine1: cleanText(input.addressLine1, "Address", true),
    addressLine2: cleanText(input.addressLine2, "Address line 2"),
    city: cleanText(input.city, "City", true),
    state: cleanText(input.state, "State", true),
    country,
    pincode,
  };
}
export async function assertSeller(userId: unknown) {
  const id = objectId(userId, "Seller");
  const exists = await User.exists({
    _id: id,
    role: UserRole.USER,
    isActive: true,
  });
  if (!exists) throw new AppError(400, "An active seller is required");
  return id;
}
export async function operationPayload(
  resource: OperationResource,
  input: any,
  userId?: mongoose.Types.ObjectId,
) {
  if (!input || typeof input !== "object" || Array.isArray(input))
    throw new AppError(400, "Invalid request body");
  if (resource === "recipients") {
    if (
      !Array.isArray(input.addresses) ||
      input.addresses.length < 1 ||
      input.addresses.length > 10
    )
      throw new AppError(400, "Provide 1–10 recipient addresses");
    return {
      userId,
      firstName: cleanText(input.firstName, "First name", true, 100),
      lastName: cleanText(input.lastName, "Last name", false, 100),
      phone: phone(input.phone),
      alternatePhone: phone(input.alternatePhone, false),
      email: email(input.email),
      gstNumber: cleanText(input.gstNumber, "GST number", false, 15),
      addresses: input.addresses.map(location),
      isActive: bool(input.isActive),
    };
  }
  if (resource === "warehouses")
    return {
      userId,
      ...location(input),
      nickname: cleanText(input.nickname, "Warehouse name", true, 100),
      contactName: cleanText(input.contactName, "Contact name", true, 100),
      phone: phone(input.phone),
      email: email(input.email, true),
      role: "warehouse_manager",
      isSameAsRto: true,
      isActive: bool(input.isActive),
      gstNumber: cleanText(input.gstNumber, "GST number", false, 15),
    };
  if (resource === "enquiries")
    return {
      name: cleanText(input.name, "Name", true),
      email: email(input.email, true),
      phone: phone(input.phone, false),
      company: cleanText(input.company, "Company"),
      monthlyVolume: cleanText(input.monthlyVolume, "Monthly volume"),
      businessModel: cleanText(input.businessModel, "Business model"),
      subject: cleanText(input.subject, "Subject"),
      message: cleanText(input.message, "Message", true, 10000),
      status: "new",
    };
  if (resource === "recharges")
    return {
      userId,
      amount:
        Math.round(positiveNumber(input.amount, "Amount", 1, 500000) * 100) /
        100,
      reference: cleanText(
        input.reference,
        "UTR / payment reference",
        true,
        100,
      ).toUpperCase(),
      notes: cleanText(input.notes, "Notes", false, 2000),
      status: "pending",
    };
  if (await User.exists({ _id: userId, isDemoData: true }))
    throw new AppError(
      409,
      "Sample accounts cannot request live courier pickups",
    );
  const warehouseId = objectId(input.warehouseId, "Warehouse"),
    courierId = objectId(input.courierId, "Courier");
  if (
    !Array.isArray(input.orderIds) ||
    input.orderIds.length < 1 ||
    input.orderIds.length > 500
  )
    throw new AppError(400, "Select 1–500 booked shipments");
  const orderIds = [...new Set(input.orderIds as string[])].map((id) =>
    objectId(id, "Order"),
  );
  const [warehouse, courier, count] = await Promise.all([
    PickupAddress.findOne({ _id: warehouseId, userId, isActive: true }).lean(),
    Courier.findOne({ _id: courierId, isEnabled: true }).lean(),
    Order.countDocuments({
      _id: { $in: orderIds },
      userId,
      pickupAddressId: warehouseId,
      courierId,
      status: "booked",
      awb: { $type: "string", $ne: "" },
    }),
  ]);
  if (!warehouse || !courier || count !== orderIds.length)
    throw new AppError(
      400,
      "Shipments must be booked with the selected seller, warehouse and courier",
    );
  if (
    (await Order.distinct("orderType", { _id: { $in: orderIds }, userId }))
      .length > 1
  )
    throw new AppError(
      400,
      "Create separate pickup requests for B2C and B2B shipments",
    );
  const pickupDate = cleanText(input.pickupDate, "Pickup date", true, 10),
    pickupTime = cleanText(input.pickupTime, "Pickup time", true, 5);
  const today = new Date().toLocaleDateString("en-CA", {
    timeZone: "Asia/Kolkata",
  });
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(pickupDate) ||
    !Number.isFinite(Date.parse(pickupDate)) ||
    new Date(pickupDate).toISOString().slice(0, 10) !== pickupDate ||
    pickupDate < today ||
    !/^([01]\d|2[0-3]):[0-5]\d$/.test(pickupTime)
  )
    throw new AppError(400, "Select a valid future pickup date and time");
  const packageCount = positiveNumber(
    input.packageCount,
    "Package count",
    1,
    5000,
  );
  if (!Number.isInteger(packageCount))
    throw new AppError(400, "Package count must be a whole number");
  return {
    userId,
    warehouseId,
    courierId,
    orderIds,
    pickupDate,
    pickupTime,
    packageCount,
    status: "open",
  };
}

/** Wallet receipt and balance change are a single Mongo write. Retrying after any
 * process interruption finishes the ledger/review without crediting twice. */
export async function reviewRecharge(
  id: string,
  decision: "paid" | "rejected",
  adminId: string,
  note: string,
) {
  if (!["paid", "rejected"].includes(decision))
    throw new AppError(400, "Invalid review decision");
  if (decision === "rejected" && !note)
    throw new AppError(400, "Explain the rejection");
  const request = await RechargeRequest.findById(id);
  if (!request) throw new AppError(404, "Recharge request not found");
  if (request.status === decision) return request;
  if (
    request.status === "paid" ||
    request.status === "rejected" ||
    (request.status === "approving" && decision !== "paid")
  )
    throw new AppError(409, "This request has already been reviewed");
  const claimed = await RechargeRequest.findOneAndUpdate(
    {
      _id: id,
      status:
        decision === "paid" ? { $in: ["pending", "approving"] } : "pending",
    },
    {
      $set: {
        status: decision === "paid" ? "approving" : "rejected",
        reviewedBy: objectId(adminId),
        reviewNote: note,
        reviewedAt: new Date(),
      },
    },
    { new: true },
  );
  if (!claimed)
    throw new AppError(409, "Another reviewer changed this request");
  if (decision === "rejected") return claimed;
  let wallet = await Wallet.findOne({ userId: request.userId });
  if (!wallet) {
    try {
      wallet = await Wallet.create({ userId: request.userId });
    } catch (error: any) {
      if (error.code !== 11000) throw error;
      wallet = await Wallet.findOne({ userId: request.userId });
    }
  }
  if (!wallet) throw new AppError(500, "Wallet could not be opened");
  const receipt = `recharge:${id}`;
  await Wallet.updateOne(
    { _id: wallet._id, appliedRechargeIds: { $ne: receipt } },
    {
      $inc: { balance: request.amount },
      $addToSet: { appliedRechargeIds: receipt },
    },
  );
  await WalletTransaction.updateOne(
    { transactionId: receipt },
    {
      $setOnInsert: {
        walletId: wallet._id,
        transactionId: receipt,
        amount: request.amount,
        currency: "INR",
        type: TransactionType.CREDIT,
        reason: "Approved bank recharge",
        ref: receipt,
        meta: { rechargeId: id, paymentReference: request.reference },
      },
    },
    { upsert: true },
  );
  return RechargeRequest.findOneAndUpdate(
    { _id: id, status: "approving" },
    { $set: { status: "paid" } },
    { new: true },
  );
}

export async function dispatchPickup(id: string) {
  const existing = await PickupRequest.findById(id).select("userId").lean();
  if (
    existing &&
    (await User.exists({ _id: existing.userId, isDemoData: true }))
  )
    throw new AppError(
      409,
      "Sample pickup requests cannot be dispatched to live couriers.",
    );
  const request = await PickupRequest.findOneAndUpdate(
    { _id: id, status: "open" },
    { $set: { status: "dispatching", dispatchedAt: new Date() } },
    { new: true },
  );
  if (!request)
    throw new AppError(
      409,
      "This request has already been dispatched or closed",
    );
  const warehouse = await PickupAddress.findOne({
    _id: request.warehouseId,
    userId: request.userId,
    isActive: true,
  }).lean();
  const courier = await Courier.findById(request.courierId).lean();
  const orders = await Order.find({
    _id: { $in: request.orderIds },
    userId: request.userId,
    status: "booked",
  }).lean();
  if (
    !warehouse ||
    !courier ||
    !courier.isEnabled ||
    orders.length !== request.orderIds.length ||
    new Set(orders.map((order) => order.orderType)).size > 1
  ) {
    await PickupRequest.updateOne(
      { _id: id },
      {
        $set: {
          status: "failed",
          reviewNote: "Warehouse, courier or shipment is no longer eligible",
        },
      },
    );
    throw new AppError(409, "Pickup eligibility changed; review the request");
  }
  const results = [];
  const warehouseResults = new Map<
    string,
    { success: boolean; error?: string }
  >();
  for (const order of orders) {
    const provider = getProviderForOrder(
      courier.serviceProvider,
      order.orderType,
    );
    try {
      if (!provider)
        throw new Error("No pickup integration configured for this courier");
      // An inherited no-op method must never be reported as a dispatched pickup.
      const { BaseProvider } = await import("./providers/BaseProvider.js");
      if (provider.requestPickup === BaseProvider.prototype.requestPickup)
        throw new Error(
          "This courier schedules pickup during booking and has no separate pickup API",
        );
      const warehouseScope =
        provider instanceof DelhiveryProvider ||
        provider instanceof DelhiveryB2bProvider;
      const cached = warehouseScope
        ? warehouseResults.get(order.orderType)
        : undefined;
      const result =
        cached ||
        (await provider.requestPickup(order.awb!, {
          pickupDate: request.pickupDate,
          pickupTime: request.pickupTime,
          pickupLocation:
            warehouse.delhiveryWarehouseName || warehouse.nickname,
          expectedPackageCount: request.packageCount,
        }));
      if (warehouseScope && !cached)
        warehouseResults.set(order.orderType, result);
      results.push({ orderId: String(order._id), awb: order.awb, ...result });
    } catch (error) {
      results.push({
        orderId: String(order._id),
        awb: order.awb,
        success: false,
        error: (error as Error).message,
      });
    }
  }
  const count = results.filter((result) => result.success).length;
  return PickupRequest.findByIdAndUpdate(
    id,
    {
      $set: {
        status:
          count === results.length ? "requested" : count ? "partial" : "failed",
        providerResult: results,
      },
    },
    { new: true },
  );
}
