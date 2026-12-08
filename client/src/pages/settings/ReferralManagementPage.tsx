import { useState, useRef, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Gift, Copy, Check, AlertCircle, CheckCircle2, Clock, XCircle, FileCheck,
  Upload, FileText, ArrowLeft,
  Mail, Phone, Users, Package, X,
} from "lucide-react";
import { api } from "@/lib/api";
import { connectSocket } from "@/lib/socket";
import { formatDate } from "@/lib/utils";
import { readOrdersFromFile } from "../BulkUpload/xlsxIo";

type LeadStatus = "pending" | "under_review" | "approved" | "rejected";
type UploadStatus = "pending_review" | "pushed" | "partial";

interface SellerLead {
  id: string;
  referralId: string;
  name: string;
  email: string;
  phone: string;
  status: LeadStatus;
  referralCode: string;
  createdAt: string;
}

interface SellerCodeData {
  success: boolean;
  code: string | null;
  leads: SellerLead[];
}

interface PartnerUpload {
  id: string;
  uploadId: string;
  fileName: string;
  totalRows: number;
  status: UploadStatus;
  pushedAt?: string;
  createdAt: string;
}

interface PartnerWithUploads {
  id: string;
  referralId: string;
  name: string;
  email: string;
  uploads: PartnerUpload[];
}

const LEAD_STATUS: Record<LeadStatus, { label: string; color: string; icon: React.ElementType }> = {
  pending: { label: "Pending", color: "text-orange-600 bg-orange-50 border-orange-200 dark:bg-orange-950/30 dark:border-orange-800/40 dark:text-orange-400", icon: Clock },
  under_review: { label: "Under Review", color: "text-blue-600 bg-blue-50 border-blue-200 dark:bg-blue-950/30 dark:border-blue-800/40 dark:text-blue-400", icon: FileCheck },
  approved: { label: "Approved", color: "text-emerald-600 bg-emerald-50 border-emerald-200 dark:bg-emerald-950/30 dark:border-emerald-800/40 dark:text-emerald-400", icon: CheckCircle2 },
  rejected: { label: "Rejected", color: "text-red-600 bg-red-50 border-red-200 dark:bg-red-950/30 dark:border-red-800/40 dark:text-red-400", icon: XCircle },
};

const UPLOAD_STATUS: Record<UploadStatus, { label: string; color: string }> = {
  pending_review: { label: "Pending Review", color: "text-amber-600" },
  pushed: { label: "Pushed to Orders", color: "text-emerald-600" },
  partial: { label: "Partially Pushed", color: "text-blue-600" },
};


export function ReferralManagementPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  useEffect(() => {
    let socket: ReturnType<typeof connectSocket> | null = null;
    try {
      socket = connectSocket();
      socket.on("partner:new-upload", () => {
        queryClient.invalidateQueries({ queryKey: ["seller-partner-orders"] });
      });
    } catch { /* not logged in via socket yet */ }
    return () => {
      socket?.off("partner:new-upload");
    };
  }, [queryClient]);

  const [copied, setCopied] = useState(false);
  const [pushingId, setPushingId] = useState<string | null>(null);
  const [pushError, setPushError] = useState<string | null>(null);
  const [selectedLead, setSelectedLead] = useState<SellerLead | null>(null);
  const directFileRef = useRef<HTMLInputElement>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadsTab, setUploadsTab] = useState<"pending" | "history">("pending");

  const { data, isLoading, isError } = useQuery<SellerCodeData>({
    queryKey: ["seller-referral-code"],
    queryFn: async () => (await api.get("/referrals/seller/my-code")).data,
  });

  const { data: partnerOrdersData } = useQuery<{ success: boolean; partners: PartnerWithUploads[] }>({
    queryKey: ["seller-partner-orders"],
    queryFn: async () => (await api.get("/referrals/seller/partner-orders")).data,
    enabled: !!data?.code,
  });

  const generateMutation = useMutation({
    mutationFn: async () => (await api.post("/referrals/seller/my-code/generate")).data,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["seller-referral-code"] }),
  });

  const pushMutation = useMutation({
    mutationFn: async (uploadId: string) =>
      (await api.post(`/referrals/seller/push-orders/${uploadId}`)).data as { rows: Record<string, string>[]; fileName: string },
    onSuccess: (res) => {
      navigate("/orders/b2c/bulk-upload", { state: { preloadRows: res.rows, preloadFileName: res.fileName, preloadIsReferral: true } });
    },
    onError: (err: any) => {
      setPushError(err?.response?.data?.error ?? "Failed to load orders");
      setPushingId(null);
    },
  });

  function handlePush(uploadId: string) {
    setPushingId(uploadId);
    setPushError(null);
    pushMutation.mutate(uploadId);
  }

  function copyCode(code: string) {
    navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  function resetDirectUpload() {
    setUploadError(null);
    if (directFileRef.current) directFileRef.current.value = "";
  }

  async function handleDirectUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !selectedLead) return;
    if (directFileRef.current) directFileRef.current.value = "";
    setUploadError(null);
    try {
      const { rows } = await readOrdersFromFile(file);
      if (rows.length === 0) {
        setUploadError("No data rows found in the file");
        return;
      }
      navigate("/orders/b2c/bulk-upload", { state: { preloadRows: rows, preloadFileName: file.name, preloadIsReferral: true } });
    } catch (err: any) {
      setUploadError(err?.message ?? "Could not read file");
    }
  }

  if (isLoading) {
    return (
      <div className="max-w-4xl mx-auto space-y-4">
        <div className="h-28 rounded-2xl bg-surface-muted animate-pulse" />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {[1, 2, 3, 4].map((i) => <div key={i} className="h-36 rounded-2xl bg-surface-muted animate-pulse" />)}
        </div>
      </div>
    );
  }

  if (isError) {
    return (
      <div className="max-w-4xl mx-auto p-8 rounded-2xl border border-border-light bg-background-elevated text-center">
        <AlertCircle className="w-10 h-10 text-red-500 mx-auto mb-3" />
        <p className="text-sm text-muted">Failed to load referral data. Please refresh.</p>
      </div>
    );
  }

  const code = data?.code ?? null;
  const leads = data?.leads ?? [];
  const partnerMap = new Map<string, PartnerWithUploads>(
    (partnerOrdersData?.partners ?? []).map((p) => [p.referralId, p])
  );

  // ── Detail view ──────────────────────────────────────────────────────────
  if (selectedLead) {
    const partner = partnerMap.get(selectedLead.referralId);
    const uploads = partner?.uploads ?? [];
    const sc = LEAD_STATUS[selectedLead.status];
    const StatusIcon = sc.icon;

    return (
      <div className="max-w-4xl mx-auto space-y-5">
        <button
          onClick={() => { setSelectedLead(null); resetDirectUpload(); }}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted hover:text-foreground transition-colors"
        >
          <ArrowLeft size={14} /> Back to Affiliate Partners
        </button>

        {/* Partner header */}
        <div className="rounded-2xl border border-border-light bg-background-elevated p-5 shadow-sm flex flex-col sm:flex-row sm:items-center gap-4">
          <div className="w-12 h-12 rounded-2xl bg-primary/10 flex items-center justify-center shrink-0">
            <Users size={20} className="text-primary" />
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2 mb-0.5">
              <h2 className="text-lg font-bold text-foreground">{selectedLead.name}</h2>
              <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-xs font-semibold ${sc.color}`}>
                <StatusIcon size={10} /> {sc.label}
              </span>
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-0.5">
              {selectedLead.email && (
                <span className="flex items-center gap-1 text-xs text-muted">
                  <Mail size={11} /> {selectedLead.email}
                </span>
              )}
              {selectedLead.phone && (
                <span className="flex items-center gap-1 text-xs text-muted">
                  <Phone size={11} /> {selectedLead.phone}
                </span>
              )}
            </div>
          </div>
          <div className="text-right shrink-0">
            <p className="text-xs text-muted">Applied</p>
            <p className="text-xs font-semibold text-foreground">{formatDate(selectedLead.createdAt)}</p>
          </div>
        </div>

        {/* Direct upload by seller — opens B2C wizard for full validate+book flow */}
        <div className="rounded-2xl border border-border-light bg-background-elevated shadow-sm overflow-hidden">
          <div className="px-5 py-4 border-b border-border-light flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Upload size={15} className="text-primary" />
              <h3 className="text-sm font-bold text-foreground">Upload Orders for This Partner</h3>
            </div>
            <button
              onClick={() => { setUploadError(null); directFileRef.current?.click(); }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-primary text-white hover:bg-primary/90 transition-colors shadow-sm shadow-primary/20"
            >
              <Upload size={12} /> Upload CSV
            </button>
            <input ref={directFileRef} type="file" accept=".csv,.xlsx,.xls" className="hidden" onChange={handleDirectUpload} />
          </div>
          <div className="px-5 py-4 space-y-3">
            <p className="text-xs text-muted">
              Upload a CSV or Excel file of B2C orders for {selectedLead.name}. You'll review and validate the orders before they're created.
            </p>
            {uploadError && (
              <div className="flex items-start gap-2 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200/60 px-3 py-2.5">
                <AlertCircle size={13} className="text-red-500 shrink-0 mt-0.5" />
                <span className="text-xs text-red-700 dark:text-red-400 flex-1">{uploadError}</span>
                <button onClick={() => setUploadError(null)}><X size={12} className="text-red-400" /></button>
              </div>
            )}
          </div>
        </div>

        {/* Uploads from affiliate */}
        <div className="rounded-2xl border border-border-light bg-background-elevated overflow-hidden shadow-sm">
          <div className="px-5 py-4 border-b border-border-light flex items-center gap-2">
            <Package size={15} className="text-primary" />
            <h3 className="text-sm font-bold text-foreground">Uploaded Orders</h3>
            <span className="ml-auto text-xs text-muted bg-surface-muted px-2 py-0.5 rounded-full border border-border-light">
              {uploads.length} file{uploads.length !== 1 ? "s" : ""}
            </span>
          </div>

          {/* Tabs */}
          <div className="flex border-b border-border-light">
            {(["pending", "history"] as const).map((tab) => {
              const count = tab === "pending"
                ? uploads.filter((u) => u.status === "pending_review").length
                : uploads.filter((u) => u.status !== "pending_review").length;
              return (
                <button
                  key={tab}
                  onClick={() => setUploadsTab(tab)}
                  className={`flex-1 py-2.5 text-xs font-semibold capitalize transition-colors border-b-2 ${
                    uploadsTab === tab
                      ? "border-primary text-primary"
                      : "border-transparent text-muted hover:text-foreground"
                  }`}
                >
                  {tab === "pending" ? "Pending" : "History"}
                  {count > 0 && (
                    <span className={`ml-1.5 px-1.5 py-0.5 rounded-full text-xs font-bold ${
                      uploadsTab === tab ? "bg-primary/10 text-primary" : "bg-surface-muted text-muted"
                    }`}>{count}</span>
                  )}
                </button>
              );
            })}
          </div>

          {(() => {
            const filtered = uploadsTab === "pending"
              ? uploads.filter((u) => u.status === "pending_review")
              : uploads.filter((u) => u.status !== "pending_review");
            return filtered.length === 0 ? (
              <div className="py-12 text-center">
                <FileText className="w-8 h-8 text-muted/30 mx-auto mb-2" />
                <p className="text-sm font-medium text-muted">
                  {uploadsTab === "pending" ? "No pending uploads" : "No upload history yet"}
                </p>
                <p className="text-xs text-muted/60 mt-1">
                  {uploadsTab === "pending"
                    ? "All uploads have been pushed to orders"
                    : "Pushed uploads will appear here"}
                </p>
              </div>
            ) : (
              <div className="divide-y divide-border-light">
                {filtered.map((u) => {
                  const uStatus = UPLOAD_STATUS[u.status];
                  return (
                    <div key={u.id} className="px-5 py-4 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-8 h-8 rounded-lg bg-surface-muted flex items-center justify-center shrink-0">
                          <FileText size={14} className="text-muted" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-foreground truncate">{u.fileName}</p>
                          <p className="text-xs text-muted">{u.totalRows} orders · {formatDate(u.createdAt)}</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className={`text-xs font-semibold ${uStatus.color}`}>{uStatus.label}</span>
                        {u.status !== "pushed" && (
                          <button
                            onClick={() => handlePush(u.uploadId)}
                            disabled={!!pushingId}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary text-white text-xs font-semibold hover:bg-primary/90 transition-colors disabled:opacity-60 shadow-sm shadow-primary/20"
                          >
                            {pushingId === u.uploadId
                              ? <span className="w-3 h-3 border border-white border-t-transparent rounded-full animate-spin" />
                              : <Upload size={11} />}
                            Push to Orders
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            );
          })()}
          {pushError && (
            <div className="px-5 py-3 border-t border-border-light flex items-center gap-2">
              <AlertCircle size={13} className="text-red-500 shrink-0" />
              <span className="text-xs text-red-600">{pushError}</span>
              <button onClick={() => setPushError(null)} className="ml-auto"><X size={12} className="text-red-400" /></button>
            </div>
          )}
        </div>
      </div>
    );
  }

  // ── Main view ─────────────────────────────────────────────────────────────
  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div>
        <h2 className="text-xl font-bold text-foreground">Referral Management</h2>
        <p className="text-sm text-muted mt-1">
          Generate your unique referral code and share it with people you want to bring into the SearchCraft Affiliate Partner Program.
        </p>
      </div>

      {/* Referral code card */}
      <div className="rounded-2xl border border-border-light bg-background-elevated p-6 shadow-sm">
        <div className="flex items-center gap-3 mb-4">
          <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center">
            <Gift className="w-5 h-5 text-primary" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-foreground">Your Referral Code</h3>
            <p className="text-xs text-muted">Share this with anyone who wants to join as an affiliate partner</p>
          </div>
        </div>

        {code ? (
          <div className="flex flex-col sm:flex-row sm:items-center gap-3">
            <div className="flex-1 px-4 py-3 rounded-xl bg-primary/5 border border-primary/20 flex items-center justify-between gap-3">
              <code className="font-mono text-lg font-extrabold text-primary tracking-wider">{code}</code>
              <button
                type="button"
                onClick={() => copyCode(code)}
                className="p-2 rounded-lg bg-background border border-border-light hover:bg-surface-muted transition-colors cursor-pointer shrink-0"
                title="Copy referral code"
              >
                {copied ? <Check className="w-4 h-4 text-emerald-500" /> : <Copy className="w-4 h-4 text-muted" />}
              </button>
            </div>
            <div className="text-xs text-muted px-1 sm:w-48">
              Format: <code className="font-mono text-foreground">SLR-NAME-1234</code>. This code is permanent and cannot be changed.
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="p-4 rounded-xl bg-surface-muted/60 border border-border-light">
              <p className="text-xs text-muted mb-2">Your code will follow this format:</p>
              <code className="font-mono text-base font-bold text-foreground">SLR-NAME-1234</code>
              <p className="text-xs text-muted mt-2">Generated from your name and a unique number. You can only generate it once.</p>
            </div>
            <button
              type="button"
              onClick={() => generateMutation.mutate()}
              disabled={generateMutation.isPending}
              className="px-6 py-3 rounded-xl bg-primary text-white font-semibold text-sm hover:bg-primary/90 transition-all flex items-center gap-2 shadow-md shadow-primary/25 disabled:opacity-60 cursor-pointer"
            >
              {generateMutation.isPending ? (
                <><span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />Generating...</>
              ) : (
                <><Gift className="w-4 h-4" />Generate My Referral Code</>
              )}
            </button>
            {generateMutation.isError && (
              <p className="text-xs text-red-500">
                {(generateMutation.error as any)?.response?.data?.error || "Failed to generate code. Please try again."}
              </p>
            )}
          </div>
        )}
      </div>

      {/* Affiliate partners card grid */}
      {code && (
        <div>
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <Users size={16} className="text-primary" />
              <h3 className="text-base font-bold text-foreground">Affiliate Partners</h3>
            </div>
            <span className="text-xs font-semibold text-muted bg-surface-muted px-2.5 py-1 rounded-full border border-border-light">
              {leads.length} {leads.length === 1 ? "partner" : "partners"}
            </span>
          </div>

          {leads.length === 0 ? (
            <div className="rounded-2xl border border-border-light bg-background-elevated py-14 text-center shadow-sm">
              <Gift className="w-10 h-10 text-muted/40 mx-auto mb-3" />
              <p className="text-sm font-medium text-muted">No one has used your code yet</p>
              <p className="text-xs text-muted/70 mt-1">Share your code with affiliate partners to get started</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {leads.map((lead) => {
                const sc = LEAD_STATUS[lead.status] || LEAD_STATUS.pending;
                const StatusIcon = sc.icon;
                const partner = partnerMap.get(lead.referralId);
                const uploadCount = partner?.uploads.length ?? 0;
                const pendingUploads = partner?.uploads.filter((u) => u.status === "pending_review").length ?? 0;

                return (
                  <button
                    key={lead.id}
                    onClick={() => { setSelectedLead(lead); setUploadsTab("pending"); }}
                    className="text-left rounded-2xl border border-border-light bg-background-elevated p-5 shadow-sm hover:border-primary/40 hover:shadow-md transition-all group cursor-pointer"
                  >
                    {/* Header */}
                    <div className="flex items-start justify-between gap-2 mb-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-9 h-9 rounded-xl bg-primary/10 flex items-center justify-center shrink-0">
                          <Users size={16} className="text-primary" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-foreground truncate group-hover:text-primary transition-colors">
                            {lead.name}
                          </p>
                          <p className="text-xs text-muted truncate">{lead.email}</p>
                        </div>
                      </div>
                      <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-xs font-semibold shrink-0 ${sc.color}`}>
                        <StatusIcon size={9} /> {sc.label}
                      </span>
                    </div>

                    {/* Contact */}
                    {lead.phone && (
                      <div className="flex items-center gap-1.5 mb-3">
                        <Phone size={11} className="text-muted shrink-0" />
                        <span className="text-xs text-muted">{lead.phone}</span>
                      </div>
                    )}

                    {/* Footer row */}
                    <div className="flex items-center justify-between pt-3 border-t border-border-light">
                      <span className="text-xs text-muted">{formatDate(lead.createdAt)}</span>
                      <div className="flex items-center gap-1.5">
                        {pendingUploads > 0 && (
                          <span className="text-xs font-bold text-amber-600 bg-amber-50 dark:bg-amber-950/30 border border-amber-200/60 dark:border-amber-800/40 px-1.5 py-0.5 rounded-full">
                            {pendingUploads} pending
                          </span>
                        )}
                        <span className="text-xs font-semibold text-muted flex items-center gap-1">
                          <Upload size={11} />
                          {uploadCount} upload{uploadCount !== 1 ? "s" : ""}
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
