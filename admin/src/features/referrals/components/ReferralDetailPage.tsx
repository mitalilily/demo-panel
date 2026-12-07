import { useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import {
  Button,
  Tabs,
  Spin,
  Modal,
  Input,
  InputNumber,
  message,
  Switch,
  Popconfirm,
  Tag,
} from "antd";
import {
  ArrowLeft,
  User,
  Landmark,
  FileText,
  MapPin,
  CheckCircle2,
  XCircle,
  Clock,
  Eye,
  Download,
  Share2,
  Edit,
  ExternalLink,
  ShieldCheck,
  FileCheck,
  Ticket,
  Hash,
  Percent,
  IndianRupee,
  Mail,
  Phone,
  Building,
  Calendar,
  AlertCircle,
  Check,
  Trash2,
} from "lucide-react";
import Card from "@/components/common/Card";
import { CopyButton } from "@/components/common/CopyButton";
import { formatDate } from "@/lib/utils";
import {
  useReferral,
  useUpdateReferralStatus,
  useToggleReferralActive,
  useDeleteReferral,
  useReferralSettings,
} from "../queries";
import { referralsApi } from "../api";
import { DocumentPreviewModal } from "@/features/kyc/components/DocumentPreviewModal";
import type { ReferralStatus, ReferralDocument } from "../types";

const STATUS_CONFIG: Record<
  ReferralStatus,
  { label: string; pillClass: string; dotClass: string }
> = {
  pending: {
    label: "Pending Review",
    pillClass: "text-amber-700 bg-amber-50 dark:text-amber-400 dark:bg-amber-950/40 border border-amber-200/60 dark:border-amber-800/40",
    dotClass: "bg-amber-500",
  },
  under_review: {
    label: "Under Review",
    pillClass: "text-blue-700 bg-blue-50 dark:text-blue-400 dark:bg-blue-950/40 border border-blue-200/60 dark:border-blue-800/40",
    dotClass: "bg-blue-500",
  },
  approved: {
    label: "Approved",
    pillClass: "text-emerald-700 bg-emerald-50 dark:text-emerald-400 dark:bg-emerald-950/40 border border-emerald-200/60 dark:border-emerald-800/40",
    dotClass: "bg-emerald-500",
  },
  rejected: {
    label: "Rejected",
    pillClass: "text-red-700 bg-red-50 dark:text-red-400 dark:bg-red-950/40 border border-red-200/60 dark:border-red-800/40",
    dotClass: "bg-red-500",
  },
};

export default function ReferralDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();

  const { data, isLoading } = useReferral(id!);
  const { data: settingsData } = useReferralSettings();
  const updateStatus = useUpdateReferralStatus();
  const toggleActive = useToggleReferralActive();
  const deleteReferral = useDeleteReferral();

  const referral = data?.referral;

  // Modals state
  const [rejectModalOpen, setRejectModalOpen] = useState(false);
  const [rejectionReason, setRejectionReason] = useState("");

  const [editModalOpen, setEditModalOpen] = useState(false);
  const [editReferralCode, setEditReferralCode] = useState("");
  const [editCommissionRate, setEditCommissionRate] = useState<number>(10);
  const [editNotes, setEditNotes] = useState("");

  // Document preview state
  const [previewDoc, setPreviewDoc] = useState<{
    open: boolean;
    url: string;
    title: string;
    mime?: string;
  }>({
    open: false,
    url: "",
    title: "",
    mime: undefined,
  });

  const [downloadingDoc, setDownloadingDoc] = useState<string | null>(null);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-24">
        <Spin size="large" />
      </div>
    );
  }

  if (!referral) {
    return (
      <div className="text-center py-20 text-muted">
        <p className="text-lg">Referral partner not found</p>
        <button
          className="text-primary text-sm mt-2 cursor-pointer hover:underline"
          onClick={() => navigate("/referrals")}
        >
          Back to referrals
        </button>
      </div>
    );
  }

  const statusCfg = STATUS_CONFIG[referral.status] || STATUS_CONFIG.pending;
  const initials =
    referral.name
      .trim()
      .split(/\s+/)
      .map((w) => w[0])
      .join("")
      .toUpperCase()
      .slice(0, 2) || "?";

  function handleApprove() {
    updateStatus.mutate(
      {
        id: referral!.id,
        payload: {
          status: "approved",
        },
      },
      {
        onSuccess: () => message.success("Referral application approved!"),
        onError: (err: any) =>
          message.error(err?.response?.data?.error || "Failed to approve application"),
      },
    );
  }

  function handleUnderReview() {
    updateStatus.mutate(
      {
        id: referral!.id,
        payload: {
          status: "under_review",
        },
      },
      {
        onSuccess: () => message.success("Referral status marked as Under Review"),
        onError: (err: any) =>
          message.error(err?.response?.data?.error || "Failed to update status"),
      },
    );
  }

  function handleRejectConfirm() {
    if (!rejectionReason.trim()) {
      message.error("Please enter a reason for rejection");
      return;
    }
    updateStatus.mutate(
      {
        id: referral!.id,
        payload: {
          status: "rejected",
          rejectionReason: rejectionReason.trim(),
        },
      },
      {
        onSuccess: () => {
          message.success("Referral application rejected");
          setRejectModalOpen(false);
          setRejectionReason("");
        },
        onError: (err: any) =>
          message.error(err?.response?.data?.error || "Failed to reject application"),
      },
    );
  }

  function handleSaveSettings() {
    updateStatus.mutate(
      {
        id: referral!.id,
        payload: {
          referralCode: editReferralCode.trim().toUpperCase(),
          commissionRate: editCommissionRate,
          notes: editNotes.trim(),
        },
      },
      {
        onSuccess: () => {
          message.success("Referral settings updated");
          setEditModalOpen(false);
        },
        onError: (err: any) =>
          message.error(err?.response?.data?.error || "Failed to update settings"),
      },
    );
  }

  function handleToggleActive() {
    toggleActive.mutate(referral!.id, {
      onSuccess: () =>
        message.success(`Referral ${referral!.isActive ? "deactivated" : "activated"}`),
      onError: (err: any) =>
        message.error(err?.response?.data?.error || "Failed to toggle status"),
    });
  }

  function handleDelete() {
    deleteReferral.mutate(referral!.id, {
      onSuccess: () => {
        message.success("Referral lead deleted successfully");
        navigate("/referrals");
      },
      onError: (err: any) =>
        message.error(err?.response?.data?.error || "Failed to delete referral lead"),
    });
  }

  async function openDocumentPreview(docKey: string, title: string, doc?: ReferralDocument) {
    if (!doc || !doc.url) return;
    try {
      setDownloadingDoc(docKey);
      const blobUrl = await referralsApi.fetchDocumentBlob(referral!.id, docKey);
      setPreviewDoc({
        open: true,
        url: blobUrl,
        title,
        mime: doc.mime,
      });
    } catch {
      message.error("Failed to load document file");
    } finally {
      setDownloadingDoc(null);
    }
  }

  async function downloadDocumentFile(docKey: string, filename: string) {
    try {
      setDownloadingDoc(docKey);
      const blobUrl = await referralsApi.fetchDocumentBlob(referral!.id, docKey);
      const a = document.createElement("a");
      a.href = blobUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    } catch {
      message.error("Failed to download document file");
    } finally {
      setDownloadingDoc(null);
    }
  }

  const formattedAadhaar = referral.aadhaarNumber
    ? referral.aadhaarNumber.replace(/\D/g, "").replace(/(\d{4})(?=\d)/g, "$1 ")
    : "—";

  return (
    <div className="space-y-4 max-w-6xl mx-auto pb-10">
      {/* ── Back Navigation ── */}
      <button
        onClick={() => navigate("/referrals")}
        className="inline-flex items-center gap-2 text-xs font-semibold text-muted hover:text-foreground transition-colors cursor-pointer group"
      >
        <ArrowLeft size={15} className="transition-transform group-hover:-translate-x-0.5" />
        <span>Back to referrals</span>
      </button>

      {/* ── Profile Header Card ── */}
      <Card padding="lg" className="border border-border-light shadow-sm">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-5">
          {/* Left: Avatar + Title + Badges + Meta */}
          <div className="flex items-start sm:items-center gap-4">
            <div className="w-16 h-16 rounded-2xl bg-primary/10 border border-primary/20 flex items-center justify-center text-xl font-bold text-primary shrink-0 shadow-xs">
              {initials}
            </div>
            <div>
              <div className="flex items-center gap-2.5 flex-wrap">
                <h1 className="text-2xl font-bold text-foreground tracking-tight leading-tight">
                  {referral.name}
                </h1>
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold ${statusCfg.pillClass}`}
                >
                  <span className={`w-1.5 h-1.5 rounded-full ${statusCfg.dotClass}`} />
                  {statusCfg.label}
                </span>
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium ${
                    referral.isActive
                      ? "text-emerald-700 bg-emerald-50 dark:text-emerald-400 dark:bg-emerald-950/40 border border-emerald-200/50"
                      : "text-red-700 bg-red-50 dark:text-red-400 dark:bg-red-950/40 border border-red-200/50"
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      referral.isActive ? "bg-emerald-500" : "bg-red-500"
                    }`}
                  />
                  {referral.isActive ? "Active" : "Inactive"}
                </span>
              </div>

              {/* Subtitle / quick info */}
              <div className="flex items-center gap-3 mt-2 flex-wrap text-xs text-muted">
                {referral.businessName && (
                  <span className="font-semibold text-foreground flex items-center gap-1">
                    <Building size={13} className="text-muted" />
                    {referral.businessName}
                  </span>
                )}
                <span className="flex items-center gap-1">
                  <Mail size={13} className="text-muted" />
                  <span>{referral.email}</span>
                  <CopyButton text={referral.email} title="Copy Email" />
                </span>
                <span className="flex items-center gap-1">
                  <Phone size={13} className="text-muted" />
                  <span>{referral.phone}</span>
                  <CopyButton text={referral.phone} title="Copy Phone" />
                </span>
                <span className="flex items-center gap-1">
                  <Calendar size={13} className="text-muted" />
                  <span>Applied {formatDate(referral.createdAt)}</span>
                </span>
              </div>
            </div>
          </div>

          {/* Right: Actions Toolbar */}
          <div className="flex items-center flex-wrap gap-2.5 shrink-0 justify-start xl:justify-end pt-3 xl:pt-0 border-t xl:border-t-0 border-border-light">
            {referral.status !== "approved" && (
              <Button
                type="primary"
                icon={<CheckCircle2 size={15} />}
                onClick={handleApprove}
                loading={updateStatus.isPending}
                className="font-medium"
              >
                Approve
              </Button>
            )}

            {referral.status === "pending" && (
              <Button
                icon={<Clock size={15} />}
                onClick={handleUnderReview}
                loading={updateStatus.isPending}
              >
                Put Under Review
              </Button>
            )}

            {referral.status !== "rejected" && (
              <Button
                danger
                icon={<XCircle size={15} />}
                onClick={() => setRejectModalOpen(true)}
              >
                Reject
              </Button>
            )}

            <Button
              icon={<Edit size={14} />}
              onClick={() => {
                setEditReferralCode(referral.referralCode);
                setEditCommissionRate(referral.commissionRate);
                setEditNotes(referral.notes || "");
                setEditModalOpen(true);
              }}
            >
              Edit Settings
            </Button>

            <Popconfirm
              title="Delete referral lead?"
              description={`Are you sure you want to delete ${referral.name}? This will revoke their access permanently.`}
              onConfirm={handleDelete}
              okText="Delete"
              okButtonProps={{ danger: true, loading: deleteReferral.isPending }}
            >
              <Button
                danger
                icon={<Trash2 size={14} />}
                loading={deleteReferral.isPending}
              >
                Delete Lead
              </Button>
            </Popconfirm>

            {/* Active Switch with clean boundary */}
            <div className="flex items-center gap-2 pl-3 border-l border-border-light h-8">
              <span className="text-xs font-medium text-muted">Status:</span>
              <Popconfirm
                title={`${referral.isActive ? "Deactivate" : "Activate"} partner?`}
                description={`Are you sure you want to ${
                  referral.isActive ? "deactivate" : "activate"
                } ${referral.name}?`}
                onConfirm={handleToggleActive}
                okText={referral.isActive ? "Deactivate" : "Activate"}
                okButtonProps={{ danger: referral.isActive }}
              >
                <Switch
                  checked={referral.isActive}
                  loading={toggleActive.isPending}
                  size="small"
                />
              </Popconfirm>
            </div>
          </div>
        </div>

        {/* ── 4 Stat Cards Grid ── */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mt-6 pt-5 border-t border-border-light">
          {/* 1. Referral Code */}
          <div className="p-3.5 rounded-xl bg-background border border-border-light hover:border-primary/30 transition-colors">
            <div className="flex items-center justify-between text-muted mb-1.5">
              <span className="text-xs font-semibold uppercase tracking-wider">
                Referral Code
              </span>
              <Ticket size={14} className="text-primary" />
            </div>
            <div className="flex items-center gap-1.5">
              <code className="text-base font-bold text-primary font-mono tracking-wide">
                {referral.referralCode}
              </code>
              <CopyButton text={referral.referralCode} title="Copy Referral Code" />
            </div>
            <span className="text-xs text-muted block mt-1">Unique partner code</span>
          </div>

          {/* 2. Application ID */}
          <div className="p-3.5 rounded-xl bg-background border border-border-light hover:border-primary/30 transition-colors">
            <div className="flex items-center justify-between text-muted mb-1.5">
              <span className="text-xs font-semibold uppercase tracking-wider">
                Application ID
              </span>
              <Hash size={14} className="text-muted" />
            </div>
            <div className="flex items-center gap-1.5">
              <code className="text-sm font-semibold text-foreground font-mono">
                {referral.referralId}
              </code>
              <CopyButton text={referral.referralId} title="Copy Application ID" />
            </div>
            <span className="text-xs text-muted block mt-1">Registered application</span>
          </div>

          {/* 3. Commission Settings */}
          <div className="p-3.5 rounded-xl bg-background border border-border-light hover:border-primary/30 transition-colors">
            <div className="flex items-center justify-between text-muted mb-2">
              <span className="text-xs font-semibold uppercase tracking-wider">
                Commission Rates
              </span>
              {settingsData?.settings &&
              (["perOrderCommission", "perReferralCommission", "billingCommission"] as const).some(
                (k) => settingsData.settings[k].enabled && settingsData.settings[k].commissionUnit === "inr",
              ) ? (
                <IndianRupee size={14} className="text-emerald-600" />
              ) : (
                <Percent size={14} className="text-emerald-600" />
              )}
            </div>
            {settingsData?.settings ? (
              <div className="space-y-1">
                {(["perOrderCommission", "perReferralCommission", "billingCommission"] as const).map((key) => {
                  const cfg = settingsData.settings[key];
                  if (!cfg.enabled) return null;
                  const label = key === "perOrderCommission" ? "Per Order" : key === "perReferralCommission" ? "Per Referral" : "Billing";
                  const value = cfg.commissionUnit === "inr" ? `₹${cfg.rate}` : `${cfg.rate}%`;
                  return (
                    <div key={key} className="flex items-center justify-between">
                      <span className="text-xs text-muted">{label}</span>
                      <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400">{value}</span>
                    </div>
                  );
                })}
                {!(settingsData.settings.perOrderCommission.enabled || settingsData.settings.perReferralCommission.enabled || settingsData.settings.billingCommission.enabled) && (
                  <span className="text-xs text-muted">No commissions configured</span>
                )}
              </div>
            ) : (
              <span className="text-xs text-muted">Loading…</span>
            )}
          </div>

          {/* 4. Promotion Channel */}
          <div className="p-3.5 rounded-xl bg-background border border-border-light hover:border-primary/30 transition-colors">
            <div className="flex items-center justify-between text-muted mb-1.5">
              <span className="text-xs font-semibold uppercase tracking-wider">
                Promotion Channel
              </span>
              <Share2 size={14} className="text-blue-500" />
            </div>
            <div
              className="text-sm font-bold text-foreground truncate"
              title={referral.promotionChannel}
            >
              {referral.promotionChannel}
            </div>
            <span className="text-xs text-muted block mt-1 truncate">
              {referral.businessName || "Direct Partner"}
            </span>
          </div>
        </div>
      </Card>

      {/* ── Main Detail Tabs ── */}
      <Tabs
        defaultActiveKey="documents"
        items={[
          {
            key: "documents",
            label: (
              <span className="flex items-center gap-1.5 font-medium">
                <FileCheck size={14} />
                KYC & Uploaded Documents
              </span>
            ),
            children: (
              <div className="space-y-4 pt-1">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {/* PAN Card */}
                  <DocumentCard
                    title="PAN Card"
                    identifierLabel="PAN Number"
                    identifierValue={referral.panNumber?.toUpperCase()}
                    doc={referral.panCard}
                    required
                    onPreview={() =>
                      openDocumentPreview("panCard", "PAN Card Document", referral.panCard)
                    }
                    onDownload={() =>
                      downloadDocumentFile("panCard", `${referral.name}_PAN.pdf`)
                    }
                    isLoading={downloadingDoc === "panCard"}
                  />

                  {/* Aadhaar Front */}
                  <DocumentCard
                    title="Aadhaar Card (Front)"
                    identifierLabel="Aadhaar Number"
                    identifierValue={formattedAadhaar}
                    doc={referral.aadhaarFront}
                    required
                    onPreview={() =>
                      openDocumentPreview(
                        "aadhaarFront",
                        "Aadhaar Card (Front)",
                        referral.aadhaarFront,
                      )
                    }
                    onDownload={() =>
                      downloadDocumentFile("aadhaarFront", `${referral.name}_Aadhaar_Front.pdf`)
                    }
                    isLoading={downloadingDoc === "aadhaarFront"}
                  />

                  {/* Aadhaar Back */}
                  <DocumentCard
                    title="Aadhaar Card (Back)"
                    doc={referral.aadhaarBack}
                    onPreview={() =>
                      openDocumentPreview(
                        "aadhaarBack",
                        "Aadhaar Card (Back)",
                        referral.aadhaarBack,
                      )
                    }
                    onDownload={() =>
                      downloadDocumentFile("aadhaarBack", `${referral.name}_Aadhaar_Back.pdf`)
                    }
                    isLoading={downloadingDoc === "aadhaarBack"}
                  />

                  {/* Bank Proof */}
                  <DocumentCard
                    title="Bank Account Proof"
                    identifierLabel="Bank & IFSC"
                    identifierValue={`${referral.bankDetails?.bankName} • ${referral.bankDetails?.ifsc}`}
                    doc={referral.bankProof}
                    required
                    onPreview={() =>
                      openDocumentPreview("bankProof", "Bank Account Proof", referral.bankProof)
                    }
                    onDownload={() =>
                      downloadDocumentFile("bankProof", `${referral.name}_Bank_Proof.pdf`)
                    }
                    isLoading={downloadingDoc === "bankProof"}
                  />

                  {/* GST Certificate */}
                  <DocumentCard
                    title="GST Registration Certificate"
                    identifierLabel="GSTIN"
                    identifierValue={referral.gstin || "Not provided"}
                    doc={referral.gstCertificate}
                    onPreview={() =>
                      openDocumentPreview(
                        "gstCertificate",
                        "GST Registration Certificate",
                        referral.gstCertificate,
                      )
                    }
                    onDownload={() =>
                      downloadDocumentFile("gstCertificate", `${referral.name}_GST.pdf`)
                    }
                    isLoading={downloadingDoc === "gstCertificate"}
                  />
                </div>
              </div>
            ),
          },
          {
            key: "overview",
            label: (
              <span className="flex items-center gap-1.5 font-medium">
                <User size={14} />
                Overview & Contact
              </span>
            ),
            children: (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
                {/* Contact Information */}
                <Card padding="md" className="border border-border-light">
                  <h3 className="text-sm font-bold text-foreground mb-4 flex items-center gap-1.5">
                    <User size={15} className="text-primary" /> Contact Details
                  </h3>
                  <div className="space-y-3 text-sm">
                    <div className="flex justify-between items-center py-1.5 border-b border-border-light">
                      <span className="text-muted">Full Name</span>
                      <span className="font-semibold text-foreground">{referral.name}</span>
                    </div>
                    <div className="flex justify-between items-center py-1.5 border-b border-border-light">
                      <span className="text-muted">Email</span>
                      <div className="flex items-center gap-1.5">
                        <span className="font-medium text-foreground">{referral.email}</span>
                        <CopyButton text={referral.email} title="Copy Email" />
                      </div>
                    </div>
                    <div className="flex justify-between items-center py-1.5 border-b border-border-light">
                      <span className="text-muted">Phone Number</span>
                      <div className="flex items-center gap-1.5">
                        <span className="font-medium text-foreground">{referral.phone}</span>
                        <CopyButton text={referral.phone} title="Copy Phone" />
                      </div>
                    </div>
                    <div className="flex justify-between items-center py-1.5">
                      <span className="text-muted">Business / Entity Name</span>
                      <span className="font-medium text-foreground">
                        {referral.businessName || "—"}
                      </span>
                    </div>
                  </div>
                </Card>

                {/* Promotion & Channels */}
                <Card padding="md" className="border border-border-light">
                  <h3 className="text-sm font-bold text-foreground mb-4 flex items-center gap-1.5">
                    <Share2 size={15} className="text-primary" /> Promotion Profile
                  </h3>
                  <div className="space-y-3 text-sm">
                    <div className="flex justify-between items-center py-1.5 border-b border-border-light">
                      <span className="text-muted">Primary Channel</span>
                      <Tag color="blue" bordered={false}>
                        {referral.promotionChannel}
                      </Tag>
                    </div>
                    <div className="flex justify-between items-center py-1.5 border-b border-border-light">
                      <span className="text-muted">Channel / Website URL</span>
                      {referral.channelUrl ? (
                        <a
                          href={referral.channelUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-medium text-primary flex items-center gap-1 hover:underline truncate max-w-[200px]"
                        >
                          {referral.channelUrl}
                          <ExternalLink size={12} />
                        </a>
                      ) : (
                        <span className="text-muted">—</span>
                      )}
                    </div>
                    <div className="py-1.5">
                      <span className="text-muted block mb-1">Promotion Strategy</span>
                      <p className="text-xs text-foreground bg-surface-muted p-2.5 rounded-lg leading-relaxed">
                        {referral.promotionPlan || "No specific details provided."}
                      </p>
                    </div>
                  </div>
                </Card>

                {/* Address */}
                <Card padding="md" className="border border-border-light md:col-span-2">
                  <h3 className="text-sm font-bold text-foreground mb-4 flex items-center gap-1.5">
                    <MapPin size={15} className="text-primary" /> Registered Address
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 text-sm">
                    <div>
                      <span className="text-xs text-muted block">Street Address</span>
                      <span className="font-medium text-foreground">
                        {referral.address?.street || "—"}
                      </span>
                    </div>
                    <div>
                      <span className="text-xs text-muted block">City</span>
                      <span className="font-medium text-foreground">
                        {referral.address?.city || "—"}
                      </span>
                    </div>
                    <div>
                      <span className="text-xs text-muted block">State</span>
                      <span className="font-medium text-foreground">
                        {referral.address?.state || "—"}
                      </span>
                    </div>
                    <div>
                      <span className="text-xs text-muted block">Pincode</span>
                      <span className="font-medium text-foreground">
                        {referral.address?.pincode || "—"}
                      </span>
                    </div>
                  </div>
                </Card>
              </div>
            ),
          },
          {
            key: "bank",
            label: (
              <span className="flex items-center gap-1.5 font-medium">
                <Landmark size={14} />
                Bank & Payouts
              </span>
            ),
            children: (
              <div className="pt-1">
                <Card padding="lg" className="border border-border-light max-w-2xl">
                  <h3 className="text-sm font-bold text-foreground mb-4 flex items-center gap-1.5">
                    <Landmark size={15} className="text-primary" /> Verified Bank Account
                  </h3>
                  <div className="space-y-4">
                    <div className="flex items-center justify-between py-2 border-b border-border-light">
                      <span className="text-sm text-muted">Account Holder Name</span>
                      <span className="text-sm font-bold text-foreground">
                        {referral.bankDetails?.accountHolderName}
                      </span>
                    </div>
                    <div className="flex items-center justify-between py-2 border-b border-border-light">
                      <span className="text-sm text-muted">Bank Name</span>
                      <span className="text-sm font-semibold text-foreground">
                        {referral.bankDetails?.bankName}
                      </span>
                    </div>
                    <div className="flex items-center justify-between py-2 border-b border-border-light">
                      <span className="text-sm text-muted">Account Number</span>
                      <div className="flex items-center gap-2">
                        <code className="text-sm font-mono font-bold text-foreground">
                          {referral.bankDetails?.accountNumber}
                        </code>
                        <CopyButton
                          text={referral.bankDetails?.accountNumber}
                          title="Copy Account Number"
                        />
                      </div>
                    </div>
                    <div className="flex items-center justify-between py-2">
                      <span className="text-sm text-muted">IFSC Code</span>
                      <div className="flex items-center gap-2">
                        <code className="text-sm font-mono font-bold text-primary">
                          {referral.bankDetails?.ifsc}
                        </code>
                        <CopyButton text={referral.bankDetails?.ifsc} title="Copy IFSC" />
                      </div>
                    </div>
                  </div>
                </Card>
              </div>
            ),
          },
          {
            key: "notes",
            label: (
              <span className="flex items-center gap-1.5 font-medium">
                <ShieldCheck size={14} />
                Review & Notes
              </span>
            ),
            children: (
              <div className="pt-1">
                <Card padding="lg" className="border border-border-light max-w-2xl space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-foreground flex items-center gap-1.5">
                      <ShieldCheck size={15} className="text-primary" /> Internal Admin Notes & Audit
                    </h3>
                    <Button
                      size="small"
                      icon={<Edit size={12} />}
                      onClick={() => {
                        setEditReferralCode(referral.referralCode);
                        setEditCommissionRate(referral.commissionRate);
                        setEditNotes(referral.notes || "");
                        setEditModalOpen(true);
                      }}
                    >
                      Update Notes
                    </Button>
                  </div>

                  {referral.rejectionReason && (
                    <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 text-xs text-red-600 dark:text-red-400 flex items-start gap-2">
                      <AlertCircle size={15} className="shrink-0 mt-0.5" />
                      <div>
                        <strong className="block font-semibold mb-0.5">Rejection Reason:</strong>
                        <span>{referral.rejectionReason}</span>
                      </div>
                    </div>
                  )}

                  <div className="space-y-2">
                    <label className="text-xs font-semibold text-muted">Admin Notes</label>
                    <p className="text-sm text-foreground bg-surface-muted p-3.5 rounded-xl min-h-[90px] whitespace-pre-wrap leading-relaxed">
                      {referral.notes || "No notes added yet."}
                    </p>
                  </div>

                  {referral.reviewedBy && (
                    <div className="text-xs text-muted pt-3 border-t border-border-light flex items-center gap-1.5">
                      <Check size={13} className="text-emerald-500" />
                      <span>
                        Reviewed by <strong>{referral.reviewedBy.name || referral.reviewedBy.email}</strong>
                        {referral.reviewedAt && ` on ${formatDate(referral.reviewedAt)}`}
                      </span>
                    </div>
                  )}
                </Card>
              </div>
            ),
          },
        ]}
      />

      {/* ── Reject Modal ── */}
      <Modal
        title="Reject Referral Application"
        open={rejectModalOpen}
        onCancel={() => setRejectModalOpen(false)}
        onOk={handleRejectConfirm}
        okText="Reject Application"
        okButtonProps={{ danger: true, loading: updateStatus.isPending }}
      >
        <p className="text-xs text-muted mb-3">
          Please provide a reason for rejecting this referral application. This will help the partner
          understand what needs correction.
        </p>
        <Input.TextArea
          rows={3}
          value={rejectionReason}
          onChange={(e) => setRejectionReason(e.target.value)}
          placeholder="e.g. Unclear PAN card image, please re-upload clear photo."
        />
      </Modal>

      {/* ── Edit Settings Modal ── */}
      <Modal
        title="Edit Partner Settings"
        open={editModalOpen}
        onCancel={() => setEditModalOpen(false)}
        onOk={handleSaveSettings}
        okText="Save Changes"
        okButtonProps={{ loading: updateStatus.isPending }}
      >
        <div className="space-y-4 pt-2">
          <div>
            <label className="text-xs font-semibold text-muted block mb-1">Referral Code</label>
            <Input
              value={editReferralCode}
              onChange={(e) => setEditReferralCode(e.target.value.toUpperCase())}
              placeholder="e.g. PARTNER10"
              className="uppercase font-mono"
            />
          </div>

          <div>
            <label className="text-xs font-semibold text-muted block mb-1">
              Commission Rate (%)
            </label>
            <InputNumber
              value={editCommissionRate}
              onChange={(val) => setEditCommissionRate(val ?? 10)}
              min={1}
              max={100}
              className="w-full"
            />
          </div>

          <div>
            <label className="text-xs font-semibold text-muted block mb-1">Internal Notes</label>
            <Input.TextArea
              rows={3}
              value={editNotes}
              onChange={(e) => setEditNotes(e.target.value)}
              placeholder="Notes visible only to admin team..."
            />
          </div>
        </div>
      </Modal>

      {/* ── Document Preview Modal ── */}
      <DocumentPreviewModal
        open={previewDoc.open}
        onClose={() => setPreviewDoc((prev) => ({ ...prev, open: false }))}
        url={previewDoc.url}
        title={previewDoc.title}
        mime={previewDoc.mime}
      />
    </div>
  );
}

function DocumentCard({
  title,
  identifierLabel,
  identifierValue,
  doc,
  required = false,
  onPreview,
  onDownload,
  isLoading = false,
}: {
  title: string;
  identifierLabel?: string;
  identifierValue?: string;
  doc?: ReferralDocument;
  required?: boolean;
  onPreview: () => void;
  onDownload: () => void;
  isLoading?: boolean;
}) {
  const isUploaded = !!doc?.url;

  return (
    <Card
      padding="md"
      className="border border-border-light flex flex-col justify-between hover:border-primary/30 transition-all shadow-xs"
    >
      <div>
        {/* Header: Document Type + Status Badge */}
        <div className="flex items-start justify-between gap-2 mb-3">
          <div className="flex items-center gap-2.5">
            <div
              className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                isUploaded
                  ? "bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-400 border border-emerald-200/50"
                  : "bg-surface-muted text-muted"
              }`}
            >
              {isUploaded ? <FileCheck size={17} /> : <FileText size={17} />}
            </div>
            <div>
              <h4 className="text-sm font-bold text-foreground leading-tight flex items-center gap-1">
                {title}
                {required ? (
                  <span className="text-red-500 text-xs font-semibold">*</span>
                ) : (
                  <span className="text-muted text-xs font-normal">(Optional)</span>
                )}
              </h4>
              <span className="text-xs text-muted">
                {isUploaded ? "Uploaded document" : "Not uploaded by applicant"}
              </span>
            </div>
          </div>

          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium ${
              isUploaded
                ? "text-emerald-700 bg-emerald-50 dark:text-emerald-400 dark:bg-emerald-950/40 border border-emerald-200/50"
                : "text-muted bg-surface-muted border border-border-light"
            }`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                isUploaded ? "bg-emerald-500" : "bg-muted/50"
              }`}
            />
            {isUploaded ? "Uploaded" : "Pending"}
          </span>
        </div>

        {/* Identifier Display (e.g. PAN number or Aadhaar number) */}
        {identifierLabel && identifierValue && (
          <div className="mb-3 p-2.5 rounded-lg bg-surface-muted/60 border border-border-light/70 flex items-center justify-between">
            <span className="text-xs text-muted font-medium">{identifierLabel}:</span>
            <div className="flex items-center gap-1.5">
              <code className="text-xs font-mono font-bold text-foreground">
                {identifierValue}
              </code>
              <CopyButton text={identifierValue} title={`Copy ${identifierLabel}`} />
            </div>
          </div>
        )}
      </div>

      {/* Footer: Filename + Action Buttons */}
      <div className="pt-3 border-t border-border-light flex items-center justify-between gap-2 mt-auto">
        <span
          className="text-xs text-muted truncate max-w-[170px]"
          title={doc?.originalName || ""}
        >
          {doc?.originalName || (isUploaded ? "document.pdf" : "No file attached")}
        </span>

        {isUploaded ? (
          <div className="flex items-center gap-2">
            <Button
              size="small"
              icon={<Eye size={13} />}
              onClick={onPreview}
              loading={isLoading}
              className="font-medium !text-xs !h-7"
            >
              Preview
            </Button>
            <Button
              size="small"
              icon={<Download size={13} />}
              onClick={onDownload}
              loading={isLoading}
              className="!h-7 !px-2.5"
              title="Download file"
            />
          </div>
        ) : (
          <span className="text-xs text-muted/60 italic">No document</span>
        )}
      </div>
    </Card>
  );
}
