import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  Form,
  Input,
  Select,
  Switch,
  Button,
  Upload,
  message,
  ColorPicker,
  Spin,
  Divider,
  Modal,
} from "antd";
import { Save, ArrowLeft, Image as ImageIcon, Eye, Plus, Trash2 } from "lucide-react";
import type { RcFile } from "antd/es/upload/interface";
import { toApiUrl } from "@/lib/api";
import {
  useBlog,
  useCreateBlog,
  useUpdateBlog,
  useUploadBlogCover,
  useBlogCategories,
  useCreateBlogCategory,
  useDeleteBlogCategory,
} from "./queries";
import { type CreateBlogPayload, type BlogStatus } from "./types";
import RichTextEditor from "./components/RichTextEditor";

const { TextArea } = Input;

interface FormValues {
  title: string;
  slug?: string;
  excerpt: string;
  content: string;
  category: string;
  author: string;
  readTime?: string;
  accentColor?: string;
  status: BlogStatus;
  isFeatured: boolean;
  seoTitle?: string;
  seoDescription?: string;
}

const DEFAULT_VALUES: FormValues = {
  title: "",
  slug: "",
  excerpt: "",
  content: "",
  category: "Shipping Tips",
  author: "",
  readTime: "",
  accentColor: "#168594",
  status: "draft",
  isFeatured: false,
  seoTitle: "",
  seoDescription: "",
};

export default function BlogEditorPage() {
  const navigate = useNavigate();
  const { id } = useParams<{ id: string }>();
  const isEdit = !!id;

  const [form] = Form.useForm<FormValues>();
  const [pendingCover, setPendingCover] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const previewBlobRef = useRef<string | null>(null);

  const { data: existing, isLoading } = useBlog(id);
  const createBlog = useCreateBlog();
  const updateBlog = useUpdateBlog();
  const uploadCover = useUploadBlogCover();
  const { data: dbCategories = [] } = useBlogCategories();
  const deleteCategory = useDeleteBlogCategory();

  const [isCategorySelectOpen, setIsCategorySelectOpen] = useState(false);
  const [isAddCategoryModalOpen, setIsAddCategoryModalOpen] = useState(false);
  const handleDeleteCategory = (id: string, name: string) => {
    Modal.confirm({
      title: `Delete category "${name}"?`,
      content: "Blogs in this category will not be deleted. They will remain intact.",
      okText: "Delete",
      okType: "danger",
      cancelText: "Cancel",
      onOk: async () => {
        try {
          await deleteCategory.mutateAsync(id);
          message.success(`Category "${name}" deleted. Existing blogs were not deleted.`);
        } catch {
          message.error("Failed to delete category");
        }
      },
    });
  };

  const selectOptions = useMemo(() => {
    const list = [...dbCategories];
    if (existing?.category && !list.some((c) => c.name === existing.category)) {
      list.unshift({ _id: "", name: existing.category });
    }
    return list.map((c) => ({
      value: c.name,
      label: (
        <div className="flex items-center justify-between w-full group py-0.5">
          <span className="truncate">{c.name}</span>
          {c._id && (
            <button
              type="button"
              className="text-muted hover:text-error opacity-40 hover:opacity-100 p-1 rounded"
              title="Delete category"
              onClick={(e) => {
                e.stopPropagation();
                handleDeleteCategory(c._id, c.name);
              }}
              onMouseDown={(e) => e.stopPropagation()}
            >
              <Trash2 size={13} />
            </button>
          )}
        </div>
      ),
    }));
  }, [dbCategories, existing?.category]);

  // Hydrate form when editing.
  useEffect(() => {
    if (existing) {
      form.setFieldsValue({
        title: existing.title,
        slug: existing.slug,
        excerpt: existing.excerpt,
        content: existing.content,
        category: existing.category,
        author: existing.author,
        readTime: existing.readTime,
        accentColor: existing.accentColor || "#168594",
        status: existing.status,
        isFeatured: existing.isFeatured,
        seoTitle: existing.seoTitle,
        seoDescription: existing.seoDescription,
      });
    }
  }, [existing, form]);

  // Revoke any object URLs we created when the component unmounts so we don't
  // leak memory across cover-image previews.
  useEffect(() => {
    return () => {
      if (previewBlobRef.current) URL.revokeObjectURL(previewBlobRef.current);
    };
  }, []);

  const existingCoverUrl = useMemo(() => {
    if (!existing?.coverImageUrl) return null;
    // Server returns /blogs/cover/<slug>.<ext>; admin axios baseURL is /api/admin
    // so we hit the public route directly via /api prefix.
    return toApiUrl(existing.coverImageUrl);
  }, [existing?.coverImageUrl]);

  const displayCoverUrl = previewUrl || existingCoverUrl;

  function handleCoverChange(file: RcFile) {
    // Revoke any prior preview URL before creating a new one.
    if (previewBlobRef.current) URL.revokeObjectURL(previewBlobRef.current);
    const url = URL.createObjectURL(file);
    previewBlobRef.current = url;
    setPreviewUrl(url);
    setPendingCover(file);
    return false; // prevent auto-upload, we'll upload after save
  }

  async function handleSave(publishNow?: boolean) {
    // Validate the form first. Antd's validateFields rejects with
    // `{ errorFields: [...] }` (NOT a regular Error) — we surface those as
    // a toast so the user sees something even when the offending field is
    // off-screen on a long form.
    let values: FormValues;
    try {
      values = await form.validateFields();
    } catch (validationErr) {
      const fields = (validationErr as { errorFields?: Array<{ name: (string | number)[]; errors: string[] }> })
        .errorFields;
      if (fields && fields.length > 0) {
        const labels = fields
          .map((f) => f.errors[0] || `${f.name.join(".")}: invalid`)
          .slice(0, 3)
          .join(" • ");
        message.error(`Please fix the form: ${labels}`);
        // Scroll to the first field with an error so the user can see it.
        form.scrollToField(fields[0].name as (string | number)[], { behavior: "smooth", block: "center" });
      } else {
        message.error("Please complete all required fields before saving.");
      }
      return;
    }

    try {
      const payload: CreateBlogPayload = {
        ...values,
        status: publishNow ? "published" : values.status,
      };

      let savedId: string;
      if (isEdit && id) {
        await updateBlog.mutateAsync({ id, ...payload });
        savedId = id;
      } else {
        const created = await createBlog.mutateAsync(payload);
        savedId = created._id;
      }

      // Upload cover after the post exists (we need its id).
      if (pendingCover) {
        await uploadCover.mutateAsync({ id: savedId, file: pendingCover });
        setPendingCover(null);
        if (previewBlobRef.current) {
          URL.revokeObjectURL(previewBlobRef.current);
          previewBlobRef.current = null;
        }
        setPreviewUrl(null);
      }

      message.success(publishNow ? "Blog published" : isEdit ? "Blog updated" : "Draft saved");

      // Redirect logic:
      //   - Publish (any post)         → /blogs (the list, where the user expects to land)
      //   - Save Draft on a NEW post   → /blogs/<id>/edit so the cover/inline-image upload
      //                                  buttons unlock without losing the post id
      //   - Save Draft on existing post → stay put
      if (publishNow) {
        navigate("/blogs");
      } else if (!isEdit) {
        navigate(`/blogs/${savedId}/edit`, { replace: true });
      }
    } catch (err) {
      // Network / server errors — surface a top-level toast instead of failing silently.
      const axiosMsg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error;
      message.error(axiosMsg || (err as Error)?.message || "Something went wrong while saving");
    }
  }

  if (isEdit && isLoading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Spin />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="bg-background-elevated border border-border-light rounded-xl px-3 py-3 sm:px-5 sm:py-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Button
              icon={<ArrowLeft size={16} />}
              onClick={() => navigate("/blogs")}
              size="small"
            />
            <h1 className="text-base sm:text-lg font-semibold text-foreground truncate">
              {isEdit ? "Edit Blog Post" : "New Blog Post"}
            </h1>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <Button
              icon={<Save size={16} />}
              onClick={() => handleSave(false)}
              loading={createBlog.isPending || updateBlog.isPending}
            >
              Save Draft
            </Button>
            <Button
              type="primary"
              icon={<Eye size={16} />}
              onClick={() => handleSave(true)}
              loading={createBlog.isPending || updateBlog.isPending}
            >
              {isEdit && existing?.status === "published" ? "Update & Republish" : "Publish"}
            </Button>
          </div>
        </div>
      </div>

      {/* Editor — responsive 2-column on lg, stacked on mobile */}
      <Form
        form={form}
        layout="vertical"
        initialValues={DEFAULT_VALUES}
        requiredMark="optional"
      >
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {/* ── Main column ── */}
          <div className="lg:col-span-2 space-y-4">
            <div className="bg-background-elevated border border-border-light rounded-xl p-3 sm:p-5">
              <Form.Item
                label="Title"
                name="title"
                rules={[{ required: true, message: "Title is required" }]}
              >
                <Input placeholder="10 Strategies to Reduce RTO" size="large" />
              </Form.Item>

              <Form.Item
                label="Slug"
                name="slug"
                tooltip="URL-safe identifier. Auto-generated from title if left empty."
              >
                <Input placeholder="reduce-rto-strategies" />
              </Form.Item>

              <Form.Item
                label="Excerpt"
                name="excerpt"
                rules={[{ required: true, message: "Excerpt is required" }]}
                tooltip="Short summary shown on the listing card and used as og:description"
              >
                <TextArea
                  rows={3}
                  maxLength={500}
                  showCount
                  placeholder="A short summary of what this post is about..."
                />
              </Form.Item>
            </div>

            <div className="bg-background-elevated border border-border-light rounded-xl p-3 sm:p-5">
              <div className="text-xs font-medium text-foreground mb-2">
                Content <span className="text-error">*</span>
              </div>
              <Form.Item
                name="content"
                rules={[
                  {
                    validator: (_, value) => {
                      // TipTap leaves an empty <p></p> when the editor is blank,
                      // so we strip tags and check for actual text.
                      const stripped = (value || "").replace(/<[^>]*>/g, "").trim();
                      return stripped
                        ? Promise.resolve()
                        : Promise.reject(new Error("Content is required"));
                    },
                  },
                ]}
                className="!mb-0"
              >
                <FormRichTextEditor blogId={id} />
              </Form.Item>
            </div>

            <div className="bg-background-elevated border border-border-light rounded-xl p-3 sm:p-5">
              <h3 className="text-sm font-semibold text-foreground mb-3">SEO</h3>
              <Form.Item
                label="SEO Title"
                name="seoTitle"
                tooltip="Defaults to post title if empty"
              >
                <Input maxLength={200} showCount />
              </Form.Item>
              <Form.Item
                label="SEO Description"
                name="seoDescription"
                tooltip="Defaults to excerpt if empty"
                className="!mb-0"
              >
                <TextArea rows={3} maxLength={500} showCount />
              </Form.Item>
            </div>
          </div>

          {/* ── Sidebar column ── */}
          <div className="space-y-4">
            <div className="bg-background-elevated border border-border-light rounded-xl p-3 sm:p-5">
              <h3 className="text-sm font-semibold text-foreground mb-3">Cover Image</h3>
              {displayCoverUrl ? (
                <div className="relative aspect-video rounded-lg overflow-hidden border border-border-light mb-3 bg-background">
                  <img
                    src={displayCoverUrl}
                    alt="Cover preview"
                    className="w-full h-full object-cover"
                  />
                </div>
              ) : (
                <div className="aspect-video rounded-lg border border-dashed border-border-light bg-background flex flex-col items-center justify-center text-muted mb-3">
                  <ImageIcon size={32} />
                  <p className="text-xs mt-2">No cover image</p>
                </div>
              )}
              <Upload
                beforeUpload={handleCoverChange}
                showUploadList={false}
                accept="image/png,image/jpeg,image/webp"
                maxCount={1}
              >
                <Button block icon={<ImageIcon size={14} />}>
                  {displayCoverUrl ? "Replace Image" : "Upload Image"}
                </Button>
              </Upload>
              <p className="text-xs text-muted mt-2">
                JPEG, PNG or WebP. Max 5MB. Recommended 1200×630.
              </p>
            </div>

            <div className="bg-background-elevated border border-border-light rounded-xl p-3 sm:p-5">
              <Form.Item
                label="Category"
                name="category"
                rules={[{ required: true }]}
              >
                <Select
                  open={isCategorySelectOpen}
                  onDropdownVisibleChange={setIsCategorySelectOpen}
                  showSearch
                  placeholder="Select category"
                  optionLabelProp="value"
                  filterOption={(input, option) =>
                    String(option?.value ?? "").toLowerCase().includes(input.toLowerCase())
                  }
                  options={selectOptions}
                  dropdownRender={(menu) => (
                    <>
                      {menu}
                      <Divider className="!my-1.5" />
                      <div className="p-1.5 pt-0">
                        <Button
                          type="dashed"
                          block
                          size="small"
                          icon={<Plus size={14} />}
                          onClick={() => {
                            setIsCategorySelectOpen(false);
                            setIsAddCategoryModalOpen(true);
                          }}
                        >
                          Add Custom Category
                        </Button>
                      </div>
                    </>
                  )}
                />
              </Form.Item>

              <Form.Item
                label="Author"
                name="author"
                rules={[{ required: true, message: "Author is required" }]}
              >
                <Input placeholder="Arjun Patel" />
              </Form.Item>

              <Form.Item
                label="Read Time"
                name="readTime"
                tooltip="Auto-estimated from content if empty"
              >
                <Input placeholder="5 min read" />
              </Form.Item>

              <Form.Item
                label="Accent Color"
                name="accentColor"
                tooltip="Used as the card background gradient when no cover image is set"
              >
                <ColorPicker
                  format="hex"
                  showText
                  onChange={(_, hex) => form.setFieldValue("accentColor", hex)}
                />
              </Form.Item>
            </div>

            <div className="bg-background-elevated border border-border-light rounded-xl p-3 sm:p-5 space-y-3">
              <Form.Item
                label="Status"
                name="status"
                rules={[{ required: true }]}
                className="!mb-0"
              >
                <Select
                  options={[
                    { value: "draft", label: "Draft" },
                    { value: "published", label: "Published" },
                  ]}
                />
              </Form.Item>

              <Form.Item
                label="Featured"
                name="isFeatured"
                valuePropName="checked"
                tooltip="Featured posts are shown in the hero card on the listing page"
                className="!mb-0"
              >
                <Switch />
              </Form.Item>
            </div>
          </div>
        </div>
      </Form>

      {/* Dialog box for adding custom category */}
      <AddCategoryModal
        open={isAddCategoryModalOpen}
        onClose={() => setIsAddCategoryModalOpen(false)}
        onSuccess={(name) => form.setFieldValue("category", name)}
      />
    </div>
  );
}

// ── Category Dialog ─────────────────────────────────────────────
function AddCategoryModal({
  open,
  onClose,
  onSuccess,
}: {
  open: boolean;
  onClose: () => void;
  onSuccess: (name: string) => void;
}) {
  const [form] = Form.useForm<{ name: string }>();
  const createCategory = useCreateBlogCategory();

  const handleFinish = async (values: { name: string }) => {
    const trimmed = values.name.trim();
    if (!trimmed) return;
    try {
      const created = await createCategory.mutateAsync(trimmed);
      message.success(`Category "${trimmed}" added successfully`);
      form.resetFields();
      onClose();
      onSuccess(created.name);
    } catch (err: any) {
      message.error(err?.response?.data?.message || "Failed to add category");
    }
  };

  const handleClose = () => {
    form.resetFields();
    onClose();
  };

  return (
    <Modal
      title="Add Custom Category"
      open={open}
      onCancel={handleClose}
      onOk={() => form.submit()}
      confirmLoading={createCategory.isPending}
      okText="Add Category"
      cancelText="Cancel"
      destroyOnClose
    >
      <Form
        form={form}
        layout="vertical"
        onFinish={handleFinish}
        className="pt-2"
      >
        <Form.Item
          name="name"
          label="Category Name"
          rules={[
            { required: true, message: "Please enter category name" },
            {
              validator: (_, value) => {
                if (value && !value.trim()) {
                  return Promise.reject(new Error("Category name cannot be empty"));
                }
                return Promise.resolve();
              },
            },
          ]}
        >
          <Input
            placeholder="e.g. Warehouse & Logistics"
            maxLength={100}
            autoFocus
          />
        </Form.Item>
      </Form>
    </Modal>
  );
}

// ── Form adapter for RichTextEditor ─────────────────────────────
// Ant Design's Form.Item clones the immediate child and injects `value` +
// `onChange` props. RichTextEditor's signature requires both, so this small
// adapter bridges the contract — it also lets us pass blogId through without
// Form.Item complaining about an unknown prop.

function FormRichTextEditor({
  value,
  onChange,
  blogId,
}: {
  value?: string;
  onChange?: (html: string) => void;
  blogId?: string;
}) {
  return (
    <RichTextEditor
      value={value ?? ""}
      onChange={(html) => onChange?.(html)}
      blogId={blogId}
    />
  );
}
