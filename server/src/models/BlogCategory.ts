import mongoose, { Schema, type Document } from "mongoose";

export interface IBlogCategory extends Document {
  _id: mongoose.Types.ObjectId;
  name: string;
  isDeleted: boolean;
  deletedAt?: Date;
  createdBy?: mongoose.Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const blogCategorySchema = new Schema<IBlogCategory>(
  {
    name: { type: String, required: true, trim: true },
    isDeleted: { type: Boolean, default: false },
    deletedAt: { type: Date },
    createdBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true }
);

blogCategorySchema.index({ name: 1 });
blogCategorySchema.index({ isDeleted: 1 });

export const BlogCategory = mongoose.model<IBlogCategory>(
  "BlogCategory",
  blogCategorySchema, "demo_panel_blog_categories"
);
