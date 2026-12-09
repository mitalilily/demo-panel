import mongoose, { Schema } from "mongoose";
export const TRANSPORT_STATUSES = [
  "requested",
  "reviewing",
  "quoted",
  "confirmed",
  "in_transit",
  "delivered",
  "cancelled",
] as const;
const addressSchema = new Schema(
  {
    contactName: { type: String, required: true },
    phone: { type: String, required: true },
    email: { type: String, default: "" },
    address: { type: String, required: true },
    city: { type: String, required: true },
    state: { type: String, default: "" },
    country: { type: String, required: true },
    pincode: { type: String, required: true },
  },
  { _id: false },
);
const schema = new Schema(
  {
    reference: { type: String, required: true, unique: true },
    requestKey: String,
    cancellationRequestedAt: Date,
    cancellationReason: String,
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    kind: { type: String, enum: ["international", "ftl"], required: true },
    status: { type: String, enum: TRANSPORT_STATUSES, default: "requested" },
    origin: { type: addressSchema, required: true },
    destination: { type: addressSchema, required: true },
    cargo: {
      description: { type: String, required: true },
      pieces: { type: Number, required: true, min: 1 },
      weightKg: { type: Number, required: true, min: 0.001 },
      lengthCm: Number,
      widthCm: Number,
      heightCm: Number,
      declaredValue: { type: Number, required: true, min: 0 },
      currency: { type: String, default: "INR" },
      hsCode: String,
      invoiceNumber: String,
      purpose: String,
      incoterm: String,
      vehicleType: String,
      loadType: String,
      insurance: { type: Boolean, default: false },
    },
    pickupDate: { type: String, required: true },
    notes: { type: String, default: "" },
    quote: {
      amountPaise: Number,
      taxPaise: { type: Number, default: 0 },
      validUntil: Date,
      transitDays: Number,
      carrier: String,
      notes: String,
      version: { type: Number, default: 0 },
    },
    billing: {
      status: { type: String, enum: ["unpaid", "paid"], default: "unpaid" },
      reference: String,
      paidAt: Date,
    },
    quoteAcceptedAt: Date,
    bookedAt: Date,
    deliveredAt: Date,
    carrierReference: { type: String, default: "" },
    vehicleNumber: { type: String, default: "" },
    driverName: { type: String, default: "" },
    driverPhone: { type: String, default: "" },
    timeline: [{ status: String, message: String, at: Date, actor: String }],
    documents: [
      {
        name: String,
        key: String,
        contentType: String,
        kind: String,
        uploadedAt: Date,
      },
    ],
    isDemoData: { type: Boolean, default: false },
  },
  { timestamps: true },
);
schema.index({ userId: 1, kind: 1, createdAt: -1 });
schema.index(
  { userId: 1, requestKey: 1 },
  {
    unique: true,
    partialFilterExpression: { requestKey: { $type: "string" } },
  },
);
schema.index({ kind: 1, status: 1, createdAt: -1 });
export const TransportBooking = mongoose.model(
  "TransportBooking",
  schema,
  "demo_panel_transport_bookings",
);
