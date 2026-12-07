import mongoose, { Schema, type Document } from "mongoose";

export interface IB2cZone extends Document {
  _id: mongoose.Types.ObjectId;
  name: string;
  description: string;
  code: string;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const b2cZoneSchema = new Schema<IB2cZone>(
  {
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
    code: {
      type: String,
      required: true,
      unique: true,
      uppercase: true,
      trim: true,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  { timestamps: true },
);


export const B2cZone = mongoose.model<IB2cZone>(
  "B2cZone",
  b2cZoneSchema, "demo_panel_b2c_zones",
);
