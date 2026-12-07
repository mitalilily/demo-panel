import mongoose, { Schema, type Document } from "mongoose";

export const VALID_TAGS = [
  "north",
  "south",
  "east",
  "west",
  "metro",
  "special_zone",
] as const;

export type LocationTag = (typeof VALID_TAGS)[number];

export interface ILocation extends Document {
  _id: mongoose.Types.ObjectId;
  pincode: string;
  city: string;
  state: string;
  tags: LocationTag[];
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const locationSchema = new Schema<ILocation>(
  {
    pincode: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      match: /^\d{6}$/,
    },
    city: {
      type: String,
      required: true,
      trim: true,
    },
    state: {
      type: String,
      required: true,
      trim: true,
    },
    tags: {
      type: [{ type: String, enum: VALID_TAGS }],
      default: [],
    },
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  { timestamps: true },
);

locationSchema.index({ state: 1, city: 1 });
locationSchema.index({ isActive: 1 });

export const Location = mongoose.model<ILocation>(
  "Location",
  locationSchema, "demo_panel_locations",
);
