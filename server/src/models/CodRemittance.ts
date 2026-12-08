import mongoose, { Schema, type Document } from "mongoose";

export enum CodRemittanceStatus {
  PENDING = "pending",
  /** Credited to the seller's SearchCraft wallet. */
  CREDITED = "credited",
  /** Paid to the seller directly by bank transfer — never touches the wallet. */
  SETTLED_BANK = "settled_bank",
  /** Recovered against a bank advance — never touches the wallet. */
  SETTLED_ADVANCE = "settled_advance",
}

/** Statuses that mean the entry is final and can never be settled again. */
export const SETTLED_COD_REMITTANCE_STATUSES = [
  CodRemittanceStatus.CREDITED,
  CodRemittanceStatus.SETTLED_BANK,
  CodRemittanceStatus.SETTLED_ADVANCE,
];

export const COD_REMITTANCE_STATUSES = Object.values(CodRemittanceStatus);

export interface ICodRemittance extends Document {
  _id: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  remittanceNumber?: string;
  orderId: mongoose.Types.ObjectId;
  orderType: "B2B" | "B2C";
  orderNumber: string;
  awbNumber: string;
  courierPartner: string;
  codAmount: number;
  remittableAmount: number;
  status: CodRemittanceStatus;
  collectedAt: Date;
  creditedAt?: Date;
  walletTransactionId?: mongoose.Types.ObjectId;
  bankSettledAt?: Date;
  bankSettledAmount?: number;
  settledByAdminId?: mongoose.Types.ObjectId;
  utrNumber?: string;
  settlementId?: string;
  notes?: string;
  createdAt: Date;
  updatedAt: Date;
}

const codRemittanceSchema = new Schema<ICodRemittance>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    remittanceNumber: {
      type: String,
      unique: true,
      sparse: true,
      trim: true,
      index: true,
    },
    orderId: {
      type: Schema.Types.ObjectId,
      ref: "Order",
      required: true,
    },
    orderType: {
      type: String,
      required: true,
      enum: ["B2B", "B2C"],
    },
    orderNumber: {
      type: String,
      required: true,
      trim: true,
    },
    awbNumber: {
      type: String,
      required: true,
      trim: true,
    },
    courierPartner: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
    },
    codAmount: {
      type: Number,
      required: true,
      min: 0,
    },
    remittableAmount: {
      type: Number,
      required: true,
    },
    status: {
      type: String,
      required: true,
      enum: COD_REMITTANCE_STATUSES,
      default: CodRemittanceStatus.PENDING,
    },
    collectedAt: {
      type: Date,
      required: true,
    },
    creditedAt: {
      type: Date,
    },
    walletTransactionId: {
      type: Schema.Types.ObjectId,
      ref: "WalletTransaction",
    },
    bankSettledAt: {
      type: Date,
    },
    bankSettledAmount: {
      type: Number,
      min: 0,
    },
    settledByAdminId: {
      type: Schema.Types.ObjectId,
      ref: "User",
    },
    utrNumber: {
      type: String,
      trim: true,
    },
    settlementId: {
      type: String,
      trim: true,
      index: true,
    },
    notes: {
      type: String,
      trim: true,
      maxlength: 1024,
    },
  },
  { timestamps: true },
);

codRemittanceSchema.index({ userId: 1, status: 1, createdAt: -1 });
codRemittanceSchema.index({ awbNumber: 1 }, { unique: true });
codRemittanceSchema.index({ orderId: 1 }, { unique: true });
codRemittanceSchema.index({ status: 1, collectedAt: 1 });

export const CodRemittance = mongoose.model<ICodRemittance>(
  "CodRemittance",
  codRemittanceSchema, "demo_panel_cod_remittances",
);
