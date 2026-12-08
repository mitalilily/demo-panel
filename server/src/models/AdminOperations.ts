import mongoose, { Schema } from "mongoose";

const seller = {
  type: Schema.Types.ObjectId,
  ref: "User",
  required: true,
  index: true,
};
const text = (required = false, maxlength = 250) => ({
  type: String,
  trim: true,
  required,
  maxlength,
});
const address = new Schema(
  {
    addressLine1: text(true),
    addressLine2: text(),
    pincode: text(true, 12),
    city: text(true),
    state: text(true),
    country: { type: String, default: "India", maxlength: 80 },
  },
  { _id: false },
);
const recipient = new Schema(
  {
    userId: seller,
    firstName: text(true, 100),
    lastName: text(false, 100),
    phone: text(true, 20),
    alternatePhone: text(false, 20),
    email: text(false),
    gstNumber: text(false, 15),
    addresses: { type: [address], required: true },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true },
);
recipient.index({ userId: 1, createdAt: -1 });
export const Recipient = mongoose.model(
  "Recipient",
  recipient,
  "demo_panel_recipients",
);

const pickup = new Schema(
  {
    userId: seller,
    warehouseId: {
      type: Schema.Types.ObjectId,
      ref: "PickupAddress",
      required: true,
    },
    courierId: { type: Schema.Types.ObjectId, ref: "Courier", required: true },
    orderIds: [{ type: Schema.Types.ObjectId, ref: "Order" }],
    packageCount: { type: Number, min: 1, max: 5000, required: true },
    pickupDate: text(true, 10),
    pickupTime: text(true, 5),
    status: {
      type: String,
      enum: [
        "open",
        "dispatching",
        "requested",
        "partial",
        "failed",
        "completed",
        "cancelled",
      ],
      default: "open",
    },
    reviewNote: text(false, 2000),
    providerResult: Schema.Types.Mixed,
    dispatchedAt: Date,
  },
  { timestamps: true },
);
pickup.index({ userId: 1, createdAt: -1 });
export const PickupRequest = mongoose.model(
  "PickupRequest",
  pickup,
  "demo_panel_pickup_requests",
);

const enquiry = new Schema(
  {
    name: text(true),
    email: text(true),
    phone: text(false, 20),
    company: text(),
    monthlyVolume: text(),
    businessModel: text(),
    subject: text(),
    message: text(true, 10000),
    status: {
      type: String,
      enum: ["new", "in_progress", "resolved", "closed"],
      default: "new",
    },
    reviewNote: text(false, 2000),
  },
  { timestamps: true },
);
enquiry.index({ status: 1, createdAt: -1 });
export const ContactEnquiry = mongoose.model(
  "ContactEnquiry",
  enquiry,
  "demo_panel_contact_enquiries",
);

const recharge = new Schema(
  {
    userId: seller,
    amount: { type: Number, min: 1, max: 500000, required: true },
    reference: { ...text(true, 100), immutable: true },
    notes: text(false, 2000),
    status: {
      type: String,
      enum: ["pending", "approving", "paid", "rejected"],
      default: "pending",
      index: true,
    },
    reviewNote: text(false, 2000),
    reviewedBy: { type: Schema.Types.ObjectId, ref: "User" },
    reviewedAt: Date,
  },
  { timestamps: true },
);
recharge.index({ reference: 1 }, { unique: true });
recharge.index({ userId: 1, createdAt: -1 });
export const RechargeRequest = mongoose.model(
  "RechargeRequest",
  recharge,
  "demo_panel_recharge_requests",
);

const setting = new Schema(
  {
    kind: { ...text(true, 60), unique: true },
    value: { type: Schema.Types.Mixed, default: {} },
    revision: { type: Number, default: 1 },
    updatedBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true },
);
export const OperationalSetting = mongoose.model(
  "OperationalSetting",
  setting,
  "demo_panel_operational_settings",
);

const brand = new Schema(
  {
    name: text(true, 120),
    slug: { ...text(true, 120), unique: true },
    logoUrl: text(false, 2048),
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true },
);
export const CourierBrand = mongoose.model(
  "CourierBrand",
  brand,
  "demo_panel_courier_brands",
);

const draft = new Schema(
  {
    userId: seller,
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
    payload: { type: Schema.Types.Mixed, required: true },
    status: {
      type: String,
      enum: ["draft", "booking", "booked", "failed"],
      default: "draft",
    },
    orderId: { type: Schema.Types.ObjectId, ref: "Order" },
    error: text(false, 2000),
  },
  { timestamps: true },
);
draft.index({ userId: 1, createdAt: -1 });
export const ShipmentDraft = mongoose.model(
  "ShipmentDraft",
  draft,
  "demo_panel_shipment_drafts",
);

const freeze = new Schema(
  {
    userId: seller,
    sku: text(true, 150),
    productName: text(true),
    weightKg: { type: Number, min: 0.001, required: true },
    length: { type: Number, min: 0.1, required: true },
    breadth: { type: Number, min: 0.1, required: true },
    height: { type: Number, min: 0.1, required: true },
    reason: text(true, 2000),
    status: {
      type: String,
      enum: ["requested", "accepted", "rejected", "defrozen"],
      default: "requested",
    },
    reviewNote: text(false, 2000),
    reviewedBy: { type: Schema.Types.ObjectId, ref: "User" },
    reviewedAt: Date,
    revision: { type: Number, default: 1 },
  },
  { timestamps: true },
);
freeze.index({ userId: 1, sku: 1 }, { unique: true });
export const WeightFreeze = mongoose.model(
  "WeightFreeze",
  freeze,
  "demo_panel_weight_freezes",
);

const evidence = new Schema(
  {
    userId: seller,
    kind: {
      type: String,
      enum: ["discrepancies", "freezes", "international"],
      required: true,
    },
    recordId: { type: Schema.Types.ObjectId, required: true, index: true },
    key: { ...text(true, 1024), unique: true },
    originalName: text(true),
    contentType: text(true),
    size: { type: Number, required: true },
    note: text(false, 2000),
    uploadedBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: true },
);
export const OperationDocument = mongoose.model(
  "OperationDocument",
  evidence,
  "demo_panel_operation_documents",
);

const rate = new Schema({
  carrier: text(true, 100),
  countryISO: text(true, 2),
  service: text(true),
  baseWeight: { type: Number, min: 0.001, required: true },
  basePrice: { type: Number, min: 0, required: true },
  stepWeight: { type: Number, min: 0.001, required: true },
  stepPrice: { type: Number, min: 0, required: true },
  maxWeight: { type: Number, min: 0.001, required: true },
  transitDays: text(false, 100),
});
const profile = new Schema(
  {
    status: {
      type: String,
      enum: ["not_submitted", "pending", "approved", "rejected"],
      default: "not_submitted",
    },
    data: { type: Schema.Types.Mixed, default: {} },
    revision: { type: Number, default: 0 },
    note: text(false, 2000),
    reviewedBy: { type: Schema.Types.ObjectId, ref: "User" },
    reviewedAt: Date,
  },
  { _id: false },
);
const international = new Schema(
  {
    userId: { ...seller, unique: true },
    carriers: { type: [String], default: [] },
    kyc: { type: profile, default: () => ({}) },
    bank: { type: profile, default: () => ({}) },
    rates: { type: [rate], default: [] },
    revision: { type: Number, default: 1 },
  },
  { timestamps: true },
);
export const InternationalAccount = mongoose.model(
  "InternationalAccount",
  international,
  "demo_panel_international_accounts",
);
