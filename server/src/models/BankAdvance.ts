import mongoose, { Schema, type Document } from "mongoose";

export type BankAdvanceStatus = "pending" | "partial" | "recovered";

export interface IBankAdvance extends Document {
  _id: mongoose.Types.ObjectId;
  advanceId?: string;
  userId: mongoose.Types.ObjectId;
  amount: number;
  bankReferenceNumber?: string;
  bankName?: string;
  ourBankName?: string;
  notes?: string;
  status: BankAdvanceStatus;
  recoveredAmount: number;
  createdByAdminId?: mongoose.Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const bankAdvanceSchema = new Schema<IBankAdvance>(
  {
    advanceId: { type: String, trim: true, sparse: true },
    userId: { type: Schema.Types.ObjectId, required: true, ref: "User" },
    amount: { type: Number, required: true, min: 0 },
    bankReferenceNumber: { type: String, trim: true },
    bankName: { type: String, trim: true },
    ourBankName: { type: String, trim: true },
    notes: { type: String, trim: true },
    status: { type: String, enum: ["pending", "partial", "recovered"], default: "pending" },
    recoveredAmount: { type: Number, default: 0, min: 0 },
    createdByAdminId: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true }
);

bankAdvanceSchema.index({ userId: 1, createdAt: -1 });

export const BankAdvance = mongoose.model<IBankAdvance>("BankAdvance", bankAdvanceSchema, "demo_panel_bank_advances");
