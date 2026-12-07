import mongoose, { Schema, type Document } from "mongoose";

export interface IIdSequence extends Document<string> {
  _id: string;
  seq: number;
  createdAt: Date;
  updatedAt: Date;
}

const idSequenceSchema = new Schema<IIdSequence>(
  {
    _id: { type: String, required: true },
    seq: { type: Number, required: true, default: 0, min: 0 },
  },
  { timestamps: true },
);

export const IdSequence = mongoose.model<IIdSequence>(
  "IdSequence",
  idSequenceSchema, "demo_panel_id_sequences",
);
