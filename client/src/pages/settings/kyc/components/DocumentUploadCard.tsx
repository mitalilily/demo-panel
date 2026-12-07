import { useRef, useState, useCallback, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Upload,
  FileText,
  CheckCircle2,
  XCircle,
  Clock,
  Loader2,
  Image as ImageIcon,
  Eye,
  X,
  RotateCcw,
  ExternalLink,
} from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { DOCUMENT_LABELS, DOCUMENT_ACCEPT } from "../config";
import { useUploadKycDocument } from "../queries";
import type { DocumentField, DocumentKey } from "../types";

interface DocumentUploadCardProps {
  documentKey: DocumentKey;
  field: DocumentField;
  /** Opens the camera for the selfie card. Omit inside the wizard, where the
   *  selfie has its own step. */
  onRetakeSelfie?: () => void;
  /** Not needed to submit KYC — shown with an "Optional" tag */
  optional?: boolean;
}

/**
 * Per-status presentation. The tints come from theme tokens that carry their
 * own alpha (`successBg`, `errorBg`, `accentBg`, `primaryBg`) rather than
 * Tailwind opacity modifiers — an opacity modifier on a `var()` colour
 * compiles to no CSS at all, which is why these cards used to render flat.
 */
const STATUS_CONFIG = {
  not_uploaded: {
    icon: Upload,
    label: "Not uploaded",
    pill: "bg-surface-muted text-muted",
    tile: "bg-surface-muted text-tertiary",
    card: "border-dashed border-border",
  },
  pending: {
    icon: Clock,
    label: "Under review",
    pill: "bg-accent-bg text-accent",
    tile: "bg-accent-bg text-accent",
    card: "border-border-light",
  },
  approved: {
    icon: CheckCircle2,
    label: "Approved",
    pill: "bg-success-bg text-success",
    tile: "bg-success-bg text-success",
    card: "border-success-border",
  },
  rejected: {
    icon: XCircle,
    label: "Needs re-upload",
    pill: "bg-error-bg text-error",
    tile: "bg-error-bg text-error",
    card: "border-error-border",
  },
};

export function DocumentUploadCard({
  documentKey,
  field,
  onRetakeSelfie,
  optional = false,
}: DocumentUploadCardProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [showPreview, setShowPreview] = useState(false);
  const [previewBlobUrl, setPreviewBlobUrl] = useState<string | null>(null);
  const [previewMime, setPreviewMime] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const uploadMutation = useUploadKycDocument();

  const status = field?.status || "not_uploaded";
  const config = STATUS_CONFIG[status];
  const StatusIcon = config.icon;
  const label = DOCUMENT_LABELS[documentKey];
  const accept = DOCUMENT_ACCEPT[documentKey];

  // The stored url is the S3 object key (e.g. "kyc/<userId>/aadhaar.webp") —
  // its last segment is the filename the serve endpoint expects.
  const storedFilename = field?.url?.split("/").pop() || "";
  const hasFile = !!field?.url && status !== "not_uploaded";
  const isPdf = field?.mime === "application/pdf";

  /** Drop the cached blob so the next preview re-fetches the new file */
  const clearCachedPreview = useCallback(() => {
    setPreviewBlobUrl((current) => {
      if (current) URL.revokeObjectURL(current);
      return null;
    });
    setPreviewMime(null);
  }, []);

  // Release the blob when the card goes away
  useEffect(() => clearCachedPreview, [clearCachedPreview]);

  /** Fetch the document through the authenticated API and show it in a modal */
  const openPreview = useCallback(async () => {
    if (!storedFilename) {
      toast.error("This document has no file to preview");
      return;
    }

    setShowPreview(true);
    if (previewBlobUrl) return; // already fetched

    setPreviewLoading(true);
    try {
      const res = await api.get(`/kyc/document/${documentKey}/${storedFilename}`, {
        responseType: "blob",
      });
      const blob = res.data as Blob;
      setPreviewBlobUrl(URL.createObjectURL(blob));
      // Trust the served Content-Type — records uploaded before `mime` was
      // stored have no mime on the field at all.
      setPreviewMime(blob.type || field?.mime || "");
    } catch {
      toast.error("Failed to load document preview");
      setShowPreview(false);
    } finally {
      setPreviewLoading(false);
    }
  }, [documentKey, storedFilename, previewBlobUrl, field?.mime]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ""; // allow re-picking the same file
    if (!file) return;

    if (file.size > 5 * 1024 * 1024) {
      toast.error("File size must be less than 5 MB");
      return;
    }

    try {
      await uploadMutation.mutateAsync({ documentKey, file });
      clearCachedPreview();
      toast.success(hasFile ? `${label} updated` : `${label} uploaded`, {
        description: "Our team will review it shortly.",
      });
    } catch (err: any) {
      const message =
        err?.response?.data?.error || err?.message || "Upload failed";
      toast.error(message);
    }
  };

  const isSelfie = documentKey === "selfie";
  // The selfie is captured with the camera, every other document is a file.
  const canRetakeSelfie = isSelfie && !!onRetakeSelfie;
  const canUpload = !isSelfie;
  const uploading = uploadMutation.isPending;
  const isPdfPreview =
    previewMime === "application/pdf" ||
    (!previewMime && storedFilename.toLowerCase().endsWith(".pdf"));

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      className={`flex h-full flex-col overflow-hidden rounded-xl border bg-background-elevated transition-colors ${config.card}`}
    >
      {/* Identity */}
      <div className="flex items-start gap-3 p-4">
        <div
          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${config.tile}`}
        >
          {hasFile && isPdf ? (
            <FileText className="h-5 w-5" />
          ) : hasFile ? (
            <ImageIcon className="h-5 w-5" />
          ) : (
            <Upload className="h-5 w-5" />
          )}
        </div>

        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold leading-snug text-foreground">
            {label}
            {optional && (
              <span className="ml-1.5 text-xs font-medium text-muted">
                (Optional)
              </span>
            )}
          </p>
          <span
            className={`mt-1.5 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold ${config.pill}`}
          >
            <StatusIcon className="h-3 w-3" />
            {config.label}
          </span>
        </div>
      </div>

      {/* Why it was rejected */}
      {status === "rejected" && field?.rejectionReason && (
        <div className="mx-4 mb-4 rounded-lg bg-error-bg px-3 py-2">
          <p className="text-xs font-medium leading-relaxed text-error">
            {field.rejectionReason}
          </p>
        </div>
      )}

      {/* Actions — pinned to the bottom so cards in a row line up */}
      <div className="mt-auto flex items-center gap-2 border-t border-border-light px-3 py-2.5">
        {hasFile && (
          <button
            type="button"
            onClick={openPreview}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-border-light px-3 py-2 text-xs font-bold text-foreground transition-colors hover:border-primary hover:text-primary"
          >
            <Eye className="h-3.5 w-3.5" />
            View
          </button>
        )}

        {canRetakeSelfie && (
          <button
            type="button"
            onClick={onRetakeSelfie}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-primary-bg px-3 py-2 text-xs font-bold text-primary transition-colors hover:bg-primary hover:text-white"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            {hasFile ? "Re-take" : "Take photo"}
          </button>
        )}

        {/* Selfie inside the wizard — its own step owns the camera */}
        {isSelfie && !onRetakeSelfie && (
          <p className="flex-1 py-2 text-center text-xs font-medium text-muted">
            Captured in the selfie step
          </p>
        )}

        {canUpload && (
          <>
            <input
              ref={fileInputRef}
              type="file"
              accept={accept}
              onChange={handleFileChange}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={uploading}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-primary-bg px-3 py-2 text-xs font-bold text-primary transition-colors hover:bg-primary hover:text-white disabled:cursor-not-allowed disabled:opacity-60"
            >
              {uploading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Upload className="h-3.5 w-3.5" />
              )}
              {uploading ? "Uploading" : hasFile ? "Update" : "Upload"}
            </button>
          </>
        )}
      </div>

      {/* Document preview modal */}
      <AnimatePresence>
        {showPreview && hasFile && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-2 sm:p-4"
            onClick={() => setShowPreview(false)}
          >
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              className={`relative flex w-full flex-col overflow-hidden rounded-2xl border border-border-light bg-background-elevated shadow-2xl ${
                isPdfPreview
                  ? "h-[94vh] max-w-container-xl"
                  : "max-h-[90vh] max-w-container-sm"
              }`}
            >
              <div className="flex items-start justify-between gap-3 border-b border-border-light px-5 py-3">
                <div className="min-w-0">
                  <p className="text-sm font-bold leading-snug text-foreground">
                    {label}
                  </p>
                  <span
                    className={`mt-1 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold ${config.pill}`}
                  >
                    <StatusIcon className="h-3 w-3" />
                    {config.label}
                  </span>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  {previewBlobUrl && (
                    <button
                      type="button"
                      onClick={() => window.open(previewBlobUrl, "_blank", "noopener")}
                      title="Open in a new tab"
                      className="flex h-8 w-8 items-center justify-center rounded-lg text-muted transition-colors hover:bg-surface-muted hover:text-primary"
                    >
                      <ExternalLink className="h-4 w-4" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowPreview(false)}
                    title="Close"
                    className="flex h-8 w-8 items-center justify-center rounded-lg text-muted transition-colors hover:bg-surface-muted hover:text-foreground"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <div
                className={`flex min-h-0 flex-1 items-center justify-center overflow-auto ${
                  isPdfPreview && previewBlobUrl ? "bg-surface-muted" : "p-4"
                }`}
              >
                {previewLoading && (
                  <div className="flex flex-col items-center gap-2 py-16">
                    <Loader2 className="h-6 w-6 animate-spin text-primary" />
                    <p className="text-xs text-muted">Loading document...</p>
                  </div>
                )}
                {!previewLoading &&
                  previewBlobUrl &&
                  (isPdfPreview ? (
                    <iframe
                      src={`${previewBlobUrl}#view=FitH`}
                      title={label}
                      className="h-full w-full border-0"
                    />
                  ) : (
                    <img
                      src={previewBlobUrl}
                      alt={label}
                      className="max-h-full max-w-full rounded-lg object-contain"
                    />
                  ))}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}
