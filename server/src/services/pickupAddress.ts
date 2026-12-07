import {
  PickupAddress,
  type IPickupAddress,
} from "../models/PickupAddress.js";
import { EkartProvider } from "./providers/EkartProvider.js";
import { DelhiveryProvider } from "./providers/DelhiveryProvider.js";
import { ShipexProvider } from "./providers/ShipexProvider.js";
import logger from "../config/logger.js";
import { AppError } from "../utils/AppError.js";
import { isGstVerificationConfigured } from "../config/gst.js";
import { verifyActiveGst } from "./gstVerification.js";


// ── Custom Error ──

export class PickupAddressError extends AppError {
  constructor(status: number, message: string) {
    super(status, message);
    this.name = "PickupAddressError";
  }
}

// ── DTO helper ──

export interface PickupAddressListItem {
  id: string;
  nickname: string;
  delhiveryWarehouseName?: string;
  contactName: string;
  phone: string;
  email: string;
  role: string;
  landmark?: string;
  addressLine1: string;
  addressLine2?: string;
  city: string;
  state: string;
  country: string;
  pincode: string;
  gstNumber?: string;
  gstVerification?: Record<string, unknown>;
  isPrimary: boolean;
  addressType: string;
  isSameAsRto: boolean;
  rtoAddress?: Record<string, unknown>;
  latitude?: number;
  longitude?: number;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

function toListItem(doc: IPickupAddress): PickupAddressListItem {
  const item: PickupAddressListItem = {
    id: doc._id.toString(),
    nickname: doc.nickname,
    ...(doc.delhiveryWarehouseName ? { delhiveryWarehouseName: doc.delhiveryWarehouseName } : {}),
    contactName: doc.contactName,
    phone: doc.phone,
    email: doc.email,
    role: doc.role,
    addressLine1: doc.addressLine1,
    city: doc.city,
    state: doc.state,
    country: doc.country,
    pincode: doc.pincode,
    isPrimary: doc.isPrimary,
    addressType: doc.addressType,
    isSameAsRto: doc.isSameAsRto,
    isActive: doc.isActive,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };

  if (doc.landmark) item.landmark = doc.landmark;
  if (doc.addressLine2) item.addressLine2 = doc.addressLine2;
  if (doc.gstNumber) item.gstNumber = doc.gstNumber;
  if (doc.gstVerification) {
    item.gstVerification = (doc.gstVerification as any).toObject?.() ?? doc.gstVerification;
  }
  if (doc.latitude != null) item.latitude = doc.latitude;
  if (doc.longitude != null) item.longitude = doc.longitude;
  if (doc.rtoAddress) item.rtoAddress = (doc.rtoAddress as any).toObject?.() ?? doc.rtoAddress;

  return item;
}

async function addGstVerification(data: Record<string, any>, current?: IPickupAddress) {
  const next = { ...data };
  delete next.gstVerification;
  const hasMainGst = Object.prototype.hasOwnProperty.call(next, "gstNumber");
  const mainGst = hasMainGst ? String(next.gstNumber || "").trim().toUpperCase() : undefined;

  if (hasMainGst) {
    next.gstNumber = mainGst || undefined;
    if (!mainGst) {
      next.gstVerification = { status: "skipped", message: "GSTIN was not provided." };
    } else if (!isGstVerificationConfigured()) {
      throw new PickupAddressError(503, "GST verification is not configured");
    } else if (mainGst !== current?.gstNumber || current?.gstVerification?.status !== "verified") {
      const { verification } = await verifyActiveGst(mainGst);
      next.gstVerification = {
        status: verification.status,
        legalName: verification.legalName,
        tradeName: verification.tradeName,
        taxpayerStatus: verification.taxpayerStatus,
        verifiedAt: new Date(verification.verifiedAt),
        message: "GSTIN verified",
      };
    }
  }

  if (next.isSameAsRto !== true && next.rtoAddress) {
    const rto = { ...next.rtoAddress };
    delete rto.gstVerification;
    const hasRtoGst = Object.prototype.hasOwnProperty.call(rto, "gstNumber");
    const rtoGst = hasRtoGst ? String(rto.gstNumber || "").trim().toUpperCase() : undefined;
    if (hasRtoGst) {
      rto.gstNumber = rtoGst || undefined;
      if (!rtoGst) {
        rto.gstVerification = { status: "skipped", message: "GSTIN was not provided." };
      } else if (!isGstVerificationConfigured()) {
        throw new PickupAddressError(503, "GST verification is not configured");
      } else if (
        rtoGst !== current?.rtoAddress?.gstNumber ||
        current?.rtoAddress?.gstVerification?.status !== "verified"
      ) {
        const { verification } = await verifyActiveGst(rtoGst);
        rto.gstVerification = {
          status: verification.status,
          legalName: verification.legalName,
          tradeName: verification.tradeName,
          taxpayerStatus: verification.taxpayerStatus,
          verifiedAt: new Date(verification.verifiedAt),
          message: "GSTIN verified",
        };
      } else {
        rto.gstVerification = current.rtoAddress.gstVerification;
      }
    }
    next.rtoAddress = rto;
  }

  return next;
}

// ── Public API ──

export async function listAddresses(
  userId: string,
): Promise<PickupAddressListItem[]> {
  const docs = await PickupAddress.find({ userId, isActive: true })
    .sort({ isPrimary: -1, createdAt: 1 })
    .select("-__v");

  return docs.map(toListItem);
}

export async function getAddress(
  userId: string,
  addressId: string,
): Promise<PickupAddressListItem> {
  const doc = await PickupAddress.findOne({
    _id: addressId,
    userId,
    isActive: true,
  }).select("-__v");

  if (!doc) throw new PickupAddressError(404, "Address not found");
  return toListItem(doc);
}

export async function createAddress(
  userId: string,
  data: Omit<IPickupAddress, "_id" | "userId" | "isPrimary" | "isActive" | "createdAt" | "updatedAt">,
): Promise<PickupAddressListItem> {
  // Auto-set as primary if this is the user's first address
  const existingCount = await PickupAddress.countDocuments({
    userId,
    isActive: true,
  });
  const isPrimary = existingCount === 0;

  const verifiedData = await addGstVerification(data as unknown as Record<string, any>);
  const doc = await PickupAddress.create({
    ...verifiedData,
    userId,
    addressType: "pickup",
    isPrimary,
    isActive: true,
  });

  const ekartProvider = new EkartProvider();

  // Fire-and-forget: register address on Ekart portal
  ekartProvider.registerPickupAddress({
    alias: doc.nickname,
    phone: doc.phone,
    addressLine1: doc.addressLine1,
    addressLine2: doc.addressLine2,
    pincode: doc.pincode,
    city: doc.city,
    state: doc.state,
    country: doc.country,
    latitude: doc.latitude,
    longitude: doc.longitude,
  }).catch((err) => logger.warn(`[PickupAddress] Ekart sync failed for "${doc.nickname}": ${err?.message}`));

  // Fire-and-forget: register address on Delhivery portal
  const delhiveryProvider = new DelhiveryProvider();
  const warehouseAddress = [doc.addressLine1, doc.addressLine2].filter(Boolean).join(", ");
  const returnAddress = doc.isSameAsRto || !doc.rtoAddress
    ? {
        address: warehouseAddress,
        pin: doc.pincode,
        city: doc.city,
        state: doc.state,
        country: doc.country,
      }
    : {
        address: [doc.rtoAddress.addressLine1, doc.rtoAddress.addressLine2].filter(Boolean).join(", "),
        pin: doc.rtoAddress.pincode,
        city: doc.rtoAddress.city,
        state: doc.rtoAddress.state,
        country: doc.rtoAddress.country,
      };
  delhiveryProvider.registerPickupAddress({
    name: doc.nickname,
    phone: doc.phone,
    email: doc.email,
    address: warehouseAddress,
    pin: doc.pincode,
    city: doc.city,
    state: doc.state,
    country: doc.country,
    registeredName: process.env.DELHIVERY_REGISTERED_NAME,
    returnAddress: returnAddress.address,
    returnPin: returnAddress.pin,
    returnCity: returnAddress.city,
    returnState: returnAddress.state,
    returnCountry: returnAddress.country,
  }).then((result) => {
    if (result.success) {
      PickupAddress.updateOne({ _id: doc._id }, { $set: { delhiveryWarehouseName: doc.nickname } })
        .catch((err) => logger.warn(`[PickupAddress] Could not save delhiveryWarehouseName: ${err?.message}`));
    } else {
      logger.warn(`[PickupAddress] Delhivery sync failed for "${doc.nickname}": ${result.error}`);
    }
  }).catch((err) => logger.warn(`[PickupAddress] Delhivery sync failed for "${doc.nickname}": ${err?.message}`));

  // Fire-and-forget: register address on ShipEx portal
  const shipexProvider = new ShipexProvider();
  shipexProvider.registerPickupAddress({
    contactName: doc.contactName,
    email: doc.email,
    phone: doc.phone,
    address: [doc.addressLine1, doc.addressLine2].filter(Boolean).join(", "),
    pincode: doc.pincode,
    city: doc.city,
    state: doc.state,
  }).catch((err) => logger.warn(`[PickupAddress] ShipEx sync failed for "${doc.nickname}": ${err?.message}`));

  return toListItem(doc);
}

export async function updateAddress(
  userId: string,
  addressId: string,
  data: Partial<IPickupAddress>,
): Promise<PickupAddressListItem> {
  // Prevent changing ownership or primary via update
  const { userId: _u, isPrimary: _p, isActive: _a, ...updateData } = data as any;

  const current = await PickupAddress.findOne({ _id: addressId, userId, isActive: true });
  if (!current) throw new PickupAddressError(404, "Address not found");
  const verifiedData = await addGstVerification(updateData, current);

  const doc = await PickupAddress.findOneAndUpdate(
    { _id: addressId, userId, isActive: true },
    { $set: verifiedData },
    { new: true, runValidators: true },
  ).select("-__v");

  if (!doc) throw new PickupAddressError(404, "Address not found");
  return toListItem(doc);
}

export async function deleteAddress(
  userId: string,
  addressId: string,
): Promise<void> {
  const doc = await PickupAddress.findOne({
    _id: addressId,
    userId,
    isActive: true,
  });

  if (!doc) throw new PickupAddressError(404, "Address not found");

  // Soft delete
  doc.isActive = false;
  doc.isPrimary = false;
  await doc.save();

  // If was primary, reassign to oldest remaining
  if (doc.isPrimary === false) {
    const oldest = await PickupAddress.findOne({
      userId,
      isActive: true,
      _id: { $ne: addressId },
    }).sort({ createdAt: 1 });

    if (oldest) {
      oldest.isPrimary = true;
      await oldest.save();
    }
  }
}

export async function setPrimary(
  userId: string,
  addressId: string,
): Promise<PickupAddressListItem> {
  const doc = await PickupAddress.findOne({
    _id: addressId,
    userId,
    isActive: true,
  });

  if (!doc) throw new PickupAddressError(404, "Address not found");

  // Unset current primary
  await PickupAddress.updateMany(
    { userId, isPrimary: true },
    { $set: { isPrimary: false } },
  );

  // Set new primary
  doc.isPrimary = true;
  await doc.save();

  return toListItem(doc);
}
