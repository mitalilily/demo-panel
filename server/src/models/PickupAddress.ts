import mongoose, { type Document } from "mongoose";
import { regex } from "../config/regex.js";

// ── Constants ──

export const ADDRESS_ROLES = [
  "warehouse_manager",
  "warehouse_assistant",
  "warehouse_helper",
] as const;

export const ADDRESS_TYPES = ["pickup", "rto"] as const;

export type AddressRole = (typeof ADDRESS_ROLES)[number];
export type AddressType = (typeof ADDRESS_TYPES)[number];

export interface IGstVerification {
  status: "verified" | "failed" | "skipped";
  legalName?: string;
  tradeName?: string;
  taxpayerStatus?: string;
  verifiedAt?: Date;
  message?: string;
}

// ── RTO sub-document interface ──

export interface IRtoAddress {
  contactName: string;
  phone: string;
  email: string;
  role: AddressRole;
  landmark?: string;
  addressLine1: string;
  addressLine2?: string;
  city: string;
  state: string;
  country: string;
  pincode: string;
  gstNumber?: string;
  gstVerification?: IGstVerification;
  latitude?: number;
  longitude?: number;
}

// ── Main document interface ──

export interface IPickupAddress extends Document {
  _id: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  nickname: string;
  /** Exact warehouse name registered on Delhivery's portal. Set automatically on successful registration. May be overridden manually if it differs from nickname. */
  delhiveryWarehouseName?: string;
  contactName: string;
  phone: string;
  email: string;
  role: AddressRole;
  landmark?: string;
  addressLine1: string;
  addressLine2?: string;
  city: string;
  state: string;
  country: string;
  pincode: string;
  gstNumber?: string;
  gstVerification?: IGstVerification;
  isPrimary: boolean;
  addressType: AddressType;
  isSameAsRto: boolean;
  rtoAddress?: IRtoAddress;
  latitude?: number;
  longitude?: number;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

// ── RTO sub-schema ──

const rtoAddressSchema = new mongoose.Schema(
  {
    contactName: { type: String, required: true, trim: true },
    phone: { type: String, required: true, trim: true, match: regex.phone },
    email: { type: String, required: true, trim: true, lowercase: true },
    role: { type: String, required: true, enum: ADDRESS_ROLES },
    landmark: { type: String, trim: true },
    addressLine1: { type: String, required: true, trim: true },
    addressLine2: { type: String, trim: true },
    city: { type: String, required: true, trim: true },
    state: { type: String, required: true, trim: true },
    country: { type: String, required: true, trim: true, default: "India" },
    pincode: { type: String, required: true, trim: true, match: regex.pincode },
    gstNumber: { type: String, trim: true, uppercase: true, match: regex.gstin },
    gstVerification: {
      status: { type: String, enum: ["verified", "failed", "skipped"] },
      legalName: { type: String, trim: true },
      tradeName: { type: String, trim: true },
      taxpayerStatus: { type: String, trim: true },
      verifiedAt: { type: Date },
      message: { type: String, trim: true },
    },
    latitude: { type: Number },
    longitude: { type: Number },
  },
  { _id: false },
);

// ── Main schema ──

const pickupAddressSchema = new mongoose.Schema<IPickupAddress>(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    nickname: { type: String, required: true, trim: true },
    delhiveryWarehouseName: { type: String, trim: true },
    contactName: { type: String, required: true, trim: true },
    phone: { type: String, required: true, trim: true, match: regex.phone },
    email: { type: String, required: true, trim: true, lowercase: true },
    role: { type: String, required: true, enum: ADDRESS_ROLES },
    landmark: { type: String, trim: true },
    addressLine1: { type: String, required: true, trim: true },
    addressLine2: { type: String, trim: true },
    city: { type: String, required: true, trim: true },
    state: { type: String, required: true, trim: true },
    country: { type: String, required: true, trim: true, default: "India" },
    pincode: { type: String, required: true, trim: true, match: regex.pincode },
    gstNumber: { type: String, trim: true, uppercase: true, match: regex.gstin },
    gstVerification: {
      status: { type: String, enum: ["verified", "failed", "skipped"] },
      legalName: { type: String, trim: true },
      tradeName: { type: String, trim: true },
      taxpayerStatus: { type: String, trim: true },
      verifiedAt: { type: Date },
      message: { type: String, trim: true },
    },
    isPrimary: { type: Boolean, default: false },
    addressType: { type: String, required: true, enum: ADDRESS_TYPES, default: "pickup" },
    isSameAsRto: { type: Boolean, default: true },
    rtoAddress: { type: rtoAddressSchema },
    latitude: { type: Number },
    longitude: { type: Number },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true },
);

pickupAddressSchema.index({ userId: 1 });
pickupAddressSchema.index({ userId: 1, isPrimary: 1 });

export const PickupAddress = mongoose.model<IPickupAddress>(
  "PickupAddress",
  pickupAddressSchema, "demo_panel_pickup_addresses",
);
