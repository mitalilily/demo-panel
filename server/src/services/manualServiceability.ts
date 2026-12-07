import mongoose from "mongoose";
import { Courier } from "../models/Courier.js";
import { Location } from "../models/Location.js";
import { B2cZone } from "../models/B2cZone.js";
import { B2cPricing } from "../models/B2cPricing.js";
import { SellerB2cPricing } from "../models/SellerB2cPricing.js";
import {
  ManualCourierPincode
} from "../models/ManualCourierPincode.js";
import { determineB2CZone } from "../utils/determineB2CZone.js";
import { calculateCodCharges, calculateTaxCharges } from "./b2cPricing.js";
import type { Pagination } from "../types/index.js";
import { AppError } from "../utils/AppError.js";

// ── Error class ──

export class ManualServiceabilityError extends AppError {
  constructor(status: number, message: string) {
    super(status, message);
    this.name = "ManualServiceabilityError";
  }
}

// ── Helpers ──

async function assertManualCourier(courierId: string) {
  const courier = await Courier.findById(courierId);
  if (!courier) throw new ManualServiceabilityError(404, "Courier not found");
  if (courier.courierType !== "manual")
    throw new ManualServiceabilityError(
      400,
      "Only manual couriers are supported",
    );
  return courier;
}

// ── Pincode CRUD ──

export async function listManualPincodes(opts: {
  courierId: string;
  search?: string;
  state?: string;
  isActive?: string;
  page?: number;
  limit?: number;
}) {
  const page = opts.page ?? 1;
  const limit = opts.limit ?? 50;
  const skip = (page - 1) * limit;
  const filter: Record<string, unknown> = { courier: opts.courierId };

  if (opts.state) filter.state = opts.state;
  if (opts.isActive === "true") filter.isActive = true;
  else if (opts.isActive === "false") filter.isActive = false;

  if (opts.search) {
    const regex = { $regex: opts.search, $options: "i" };
    filter.$or = [{ pincode: regex }, { city: regex }, { state: regex }];
  }

  const [total, docs] = await Promise.all([
    ManualCourierPincode.countDocuments(filter),
    ManualCourierPincode.find(filter)
      .sort({ pincode: 1 })
      .skip(skip)
      .limit(limit)
      .select("-__v"),
  ]);

  return {
    pincodes: docs,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit) || 1,
    } as Pagination,
  };
}

export async function addSinglePincode(data: {
  courierId: string;
  pincode: string;
}) {
  await assertManualCourier(data.courierId);

  // Look up city/state from locations
  const loc = await Location.findOne({ pincode: data.pincode });

  try {
    const doc = await ManualCourierPincode.create({
      courier: data.courierId,
      pincode: data.pincode,
      city: loc?.city ?? "",
      state: loc?.state ?? "",
    });
    return doc;
  } catch (err: unknown) {
    if (
      err &&
      typeof err === "object" &&
      "code" in err &&
      (err as { code: number }).code === 11000
    ) {
      throw new ManualServiceabilityError(
        409,
        "Pincode already exists for this courier",
      );
    }
    throw err;
  }
}

export async function bulkImportPincodes(data: {
  courierId: string;
  entries: { pincode: string }[];
}) {
  await assertManualCourier(data.courierId);

  // Resolve pincodes to city/state
  const pincodeList = data.entries.map((e) => e.pincode);
  const locations = await Location.find({ pincode: { $in: pincodeList } });
  const locMap = new Map(locations.map((l) => [l.pincode, l]));

  const batchId = new mongoose.Types.ObjectId().toString();
  const ops: {
    updateOne: {
      filter: Record<string, unknown>;
      update: Record<string, unknown>;
      upsert: boolean;
    };
  }[] = [];

  for (const entry of data.entries) {
    const loc = locMap.get(entry.pincode);
    ops.push({
      updateOne: {
        filter: { courier: data.courierId, pincode: entry.pincode },
        update: {
          $set: {
            city: loc?.city ?? "",
            state: loc?.state ?? "",
            importBatch: batchId,
            isActive: true,
          },
        },
        upsert: true,
      },
    });
  }

  let inserted = 0;
  let updated = 0;
  if (ops.length > 0) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const result = await ManualCourierPincode.bulkWrite(ops as any, { ordered: false });
    inserted = result.upsertedCount;
    updated = result.modifiedCount;
  }

  return { batchId, inserted, updated, total: ops.length };
}

export async function deletePincode(id: string) {
  const doc = await ManualCourierPincode.findByIdAndDelete(id);
  if (!doc) throw new ManualServiceabilityError(404, "Pincode not found");
}

export async function togglePincode(id: string) {
  const doc = await ManualCourierPincode.findById(id);
  if (!doc) throw new ManualServiceabilityError(404, "Pincode not found");
  doc.isActive = !doc.isActive;
  await doc.save();
  return doc;
}

export async function rollbackBatch(batchId: string) {
  const result = await ManualCourierPincode.deleteMany({ importBatch: batchId });
  return { deleted: result.deletedCount };
}

// ── Order creation helpers ──

export async function checkManualServiceability(
  courierId: string,
  destinationPincode: string,
) {
  const pincodeDoc = await ManualCourierPincode.findOne({
    courier: courierId,
    pincode: destinationPincode,
    isActive: true,
  });

  if (!pincodeDoc) return null;
  return pincodeDoc;
}

// ── Manual Order Creation ──

export async function createManualOrder(data: {
  userId: string;
  courierId: string;
  paymentType: "prepaid" | "cod";
  orderAmount: number;
  codAmount?: number;
  weight: number;
  length: number;
  breadth: number;
  height: number;
  products: { name: string; unitPrice: number; quantity: number }[];
  deliveryAddress: {
    contactName: string;
    phone: string;
    email?: string;
    addressLine1: string;
    addressLine2?: string;
    city: string;
    state: string;
    pincode: string;
    country?: string;
  };
  pickupAddressId: string;
  preferredPickupDate: string;
  preferredPickupTime: string;
  manualRateOverride?: number;
}) {
  const courier = await assertManualCourier(data.courierId);

  // 1. Check pincode serviceability
  const pincodeDoc = await checkManualServiceability(
    data.courierId,
    data.deliveryAddress.pincode,
  );
  if (!pincodeDoc) {
    throw new ManualServiceabilityError(
      400,
      `Pincode ${data.deliveryAddress.pincode} is not serviceable by this courier`,
    );
  }

  // 2. Determine zone from origin (pickup address) and destination
  const { PickupAddress } = await import("../models/PickupAddress.js");
  const pickupAddr = await PickupAddress.findById(data.pickupAddressId);
  if (!pickupAddr) {
    throw new ManualServiceabilityError(404, "Pickup address not found");
  }

  const [originLoc, destLoc] = await Promise.all([
    Location.findOne({ pincode: pickupAddr.pincode, isActive: true }),
    Location.findOne({ pincode: data.deliveryAddress.pincode, isActive: true }),
  ]);

  if (!originLoc) {
    throw new ManualServiceabilityError(400, `Origin pincode ${pickupAddr.pincode} not found in coverage`);
  }
  if (!destLoc) {
    throw new ManualServiceabilityError(400, `Destination pincode ${data.deliveryAddress.pincode} not found in coverage`);
  }

  const zoneCode = determineB2CZone(originLoc, destLoc);
  const zone = await B2cZone.findOne({ code: zoneCode, isActive: true });
  if (!zone) {
    throw new ManualServiceabilityError(400, `Zone ${zoneCode} is not active`);
  }

  // 3. Compute volumetric / chargeable weight
  const volWeight = (data.length * data.breadth * data.height) / 5000;
  const chargeableWeight = Math.max(data.weight, Math.ceil(volWeight));

  // 4. Look up rate from B2cPricing using the user's actual plan
  //    (or their own custom pricing when they are on the custom plan)
  const { resolveSellerPricingSource } = await import("./sellerPricing.js");
  const pricingSource = await resolveSellerPricingSource(data.userId);

  let freightCharge = data.manualRateOverride ?? 0;
  let rtoCharge = 0;
  let codCharges = 0;
  let otherCharges = 0;

  if (!data.manualRateOverride) {
    const pricingFilter = {
      courier: data.courierId,
      isActive: { $ne: false },
      "zoneRates.zone": zone._id,
    };
    const pricing = pricingSource.custom
      ? await SellerB2cPricing.findOne({ ...pricingFilter, user: data.userId }).lean()
      : await B2cPricing.findOne({ ...pricingFilter, plan: pricingSource.plan }).lean();

    if (!pricing) {
      throw new ManualServiceabilityError(
        400,
        `No pricing configured for zone ${zoneCode}`,
      );
    }

    const zoneRate = pricing.zoneRates.find(
      (zr) => zr.zone.toString() === zone._id.toString(),
    );
    if (!zoneRate) {
      throw new ManualServiceabilityError(
        400,
        `No rate configured for zone ${zoneCode}`,
      );
    }

    // Inclusive upper bound so a boundary weight (e.g. exactly 500 g) falls
    // into the lower slab — matches the "0 to 500" mental model.
    const slabIndex = pricing.weightSlabs.findIndex(
      (s) =>
        chargeableWeight >= s.minWeight &&
        (s.maxWeight === null || chargeableWeight <= s.maxWeight),
    );
    if (slabIndex === -1) {
      throw new ManualServiceabilityError(
        400,
        `Chargeable weight ${chargeableWeight}g does not match any configured weight slab`,
      );
    }
    const slabRate = zoneRate.slabRates[slabIndex];
    if (!slabRate) {
      throw new ManualServiceabilityError(
        400,
        `Slab rate not configured for zone ${zoneCode}`,
      );
    }
    freightCharge = slabRate.forward;
    rtoCharge = slabRate.rto;
    otherCharges = pricing.otherCharges;
    codCharges = calculateCodCharges(data.paymentType, slabRate.codCharges, slabRate.codPercent, data.orderAmount);
  }

  const taxCharges = calculateTaxCharges(freightCharge + codCharges + otherCharges);
  const totalCharge = freightCharge + codCharges + otherCharges + taxCharges;

  // 5. Generate order ID and AWB
  const orderId = `MO-${Date.now()}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
  const awb = `MAN${Date.now()}${Math.random().toString(36).slice(2, 6).toUpperCase()}`;

  // 6. Create order
  const { Order } = await import("../models/Order.js");

  const order = await Order.create({
    userId: data.userId,
    orderId,
    orderDate: new Date().toISOString().split("T")[0],
    orderType: "B2C",
    paymentType: data.paymentType,
    status: "created",
    courierId: data.courierId,
    serviceProvider: courier.serviceProvider,
    awb,
    pickupAddressId: data.pickupAddressId,
    deliveryAddress: {
      ...data.deliveryAddress,
      country: data.deliveryAddress.country ?? "India",
    },
    weight: data.weight,
    length: data.length,
    breadth: data.breadth,
    height: data.height,
    chargeableWeight,
    products: data.products,
    orderAmount: data.orderAmount,
    codAmount: data.paymentType === "cod" ? (data.codAmount ?? data.orderAmount) : 0,
    rate: {
      forward: freightCharge,
      rto: rtoCharge,
      codCharges,
      otherCharges,
      taxCharges,
      freightCharge,
      totalCharge,
      zone: zoneCode,
    },
    preferredPickupDate: data.preferredPickupDate,
    preferredPickupTime: data.preferredPickupTime,
  });

  return order;
}

// ── User pickup addresses helper ──

export async function getUserPickupAddresses(userId: string) {
  const { PickupAddress } = await import("../models/PickupAddress.js");
  const addresses = await PickupAddress.find({ userId, isActive: true })
    .select("nickname contactName phone addressLine1 city state pincode isPrimary")
    .sort({ isPrimary: -1 });
  return addresses;
}

// ── Distinct states for filter ──

export async function getManualPincodeStates(courierId: string) {
  const states = await ManualCourierPincode.distinct("state", {
    courier: courierId,
    state: { $ne: "" },
  });
  return states.sort();
}
