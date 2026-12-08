import mongoose, { Schema, type Document } from "mongoose";

export const COURIER_NOTE_KINDS = ["credit", "debit"] as const;
export type CourierNoteKind = (typeof COURIER_NOTE_KINDS)[number];

export interface ICourierNoteFile {
  /** Storage key */
  url: string;
  name: string;
  contentType: string;
  size: number;
}

/**
 * A credit or debit note a courier company sends SearchCraft, kept as a record
 * with the courier's own file. Credit = courier reduces what we owe; debit =
 * courier adds charges.
 */
export interface ICourierNote extends Document {
  _id: mongoose.Types.ObjectId;
  kind: CourierNoteKind;
  /** Courier family slug, e.g. "delhivery" — same as CourierInvoice.courierSlug */
  courierSlug: string;
  /** The courier bill this note adjusts, when known */
  courierInvoiceId: mongoose.Types.ObjectId | null;
  /** Note number as printed on the courier's document */
  noteNumber: string;
  noteDate: Date;
  amount: number;
  remarks: string;
  file: ICourierNoteFile;
  createdBy: mongoose.Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const fileSchema = new Schema<ICourierNoteFile>(
  {
    url: { type: String, required: true },
    name: { type: String, required: true },
    contentType: { type: String, required: true },
    size: { type: Number, required: true },
  },
  { _id: false },
);

const courierNoteSchema = new Schema<ICourierNote>(
  {
    kind: { type: String, enum: COURIER_NOTE_KINDS, required: true },
    courierSlug: { type: String, required: true, lowercase: true, trim: true },
    courierInvoiceId: { type: Schema.Types.ObjectId, ref: "CourierInvoice", default: null },
    noteNumber: { type: String, required: true, trim: true },
    noteDate: { type: Date, required: true },
    amount: { type: Number, required: true, min: 0 },
    remarks: { type: String, default: "", trim: true },
    file: { type: fileSchema, required: true },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true },
);

// The same courier can't send two notes of the same kind with one number
courierNoteSchema.index({ courierSlug: 1, kind: 1, noteNumber: 1 }, { unique: true });
courierNoteSchema.index({ kind: 1, noteDate: -1 });

export const CourierNote = mongoose.model<ICourierNote>("CourierNote", courierNoteSchema, "demo_panel_courier_notes");
