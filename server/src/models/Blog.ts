import mongoose, { Schema, type Document } from "mongoose";

// ── Constants ──

export const BLOG_STATUSES = ["draft", "published"] as const;
export type BlogStatus = (typeof BLOG_STATUSES)[number];

export const BLOG_CATEGORIES = [
  "Shipping Tips",
  "E-commerce",
  "Industry News",
  "Product Updates",
  "Guides",
] as const;
export type BlogCategory = string;

// ── Document interface ──

export interface IBlog extends Document {
  _id: mongoose.Types.ObjectId;
  /** URL-safe identifier — used in /blogs/:slug on the public site. Unique. */
  slug: string;
  title: string;
  /** Short description shown on blog cards + used as og:description. */
  excerpt: string;
  /** HTML body — produced by the TipTap rich-text editor in the admin panel.
   *  The marketing site sanitizes it with DOMPurify before rendering. */
  content: string;
  category: BlogCategory;
  author: string;
  /** Estimated reading time, e.g. "5 min read". Auto-computed from content if not provided. */
  readTime: string;
  /** Storage key for the cover image (S3). Served via GET /blogs/cover/:filename. */
  coverImageKey?: string;
  /** Optional accent color (hex) used as a background gradient when no cover image is set. */
  accentColor?: string;
  status: BlogStatus;
  /** Featured posts get the large hero card on the listing page. Only one should be featured at a time, but the model doesn't enforce that — the listing query just picks the most recent featured post. */
  isFeatured: boolean;
  publishedAt?: Date;
  /** SEO meta — falls back to title/excerpt if not provided. */
  seoTitle?: string;
  seoDescription?: string;
  /** Admin who created the post (for audit). */
  createdBy: mongoose.Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

// ── Schema ──

const blogSchema = new Schema<IBlog>(
  {
    slug: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      match: [/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Slug must be lowercase, alphanumeric, hyphen-separated"],
    },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    excerpt: { type: String, required: true, trim: true, maxlength: 500 },
    content: { type: String, required: true },
    category: { type: String, required: true, trim: true, maxlength: 100 },
    author: { type: String, required: true, trim: true, maxlength: 100 },
    readTime: { type: String, required: true, trim: true, default: "5 min read" },
    coverImageKey: { type: String, trim: true },
    accentColor: {
      type: String,
      trim: true,
      match: [/^#[0-9a-fA-F]{6}$/, "Accent color must be a 6-digit hex value (e.g. #546B41)"],
    },
    status: {
      type: String,
      required: true,
      enum: BLOG_STATUSES,
      default: "draft",
    },
    isFeatured: { type: Boolean, default: false },
    publishedAt: { type: Date },
    seoTitle: { type: String, trim: true, maxlength: 200 },
    seoDescription: { type: String, trim: true, maxlength: 500 },
    createdBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
  },
  { timestamps: true },
);

// Listing query: published posts ordered by publishedAt desc.
blogSchema.index({ status: 1, publishedAt: -1 });
// Filter by category on the public listing.
blogSchema.index({ category: 1, publishedAt: -1 });
// Featured-post query.
blogSchema.index({ isFeatured: 1, publishedAt: -1 });

export const Blog = mongoose.model<IBlog>("Blog", blogSchema, "demo_panel_blogs");
