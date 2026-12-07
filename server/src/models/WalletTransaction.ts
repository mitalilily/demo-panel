import mongoose, { Schema, type Document } from "mongoose";

export enum TransactionType {
  CREDIT = "credit",
  DEBIT = "debit",
}

export const TRANSACTION_TYPES = Object.values(TransactionType);

export interface IWalletTransaction extends Document {
  _id: mongoose.Types.ObjectId;
  walletId: mongoose.Types.ObjectId;
  transactionId?: string;
  amount: number;
  currency: string;
  type: TransactionType;
  reason: string;
  ref?: string;
  meta?: Record<string, unknown>;
  createdAt: Date;
}

const walletTransactionSchema = new Schema<IWalletTransaction>(
  {
    walletId: {
      type: Schema.Types.ObjectId,
      ref: "Wallet",
      required: true,
    },
    transactionId: {
      type: String,
      unique: true,
      sparse: true,
      trim: true,
      index: true,
    },
    amount: {
      type: Number,
      required: true,
      min: 0,
    },
    currency: {
      type: String,
      default: "INR",
      maxlength: 3,
    },
    type: {
      type: String,
      enum: TRANSACTION_TYPES,
      required: true,
    },
    reason: {
      type: String,
      required: true,
      maxlength: 256,
    },
    ref: {
      type: String,
      maxlength: 128,
    },
    meta: {
      type: Schema.Types.Mixed,
    },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

walletTransactionSchema.index({ walletId: 1, createdAt: -1 });
walletTransactionSchema.index({ ref: 1 });

export const WalletTransaction = mongoose.model<IWalletTransaction>(
  "WalletTransaction",
  walletTransactionSchema, "demo_panel_wallet_transactions",
);
