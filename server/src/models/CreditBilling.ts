import mongoose, { Schema, type Document } from "mongoose";

export type CreditSettlementMethod = "cod" | "razorpay" | "manual";
export type CreditStatementStatus = "open" | "partially_settled" | "settled" | "overdue";
export type CreditStatementFrequency = "weekly" | "monthly" | "manual";

export interface ICreditBillingSetting extends Document {
  _id: mongoose.Types.ObjectId;
  scope: "global" | "seller";
  userId?: mongoose.Types.ObjectId | null;
  creditLimit: number;
  statementFrequency: CreditStatementFrequency;
  statementGenerationDay: number;
  creditDueDate?: Date | null;
  settlementModes: CreditSettlementMethod[];
  usageAlertThresholdPercent: number;
  createdByAdminId?: mongoose.Types.ObjectId;
  updatedByAdminId?: mongoose.Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

export interface ICreditStatement extends Document {
  _id: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  statementNumber: string;
  periodStart: Date;
  periodEnd: Date;
  dueDate: Date;
  creditLimit: number;
  openingBalance: number;
  creditUsed: number;
  amountDue: number;
  settledByCod: number;
  settledByRazorpay: number;
  settledManually: number;
  pendingBalance: number;
  status: CreditStatementStatus;
  generatedByAdminId?: mongoose.Types.ObjectId;
  notes?: string;
  razorpayOrderId?: string;
  razorpayPaymentId?: string;
  paidAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface ICreditSettlement extends Document {
  _id: mongoose.Types.ObjectId;
  statementId: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  method: CreditSettlementMethod;
  amount: number;
  remittanceId?: mongoose.Types.ObjectId;
  walletTransactionId?: mongoose.Types.ObjectId;
  razorpayOrderId?: string;
  razorpayPaymentId?: string;
  utrNumber?: string;
  notes?: string;
  createdByAdminId?: mongoose.Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const settlementModes = ["cod", "razorpay", "manual"];

const creditBillingSettingSchema = new Schema<ICreditBillingSetting>(
  {
    scope: { type: String, enum: ["global", "seller"], required: true, index: true },
    userId: { type: Schema.Types.ObjectId, ref: "User", default: null, index: true },
    creditLimit: { type: Number, default: 0, min: 0 },
    statementFrequency: {
      type: String,
      enum: ["weekly", "monthly", "manual"],
      default: "monthly",
    },
    statementGenerationDay: { type: Number, default: 1, min: 1, max: 31 },
    creditDueDate: { type: Date, default: null },
    settlementModes: {
      type: [String],
      enum: settlementModes,
      default: ["cod", "razorpay", "manual"],
    },
    usageAlertThresholdPercent: { type: Number, default: 80, min: 1, max: 100 },
    createdByAdminId: { type: Schema.Types.ObjectId, ref: "User" },
    updatedByAdminId: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true },
);

creditBillingSettingSchema.index({ scope: 1, userId: 1 }, { unique: true });

const creditStatementSchema = new Schema<ICreditStatement>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    statementNumber: { type: String, required: true, unique: true, index: true },
    periodStart: { type: Date, required: true },
    periodEnd: { type: Date, required: true },
    dueDate: { type: Date, required: true, index: true },
    creditLimit: { type: Number, required: true, min: 0 },
    openingBalance: { type: Number, default: 0 },
    creditUsed: { type: Number, required: true, min: 0 },
    amountDue: { type: Number, required: true, min: 0 },
    settledByCod: { type: Number, default: 0, min: 0 },
    settledByRazorpay: { type: Number, default: 0, min: 0 },
    settledManually: { type: Number, default: 0, min: 0 },
    pendingBalance: { type: Number, required: true, min: 0 },
    status: {
      type: String,
      enum: ["open", "partially_settled", "settled", "overdue"],
      default: "open",
      index: true,
    },
    generatedByAdminId: { type: Schema.Types.ObjectId, ref: "User" },
    notes: { type: String },
    razorpayOrderId: { type: String },
    razorpayPaymentId: { type: String },
    paidAt: { type: Date },
  },
  { timestamps: true },
);

creditStatementSchema.index({ userId: 1, periodStart: 1, periodEnd: 1 });
creditStatementSchema.index({ status: 1, dueDate: 1 });

const creditSettlementSchema = new Schema<ICreditSettlement>(
  {
    statementId: { type: Schema.Types.ObjectId, ref: "CreditStatement", required: true, index: true },
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    method: { type: String, enum: settlementModes, required: true, index: true },
    amount: { type: Number, required: true, min: 0.01 },
    remittanceId: { type: Schema.Types.ObjectId, ref: "CodRemittance" },
    walletTransactionId: { type: Schema.Types.ObjectId, ref: "WalletTransaction" },
    razorpayOrderId: { type: String },
    razorpayPaymentId: { type: String },
    utrNumber: { type: String },
    notes: { type: String },
    createdByAdminId: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true },
);

creditSettlementSchema.index({ userId: 1, createdAt: -1 });

export const CreditBillingSetting = mongoose.model<ICreditBillingSetting>(
  "CreditBillingSetting",
  creditBillingSettingSchema, "demo_panel_credit_billing_settings",
);

export const CreditStatement = mongoose.model<ICreditStatement>(
  "CreditStatement",
  creditStatementSchema, "demo_panel_credit_statements",
);

export const CreditSettlement = mongoose.model<ICreditSettlement>(
  "CreditSettlement",
  creditSettlementSchema, "demo_panel_credit_settlements",
);
