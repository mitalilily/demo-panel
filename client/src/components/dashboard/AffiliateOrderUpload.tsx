import { useState, useRef } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Upload, Download, FileText, CheckCircle2, Clock, AlertCircle, X, Trash2 } from "lucide-react";
import { api } from "@/lib/api";

interface SellerEntry {
  sellerCode: string;
  sellerName: string;
  isVerified: boolean;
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
  "*Order Id",
  "Pickup Address Id (Optional)",
  "*Buyer's Mobile No.",
  "*Buyer's First Name",
  "Buyer's Last Name (Optional)",
  "Email (Optional)",
  "*Shipping Complete Address",
  "Shipping Address Landmark (Optional)",
  "*Shipping Address Pincode",
  "*Shipping Address City",
  "*Shipping Address State",
  "*Shipping Address Country",
  "Billing Complete Address (Optional)",
  "Billing Landmark (Optional)",
  "Billing Pincode (Optional)",
  "Billing City (Optional)",
  "Billing State (Optional)",
  "Billing Country (Optional)",
  "*Product Name",
  "*Per Unit Price in INR (Inclusive of Tax)",
  "*Product Quantity",
  "*Master SKU",
  "*Payment Method (COD/Prepaid)",
  "*Partial COD (Yes/No)",
  "Paid Amount (Rs.)",
  "*Weight Of Shipment (kg)",
  "*Length (cm)",
  "*Breadth (cm)",
  "*Height (cm)",
  "Courier ID (Optional)",
];

const SAMPLE_ROW = [
  "456651001", "", "9876543210", "Raj", "Kumar", "raj@example.com",
  "123 Main Street", "Near Park", "400001", "Mumbai", "Maharashtra", "India",
  "", "", "", "", "", "",
  "T-Shirt", "499", "1", "TS-RED-M", "Prepaid", "No", "499",
  "0.5", "30", "20", "5", "",
];

function downloadSampleCsv() {
  const escape = (v: string) => (/[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const csv = [SAMPLE_HEADERS.map(escape).join(","), SAMPLE_ROW.map(escape).join(",")].join("\n");
  const blob = new Blob([csv], { type: "text/csv" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "referral-order-sample.csv";
  a.click();
  URL.revokeObjectURL(url);
}

function parseCSV(text: string): Record<string, string>[] {
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) return [];
  const headers = lines[0].split(",").map((h) => h.replace(/^"|"$/g, "").trim());
  return lines.slice(1).map((line) => {
    const values = line.match(/("(?:[^"]|"")*"|[^,]*)/g)?.map((v) => v.replace(/^"|"$/g, "").replace(/""/g, '"').trim()) ?? [];
    const row: Record<string, string> = {};
    headers.forEach((h, i) => { row[h] = values[i] ?? ""; });
    return row;
  });
}

const STATUS_CONFIG = {
  pending_review: { icon: Clock, color: "text-amber-600", bg: "bg-amber-50 dark:bg-amber-950/30 border-amber-200/60 dark:border-amber-800/40", label: "Pending Seller Review" },
  pushed: { icon: CheckCircle2, color: "text-emerald-600", bg: "bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200/60 dark:border-emerald-800/40", label: "Pushed to Orders" },
  partial: { icon: AlertCircle, color: "text-blue-600", bg: "bg-blue-50 dark:bg-blue-950/30 border-blue-200/60 dark:border-blue-800/40", label: "Partially Pushed" },
};

export function AffiliateOrderUpload({ sellers = [] }: { sellers?: SellerEntry[] }) {
  const qc = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [uploadPct, setUploadPct] = useState(0);
  const [uploadingMeta, setUploadingMeta] = useState<{ fileName: string; totalRows: number } | null>(null);

  const verifiedSellers = sellers.filter((s) => s.isVerified);
  const [selectedSellerCode, setSelectedSellerCode] = useState<string>("");

  const { data, isLoading } = useQuery<{ success: boolean; uploads: OrderUploadRecord[] }>({
    queryKey: ["affiliate-order-uploads"],
    queryFn: async () => (await api.get("/referrals/my-orders")).data,
  });

  const deleteUpload = useMutation({
    mutationFn: async (uploadId: string) => (await api.delete(`/referrals/my-orders/${uploadId}`)).data,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["affiliate-order-uploads"] });
    },
    onError: (err: any) => {
      setError(err?.response?.data?.error ?? "Failed to delete upload");
    },
    onSettled: () => setDeletingId(null),
  });

  const upload = useMutation({
    mutationFn: async (payload: { rows: Record<string, string>[]; fileName: string; sellerCode?: string }) => {
      const res = await api.post("/referrals/my-orders/upload", payload, {
        onUploadProgress: (e) => {
          setUploadPct(e.total ? Math.min(99, Math.round((e.loaded / e.total) * 100)) : 50);
        },
      });
      return res.data;
    },
    onSuccess: (data) => {
      setUploadPct(100);
      setTimeout(() => {
        setSuccess(`${data.totalRows} orders uploaded successfully`);
        setUploadingMeta(null);
        setUploadPct(0);
      }, 600);
      qc.invalidateQueries({ queryKey: ["affiliate-order-uploads"] });
      if (fileRef.current) fileRef.current.value = "";
    },
    onError: (err: any) => {
      setError(err?.response?.data?.error ?? "Upload failed");
      setUploadingMeta(null);
      setUploadPct(0);
    },
  });

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setSuccess(null);

    if (!file.name.endsWith(".csv")) {
      setError("Only .csv files are supported");
      return;
    }

    const text = await file.text();
    const rows = parseCSV(text);
    if (rows.length === 0) {
      setError("No valid rows found in the CSV file");
      return;
    }
    if (rows.length > 2000) {
      setError(`Maximum 2000 orders per upload. Your file has ${rows.length} rows.`);
      return;
    }

    if (verifiedSellers.length > 1 && !selectedSellerCode) {
      setError("Please select which seller to upload orders for.");
      return;
    }

    setUploadingMeta({ fileName: file.name, totalRows: rows.length });
    setUploadPct(0);
    upload.mutate({
      rows,
      fileName: file.name,
      sellerCode: selectedSellerCode || verifiedSellers[0]?.sellerCode,
    });
  };

  const uploads = data?.uploads ?? [];

  return (
    <div className="rounded-3xl border border-border-light bg-background-elevated p-5 sm:p-6 shadow-sm space-y-4">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h2 className="text-base font-bold text-foreground">Upload Orders</h2>
          <p className="text-xs text-muted mt-0.5">Upload a CSV of orders for your referred merchants. Max 2,000 orders per file.</p>
        </div>
        <button
          onClick={downloadSampleCsv}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-border-light text-muted hover:text-foreground hover:border-primary/40 transition-colors"
        >
          <Download size={13} /> Sample CSV
        </button>
      </div>

      {verifiedSellers.length > 1 && (
        <div>
          <label className="block text-xs font-semibold text-foreground mb-1">Upload to Seller</label>
          <select
            value={selectedSellerCode}
            onChange={(e) => setSelectedSellerCode(e.target.value)}
            className="w-full px-3 py-2 rounded-xl border border-border-light text-sm bg-background focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary"
          >
            <option value="">Select a seller…</option>
            {verifiedSellers.map((s) => (
              <option key={s.sellerCode} value={s.sellerCode}>{s.sellerName} ({s.sellerCode})</option>
            ))}
          </select>
        </div>
      )}

      {/* Upload area */}
      <div
        onClick={() => fileRef.current?.click()}
        className="flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-border-light hover:border-primary/40 bg-surface-muted/40 cursor-pointer py-8 transition-colors"
      >
        <Upload size={24} className="text-muted" />
        <p className="text-sm font-medium text-foreground">Click to select a CSV file</p>
        <p className="text-xs text-muted">Supports the standard B2C order format</p>
        <input ref={fileRef} type="file" accept=".csv" className="hidden" onChange={handleFileChange} />
      </div>

      {upload.isPending && uploadingMeta && (
        <div className="rounded-xl border border-primary/20 bg-primary/5 px-4 py-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <FileText size={13} className="text-primary shrink-0" />
              <span className="text-xs font-semibold text-foreground truncate">{uploadingMeta.fileName}</span>
            </div>
            <span className="text-xs font-bold text-primary shrink-0">{uploadPct}%</span>
          </div>
          <div className="h-1.5 rounded-full bg-primary/15 overflow-hidden">
            <div
              className="h-full rounded-full bg-primary transition-all duration-200"
              style={{ width: `${uploadPct}%` }}
            />
          </div>
          <p className="text-xs text-muted">
            Uploading {uploadingMeta.totalRows.toLocaleString("en-IN")} orders…
          </p>
        </div>
      )}

      {error && (
        <div className="flex items-start gap-2 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200/60 px-3 py-2.5">
          <AlertCircle size={14} className="text-red-500 shrink-0 mt-0.5" />
          <span className="text-xs text-red-700 dark:text-red-400 flex-1">{error}</span>
          <button onClick={() => setError(null)}><X size={12} className="text-red-400" /></button>
        </div>
      )}

      {success && (
        <div className="flex items-center gap-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200/60 px-3 py-2.5">
          <CheckCircle2 size={14} className="text-emerald-500 shrink-0" />
          <span className="text-xs text-emerald-700 dark:text-emerald-400">{success}</span>
        </div>
      )}

      {/* Upload history */}
      {isLoading ? (
        <div className="space-y-2">
          {[1, 2].map((i) => <div key={i} className="h-14 rounded-xl bg-surface-muted animate-pulse" />)}
        </div>
      ) : uploads.length > 0 ? (
        <div className="space-y-2">
          <h3 className="text-xs font-bold text-muted uppercase tracking-wider">Upload History</h3>
          {uploads.map((u) => {
            const cfg = STATUS_CONFIG[u.status];
            const Icon = cfg.icon;
            return (
              <div key={u.id} className={`rounded-xl border px-3 py-2.5 ${cfg.bg}`}>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <FileText size={14} className="text-muted shrink-0" />
                    <span className="text-xs font-semibold text-foreground truncate">{u.fileName}</span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <Icon size={12} className={cfg.color} />
                    <span className={`text-xs font-semibold ${cfg.color}`}>{cfg.label}</span>
                    <button
                      onClick={() => { setDeletingId(u.uploadId); deleteUpload.mutate(u.uploadId); }}
                      disabled={deletingId === u.uploadId}
                      title="Delete upload"
                      className="ml-1 p-1 rounded-lg hover:bg-red-100 dark:hover:bg-red-900/30 text-muted hover:text-red-500 transition-colors disabled:opacity-50"
                    >
                      {deletingId === u.uploadId
                        ? <span className="w-3 h-3 border border-current border-t-transparent rounded-full animate-spin inline-block" />
                        : <Trash2 size={13} />}
                    </button>
                  </div>
                </div>
                <div className="flex items-center gap-3 mt-1">
                  <span className="text-xs text-muted">{u.totalRows} orders</span>
                  <span className="text-xs text-muted">{new Date(u.createdAt).toLocaleDateString("en-IN")}</span>
                </div>
              </div>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
