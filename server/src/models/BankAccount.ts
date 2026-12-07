import mongoose, { Schema, type Document } from "mongoose";

export enum BankAccountStatus {
  PENDING = "pending",
  APPROVED = "approved",
  REJECTED = "rejected",
}

export const BANK_ACCOUNT_STATUSES = Object.values(BankAccountStatus);

export enum PaymentMethodType {
  BANK_ACCOUNT = "bank_account",
  UPI = "upi",
}

export const PAYMENT_METHOD_TYPES = Object.values(PaymentMethodType);

export interface IBankAccount extends Document {
  _id: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  type: PaymentMethodType;
  // Bank account fields
  accountHolderName: string;
  accountNumber?: string;
  ifscCode?: string;
  bankName?: string;
  branchName?: string;
  accountType?: "savings" | "current";
  cancelledCheque?: { url: string; mime: string };
  // UPI fields
  upiId?: string;
  upiVerified?: boolean;
  // Common
  isPrimary: boolean;
  status: BankAccountStatus;
  rejectionReason?: string;
  createdAt: Date;
  updatedAt: Date;
}

const bankAccountSchema = new Schema<IBankAccount>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    type: {
      type: String,
      enum: PAYMENT_METHOD_TYPES,
      default: PaymentMethodType.BANK_ACCOUNT,
    },
    accountHolderName: { type: String, required: true, trim: true },
    accountNumber: { type: String, trim: true },
    ifscCode: { type: String, trim: true, uppercase: true },
    bankName: { type: String, trim: true },
    branchName: { type: String, trim: true },
    accountType: { type: String, enum: ["savings", "current"] },
    cancelledCheque: {
      url: { type: String },
      mime: { type: String },
    },
    upiId: { type: String, trim: true, lowercase: true },
    upiVerified: { type: Boolean, default: false },
    isPrimary: { type: Boolean, default: false },
    status: {
      type: String,
      enum: BANK_ACCOUNT_STATUSES,
      default: BankAccountStatus.PENDING,
    },
    rejectionReason: { type: String, trim: true },
  },
  { timestamps: true },
);

// Compound index to prevent duplicate account numbers per user (for bank accounts)
bankAccountSchema.index(
  { userId: 1, accountNumber: 1 },
  { unique: true, partialFilterExpression: { accountNumber: { $type: "string" } } },
);

// Compound index to prevent duplicate UPI IDs per user
bankAccountSchema.index(
  { userId: 1, upiId: 1 },
  { unique: true, partialFilterExpression: { upiId: { $type: "string" } } },
);

export const BankAccount = mongoose.model<IBankAccount>(
  "BankAccount",
  bankAccountSchema, "demo_panel_bank_accounts",
);
