import mongoose, { Schema } from "mongoose";

export const FRANCHISE_APPLICATION_STATES = [
  "new",
  "contacted",
  "under_review",
  "agreement_pending",
  "approved",
  "rejected",
] as const;
export interface FranchiseTerritory {
  kind: "pincode" | "district" | "state";
  name: string;
  state: string;
  pincodes: string[];
}
export interface FranchiseRate {
  type: "flat" | "percentage";
  value: number;
}
export interface FranchiseTerms {
  version: number;
  startsAt: Date;
  endsAt?: Date | null;
  territories: FranchiseTerritory[];
  attribution: "territory" | "introduced";
  sellerIds: mongoose.Types.ObjectId[];
  rates: {
    parcel: FranchiseRate;
    international: FranchiseRate;
    ftl: FranchiseRate;
  };
  holdDays: number;
}
const territorySchema = new Schema(
  {
    kind: {
      type: String,
      enum: ["pincode", "district", "state"],
      required: true,
    },
    name: { type: String, required: true },
    state: { type: String, default: "" },
    pincodes: { type: [String], default: [] },
  },
  { _id: false },
);
const rateSchema = new Schema(
  {
    type: { type: String, enum: ["flat", "percentage"], required: true },
    value: { type: Number, required: true, min: 0 },
  },
  { _id: false },
);
const termsSchema = new Schema(
  {
    version: { type: Number, required: true },
    startsAt: { type: Date, required: true },
    endsAt: { type: Date, default: null },
    territories: { type: [territorySchema], default: [] },
    attribution: {
      type: String,
      enum: ["territory", "introduced"],
      default: "territory",
    },
    sellerIds: [{ type: Schema.Types.ObjectId, ref: "User" }],
    rates: {
      parcel: { type: rateSchema, required: true },
      international: { type: rateSchema, required: true },
      ftl: { type: rateSchema, required: true },
    },
    holdDays: { type: Number, min: 0, max: 90, default: 7 },
  },
  { _id: false },
);

const applicationSchema = new Schema(
  {
    reference: { type: String, required: true, unique: true },
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, lowercase: true, trim: true },
    phone: { type: String, required: true },
    businessName: { type: String, required: true },
    preferredTerritory: { type: String, required: true },
    experience: { type: String, default: "" },
    message: { type: String, default: "" },
    status: {
      type: String,
      enum: FRANCHISE_APPLICATION_STATES,
      default: "new",
    },
    notes: { type: String, default: "" },
    isDemoData: { type: Boolean, default: false },
    partnerId: {
      type: Schema.Types.ObjectId,
      ref: "FranchisePartner",
      default: null,
    },
  },
  { timestamps: true },
);
applicationSchema.index({ status: 1, createdAt: -1 });
export const FranchiseApplication = mongoose.model(
  "FranchiseApplication",
  applicationSchema,
  "demo_panel_franchise_applications",
);

const partnerSchema = new Schema(
  {
    code: { type: String, required: true, unique: true },
    applicationId: {
      type: Schema.Types.ObjectId,
      ref: "FranchiseApplication",
      unique: true,
      required: true,
    },
    name: { type: String, required: true },
    businessName: { type: String, required: true },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    phone: { type: String, required: true },
    address: { type: String, default: "" },
    taxId: { type: String, default: "" },
    status: {
      type: String,
      enum: ["draft", "active", "suspended"],
      default: "draft",
    },
    passwordHash: { type: String, select: false },
    tokenVersion: { type: Number, default: 0 },
    activatedAt: Date,
    lastLoginAt: Date,
    termsHistory: { type: [termsSchema], default: [] },
    bank: {
      accountName: { type: String, default: "" },
      bankName: { type: String, default: "" },
      accountNumber: { type: String, default: "", select: false },
      ifsc: { type: String, default: "" },
      status: {
        type: String,
        enum: ["pending", "verified"],
        default: "pending",
      },
      verifiedAt: Date,
    },
    isDemoData: { type: Boolean, default: false },
    notes: { type: String, default: "" },
  },
  { timestamps: true },
);
partnerSchema.index({ status: 1 });
export const FranchisePartner = mongoose.model(
  "FranchisePartner",
  partnerSchema,
  "demo_panel_franchise_partners",
);

const documentSchema = new Schema(
  {
    partnerId: {
      type: Schema.Types.ObjectId,
      ref: "FranchisePartner",
      required: true,
    },
    kind: {
      type: String,
      enum: ["identity", "agreement", "signed_agreement", "other"],
      required: true,
    },
    name: { type: String, required: true },
    key: { type: String, required: true, unique: true },
    contentType: { type: String, required: true },
    version: { type: Number, default: 1 },
    verifiedAt: Date,
    verifiedBy: { type: Schema.Types.ObjectId, ref: "User" },
    isDemoData: { type: Boolean, default: false },
  },
  { timestamps: true },
);
documentSchema.index({ partnerId: 1, createdAt: -1 });
export const FranchiseDocument = mongoose.model(
  "FranchiseDocument",
  documentSchema,
  "demo_panel_franchise_documents",
);

const sessionSchema = new Schema(
  {
    tokenHash: { type: String, required: true, unique: true },
    partnerId: {
      type: Schema.Types.ObjectId,
      ref: "FranchisePartner",
      required: true,
    },
    expiresAt: { type: Date, required: true },
    tokenVersion: { type: Number, required: true },
  },
  { timestamps: true },
);
sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
sessionSchema.index({ partnerId: 1 });
export const FranchiseSession = mongoose.model(
  "FranchiseSession",
  sessionSchema,
  "demo_panel_franchise_sessions",
);

const commissionSchema = new Schema(
  {
    reference: { type: String, required: true, unique: true },
    partnerId: {
      type: Schema.Types.ObjectId,
      ref: "FranchisePartner",
      required: true,
    },
    sourceId: { type: Schema.Types.ObjectId, required: true },
    service: {
      type: String,
      enum: ["parcel", "international", "ftl", "adjustment"],
      required: true,
    },
    orderReference: { type: String, required: true },
    sellerId: { type: Schema.Types.ObjectId, ref: "User" },
    sellerName: String,
    awb: String,
    origin: { pincode: String, city: String, state: String },
    destination: { city: String, state: String, country: String },
    bookedAt: { type: Date, required: true },
    shipmentStatus: String,
    termsVersion: { type: Number, required: true },
    rate: { type: rateSchema, required: true },
    freightPaise: { type: Number, required: true },
    amountPaise: { type: Number, required: true },
    eligibleAt: Date,
    state: {
      type: String,
      enum: ["pending", "eligible", "reversed"],
      default: "pending",
    },
    settlementId: {
      type: Schema.Types.ObjectId,
      ref: "FranchiseSettlement",
      default: null,
    },
    reversalOf: { type: Schema.Types.ObjectId, ref: "FranchiseCommission" },
    isDemoData: { type: Boolean, default: false },
  },
  { timestamps: true },
);
commissionSchema.index({ partnerId: 1, bookedAt: -1 });
commissionSchema.index({ partnerId: 1, state: 1, settlementId: 1 });
export const FranchiseCommission = mongoose.model(
  "FranchiseCommission",
  commissionSchema,
  "demo_panel_franchise_commissions",
);

const settlementSchema = new Schema(
  {
    reference: { type: String, required: true, unique: true },
    partnerId: {
      type: Schema.Types.ObjectId,
      ref: "FranchisePartner",
      required: true,
    },
    partnerName: { type: String, required: true },
    from: { type: Date, required: true },
    to: { type: Date, required: true },
    status: {
      type: String,
      enum: ["building", "ready", "approved", "paid", "void"],
      default: "building",
    },
    lineIds: [{ type: Schema.Types.ObjectId, ref: "FranchiseCommission" }],
    amountPaise: { type: Number, default: 0 },
    approvedAt: Date,
    paidAt: Date,
    paymentReference: String,
    bankVerifiedAt: Date,
    bankSnapshot: Schema.Types.Mixed,
    notes: { type: String, default: "" },
    isDemoData: { type: Boolean, default: false },
  },
  { timestamps: true },
);
settlementSchema.index({ partnerId: 1, createdAt: -1 });
settlementSchema.index(
  { paymentReference: 1 },
  {
    unique: true,
    partialFilterExpression: { paymentReference: { $type: "string" } },
  },
);
export const FranchiseSettlement = mongoose.model(
  "FranchiseSettlement",
  settlementSchema,
  "demo_panel_franchise_settlements",
);

const eventSchema = new Schema(
  {
    partnerId: { type: Schema.Types.ObjectId, ref: "FranchisePartner" },
    applicationId: { type: Schema.Types.ObjectId, ref: "FranchiseApplication" },
    action: { type: String, required: true },
    actor: { type: String, required: true },
    detail: { type: String, default: "" },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
eventSchema.index({ partnerId: 1, createdAt: -1 });
export const FranchiseEvent = mongoose.model(
  "FranchiseEvent",
  eventSchema,
  "demo_panel_franchise_events",
);

export const FranchiseLock = mongoose.model(
  "FranchiseLock",
  new Schema({ _id: String, owner: String, expiresAt: Date }),
  "demo_panel_franchise_locks",
);

const supportSchema = new Schema(
  {
    partnerId: {
      type: Schema.Types.ObjectId,
      ref: "FranchisePartner",
      required: true,
    },
    reference: { type: String, required: true, unique: true },
    subject: { type: String, required: true },
    status: { type: String, enum: ["open", "closed"], default: "open" },
    messages: [
      {
        body: String,
        actor: String,
        from: { type: String, enum: ["admin", "partner"] },
        at: Date,
      },
    ],
  },
  { timestamps: true },
);
supportSchema.index({ partnerId: 1, updatedAt: -1 });
export const FranchiseSupport = mongoose.model(
  "FranchiseSupport",
  supportSchema,
  "demo_panel_franchise_support",
);
