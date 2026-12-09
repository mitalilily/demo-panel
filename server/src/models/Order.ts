import mongoose, { Schema, type Document } from "mongoose";
import { PickupAddress } from "./PickupAddress.js";
import { regex } from "../config/regex.js";

// ── Constants ──

export const ORDER_STATUSES = [
  "created",
  "processing",
  "booked",
  "pickup_initiated",
  "shipped",
  "in_transit",
  "out_for_delivery",
  "delivered",
  "ndr",
  "rto_initiated",
  "rto_in_transit",
  "rto_delivered",
  "cancelled",
  "lost",
] as const;

export const ORDER_TYPES = ["B2B", "B2C"] as const;
export const SHIPMENT_FLOWS = ["forward", "reverse"] as const;
export const PAYMENT_TYPES = ["prepaid", "cod"] as const;

export type OrderStatus = (typeof ORDER_STATUSES)[number];
export type OrderType = (typeof ORDER_TYPES)[number];
export type ShipmentFlow = (typeof SHIPMENT_FLOWS)[number];
export type PaymentType = (typeof PAYMENT_TYPES)[number];

// ── Sub-document interfaces ──

export interface IOrderProduct {
  name: string;
  unitPrice: number;
  quantity: number;
  sku?: string;
  hsn?: string;
  taxRate?: number;
}

export interface IOrderAddress {
  contactName: string;
  phone: string;
  email?: string;
  addressLine1: string;
  addressLine2?: string;
  city: string;
  state: string;
  country: string;
  pincode: string;
}

// ── B2B-specific sub-document interfaces ──

export interface IOrderPackage {
  boxId: string;
  quantity: number; // number of identical boxes; defaults to 1
  weight: number; // kg
  length: number; // cm
  breadth: number; // cm
  height: number; // cm
}

export interface IOrderInvoice {
  invoiceNumber: string;
  invoiceDate: string;
  invoiceValue: number;
  ebn?: string;
  ebnExpiry?: string; // YYYY-MM-DD
  fileUrl?: string;
}

export interface IOverheadCharge {
  code: string;
  name: string;
  type: string;
  amount: number;
}

export interface IChargesBreakdown {
  baseFreight: number;
  overheads: IOverheadCharge[];
  total: number;
}

export interface ICompanyGstVerification {
  status: "verified";
  legalName?: string;
  tradeName?: string;
  taxpayerStatus: string;
  verifiedAt: Date;
}

// ── Main document interface ──

export interface IOrder extends Document {
  _id: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  orderId: string;
  isDemoData?: boolean;
  clientOrderId?: string;
  orderDate: string;
  orderType: OrderType;
  shipmentFlow: ShipmentFlow;
  paymentType: PaymentType;
  status: OrderStatus;

  // Courier details
  courierId: mongoose.Types.ObjectId;
  serviceProvider: string;
  awb: string;
  providerOrderId?: string;
  channel?: string;
  shopDomain?: string;
  channelOrderId?: string;
  channelOrderName?: string;
  channelOrderStatus?: string;
  financialStatus?: string;
  fulfillmentStatus?: string;
  customerNotes?: string;

  // Addresses
  pickupAddressId: mongoose.Types.ObjectId;
  pickupSnapshot?: { pincode: string; city: string; state: string };
  deliveryAddress: IOrderAddress;
  rtoAddress?: IOrderAddress;

  // Package
  weight: number; // grams
  length: number; // cm
  breadth: number; // cm
  height: number; // cm
  chargeableWeight: number; // grams

  // Products & value
  products: IOrderProduct[];
  orderAmount: number;
  codAmount: number;

  // Rate snapshot (at time of order creation)
  rate: {
    forward: number;
    rto: number;
    codCharges: number;
    otherCharges: number;
    /** Tax on freight + COD + other charges; already included in totalCharge. */
    taxCharges?: number;
    freightCharge: number;
    totalCharge: number;
    zone: string;
  };

  // Pickup preferences
  preferredPickupDate: string; // YYYY-MM-DD
  preferredPickupTime: string; // HH:MM AM/PM

  // Documents
  labelUrl?: string;
  labelNumber?: string;
  invoiceUrl?: string;
  manifestUrl?: string;

  // Pickup tracking
  pickupRequestedAt?: Date;

  // NDR tracking
  ndrReason?: string;
  ndrNotes?: { text: string; createdAt: Date }[];
  ndrAttemptedAt?: Date;
  ndrNextAction?: string; // reattempt | rto | reschedule

  // RTO tracking
  rtoStatus: "not_started" | "initiated" | "in_transit" | "delivered";
  rtoBilled: boolean;
  rtoRemarks?: string;
  rtoReturnedAt?: Date;
  rtoCharges?: number;

  // COD tracking
  codCollected: boolean;
  codCollectedAmount?: number;
  codCollectedAt?: Date;

  // B2B-specific fields
  companyName?: string;
  companyGst?: string;
  companyGstVerification?: ICompanyGstVerification;
  packages?: IOrderPackage[];
  invoices?: IOrderInvoice[];
  chargesBreakdown?: IChargesBreakdown;

  // Refund
  isRefunded?: boolean;
  refundedAt?: Date;

  // Soft delete
  isDeleted?: boolean;
  deletedAt?: Date;

  // Cancellation
  cancellationStatus?: "pending" | "confirmed" | "failed";
  cancellationRequestedAt?: Date;
  cancellationReason?: string;
  cancellationError?: string;

  // Timestamps
  pickedUpAt?: Date;
  /** Courier-promised delivery date, refreshed from tracking updates */
  expectedDeliveryDate?: Date;
  shippedAt?: Date;
  deliveredAt?: Date;
  cancelledAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

// ── Sub-schemas ──

const orderProductSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    unitPrice: { type: Number, required: true },
    quantity: { type: Number, required: true, min: 1 },
    sku: { type: String, trim: true },
    hsn: { type: String, trim: true },
    taxRate: { type: Number, min: 0, max: 100 },
  },
  { _id: false },
);

const orderAddressSchema = new Schema(
  {
    contactName: { type: String, required: true, trim: true },
    phone: { type: String, required: true, trim: true, match: regex.phone },
    email: { type: String, trim: true, lowercase: true },
    addressLine1: { type: String, required: true, trim: true },
    addressLine2: { type: String, trim: true },
    city: { type: String, required: true, trim: true },
    state: { type: String, required: true, trim: true },
    country: { type: String, required: true, trim: true, default: "India" },
    pincode: { type: String, required: true, trim: true, match: regex.pincode },
  },
  { _id: false },
);

// ── B2B sub-schemas ──

const orderPackageSchema = new Schema(
  {
    boxId: { type: String, required: true, trim: true },
    quantity: { type: Number, required: true, min: 1, default: 1 },
    weight: { type: Number, required: true, min: 0 }, // kg (per box)
    length: { type: Number, required: true, min: 0 }, // cm
    breadth: { type: Number, required: true, min: 0 }, // cm
    height: { type: Number, required: true, min: 0 }, // cm
  },
  { _id: false },
);

const orderInvoiceSchema = new Schema(
  {
    invoiceNumber: { type: String, required: true, trim: true },
    invoiceDate: { type: String, required: true, trim: true },
    invoiceValue: { type: Number, required: true, min: 0 },
    ebn: { type: String, trim: true },
    ebnExpiry: { type: String, trim: true },
    fileUrl: { type: String, trim: true },
  },
  { _id: false },
);

const overheadChargeSchema = new Schema(
  {
    code: { type: String, required: true },
    name: { type: String, required: true },
    type: { type: String, required: true },
    amount: { type: Number, required: true },
  },
  { _id: false },
);

const companyGstVerificationSchema = new Schema(
  {
    status: { type: String, enum: ["verified"], required: true },
    legalName: { type: String, trim: true },
    tradeName: { type: String, trim: true },
    taxpayerStatus: { type: String, required: true, trim: true },
    verifiedAt: { type: Date, required: true },
  },
  { _id: false },
);

// ── Main schema ──

const orderSchema = new Schema<IOrder>(
  {
    isDemoData: { type: Boolean, default: false },
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    orderId: {
      type: String,
      required: true,
      trim: true,
    },
    clientOrderId: {
      type: String,
      trim: true,
      index: true,
    },
    orderDate: {
      type: String,
      required: true,
      trim: true,
    },
    orderType: {
      type: String,
      required: true,
      enum: ORDER_TYPES,
    },
    shipmentFlow: {
      type: String,
      required: true,
      enum: SHIPMENT_FLOWS,
      default: "forward",
    },
    paymentType: {
      type: String,
      required: true,
      enum: PAYMENT_TYPES,
    },
    status: {
      type: String,
      required: true,
      enum: ORDER_STATUSES,
      default: "created",
    },

    // Courier
    courierId: {
      type: Schema.Types.ObjectId,
      ref: "Courier",
    },
    serviceProvider: {
      type: String,
      lowercase: true,
      trim: true,
    },
    channel: {
      type: String,
      trim: true,
      default: "custom",
    },
    shopDomain: {
      type: String,
      trim: true,
      lowercase: true,
    },
    channelOrderId: {
      type: String,
      trim: true,
      index: true,
    },
    channelOrderName: {
      type: String,
      trim: true,
    },
    channelOrderStatus: {
      type: String,
      trim: true,
    },
    financialStatus: {
      type: String,
      trim: true,
    },
    fulfillmentStatus: {
      type: String,
      trim: true,
    },
    customerNotes: {
      type: String,
      trim: true,
    },
    awb: {
      type: String,
      trim: true,
    },
    providerOrderId: {
      type: String,
      trim: true,
    },

    // Addresses
    pickupAddressId: {
      type: Schema.Types.ObjectId,
      ref: "PickupAddress",
      required: true,
    },
    deliveryAddress: {
      type: orderAddressSchema,
      required: true,
    },
    rtoAddress: {
      type: orderAddressSchema,
    },

    // Package
    weight: { type: Number, required: true },
    length: { type: Number, required: true },
    breadth: { type: Number, required: true },
    height: { type: Number, required: true },
    chargeableWeight: { type: Number, required: true },

    // Products & value
    products: {
      type: [orderProductSchema],
      required: true,
      validate: [(v: IOrderProduct[]) => v.length > 0, "At least one product is required"],
    },
    orderAmount: { type: Number, required: true },
    codAmount: { type: Number, default: 0 },

    // Rate snapshot (populated when courier is selected/booked)
    rate: {
      forward: { type: Number },
      rto: { type: Number },
      codCharges: { type: Number },
      otherCharges: { type: Number },
      taxCharges: { type: Number, default: 0 },
      freightCharge: { type: Number },
      totalCharge: { type: Number },
      zone: { type: String },
    },

    // Pickup preferences
    preferredPickupDate: { type: String, trim: true },
    preferredPickupTime: { type: String, trim: true },

    // Documents (S3/R2 storage keys)
    labelUrl: { type: String, trim: true },
    labelNumber: { type: String, trim: true, unique: true, sparse: true, index: true },
    invoiceUrl: { type: String, trim: true },
    manifestUrl: { type: String, trim: true },

    // Pickup tracking
    pickupRequestedAt: { type: Date },

    // NDR tracking
    ndrReason: { type: String, trim: true },
    ndrNotes: [{ text: { type: String, maxlength: 1000 }, createdAt: { type: Date, default: Date.now } }],
    ndrAttemptedAt: { type: Date },
    ndrNextAction: { type: String, enum: ["reattempt", "rto", "reschedule"], trim: true },

    // RTO tracking
    rtoStatus: { type: String, enum: ["not_started", "initiated", "in_transit", "delivered"], default: "not_started" },
    rtoBilled: { type: Boolean, default: false },
    rtoRemarks: { type: String, trim: true },
    rtoReturnedAt: { type: Date },
    rtoCharges: { type: Number },

    // COD tracking
    codCollected: { type: Boolean, default: false },
    codCollectedAmount: { type: Number },
    codCollectedAt: { type: Date },

    // B2B-specific fields (optional, only populated for B2B orders)
    companyName: { type: String, trim: true },
    companyGst: { type: String, trim: true },
    companyGstVerification: { type: companyGstVerificationSchema },
    packages: { type: [orderPackageSchema] },
    invoices: { type: [orderInvoiceSchema] },
    chargesBreakdown: {
      baseFreight: { type: Number },
      overheads: { type: [overheadChargeSchema] },
      total: { type: Number },
    },

    // Refund
    isRefunded: { type: Boolean, default: false },
    refundedAt: { type: Date },

    // Soft delete
    isDeleted: { type: Boolean, default: false, index: true },
    deletedAt: { type: Date },

    // Cancellation
    cancellationStatus: { type: String, enum: ["pending", "confirmed", "failed"] },
    cancellationRequestedAt: { type: Date },
    cancellationReason: { type: String, trim: true, maxlength: 500 },
    cancellationError: { type: String, trim: true, maxlength: 1000 },

    // Event timestamps
    pickedUpAt: { type: Date },
    expectedDeliveryDate: { type: Date },
    shippedAt: { type: Date },
    deliveredAt: { type: Date },
    cancelledAt: { type: Date },
  },
  { timestamps: true },
);

orderSchema.index({ userId: 1, createdAt: -1 });
orderSchema.index({ awb: 1 }, { unique: true, sparse: true });
orderSchema.index({ orderId: 1, userId: 1 }, { unique: true });
orderSchema.index(
  { clientOrderId: 1, userId: 1 },
  {
    unique: true,
    partialFilterExpression: { clientOrderId: { $type: "string" }, status: { $in: ORDER_STATUSES.filter((status) => status !== "cancelled") } },
  },
);
orderSchema.index({ status: 1 });
orderSchema.index({ serviceProvider: 1 });

// Automatically exclude soft-deleted orders unless the caller explicitly filters on isDeleted.
function excludeSoftDeleted(this: mongoose.Query<unknown, unknown>) {
  if (this.getFilter().isDeleted === undefined) {
    this.where({ isDeleted: { $ne: true } });
  }
}
orderSchema.pre("find", excludeSoftDeleted);
orderSchema.pre("findOne", excludeSoftDeleted);
orderSchema.pre("findOneAndUpdate", excludeSoftDeleted);
orderSchema.pre("findOneAndDelete", excludeSoftDeleted);
orderSchema.pre("countDocuments", excludeSoftDeleted);

orderSchema.add({ pickupSnapshot: { pincode: String, city: String, state: String } });
orderSchema.pre("validate", async function () {
  if (!this.isNew || this.pickupSnapshot?.pincode || !this.pickupAddressId) return;
  const pickup = await PickupAddress.findById(this.pickupAddressId).select("pincode city state").lean();
  if (pickup) this.pickupSnapshot = { pincode: pickup.pincode, city: pickup.city, state: pickup.state };
});

export const Order = mongoose.model<IOrder>("Order", orderSchema, "demo_panel_orders");
