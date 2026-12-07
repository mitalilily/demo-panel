import { useState } from "react";
import { Button, Popconfirm, Modal, Input, Spin, message } from "antd";
import {
  ShieldCheck,
  CheckCircle,
  XCircle,
  Building2,
  Hash,
  BadgeCheck,
  CircleAlert,
  CircleMinus,
  Pencil,
} from "lucide-react";
import { useAdminKyc, useApproveKyc, useRejectKyc, useSetPanNumber, useSetGstin } from "../queries";
import { DocumentReviewCard } from "./DocumentReviewCard";
import { KYC_STATUS_LABELS } from "../config";
import { formatKeyword } from "@/lib/utils";
import { DOCUMENT_KEYS, type DocumentKey, type KycStatus } from "../types";

interface KycReviewPanelProps {
  userId: string;
}

const STATUS_STYLE: Record<KycStatus, string> = {
  not_started: "bg-surface-muted text-muted",
  pending:
    "bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-400",
  verification_in_progress:
    "bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-400",
  verified:
    "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400",
  rejected: "bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-400",
};

/** 10-character Indian PAN: ABCDE1234F */
const PAN_PATTERN = /^[A-Z]{5}\d{4}[A-Z]$/;

/** 15-character Indian GSTIN: 22AAAAA0000A1Z5 */
const GSTIN_PATTERN = /^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/;

export function KycReviewPanel({ userId }: KycReviewPanelProps) {
  const { data: kyc, isLoading } = useAdminKyc(userId);
  const approveMutation = useApproveKyc(userId);
  const rejectMutation = useRejectKyc(userId);
  const [rejectModalOpen, setRejectModalOpen] = useState(false);
  const [rejectionReason, setRejectionReason] = useState("");
  const setPanMutation = useSetPanNumber(userId);
  const [panModalOpen, setPanModalOpen] = useState(false);
  const [panInput, setPanInput] = useState("");
  const setGstinMutation = useSetGstin(userId);
  const [gstinModalOpen, setGstinModalOpen] = useState(false);
  const [gstinInput, setGstinInput] = useState("");

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-10">
        <Spin />
      </div>
    );
  }

  if (!kyc) {
    return (
      <div className="bg-background-elevated border border-border-light rounded-xl p-5">
        <div className="flex items-center gap-2 mb-2">
          <ShieldCheck size={16} className="text-muted" />
          <h3 className="text-sm font-semibold text-foreground">
            KYC Verification
          </h3>
        </div>
        <p className="text-sm text-muted">
          KYC has not been started by this user.
        </p>
      </div>
    );
  }

  const handleApproveAll = () => {
    approveMutation.mutate(kyc._id, {
      onSuccess: () => message.success("KYC approved successfully"),
    });
  };

  const handleSaveGstin = () => {
    const gstin = gstinInput.trim().toUpperCase();
    if (!GSTIN_PATTERN.test(gstin)) {
      message.error("Enter a valid 15-character GSTIN, e.g. 22AAAAA0000A1Z5");
      return;
    }
    setGstinMutation.mutate(
      { id: kyc._id, gstin },
      {
        onSuccess: () => {
          message.success("GSTIN saved");
          setGstinModalOpen(false);
        },
        onError: (err: any) => message.error(err?.response?.data?.error || "Could not save GSTIN"),
      },
    );
  };

  const handleSavePan = () => {
    const panNumber = panInput.trim().toUpperCase();
    if (!PAN_PATTERN.test(panNumber)) {
      message.error("Enter a valid 10-character PAN, e.g. ABCDE1234F");
      return;
    }
    setPanMutation.mutate(
      { id: kyc._id, panNumber },
      {
        onSuccess: () => {
          message.success("PAN number saved");
          setPanModalOpen(false);
        },
        onError: (err: any) => message.error(err?.response?.data?.error || "Could not save PAN number"),
      },
    );
  };

  const handleRejectAll = () => {
    if (!rejectionReason.trim()) {
      message.error("Please enter a rejection reason");
      return;
    }
    rejectMutation.mutate(
      { id: kyc._id, reason: rejectionReason.trim() },
      {
        onSuccess: () => {
          message.success("KYC rejected");
          setRejectModalOpen(false);
          setRejectionReason("");
        },
      },
    );
  };

  const uploadedDocs = DOCUMENT_KEYS.filter(
    (key: DocumentKey) => kyc[key]?.url && kyc[key]?.status !== "not_uploaded",
  );

  const showBulkActions =
    kyc.status === "pending" || kyc.status === "verification_in_progress";
  const gstData = kyc.gstVerificationData as any;
  const gstTaxpayer = gstData?.taxpayerInfo || gstData?.data?.taxpayerInfo || gstData?.data || gstData;
  const gstStatus = kyc.gstVerificationStatus || "skipped";

  return (
    <div className="bg-background-elevated border border-border-light rounded-xl overflow-hidden">
      {/* Header */}
      <div className="px-4 sm:px-5 py-4 border-b border-border-light">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-primary-bg flex items-center justify-center">
              <ShieldCheck size={16} className="text-primary" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-foreground leading-tight">
                KYC Verification
              </h3>
              <span
                className={`inline-flex items-center gap-1.5 mt-1 px-2 py-0.5 rounded-full text-xs font-medium ${STATUS_STYLE[kyc.status]}`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    kyc.status === "verified"
                      ? "bg-emerald-500"
                      : kyc.status === "rejected"
                        ? "bg-red-500"
                        : kyc.status === "pending"
                          ? "bg-amber-500"
                          : kyc.status === "verification_in_progress"
                            ? "bg-blue-500"
                            : "bg-muted/50"
                  }`}
                />
                {KYC_STATUS_LABELS[kyc.status]}
              </span>
            </div>
          </div>

          {showBulkActions && (
            <div className="flex items-center gap-2">
              <Popconfirm
                title="Approve all documents and verify KYC?"
                onConfirm={handleApproveAll}
                okText="Approve All"
              >
                <Button
                  size="small"
                  icon={<CheckCircle size={13} />}
                  loading={approveMutation.isPending}
                  className="!rounded-lg !text-xs !font-medium !text-emerald-700 dark:!text-emerald-400 !border-emerald-300 dark:!border-emerald-700 hover:!bg-emerald-50 dark:hover:!bg-emerald-950/30 hover:!border-emerald-400"
                >
                  Approve All
                </Button>
              </Popconfirm>
              <Button
                size="small"
                icon={<XCircle size={13} />}
                onClick={() => setRejectModalOpen(true)}
                className="!rounded-lg !text-xs !font-medium !text-red-600 dark:!text-red-400 !border-red-300 dark:!border-red-700 hover:!bg-red-50 dark:hover:!bg-red-950/30 hover:!border-red-400"
              >
                Reject All
              </Button>
            </div>
          )}
        </div>
      </div>

      {/* Business details */}
      <div className="px-4 sm:px-5 py-3.5 border-b border-border-light bg-surface-muted/30">
        <div className="flex flex-wrap gap-x-6 gap-y-2">
          {kyc.merchantId && (
            <div className="flex items-center gap-2 text-sm">
              <Hash size={14} className="text-muted shrink-0" />
              <span className="text-muted">Merchant ID</span>
              <code className="text-xs px-1.5 py-0.5 rounded-md bg-surface-muted font-mono text-foreground border border-border-light">
                {kyc.merchantId}
              </code>
            </div>
          )}
          {kyc.businessStructure && (
          <div className="flex items-center gap-2 text-sm">
            <Building2 size={14} className="text-muted shrink-0" />
            <span className="text-muted">Business Structure</span>
            <span className="font-medium text-foreground">
              {formatKeyword(kyc.businessStructure)}
            </span>
          </div>
          )}
          {kyc.companyType && (
            <div className="flex items-center gap-2 text-sm">
              <Building2 size={14} className="text-muted shrink-0" />
              <span className="text-muted">Company Type</span>
              <span className="font-medium text-foreground">
                {formatKeyword(kyc.companyType)}
              </span>
            </div>
          )}
          <div className="flex items-center gap-2 text-sm">
            <Hash size={14} className="text-muted shrink-0" />
            <span className="text-muted">GSTIN</span>
            {kyc.gstin ? (
              <code className="text-xs px-1.5 py-0.5 rounded-md bg-surface-muted font-mono text-foreground border border-border-light">
                {kyc.gstin}
              </code>
            ) : (
              <span className="text-xs text-muted italic">Not provided</span>
            )}
            <button
              type="button"
              aria-label="Edit GSTIN"
              onClick={() => {
                setGstinInput(kyc.gstin || "");
                setGstinModalOpen(true);
              }}
              className="p-1 rounded hover:bg-surface-muted transition-colors text-muted hover:text-foreground"
            >
              <Pencil size={12} />
            </button>
          </div>
          <div className="flex items-center gap-2 text-sm">
            <Hash size={14} className="text-muted shrink-0" />
            <span className="text-muted">PAN</span>
            {kyc.panNumber ? (
              <code className="text-xs px-1.5 py-0.5 rounded-md bg-surface-muted font-mono text-foreground border border-border-light">
                {kyc.panNumber}
              </code>
            ) : (
              <span className="text-xs text-muted italic">Not provided</span>
            )}
            <button
              type="button"
              aria-label="Edit PAN number"
              onClick={() => {
                setPanInput(kyc.panNumber || "");
                setPanModalOpen(true);
              }}
              className="p-1 rounded hover:bg-surface-muted transition-colors text-muted hover:text-foreground"
            >
              <Pencil size={12} />
            </button>
          </div>
          {kyc.cin && (
            <div className="flex items-center gap-2 text-sm">
              <Hash size={14} className="text-muted shrink-0" />
              <span className="text-muted">CIN</span>
              <code className="text-xs px-1.5 py-0.5 rounded-md bg-surface-muted font-mono text-foreground border border-border-light">
                {kyc.cin}
              </code>
            </div>
          )}
        </div>
      </div>

      <div className="px-4 sm:px-5 py-4 border-b border-border-light">
        <div className="flex items-start gap-3">
          {gstStatus === "verified" ? (
            <BadgeCheck size={18} className="text-emerald-600 mt-0.5 shrink-0" />
          ) : gstStatus === "failed" ? (
            <CircleAlert size={18} className="text-red-600 mt-0.5 shrink-0" />
          ) : (
            <CircleMinus size={18} className="text-amber-600 mt-0.5 shrink-0" />
          )}
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-semibold text-foreground">GST verification</span>
              <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${
                gstStatus === "verified"
                  ? "bg-emerald-50 text-emerald-700"
                  : gstStatus === "failed"
                    ? "bg-red-50 text-red-700"
                    : "bg-amber-50 text-amber-700"
              }`}>
                {gstStatus === "verified" ? "Verified" : gstStatus === "failed" ? "Failed" : "Skipped"}
              </span>
              {gstTaxpayer?.sts && (
                <span className="text-xs text-muted">Registration: {gstTaxpayer.sts}</span>
              )}
            </div>
            {(gstTaxpayer?.lgnm || gstTaxpayer?.tradeNam) && (
              <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1 text-xs">
                {gstTaxpayer.lgnm && <p><span className="text-muted">Legal name:</span> <span className="text-foreground font-medium">{gstTaxpayer.lgnm}</span></p>}
                {gstTaxpayer.tradeNam && <p><span className="text-muted">Trade name:</span> <span className="text-foreground font-medium">{gstTaxpayer.tradeNam}</span></p>}
              </div>
            )}
            {kyc.gstVerificationMessage && (
              <p className="text-xs text-muted mt-1">{kyc.gstVerificationMessage}</p>
            )}
          </div>
        </div>
      </div>

      {/* Document cards */}
      <div className="p-4 sm:p-5">
        {uploadedDocs.length > 0 ? (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-semibold text-muted uppercase tracking-wider">
                Documents
              </h4>
              <span className="text-xs text-muted tabular-nums">
                {uploadedDocs.length} uploaded
              </span>
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              {uploadedDocs.map((key: DocumentKey) => (
                <DocumentReviewCard
                  key={key}
                  kycId={kyc._id}
                  userId={userId}
                  documentKey={key}
                  field={kyc[key]}
                />
              ))}
            </div>
          </div>
        ) : (
          <p className="text-sm text-muted py-2">
            No documents uploaded yet.
          </p>
        )}
      </div>

      {/* GSTIN modal */}
      <Modal
        title="GSTIN"
        open={gstinModalOpen}
        onCancel={() => setGstinModalOpen(false)}
        onOk={handleSaveGstin}
        okText="Save"
        okButtonProps={{ loading: setGstinMutation.isPending }}
      >
        <p className="text-sm text-muted mb-3">
          Enter the seller's 15-character GSTIN.
        </p>
        <Input
          value={gstinInput}
          onChange={(e) => setGstinInput(e.target.value.toUpperCase())}
          onPressEnter={handleSaveGstin}
          placeholder="e.g. 22AAAAA0000A1Z5"
          maxLength={15}
        />
      </Modal>

      {/* PAN number modal */}
      <Modal
        title="PAN Number"
        open={panModalOpen}
        onCancel={() => setPanModalOpen(false)}
        onOk={handleSavePan}
        okText="Save"
        okButtonProps={{ loading: setPanMutation.isPending }}
      >
        <p className="text-sm text-muted mb-3">
          Enter the PAN exactly as printed on the uploaded PAN card. It is printed on this seller's invoices.
        </p>
        <Input
          value={panInput}
          onChange={(e) => setPanInput(e.target.value.toUpperCase())}
          onPressEnter={handleSavePan}
          placeholder="e.g. ABCDE1234F"
          maxLength={10}
        />
      </Modal>

      {/* Reject all modal */}
      <Modal
        title="Reject KYC"
        open={rejectModalOpen}
        onCancel={() => setRejectModalOpen(false)}
        onOk={handleRejectAll}
        okText="Reject KYC"
        okButtonProps={{
          danger: true,
          loading: rejectMutation.isPending,
        }}
      >
        <p className="text-sm text-muted mb-3">
          Please provide a reason for rejecting this user's KYC:
        </p>
        <Input.TextArea
          rows={3}
          value={rejectionReason}
          onChange={(e) => setRejectionReason(e.target.value)}
          placeholder="Enter rejection reason..."
        />
      </Modal>
    </div>
  );
}
