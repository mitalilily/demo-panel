import type { Request, Response } from "express";
import { B2bZone } from "../models/B2bZone.js";
import { B2bPincode } from "../models/B2bPincode.js";
import { B2bZoneRate } from "../models/B2bZoneRate.js";
import { B2bAdditionalCharge } from "../models/B2bAdditionalCharge.js";
import { fetchB2bAvailableCouriers } from "../services/b2bRateCalculation.js";
import { AppError } from "../utils/AppError.js";

// ── ZONES ──

export async function handleListB2bZones(_req: Request, res: Response) {
  const zones = await B2bZone.find().sort({ code: 1 }).lean();
  res.json({ success: true, data: zones });
}

export async function handleCreateB2bZone(req: Request, res: Response) {
  const { code, name, description } = req.body;
  const existing = await B2bZone.findOne({ code: code.toUpperCase() });
  if (existing) throw new AppError(400, `Zone with code "${code}" already exists`);

  const zone = await B2bZone.create({ code, name, description });
  res.status(201).json({ success: true, data: zone });
}

export async function handleUpdateB2bZone(req: Request, res: Response) {
  const zone = await B2bZone.findByIdAndUpdate(req.params.id, req.body, { new: true, runValidators: true });
  if (!zone) throw new AppError(404, "Zone not found");
  res.json({ success: true, data: zone });
}

export async function handleDeleteB2bZone(req: Request, res: Response) {
  const zone = await B2bZone.findByIdAndDelete(req.params.id);
  if (!zone) throw new AppError(404, "Zone not found");
  res.json({ success: true, message: "Zone deleted" });
}

export async function handleToggleB2bZone(req: Request, res: Response) {
  const zone = await B2bZone.findById(req.params.id);
  if (!zone) throw new AppError(404, "Zone not found");
  zone.isActive = !zone.isActive;
  await zone.save();
  res.json({ success: true, data: zone });
}

// ── PINCODES ──

export async function handleListB2bPincodes(req: Request, res: Response) {
  const {
    pincode,
    zone,
    courier,
    serviceProvider,
    isOda,
    isRemote,
    isCsd,
    isMall,
    isSez,
    isAirport,
    isHighSecurity,
  } = req.query;
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(500, Math.max(1, Number(req.query.limit) || 50));

  const filter: Record<string, unknown> = {};
  if (pincode) filter.pincode = pincode;
  if (zone) filter.zone = zone;
  if (courier) filter.courier = courier;
  if (serviceProvider) filter.serviceProvider = serviceProvider;
  if (isOda === "true") filter["flags.isOda"] = true;
  if (isRemote === "true") filter["flags.isRemote"] = true;
  if (isCsd === "true") filter["flags.isCsd"] = true;
  if (isMall === "true") filter["flags.isMall"] = true;
  if (isSez === "true") filter["flags.isSez"] = true;
  if (isAirport === "true") filter["flags.isAirport"] = true;
  if (isHighSecurity === "true") filter["flags.isHighSecurity"] = true;

  const [data, total] = await Promise.all([
    B2bPincode.find(filter)
      .populate("zone", "code name")
      .populate("courier", "name serviceProvider")
      .sort({ pincode: 1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    B2bPincode.countDocuments(filter),
  ]);

  res.json({
    success: true,
    data,
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  });
}

export async function handleCreateB2bPincode(req: Request, res: Response) {
  const pincode = await B2bPincode.create(req.body);
  res.status(201).json({ success: true, data: pincode });
}

export async function handleUpdateB2bPincode(req: Request, res: Response) {
  const pincode = await B2bPincode.findByIdAndUpdate(req.params.id, req.body, { new: true, runValidators: true });
  if (!pincode) throw new AppError(404, "Pincode not found");
  res.json({ success: true, data: pincode });
}

export async function handleDeleteB2bPincode(req: Request, res: Response) {
  const pincode = await B2bPincode.findByIdAndDelete(req.params.id);
  if (!pincode) throw new AppError(404, "Pincode not found");
  res.json({ success: true, message: "Pincode deleted" });
}

export async function handleBulkImportB2bPincodes(req: Request, res: Response) {
  const { pincodes } = req.body;
  if (!Array.isArray(pincodes) || pincodes.length === 0) {
    throw new AppError(400, "pincodes array is required");
  }

  const result = await B2bPincode.insertMany(pincodes, { ordered: false }).catch((err) => {
    // Return partial success on duplicate key errors
    if (err.code === 11000 && err.insertedDocs) {
      return err.insertedDocs;
    }
    throw err;
  });

  const inserted = Array.isArray(result) ? result.length : 0;
  res.json({ success: true, inserted, total: pincodes.length });
}

// ── ZONE RATES ──

export async function handleListB2bZoneRates(req: Request, res: Response) {
  const { courier, plan, originZone, destinationZone } = req.query;
  const filter: Record<string, unknown> = {};
  if (courier) filter.courier = courier;
  if (plan) filter.plan = plan;
  if (originZone) filter.originZone = originZone;
  if (destinationZone) filter.destinationZone = destinationZone;

  const rates = await B2bZoneRate.find(filter)
    .populate("originZone", "code name")
    .populate("destinationZone", "code name")
    .populate("courier", "name serviceProvider")
    .sort({ plan: 1, "originZone.code": 1, "destinationZone.code": 1 })
    .lean();

  res.json({ success: true, data: rates });
}

export async function handleUpsertB2bZoneRate(req: Request, res: Response) {
  const { plan, courier, originZone, destinationZone, ...rest } = req.body;

  const rate = await B2bZoneRate.findOneAndUpdate(
    { plan, courier, originZone, destinationZone },
    { plan, courier, originZone, destinationZone, ...rest },
    { upsert: true, new: true, runValidators: true },
  );

  res.json({ success: true, data: rate });
}

export async function handleBatchUpsertB2bZoneRates(req: Request, res: Response) {
  const { rates } = req.body;
  if (!Array.isArray(rates) || rates.length === 0) {
    throw new AppError(400, "rates array is required");
  }

  const ops = rates.map((r: Record<string, unknown>) => ({
    updateOne: {
      filter: { plan: r.plan, courier: r.courier, originZone: r.originZone, destinationZone: r.destinationZone } as any,
      update: { $set: r } as any,
      upsert: true,
    },
  }));

  const result = await B2bZoneRate.bulkWrite(ops as any);
  res.json({ success: true, upserted: result.upsertedCount, modified: result.modifiedCount });
}

export async function handleDeleteB2bZoneRate(req: Request, res: Response) {
  const rate = await B2bZoneRate.findByIdAndDelete(req.params.id);
  if (!rate) throw new AppError(404, "Zone rate not found");
  res.json({ success: true, message: "Zone rate deleted" });
}

// ── ADDITIONAL CHARGES ──

export async function handleListB2bAdditionalCharges(req: Request, res: Response) {
  const { courier, plan } = req.query;
  const filter: Record<string, unknown> = {};
  if (courier) filter.courier = courier;
  if (plan) filter.plan = plan;

  const charges = await B2bAdditionalCharge.find(filter)
    .populate("courier", "name serviceProvider")
    .lean();

  res.json({ success: true, data: charges });
}

export async function handleUpsertB2bAdditionalCharges(req: Request, res: Response) {
  const { plan, courier, ...rest } = req.body;

  const charge = await B2bAdditionalCharge.findOneAndUpdate(
    { plan, courier },
    { plan, courier, ...rest },
    { upsert: true, new: true, runValidators: true },
  );

  res.json({ success: true, data: charge });
}

export async function handleDeleteB2bAdditionalCharge(req: Request, res: Response) {
  const charge = await B2bAdditionalCharge.findByIdAndDelete(req.params.id);
  if (!charge) throw new AppError(404, "Additional charge not found");
  res.json({ success: true, message: "Additional charge deleted" });
}

// ── RATE CALCULATOR ──

export async function handleCalculateB2bRate(req: Request, res: Response) {
  const couriers = await fetchB2bAvailableCouriers({
    origin: req.body.origin,
    destination: req.body.destination,
    packages: req.body.packages,
    paymentType: req.body.paymentType,
    orderAmount: Number(req.body.orderAmount),
    plan: req.body.plan,
    declaredValue: req.body.declaredValue ? Number(req.body.declaredValue) : undefined,
    isInsurance: req.body.isInsurance ?? false,
    isTimeSpecificDelivery: req.body.isTimeSpecificDelivery ?? false,
    isHolidayPickup: req.body.isHolidayPickup ?? false,
  });

  res.json({ success: true, data: couriers });
}
