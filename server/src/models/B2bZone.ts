import mongoose, { Schema, type Document } from "mongoose";

export interface IB2bZone extends Document {
  _id: mongoose.Types.ObjectId;
  code: string;
  name: string;
  description: string;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const b2bZoneSchema = new Schema<IB2bZone>(
  {
    code: {
      type: String,
      required: true,
      unique: true,
      uppercase: true,
      trim: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
    },
    description: {
      type: String,
      default: "",
      trim: true,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  { timestamps: true },
);


export const B2bZone = mongoose.model<IB2bZone>(
  "B2bZone",
  b2bZoneSchema, "demo_panel_b2b_zones",
);
