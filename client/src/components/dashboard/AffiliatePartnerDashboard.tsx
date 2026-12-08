import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Users,
  CalendarDays,
  ShieldAlert,
  Sparkles,
  TrendingUp,
  DollarSign,
  ReceiptText,
  CheckCircle2,
  Plus,
  X,
  ShieldCheck,
  ArrowLeft,
  Upload,
  Download,
  FileText,
  AlertCircle,
  Clock,
  Trash2,
  Loader2,
} from "lucide-react";
import { api } from "@/lib/api";
import { Skeleton } from "@/components/common";
import { readOrdersFromFile } from "@/pages/BulkUpload/xlsxIo";
import type { User } from "@/contexts/AuthContext";

interface CommissionType { enabled: boolean; rate: number; commissionUnit?: "percent" | "inr"; }
interface CommissionSettings {
  perOrderCommission: CommissionType;
  perReferralCommission: CommissionType;
  billingCommission: CommissionType;
}

interface SellerEntry {
  sellerCode: string;
  sellerName: string;
  isVerified: boolean;
  verifiedAt?: string;
  sellerUserId?: string | null;
}

interface PartnerDashboardData {
  partner: {
    id: string;
    referralId: string;
    name: string;
    email: string;
    referralCode: string;
    commissionRate: number;
    status: string;
    isActive: boolean;
  };
  stats: {
    totalReferredMerchants: number;
    last7DaysReferredMerchants: number;
  };
}

interface OrderUploadRecord {
  id: string;
  uploadId: string;
  fileName: string;
  totalRows: number;
  status: "pending_review" | "pushed" | "partial";
  pushedAt?: string;
  createdAt: string;
}

const SAMPLE_HEADERS = [
  "*Order Id","Pickup Address Id (Optional)","*Buyer's Mobile No.","*Buyer's First Name",
  "Buyer's Last Name (Optional)","Email (Optional)","*Shipping Complete Address",
  "Shipping Address Landmark (Optional)","*Shipping Address Pincode","*Shipping Address City",
  "*Shipping Address State","*Shipping Address Country","Billing Complete Address (Optional)",
  "Billing Landmark (Optional)","Billing Pincode (Optional)","Billing City (Optional)",
  "Billing State (Optional)","Billing Country (Optional)","*Product Name",
  "*Per Unit Price in INR (Inclusive of Tax)","*Product Quantity","*Master SKU",
  "*Payment Method (COD/Prepaid)","*Partial COD (Yes/No)","Paid Amount (Rs.)",
  "*Weight Of Shipment (kg)","*Length (cm)","*Breadth (cm)","*Height (cm)","Courier ID (Optional)",
];
const SAMPLE_ROW = [
  "456651001","","9876543210","Raj","Kumar","raj@example.com",
  "123 Main Street","Near Park","400001","Mumbai","Maharashtra","India",
  "","","","","","",
  "T-Shirt","499","1","TS-RED-M","Prepaid","No","499",
  "0.5","30","20","5","",
];

function downloadSampleCsv() {
  const escape = (v: string) => (/[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const csv = [SAMPLE_HEADERS.map(escape).join(","), SAMPLE_ROW.map(escape).join(",")].join("\n");
  const blob = new Blob([csv], { type: "text/csv" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a"); a.href = url; a.download = "referral-order-sample.csv"; a.click();
  URL.revokeObjectURL(url);
}


function initials(name: string) {
  return name.trim().split(/\s+/).map((w) => w[0]).join("").toUpperCase().slice(0, 2) || "?";
}

const UPLOAD_STATUS = {
  pending_review: { icon: Clock, color: "text-amber-600", bg: "bg-amber-50 dark:bg-amber-950/30 border-amber-200/60", label: "Pending" },
  pushed: { icon: CheckCircle2, color: "text-emerald-600", bg: "bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200/60", label: "Pushed" },
  partial: { icon: AlertCircle, color: "text-blue-600", bg: "bg-blue-50 dark:bg-blue-950/30 border-blue-200/60", label: "Partial" },
};

// ── Seller detail page ────────────────────────────────────────────────────────
function SellerDetailPage({ seller, onBack }: { seller: SellerEntry; onBack: () => void }) {
  const qc = useQueryClient();
  const [fileEl, setFileEl] = useState<HTMLInputElement | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [uploadPct, setUploadPct] = useState(0);
  const [uploadingMeta, setUploadingMeta] = useState<{ fileName: string; totalRows: number } | null>(null);
  const [uploadsTab, setUploadsTab] = useState<"pending" | "history">("pending");

  const queryKey = ["affiliate-seller-uploads", seller.sellerCode];

  const { data, isLoading } = useQuery<{ success: boolean; uploads: OrderUploadRecord[] }>({
    queryKey,
    queryFn: async () => {
      const params = seller.sellerUserId ? `?sellerUserId=${seller.sellerUserId}` : "";
      return (await api.get(`/referrals/my-orders${params}`)).data;
    },
    enabled: seller.isVerified,
  });

  const deleteUpload = useMutation({
    mutationFn: async (uploadId: string) => (await api.delete(`/referrals/my-orders/${uploadId}`)).data,
    onSuccess: () => qc.invalidateQueries({ queryKey }),
    onError: (err: any) => setError(err?.response?.data?.error ?? "Failed to delete upload"),
    onSettled: () => setDeletingId(null),
  });

  const upload = useMutation({
    mutationFn: async (payload: { rows: Record<string, string>[]; fileName: string; sellerCode: string }) => {
      const res = await api.post("/referrals/my-orders/upload", payload, {
        onUploadProgress: (e) => {
          setUploadPct(e.total ? Math.min(99, Math.round((e.loaded / e.total) * 100)) : 50);
        },
      });
      return res.data;
    },
    onSuccess: (res) => {
      setError(null);
      setUploadPct(100);
      setTimeout(() => {
        setSuccess(`${res.totalRows ?? uploadingMeta?.totalRows} orders uploaded successfully`);
        setUploadingMeta(null);
        setUploadPct(0);
      }, 600);
      qc.invalidateQueries({ queryKey });
    },
    onError: (err: any) => {
      const msg = err?.response?.data?.error ?? err?.response?.data?.message ?? err?.message ?? "Upload failed. Please try again.";
      setError(msg);
      setUploadingMeta(null);
      setUploadPct(0);
    },
  });

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null); setSuccess(null);
    try {
      const { rows } = await readOrdersFromFile(file);
      if (rows.length === 0) { setError("No valid rows found in the file"); return; }
      if (rows.length > 2000) { setError(`Maximum 2,000 orders per upload. Your file has ${rows.length} rows.`); return; }
      setUploadingMeta({ fileName: file.name, totalRows: rows.length });
      setUploadPct(0);
      upload.mutate({ rows, fileName: file.name, sellerCode: seller.sellerCode });
    } catch (err: any) {
      setError(err?.message ?? "Could not read file");
    } finally {
      if (fileEl) fileEl.value = "";
    }
  };

  const uploads = data?.uploads ?? [];

  return (
    <div className="space-y-5">
      <button
        onClick={onBack}
        className="inline-flex items-center gap-1.5 text-sm font-semibold text-muted hover:text-foreground transition-colors"
      >
        <ArrowLeft size={16} /> Back to My Sellers
      </button>

      {/* Seller header */}
      <div className="rounded-2xl border border-border-light bg-background-elevated p-5 shadow-sm flex items-center gap-4">
        <div className="w-12 h-12 rounded-2xl bg-primary/10 flex items-center justify-center shrink-0 text-lg font-extrabold text-primary">
          {initials(seller.sellerName)}
        </div>
        <div className="flex-1 min-w-0">
          <h2 className="text-lg font-bold text-foreground">{seller.sellerName}</h2>
          <p className="text-sm font-mono text-muted">{seller.sellerCode}</p>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <CheckCircle2 size={14} className="text-emerald-600" />
          <span className="text-sm font-semibold text-emerald-600">Verified</span>
        </div>
      </div>

      {/* Upload section */}
      <div className="rounded-2xl border border-border-light bg-background-elevated shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-border-light flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Upload size={16} className="text-primary" />
            <h3 className="text-base font-bold text-foreground">Upload Orders</h3>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={downloadSampleCsv}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-semibold rounded-lg border border-border-light text-muted hover:text-foreground hover:border-primary/40 transition-colors"
            >
              <Download size={14} /> Sample CSV
            </button>
            <button
              onClick={() => fileEl?.click()}
              disabled={upload.isPending}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-semibold rounded-lg bg-primary text-white hover:bg-primary/90 transition-colors disabled:opacity-60 shadow-sm shadow-primary/20"
            >
              {upload.isPending ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />}
              Upload CSV
            </button>
            <input
              ref={setFileEl}
              type="file"
              accept=".csv,.xlsx,.xls"
              className="hidden"
              onChange={handleFileChange}
            />
          </div>
        </div>

        <div className="px-5 py-4 space-y-3">
          <p className="text-sm text-muted">Upload a CSV of B2C orders for <strong>{seller.sellerName}</strong>. Orders go directly to B2C pending status. Max 2,000 rows.</p>

          {upload.isPending && uploadingMeta && (
            <div className="rounded-xl border border-primary/20 bg-primary/5 px-4 py-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <FileText size={14} className="text-primary shrink-0" />
                  <span className="text-sm font-semibold text-foreground truncate">{uploadingMeta.fileName}</span>
                </div>
                <span className="text-sm font-bold text-primary shrink-0">{uploadPct}%</span>
              </div>
              <div className="h-1.5 rounded-full bg-primary/15 overflow-hidden">
                <div className="h-full rounded-full bg-primary transition-all duration-200" style={{ width: `${uploadPct}%` }} />
              </div>
              <p className="text-xs text-muted">Uploading {uploadingMeta.totalRows.toLocaleString("en-IN")} orders…</p>
            </div>
          )}

          {error && (
            <div className="flex items-start gap-2 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200/60 px-3 py-2.5">
              <AlertCircle size={14} className="text-red-500 shrink-0 mt-0.5" />
              <span className="text-sm text-red-700 dark:text-red-400 flex-1">{error}</span>
              <button onClick={() => setError(null)}><X size={14} className="text-red-400" /></button>
            </div>
          )}

          {success && (
            <div className="flex items-center gap-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200/60 px-3 py-2.5">
              <CheckCircle2 size={15} className="text-emerald-500 shrink-0" />
              <span className="text-sm text-emerald-700 dark:text-emerald-400">{success}</span>
            </div>
          )}
        </div>
      </div>

      {/* Uploaded files */}
      <div className="rounded-2xl border border-border-light bg-background-elevated overflow-hidden shadow-sm">
        <div className="px-5 py-4 border-b border-border-light flex items-center gap-2">
          <FileText size={16} className="text-primary" />
          <h3 className="text-base font-bold text-foreground">Uploaded Files</h3>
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

        {isLoading ? (
          <div className="p-5 space-y-2">
            {[1, 2].map((i) => <div key={i} className="h-14 rounded-xl bg-surface-muted animate-pulse" />)}
          </div>
        ) : (() => {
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
                {uploadsTab === "pending" ? "All uploads have been pushed to orders" : "Pushed uploads will appear here"}
              </p>
            </div>
          ) : (
            <div className="divide-y divide-border-light">
              {filtered.map((u) => {
                const cfg = UPLOAD_STATUS[u.status];
                const Icon = cfg.icon;
                const canDelete = u.status !== "pushed";
                return (
                  <div key={u.id} className="px-5 py-3.5 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-9 h-9 rounded-lg bg-surface-muted flex items-center justify-center shrink-0">
                        <FileText size={15} className="text-muted" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-foreground truncate">{u.fileName}</p>
                        <p className="text-xs text-muted">{u.totalRows} orders · {new Date(u.createdAt).toLocaleDateString("en-IN")}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className={`inline-flex items-center gap-1 text-xs font-semibold ${cfg.color}`}>
                        <Icon size={12} /> {cfg.label}
                      </span>
                      {canDelete && (
                        <button
                          onClick={() => { setDeletingId(u.uploadId); deleteUpload.mutate(u.uploadId); }}
                          disabled={deletingId === u.uploadId}
                          title="Delete upload"
                          className="p-1.5 rounded-lg hover:bg-red-100 dark:hover:bg-red-900/30 text-muted hover:text-red-500 transition-colors disabled:opacity-50"
                        >
                          {deletingId === u.uploadId
                            ? <span className="w-3 h-3 border border-current border-t-transparent rounded-full animate-spin inline-block" />
                            : <Trash2 size={13} />}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          );
        })()}
      </div>
    </div>
  );
}

// ── Main dashboard ────────────────────────────────────────────────────────────
export function AffiliatePartnerDashboard({ user }: { user: User }) {
  const qc = useQueryClient();
  const [showAddSeller, setShowAddSeller] = useState(false);
  const [addSellerCode, setAddSellerCode] = useState("");
  const [addSellerError, setAddSellerError] = useState<string | null>(null);
  const [verifyingCode, setVerifyingCode] = useState<string | null>(null);
  const [verifyError, setVerifyError] = useState<{ code: string; msg: string } | null>(null);
  const [selectedSeller, setSelectedSeller] = useState<SellerEntry | null>(null);

  const { data, isLoading, isError } = useQuery<{ success: boolean } & PartnerDashboardData>({
    queryKey: ["my-referral-dashboard"],
    queryFn: async () => (await api.get("/referrals/my-dashboard")).data,
  });

  const { data: settingsData } = useQuery<{ success: boolean; settings: CommissionSettings }>({
    queryKey: ["referral-commission-settings"],
    queryFn: async () => (await api.get("/referrals/commission-settings")).data,
  });

  const { data: sellersData } = useQuery<{ success: boolean; sellers: SellerEntry[] }>({
    queryKey: ["my-affiliate-sellers"],
    queryFn: async () => (await api.get("/referrals/my-sellers")).data,
  });

  const verifySeller = useMutation({
    mutationFn: async (sellerCode: string) => (await api.post("/referrals/my-sellers/verify", { sellerCode })).data,
    onSuccess: () => {
      setVerifyError(null);
      qc.invalidateQueries({ queryKey: ["my-affiliate-sellers"] });
    },
    onError: (err: any, sellerCode) => setVerifyError({ code: sellerCode, msg: err?.response?.data?.error ?? "Verification failed" }),
    onSettled: () => setVerifyingCode(null),
  });

  const lookupCode = addSellerCode.trim().toUpperCase();
  const { data: lookupData, isFetching: lookupFetching } = useQuery<{ success: boolean; sellerName: string }>({
    queryKey: ["seller-lookup-code", lookupCode],
    queryFn: async () => (await api.get(`/referrals/seller/lookup-code?code=${encodeURIComponent(lookupCode)}`)).data,
    enabled: lookupCode.length >= 6,
    retry: false,
    staleTime: 30_000,
  });
  const lookedUpName = lookupData?.sellerName ?? null;

  const addSeller = useMutation({
    mutationFn: async (code: string) =>
      (await api.post("/referrals/my-sellers/add", { sellerCode: code })).data,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["my-affiliate-sellers"] });
      setShowAddSeller(false); setAddSellerCode(""); setAddSellerError(null);
    },
    onError: (err: any) => setAddSellerError(err?.response?.data?.error ?? "Failed to add seller"),
  });

  const partner = data?.partner;
  const stats = data?.stats;
  const commissionSettings = settingsData?.settings;
  const sellers = sellersData?.sellers ?? [];

  if (isLoading) {
    return (
      <div className="space-y-4 w-full p-4 sm:p-6">
        <Skeleton className="h-16 w-full rounded-2xl" />
        <div className="flex flex-wrap gap-3">
          <Skeleton className="h-28 w-56 rounded-2xl" />
          <Skeleton className="h-28 w-56 rounded-2xl" />
        </div>
      </div>
    );
  }

  // ── Seller detail page ──
  if (selectedSeller) {
    return (
      <div className="w-full p-4 sm:p-6 pb-12">
        <SellerDetailPage seller={selectedSeller} onBack={() => setSelectedSeller(null)} />
      </div>
    );
  }

  // ── Add Seller modal ──
  const addSellerModal = showAddSeller && (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50">
      <div className="bg-background-elevated rounded-2xl border border-border-light p-5 w-full max-w-sm shadow-xl space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-foreground">Add Seller</h3>
          <button
            onClick={() => { setShowAddSeller(false); setAddSellerCode(""); setAddSellerError(null); }}
            className="p-1 rounded-lg hover:bg-surface-muted text-muted hover:text-foreground transition-colors"
          >
            <X size={16} />
          </button>
        </div>

        <div className="space-y-3">
          <div>
            <label className="block text-sm font-semibold text-foreground mb-1">Referral Code</label>
            <input
              type="text"
              value={addSellerCode}
              onChange={(e) => { setAddSellerCode(e.target.value.toUpperCase()); setAddSellerError(null); }}
              placeholder="e.g. SLR-NAME-1234"
              className="w-full px-3 py-2.5 rounded-xl border border-border-light text-sm bg-background uppercase font-mono focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary"
            />
          </div>

          {lookupCode.length >= 6 && (
            <div className={`flex items-center gap-2 px-3 py-2.5 rounded-xl border text-sm ${
              lookupFetching
                ? "border-border-light bg-surface-muted/40 text-muted"
                : lookedUpName
                  ? "border-emerald-200/60 bg-emerald-50 dark:bg-emerald-950/20 text-emerald-700 dark:text-emerald-400"
                  : "border-red-200/60 bg-red-50 dark:bg-red-950/20 text-red-600"
            }`}>
              {lookupFetching ? (
                <><Loader2 size={14} className="animate-spin shrink-0" /><span>Looking up seller…</span></>
              ) : lookedUpName ? (
                <><CheckCircle2 size={14} className="shrink-0" /><span className="font-semibold">{lookedUpName}</span></>
              ) : (
                <><AlertCircle size={14} className="shrink-0" /><span>No active seller found with this code</span></>
              )}
            </div>
          )}

          {addSellerError && <p className="text-sm text-red-500">{addSellerError}</p>}
        </div>

        <div className="flex items-center justify-end gap-2">
          <button
            onClick={() => { setShowAddSeller(false); setAddSellerCode(""); setAddSellerError(null); }}
            className="px-4 py-2 rounded-xl text-sm font-semibold text-muted hover:text-foreground border border-border-light hover:bg-surface-muted transition-colors"
          >
            Cancel
          </button>
          <button
            onClick={() => {
              if (!addSellerCode.trim()) { setAddSellerError("Enter a referral code."); return; }
              if (!lookedUpName) { setAddSellerError("Valid referral code is required."); return; }
              addSeller.mutate(addSellerCode.trim());
            }}
            disabled={addSeller.isPending || lookupFetching || !lookedUpName}
            className="px-4 py-2 rounded-xl text-sm font-semibold bg-primary text-white hover:bg-primary/90 transition-colors disabled:opacity-60"
          >
            {addSeller.isPending ? "Adding…" : "Add Seller"}
          </button>
        </div>
      </div>
    </div>
  );

  // ── Sellers section (used in both error state and normal state) ──
  const sellersSection = (
    <div className="rounded-3xl border border-border-light bg-background-elevated p-5 sm:p-6 shadow-sm space-y-4">
      <div>
        <h2 className="text-xl font-bold text-foreground">My Sellers</h2>
        <p className="text-sm text-muted mt-1">Click a seller to upload orders or manage files.</p>
      </div>

      {sellers.length === 0 ? (
        <div className="py-10 text-center">
          <div className="w-14 h-14 rounded-full bg-surface-muted flex items-center justify-center mx-auto mb-3">
            <Users className="w-6 h-6 text-muted/40" />
          </div>
          <p className="text-sm font-semibold text-muted">No sellers added yet</p>
          <p className="text-xs text-muted/60 mt-1">Add a seller using their referral code to get started</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
          {sellers.map((seller) => {
            const abbr = initials(seller.sellerName);
            const verified = seller.isVerified;
            return (
              <div
                key={seller.sellerCode}
                onClick={() => verified ? setSelectedSeller(seller) : undefined}
                className={`group rounded-2xl border bg-background-elevated shadow-sm transition-all duration-200 overflow-hidden flex flex-col ${
                  verified
                    ? "border-border-light hover:border-primary/50 hover:shadow-md cursor-pointer"
                    : "border-border-light cursor-default"
                }`}
              >
                <div className="p-4 flex flex-col gap-3 flex-1">
                  {/* Avatar + status */}
                  <div className="flex items-start justify-between gap-3">
                    <div className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 text-xs font-extrabold shadow-sm ${
                      verified
                        ? "bg-emerald-100 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 ring-2 ring-emerald-200/60 dark:ring-emerald-800/40"
                        : "bg-amber-100 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400 ring-2 ring-amber-200/60 dark:ring-amber-800/40"
                    }`}>
                      {abbr}
                    </div>
                    {verified ? (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-50 dark:bg-emerald-950/30 text-emerald-600 border border-emerald-200/60 dark:border-emerald-800/40">
                        <CheckCircle2 size={10} /> Verified
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-50 dark:bg-amber-950/30 text-amber-600 border border-amber-200/60 dark:border-amber-800/40">
                        <ShieldCheck size={10} /> Pending
                      </span>
                    )}
                  </div>

                  {/* Name + code */}
                  <div>
                    <p className={`text-base font-bold truncate transition-colors ${verified ? "text-foreground group-hover:text-primary" : "text-foreground"}`}>
                      {seller.sellerName}
                    </p>
                    <p className="text-xs text-muted/60 mt-1 uppercase tracking-wider font-semibold">Referral Code</p>
                    <p className="text-xs font-mono text-muted tracking-wide">{seller.sellerCode}</p>
                  </div>

                  {/* Footer */}
                  <div className="mt-auto pt-3 border-t border-border-light">
                    {verified ? (
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs text-muted flex items-center gap-1">
                          <CheckCircle2 size={11} className="text-emerald-500" />
                          {seller.verifiedAt
                            ? new Date(seller.verifiedAt).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })
                            : "Verified"}
                        </span>
                        <span className="text-xs font-semibold text-primary group-hover:underline underline-offset-2">
                          View uploads →
                        </span>
                      </div>
                    ) : (
                      <div className="space-y-2">
                        <button
                          onClick={(e) => { e.stopPropagation(); setVerifyError(null); setVerifyingCode(seller.sellerCode); verifySeller.mutate(seller.sellerCode); }}
                          disabled={verifyingCode === seller.sellerCode}
                          className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-xl bg-primary text-white hover:bg-primary/90 transition-colors disabled:opacity-60 shadow-sm shadow-primary/20"
                        >
                          {verifyingCode === seller.sellerCode ? (
                            <span className="w-3 h-3 border border-white border-t-transparent rounded-full animate-spin" />
                          ) : <ShieldCheck size={12} />}
                          Verify Referral Code
                        </button>
                        {verifyError?.code === seller.sellerCode && (
                          <div className="flex items-start gap-1.5 px-2.5 py-2 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200/60">
                            <AlertCircle size={12} className="text-red-500 shrink-0 mt-0.5" />
                            <p className="text-xs text-red-600 dark:text-red-400">{verifyError.msg}</p>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {addSellerModal}
    </div>
  );

  const commissionItems = [
    { key: "perOrderCommission" as const, label: "Per Order", icon: TrendingUp, desc: "Per fulfilled shipment" },
    { key: "perReferralCommission" as const, label: "Per Referral", icon: DollarSign, desc: "First order by referred merchant" },
    { key: "billingCommission" as const, label: "Billing", icon: ReceiptText, desc: "Monthly merchant billing" },
  ];

  const commissionCard = commissionSettings && commissionItems.filter((c) => commissionSettings[c.key].enabled).length > 0 && (
    <div className="rounded-2xl border border-border-light bg-background-elevated p-3 sm:p-4 flex items-center gap-4">
      <div className="flex-1 min-w-0">
        <h3 className="text-sm font-bold text-foreground leading-none mb-1">Commission Rates</h3>
        <div className="divide-y divide-border-light">
          {commissionItems
            .filter((c) => commissionSettings[c.key].enabled)
            .map(({ key, label, icon: Icon, desc }) => (
              <div key={key} className="flex items-center gap-3 py-2.5">
                <Icon size={15} className="text-primary shrink-0" />
                <div>
                  <div className="flex items-center gap-2">
                    <p className="text-sm font-semibold text-foreground">{label}</p>
                    <span className="text-sm font-black text-primary">
                      {commissionSettings[key].commissionUnit === "inr"
                        ? `₹${commissionSettings[key].rate}`
                        : `${commissionSettings[key].rate}%`}
                    </span>
                  </div>
                  <p className="text-xs text-muted mt-0.5">{desc}</p>
                </div>
              </div>
            ))}
        </div>
      </div>
      <button
        onClick={() => { setShowAddSeller(true); setAddSellerError(null); }}
        className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold rounded-xl bg-primary text-white hover:bg-primary/90 transition-colors shadow-sm shadow-primary/20 shrink-0"
      >
        <Plus size={14} /> Add Seller
      </button>
    </div>
  );

  // ── Profile pending / error state — show commission + sellers, no loading card ──
  if (isError || !partner) {
    return (
      <div className="space-y-4 w-full p-4 sm:p-6 pb-12">
        {commissionCard}
        {sellersSection}
      </div>
    );
  }

  // ── Full dashboard ──
  return (
    <div className="space-y-5 w-full p-4 sm:p-6 pb-12">
      {/* Read-Only Notice */}
      <div className="px-4 py-3 rounded-xl bg-primary/10 border border-primary/20 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ShieldAlert className="w-4 h-4 text-primary shrink-0" />
          <span className="text-sm text-foreground font-medium">
            <strong>Partner Portal</strong> — Track referred sellers and your referral code below.
          </span>
        </div>
        <span className="text-xs font-semibold text-primary bg-background px-2.5 py-1 rounded-full border border-primary/20 shrink-0 w-fit">
          Read Only Access
        </span>
      </div>

      {/* Welcome & Referral Code */}
      <div className="rounded-3xl border border-border-light bg-background-elevated p-6 sm:p-8 shadow-sm">
        <div>
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 text-xs font-semibold mb-2">
            <Sparkles className="w-3.5 h-3.5" /> Official Affiliate Partner
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-foreground tracking-tight">
            Welcome, {partner.name || user?.name || "Partner"}!
          </h1>
          <p className="text-sm text-muted mt-1 max-w-lg">
            Refer merchants to SearchCraft. Earn{" "}
            <strong className="text-foreground">{partner.commissionRate}% commission</strong> on every fulfilled shipment.
          </p>
        </div>
      </div>

      {commissionCard}

      {/* Stat Cards */}
      <div className="grid grid-cols-2 gap-4">
        <div className="p-5 rounded-2xl bg-background-elevated border border-border-light shadow-xs hover:border-primary/30 transition-all">
          <div className="flex items-center justify-between text-muted mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider">Last 7 Days</span>
            <CalendarDays className="w-4 h-4 text-primary" />
          </div>
          <div className="text-3xl font-black text-foreground">{stats?.last7DaysReferredMerchants ?? 0}</div>
          <span className="text-xs text-muted block mt-1">New sellers referred</span>
        </div>
        <div className="p-5 rounded-2xl bg-background-elevated border border-border-light shadow-xs hover:border-primary/30 transition-all">
          <div className="flex items-center justify-between text-muted mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider">Total Sellers</span>
            <Users className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-3xl font-black text-foreground">{stats?.totalReferredMerchants ?? 0}</div>
          <span className="text-xs text-muted block mt-1">Referred all time</span>
        </div>
      </div>

      {sellersSection}
    </div>
  );
}
