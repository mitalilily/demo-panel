import mongoose, { Schema, type Document } from "mongoose";

export const WEIGHT_DISCREPANCY_STATUSES = [
  "pending",
  "accepted",
  "disputed",
  "resolved",
  "rejected",
] as const;

export const WEIGHT_DISCREPANCY_PRIORITIES = ["low", "medium", "high"] as const;

export type WeightDiscrepancyStatus = (typeof WEIGHT_DISCREPANCY_STATUSES)[number];
export type WeightDiscrepancyPriority = (typeof WEIGHT_DISCREPANCY_PRIORITIES)[number];

export interface IWeightAuditSettings extends Document {
  _id: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  autoAcceptEnabled: boolean;
  autoAcceptThresholdKg: number;
  notifyLargeDiscrepancies: boolean;
  largeDiscrepancyThresholdKg: number;
  dailySummary: boolean;
  weeklyReport: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface IWeightDiscrepancy extends Document {
  _id: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  discrepancyNumber?: string;
  orderId: mongoose.Types.ObjectId;
  orderNumber: string;
  awbNumber: string;
  courierPartner: string;
  declaredWeightKg: number;
  chargedWeightKg: number;
  differenceKg: number;
  extraCharge: number;
  status: WeightDiscrepancyStatus;
  priority: WeightDiscrepancyPriority;
  hasDispute: boolean;
  disputeReason?: string;
  disputeComment?: string;
  adminNotes?: string;
  source: "manual" | "courier";
  createdByAdminId?: mongoose.Types.ObjectId;
  acceptedAt?: Date;
  disputedAt?: Date;
  resolvedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const weightAuditSettingsSchema = new Schema<IWeightAuditSettings>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, unique: true, index: true },
    autoAcceptEnabled: { type: Boolean, default: false },
    autoAcceptThresholdKg: { type: Number, default: 0.5, min: 0 },
    notifyLargeDiscrepancies: { type: Boolean, default: true },
    largeDiscrepancyThresholdKg: { type: Number, default: 0.5, min: 0 },
    dailySummary: { type: Boolean, default: false },
    weeklyReport: { type: Boolean, default: true },
  },
  { timestamps: true },
);

const weightDiscrepancySchema = new Schema<IWeightDiscrepancy>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    discrepancyNumber: {
      type: String,
      unique: true,
      sparse: true,
      trim: true,
      index: true,
    },
    orderId: { type: Schema.Types.ObjectId, ref: "Order", required: true, index: true },
    orderNumber: { type: String, required: true, trim: true, index: true },
    awbNumber: { type: String, required: true, trim: true, index: true },
    courierPartner: { type: String, required: true, trim: true },
    declaredWeightKg: { type: Number, required: true, min: 0 },
    chargedWeightKg: { type: Number, required: true, min: 0 },
    differenceKg: { type: Number, required: true, min: 0 },
    extraCharge: { type: Number, required: true, min: 0 },
    status: {
      type: String,
      enum: WEIGHT_DISCREPANCY_STATUSES,
      default: "pending",
      required: true,
      index: true,
    },
    priority: {
      type: String,
      enum: WEIGHT_DISCREPANCY_PRIORITIES,
      default: "medium",
      required: true,
      index: true,
    },
    hasDispute: { type: Boolean, default: false, index: true },
    disputeReason: { type: String, trim: true },
    disputeComment: { type: String, trim: true },
    adminNotes: { type: String, trim: true },
    source: { type: String, enum: ["manual", "courier"], default: "manual", required: true },
    createdByAdminId: { type: Schema.Types.ObjectId, ref: "User" },
    acceptedAt: { type: Date },
    disputedAt: { type: Date },
    resolvedAt: { type: Date },
  },
  { timestamps: true },
);

weightDiscrepancySchema.index({ userId: 1, createdAt: -1 });
weightDiscrepancySchema.index({ status: 1, hasDispute: 1, createdAt: -1 });

export const WeightAuditSettings = mongoose.model<IWeightAuditSettings>(
  "WeightAuditSettings",
  weightAuditSettingsSchema, "demo_panel_weight_audit_settings",
);

export const WeightDiscrepancy = mongoose.model<IWeightDiscrepancy>(
  "WeightDiscrepancy",
  weightDiscrepancySchema, "demo_panel_weight_discrepancies",
);
