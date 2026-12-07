import mongoose, { Schema, type Document } from "mongoose";

export type ReferralUploadStatus = "pending_review" | "pushed" | "partial";

export interface IReferralOrderUpload extends Document {
  _id: mongoose.Types.ObjectId;
  uploadId: string;
  affiliateReferralId: mongoose.Types.ObjectId;
  affiliateUserId: mongoose.Types.ObjectId;
  sellerId: mongoose.Types.ObjectId;
  fileName: string;
  totalRows: number;
  rows: Record<string, any>[];
  status: ReferralUploadStatus;
  pushedAt?: Date;
  pushedBatchId?: string;
  isDeleted: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const referralOrderUploadSchema = new Schema<IReferralOrderUpload>(
  {
    uploadId: { type: String, required: true, unique: true, index: true },
    affiliateReferralId: { type: Schema.Types.ObjectId, ref: "Referral", required: true, index: true },
    affiliateUserId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    sellerId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    fileName: { type: String, required: true, trim: true },
    totalRows: { type: Number, required: true, default: 0 },
    rows: { type: Schema.Types.Mixed, required: true, default: () => [] },
    status: {
      type: String,
      enum: ["pending_review", "pushed", "partial"],
      default: "pending_review",
      index: true,
    },
    pushedAt: { type: Date },
    pushedBatchId: { type: String },
    isDeleted: { type: Boolean, default: false, index: true },
  },
  { timestamps: true },
);

referralOrderUploadSchema.index({ sellerId: 1, createdAt: -1 });
referralOrderUploadSchema.index({ affiliateUserId: 1, createdAt: -1 });

export const ReferralOrderUpload =
  (mongoose.models.ReferralOrderUpload as mongoose.Model<IReferralOrderUpload>) ||
  mongoose.model<IReferralOrderUpload>("ReferralOrderUpload", referralOrderUploadSchema, "demo_panel_referralorderuploads");

export default ReferralOrderUpload;
