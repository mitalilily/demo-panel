import mongoose, { Schema, type Document } from "mongoose";

export interface IExpenseCategory extends Document {
  _id: mongoose.Types.ObjectId;
  name: string;
  /** Lower-cased name, used to keep names unique regardless of case. */
  nameKey: string;
  description: string;
  createdBy: mongoose.Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const expenseCategorySchema = new Schema<IExpenseCategory>(
  {
    name: { type: String, required: true, trim: true },
    nameKey: { type: String, required: true, lowercase: true, trim: true },
    description: { type: String, default: "", trim: true },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true },
);

expenseCategorySchema.index({ nameKey: 1 }, { unique: true });

export const ExpenseCategory = mongoose.model<IExpenseCategory>(
  "ExpenseCategory",
  expenseCategorySchema, "demo_panel_expense_categories",
);
