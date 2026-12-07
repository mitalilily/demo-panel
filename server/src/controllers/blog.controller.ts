import type { Request, Response } from "express";
import mongoose from "mongoose";
import { Blog, BLOG_CATEGORIES, type IBlog, type BlogCategory } from "../models/Blog.js";
import { BlogCategory as BlogCategoryModel, type IBlogCategory } from "../models/BlogCategory.js";
import { uploadDocument, downloadDocument } from "../services/storage.js";
import { MIME_TO_EXT } from "../config/constants.js";
import logger from "../config/logger.js";

const TAG = "[BlogController]";

// ── Helpers ──

function buildCoverKey(slug: string, ext: string) {
  return `blogs/${slug}/cover.${ext}`;
}

/** Slugify a title. Falls back to a random suffix if the result is empty. */
function slugify(input: string): string {
  const base = input
    .toLowerCase()
    .trim()
    .replace(/[^\w\s-]/g, "")
    .replace(/[\s_-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return base || `post-${Date.now()}`;
}

/** Estimate reading time at ~200 words/min. */
function estimateReadTime(content: string): string {
  const words = content.trim().split(/\s+/).length;
  const minutes = Math.max(1, Math.ceil(words / 200));
  return `${minutes} min read`;
}

/** Resolve cover image key → public URL we serve via this controller. */
function buildCoverUrl(blog: { coverImageKey?: string; slug: string }): string | undefined {
  if (!blog.coverImageKey) return undefined;
  // We just need a URL the client can hit; the server proxies the bytes.
  // The filename suffix isn't used for lookup — only the slug + extension are.
  const ext = blog.coverImageKey.split(".").pop() || "jpg";
  return `/blogs/cover/${blog.slug}.${ext}`;
}

/** Public-shape projection: replaces storageKey with a hosted URL. */
function shapeBlog(blog: IBlog | (IBlog & { _id: mongoose.Types.ObjectId })) {
  const obj = "toObject" in blog ? blog.toObject() : blog;
  const { coverImageKey, ...rest } = obj;
  return {
    ...rest,
    coverImageUrl: buildCoverUrl({ coverImageKey, slug: obj.slug }),
  };
}

// ── Public read handlers ──────────────────────────────────────────

/**
 * GET /blogs — Public listing of published posts.
 * Query: ?category=Shipping%20Tips&page=1&limit=12
 *
 * Response shape includes a `featured` post (most recent published+featured)
 * separate from `posts` so the public site can render the hero card without
 * a second query.
 */
export async function handlePublicListBlogs(req: Request, res: Response) {
  const page = Math.max(1, parseInt((req.query.page as string) || "1", 10));
  const limit = Math.min(50, Math.max(1, parseInt((req.query.limit as string) || "12", 10)));
  const category = req.query.category as string | undefined;

  const filter: Record<string, unknown> = { status: "published" };
  if (category && category.trim() && category.trim() !== "All") {
    const escaped = category.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    filter.category = { $regex: new RegExp(`^${escaped}$`, "i") };
  }

  const [total, posts, featuredDoc, categoryDocs, distinctBlogCats] = await Promise.all([
    Blog.countDocuments(filter),
    Blog.find(filter)
      .sort({ publishedAt: -1, createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean<IBlog[]>(),
    // Featured query: most recent featured published post (ignores category filter
    // so the hero card stays consistent across category selections — change to
    // include filter if you want featured-per-category).
    Blog.findOne({ status: "published", isFeatured: true })
      .sort({ publishedAt: -1 })
      .lean<IBlog>(),
    BlogCategoryModel.find({ isDeleted: { $ne: true } }).lean(),
    Blog.distinct("category", { status: "published" }),
  ]);

  const categoryNamesSet = new Set<string>();
  if (Array.isArray(categoryDocs) && categoryDocs.length > 0) {
    categoryDocs.forEach((c: any) => {
      if (c?.name && typeof c.name === "string" && c.name.trim()) {
        categoryNamesSet.add(c.name.trim());
      }
    });
  } else {
    BLOG_CATEGORIES.forEach((c) => categoryNamesSet.add(c));
  }

  if (Array.isArray(distinctBlogCats)) {
    distinctBlogCats.forEach((c) => {
      if (typeof c === "string" && c.trim()) {
        categoryNamesSet.add(c.trim());
      }
    });
  }

  const activeNames = Array.from(categoryNamesSet);

  res.json({
    success: true,
    data: {
      posts: posts.map((b) => shapeBlog(b as IBlog)),
      featured: featuredDoc ? shapeBlog(featuredDoc as IBlog) : null,
      categories: ["All", ...activeNames],
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    },
  });
}

/**
 * GET /blogs/:slug — Public single-post fetch.
 */
export async function handlePublicGetBlog(req: Request, res: Response) {
  const blog = await Blog.findOne({ slug: req.params.slug, status: "published" }).lean<IBlog>();
  if (!blog) {
    res.status(404).json({ success: false, error: "Post not found" });
    return;
  }
  res.json({ success: true, blog: shapeBlog(blog as IBlog) });
}

/**
 * GET /blogs/cover/:filename — Proxy-serve a blog cover image from storage.
 *
 * The filename is `<slug>.<ext>`. We rebuild the storage key from the slug and
 * extension; the slug-vs-filename match isn't strictly required (the storage
 * key is the source of truth) but keeps URLs human-readable.
 */
export async function handleServeBlogCover(req: Request, res: Response) {
  const filename = req.params.filename;
  const lastDot = filename.lastIndexOf(".");
  if (lastDot === -1) {
    res.status(400).json({ success: false, error: "Invalid filename" });
    return;
  }
  const slug = filename.slice(0, lastDot);
  const ext = filename.slice(lastDot + 1);

  try {
    const { buffer, contentType } = await downloadDocument(buildCoverKey(slug, ext));
    res.set({
      "Content-Type": contentType,
      // Cache for 1 hour at the edge — invalidates naturally when the admin
      // re-uploads (key is overwritten).
      "Cache-Control": "public, max-age=3600",
      "Content-Length": String(buffer.length),
    });
    res.send(buffer);
  } catch {
    res.status(404).json({ success: false, error: "Cover image not found" });
  }
}

// ── Admin handlers ───────────────────────────────────────────────

/**
 * GET /admin/blogs — Admin listing (includes drafts).
 * Query: ?status=draft|published&search=keyword&page=1&limit=20
 */
export async function handleAdminListBlogs(req: Request, res: Response) {
  const page = Math.max(1, parseInt((req.query.page as string) || "1", 10));
  const limit = Math.min(100, Math.max(1, parseInt((req.query.limit as string) || "20", 10)));
  const status = req.query.status as string | undefined;
  const search = req.query.search as string | undefined;

  const filter: Record<string, unknown> = {};
  if (status === "draft" || status === "published") filter.status = status;
  if (search) {
    const regex = { $regex: search, $options: "i" };
    filter.$or = [{ title: regex }, { slug: regex }, { author: regex }];
  }

  const [total, blogs] = await Promise.all([
    Blog.countDocuments(filter),
    Blog.find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean<IBlog[]>(),
  ]);

  res.json({
    success: true,
    data: {
      blogs: blogs.map((b) => shapeBlog(b as IBlog)),
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    },
  });
}

/**
 * GET /admin/blogs/:id — Single blog by id (admin view, includes drafts).
 */
export async function handleAdminGetBlog(req: Request, res: Response) {
  const blog = await Blog.findById(req.params.id).lean<IBlog>();
  if (!blog) {
    res.status(404).json({ success: false, error: "Blog not found" });
    return;
  }
  res.json({ success: true, blog: shapeBlog(blog as IBlog) });
}

/**
 * POST /admin/blogs — Create a new blog post.
 * Slug auto-generated from title if not provided. Conflicts append `-2`, `-3`, etc.
 */
export async function handleCreateBlog(req: Request, res: Response) {
  const {
    title,
    excerpt,
    content,
    category,
    author,
    readTime,
    accentColor,
    status,
    isFeatured,
    seoTitle,
    seoDescription,
    slug: customSlug,
  } = req.body as Partial<IBlog>;

  if (!title || !excerpt || !content || !category || !author) {
    res.status(400).json({
      success: false,
      error: "title, excerpt, content, category, and author are required",
    });
    return;
  }

  const trimmedCategory = typeof category === "string" ? category.trim() : "";
  if (!trimmedCategory) {
    res.status(400).json({ success: false, error: "Valid category is required" });
    return;
  }

  // Resolve a unique slug. Walk numeric suffixes until we find one free.
  const baseSlug = customSlug ? slugify(customSlug) : slugify(title);
  let slug = baseSlug;
  let suffix = 2;
  while (await Blog.exists({ slug })) {
    slug = `${baseSlug}-${suffix++}`;
    if (suffix > 100) {
      res.status(500).json({ success: false, error: "Could not generate a unique slug" });
      return;
    }
  }

  const blog = await Blog.create({
    slug,
    title,
    excerpt,
    content,
    category: trimmedCategory,
    author,
    readTime: readTime || estimateReadTime(content),
    accentColor,
    status: status || "draft",
    isFeatured: !!isFeatured,
    publishedAt: status === "published" ? new Date() : undefined,
    seoTitle,
    seoDescription,
    createdBy: req.userId!,
  });

  logger.info(`${TAG} Created blog "${blog.title}" (slug=${blog.slug}, status=${blog.status})`);
  res.status(201).json({ success: true, blog: shapeBlog(blog) });
}

/**
 * PUT /admin/blogs/:id — Update an existing blog.
 *
 * Slug is editable but uniqueness is enforced; if the new slug clashes with
 * another post we 409 instead of silently appending. publishedAt is set on
 * the first transition from draft → published.
 */
export async function handleUpdateBlog(req: Request, res: Response) {
  const blog = await Blog.findById(req.params.id);
  if (!blog) {
    res.status(404).json({ success: false, error: "Blog not found" });
    return;
  }

  const {
    title,
    slug,
    excerpt,
    content,
    category,
    author,
    readTime,
    accentColor,
    status,
    isFeatured,
    seoTitle,
    seoDescription,
  } = req.body as Partial<IBlog>;

  if (slug && slug !== blog.slug) {
    const normalized = slugify(slug);
    const conflict = await Blog.exists({ slug: normalized, _id: { $ne: blog._id } });
    if (conflict) {
      res.status(409).json({ success: false, error: "Another post already uses that slug" });
      return;
    }
    blog.slug = normalized;
  }

  if (title !== undefined) blog.title = title;
  if (excerpt !== undefined) blog.excerpt = excerpt;
  if (content !== undefined) {
    blog.content = content;
    // Re-estimate read time if the editor didn't override it explicitly.
    if (readTime === undefined) blog.readTime = estimateReadTime(content);
  }
  if (category !== undefined) {
    const trimmedCategory = typeof category === "string" ? category.trim() : "";
    if (!trimmedCategory) {
      res.status(400).json({ success: false, error: "Valid category is required" });
      return;
    }
    blog.category = trimmedCategory;
  }
  if (author !== undefined) blog.author = author;
  if (readTime !== undefined) blog.readTime = readTime;
  if (accentColor !== undefined) blog.accentColor = accentColor;
  if (isFeatured !== undefined) blog.isFeatured = !!isFeatured;
  if (seoTitle !== undefined) blog.seoTitle = seoTitle;
  if (seoDescription !== undefined) blog.seoDescription = seoDescription;

  // Track first-time publication so publishedAt reflects when it actually went live.
  if (status !== undefined && status !== blog.status) {
    blog.status = status;
    if (status === "published" && !blog.publishedAt) {
      blog.publishedAt = new Date();
    }
  }

  await blog.save();
  logger.info(`${TAG} Updated blog "${blog.title}" (slug=${blog.slug})`);
  res.json({ success: true, blog: shapeBlog(blog) });
}

/**
 * DELETE /admin/blogs/:id — Hard delete.
 *
 * Cover image is left in S3 — there's no cascading-delete on storage. If
 * orphan cleanup matters, add a separate sweep later.
 */
export async function handleDeleteBlog(req: Request, res: Response) {
  const blog = await Blog.findByIdAndDelete(req.params.id).lean<IBlog>();
  if (!blog) {
    res.status(404).json({ success: false, error: "Blog not found" });
    return;
  }
  logger.info(`${TAG} Deleted blog "${blog.title}" (slug=${blog.slug})`);
  res.json({ success: true });
}

/**
 * POST /admin/blogs/:id/inline-image — Upload an image to be embedded inside
 * the post body via the rich-text editor. Returns the public URL the editor
 * inserts as an `<img src>`.
 *
 * Each upload is stored under blogs/<slug>/inline/<timestamp>-<rand>.<ext> so
 * a single post can have many inline images without overwriting each other.
 */
export async function handleUploadInlineImage(req: Request, res: Response) {
  const file = req.file;
  if (!file) {
    res.status(400).json({ success: false, error: "No file uploaded" });
    return;
  }

  const blog = await Blog.findById(req.params.id);
  if (!blog) {
    res.status(404).json({ success: false, error: "Blog not found" });
    return;
  }

  const ext = MIME_TO_EXT[file.mimetype] || "jpg";
  const filename = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const storageKey = `blogs/${blog.slug}/inline/${filename}`;

  await uploadDocument(storageKey, file.buffer, file.mimetype);

  // The public route already serves anything under /blogs/cover/<filename> by
  // looking up the storage key from the slug + filename. For inline images we
  // expose a parallel route that takes the slug and inline filename so the
  // editor can paste the URL straight into the markup.
  const url = `/blogs/${blog.slug}/inline/${filename}`;

  logger.info(`${TAG} Uploaded inline image for blog "${blog.title}" → ${storageKey}`);
  res.json({ success: true, url });
}

/**
 * GET /blogs/:slug/inline/:filename — Public proxy-serve for inline images.
 * Falls under the public router so the marketing site (and admin preview) can
 * load the images without auth.
 */
export async function handleServeInlineImage(req: Request, res: Response) {
  const { slug, filename } = req.params;
  const storageKey = `blogs/${slug}/inline/${filename}`;

  try {
    const { buffer, contentType } = await downloadDocument(storageKey);
    res.set({
      "Content-Type": contentType,
      "Cache-Control": "public, max-age=86400", // 24h — inline images rarely change
      "Content-Length": String(buffer.length),
    });
    res.send(buffer);
  } catch {
    res.status(404).json({ success: false, error: "Image not found" });
  }
}

/**
 * POST /admin/blogs/:id/cover — Upload or replace a blog cover image.
 * Multipart: file field "cover".
 */
export async function handleUploadCover(req: Request, res: Response) {
  const file = req.file;
  if (!file) {
    res.status(400).json({ success: false, error: "No file uploaded" });
    return;
  }

  const blog = await Blog.findById(req.params.id);
  if (!blog) {
    res.status(404).json({ success: false, error: "Blog not found" });
    return;
  }

  const ext = MIME_TO_EXT[file.mimetype] || "jpg";
  const storageKey = buildCoverKey(blog.slug, ext);

  await uploadDocument(storageKey, file.buffer, file.mimetype);

  blog.coverImageKey = storageKey;
  await blog.save();

  logger.info(`${TAG} Uploaded cover for blog "${blog.title}" → ${storageKey}`);
  res.json({ success: true, blog: shapeBlog(blog) });
}

// ── Category handlers (with soft delete) ───────────────────────

/**
 * GET /admin/blogs/categories (and /blogs/categories)
 * Returns all active (non-deleted) categories. Auto-seeds defaults if empty.
 */
export async function handleListCategories(_req: Request, res: Response) {
  const count = await BlogCategoryModel.countDocuments();
  if (count === 0) {
    const existingFromBlogs = await Blog.distinct("category");
    const names = Array.from(new Set([...BLOG_CATEGORIES, ...existingFromBlogs])).filter(Boolean);
    await BlogCategoryModel.insertMany(
      names.map((name) => ({ name })),
      { ordered: false }
    ).catch(() => {});
  }

  const categories = await BlogCategoryModel.find({ isDeleted: { $ne: true } })
    .sort({ createdAt: 1 })
    .lean();

  res.json({ success: true, categories });
}

/**
 * POST /admin/blogs/categories
 * Create or restore a category.
 */
export async function handleCreateCategory(req: Request, res: Response) {
  const name = typeof req.body.name === "string" ? req.body.name.trim() : "";
  if (!name) {
    res.status(400).json({ success: false, error: "Category name is required" });
    return;
  }

  const existing = await BlogCategoryModel.findOne({
    name: { $regex: new RegExp(`^${name}$`, "i") },
  });

  if (existing) {
    if (existing.isDeleted) {
      existing.isDeleted = false;
      existing.deletedAt = undefined;
      await existing.save();
    }
    res.status(200).json({ success: true, category: existing });
    return;
  }

  const category = await BlogCategoryModel.create({
    name,
    createdBy: req.userId ? new mongoose.Types.ObjectId(String(req.userId)) : undefined,
  });

  res.status(201).json({ success: true, category });
}

/**
 * DELETE /admin/blogs/categories/:id
 * SOFT DELETE: Marks the category as deleted so it won't appear in active lists.
 * IMPORTANT: Blogs associated with this category are NOT DELETED — they remain intact.
 */
export async function handleSoftDeleteCategory(req: Request, res: Response) {
  const { id } = req.params;
  const category = await BlogCategoryModel.findById(id);
  if (!category) {
    res.status(404).json({ success: false, error: "Category not found" });
    return;
  }

  category.isDeleted = true;
  category.deletedAt = new Date();
  await category.save();

  logger.info(`${TAG} Soft-deleted category "${category.name}" (id=${category._id}). Existing blogs were not deleted.`);
  res.json({
    success: true,
    message: `Category "${category.name}" deleted. Blogs in this category were not deleted.`,
  });
}
