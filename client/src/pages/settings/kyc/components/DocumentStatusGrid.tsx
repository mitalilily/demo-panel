import { useMemo } from "react";
import { getGridColsClasses } from "@/config";
import { DocumentUploadCard } from "./DocumentUploadCard";
import type { DocumentKey, KycRecord } from "../types";

interface DocumentStatusGridProps {
  kyc: KycRecord;
  /** Documents required for this seller's business structure */
  documents: DocumentKey[];
  /** Documents the seller may add; not counted towards progress */
  optionalDocuments?: DocumentKey[];
  /** Opens the selfie camera. Omit inside the wizard. */
  onRetakeSelfie?: () => void;
}

/** One line telling the seller what changing a document will cost them */
function helperTextFor(status: KycRecord["status"]): string {
  if (status === "verified") {
    return "Updating a document sends your KYC back for approval — new orders stay paused until it is approved again.";
  }
  if (status === "rejected") {
    return "Re-upload the documents flagged below, then re-submit for verification.";
  }
  return "You can update any document — each change goes back to our team for approval.";
}

/**
 * The document list shown once a seller has started verification: a progress
 * summary plus one card per required document.
 */
export function DocumentStatusGrid({
  kyc,
  documents,
  optionalDocuments = [],
  onRetakeSelfie,
}: DocumentStatusGridProps) {
  const { approved, total, percent } = useMemo(() => {
    const approvedCount = documents.filter(
      (key) => kyc[key]?.status === "approved",
    ).length;
    return {
      approved: approvedCount,
      total: documents.length,
      percent: documents.length
        ? Math.round((approvedCount / documents.length) * 100)
        : 0,
    };
  }, [documents, kyc]);

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <h3 className="text-sm font-bold text-foreground">Your documents</h3>
          <p className="mt-0.5 max-w-prose text-xs leading-relaxed text-muted">
            {helperTextFor(kyc.status)}
          </p>
        </div>
        <span className="shrink-0 rounded-full bg-surface-muted px-2.5 py-1 text-xs font-semibold text-muted">
          {approved} of {total} approved
        </span>
      </div>

      {/* Progress */}
      <div
        className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-surface-muted"
        role="progressbar"
        aria-valuenow={percent}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label="Documents approved"
      >
        <div
          className="h-full rounded-full bg-primary transition-all duration-500"
          style={{ width: `${percent}%` }}
        />
      </div>

      <div className={`mt-4 gap-3 ${getGridColsClasses("featureCards")}`}>
        {documents.map((key) => (
          <DocumentUploadCard
            key={key}
            documentKey={key}
            field={kyc[key]}
            onRetakeSelfie={onRetakeSelfie}
          />
        ))}
        {optionalDocuments.map((key) => (
          <DocumentUploadCard
            key={key}
            documentKey={key}
            field={kyc[key]}
            optional
          />
        ))}
      </div>
    </div>
  );
}
