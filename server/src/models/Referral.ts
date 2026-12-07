import mongoose, { Schema, type Document } from "mongoose";

export const REFERRAL_STATUSES = ["pending", "under_review", "approved", "rejected"] as const;
export type ReferralStatus = (typeof REFERRAL_STATUSES)[number];

export interface IReferralDocumentFile {
  url: string;
  mime?: string;
  originalName?: string;
}

export interface IReferralSeller {
  sellerCode: string;
  sellerName: string;
  sellerUserId?: mongoose.Types.ObjectId;
  isVerified: boolean;
  verifiedAt?: Date;
}

export interface IReferral extends Document {
  _id: mongoose.Types.ObjectId;
  referralId: string;
  name: string;
  email: string;
  phone: string;
  businessName?: string;
  promotionChannel: string;
  channelUrl?: string;
  promotionPlan?: string;
  address: {
    street: string;
    city: string;
    state: string;
    pincode: string;
  };
  bankDetails: {
    accountHolderName: string;
    accountNumber: string;
    bankName: string;
    ifsc: string;
  };
  panNumber: string;
  panCard: IReferralDocumentFile;
  aadhaarNumber: string;
  aadhaarFront: IReferralDocumentFile;
  aadhaarBack?: IReferralDocumentFile;
  bankProof: IReferralDocumentFile;
  gstin?: string;
  gstCertificate?: IReferralDocumentFile;
  referralCode: string;
  status: ReferralStatus;
  commissionRate: number;
  isActive: boolean;
  rejectionReason?: string;
  notes?: string;
  userId?: mongoose.Types.ObjectId;
  reviewedBy?: mongoose.Types.ObjectId;
  reviewedAt?: Date;
  referredByCode?: string;
  referredByName?: string;
  referredByUserId?: mongoose.Types.ObjectId;
  sellers?: IReferralSeller[];
  isDeleted?: boolean;
  deletedAt?: Date;
  deletedBy?: mongoose.Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const documentFileSchema = new Schema<IReferralDocumentFile>(
  {
    url: { type: String, required: true },
    mime: { type: String },
    originalName: { type: String },
  },
  { _id: false },
);

const referralSchema = new Schema<IReferral>(
  {
    referralId: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
    },
    email: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      index: true,
    },
    phone: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    businessName: {
      type: String,
      trim: true,
    },
    promotionChannel: {
      type: String,
      default: "Other",
      trim: true,
    },
    channelUrl: {
      type: String,
      trim: true,
    },
    promotionPlan: {
      type: String,
      trim: true,
    },
    address: {
      street: { type: String, default: "" },
      city: { type: String, default: "" },
      state: { type: String, default: "" },
      pincode: { type: String, default: "" },
    },
    bankDetails: {
      accountHolderName: { type: String, required: true, trim: true },
      accountNumber: { type: String, required: true, trim: true },
      bankName: { type: String, required: true, trim: true },
      ifsc: { type: String, required: true, trim: true },
    },
    panNumber: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
    },
    panCard: {
      type: documentFileSchema,
      required: true,
    },
    aadhaarNumber: {
      type: String,
      required: true,
      trim: true,
    },
    aadhaarFront: {
      type: documentFileSchema,
      required: true,
    },
    aadhaarBack: {
      type: documentFileSchema,
    },
    bankProof: {
      type: documentFileSchema,
      required: true,
    },
    gstin: {
      type: String,
      trim: true,
      uppercase: true,
    },
    gstCertificate: {
      type: documentFileSchema,
    },
    referralCode: {
      type: String,
      required: true,
      unique: true,
      index: true,
      trim: true,
      uppercase: true,
    },
    status: {
      type: String,
      enum: REFERRAL_STATUSES,
      default: "pending",
      index: true,
    },
    commissionRate: {
      type: Number,
      default: 10,
    },
    isActive: {
      type: Boolean,
      default: true,
      index: true,
    },
    rejectionReason: {
      type: String,
    },
    notes: {
      type: String,
    },
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      index: true,
    },
    reviewedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
    },
    reviewedAt: {
      type: Date,
    },
    isDeleted: {
      type: Boolean,
      default: false,
      index: true,
    },
    deletedAt: {
      type: Date,
    },
    deletedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
    },
    referredByCode: { type: String, trim: true, uppercase: true },
    referredByName: { type: String, trim: true },
    referredByUserId: { type: Schema.Types.ObjectId, ref: "User" },
    sellers: {
      type: [
        new Schema(
          {
            sellerCode: { type: String, required: true, trim: true, uppercase: true },
            sellerName: { type: String, required: true, trim: true },
            sellerUserId: { type: Schema.Types.ObjectId, ref: "User" },
            isVerified: { type: Boolean, default: false },
            verifiedAt: { type: Date },
          },
          { _id: false },
        ),
      ],
      default: undefined,
    },
  },
  {
    timestamps: true,
  },
);

export const Referral =
  (mongoose.models.Referral as mongoose.Model<IReferral>) ||
  mongoose.model<IReferral>("Referral", referralSchema, "demo_panel_referrals");
export default Referral;
