import mongoose, { Schema, type Document } from "mongoose";

export interface IWallet extends Document {
  _id: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  balance: number;
  currency: string;
  appliedRechargeIds: string[];
  createdAt: Date;
  updatedAt: Date;
}

const walletSchema = new Schema<IWallet>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      unique: true,
    },
    balance: {
      type: Number,
      default: 0,
    },
    currency: {
      type: String,
      default: "INR",
      maxlength: 3,
    },
    appliedRechargeIds: { type: [String], default: [], select: false },
  },
  { timestamps: true },
);


export const Wallet = mongoose.model<IWallet>("Wallet", walletSchema, "demo_panel_wallets");
