import { useState } from "react";
import { Link } from "react-router-dom";
import { Alert, Button, Input, Radio, Table, Tag, message, Steps } from "antd";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  Clock,
  Download,
  FileUp,
  Landmark,
  UploadCloud,
  XCircle,
} from "lucide-react";
import PageHeader from "@/components/common/PageHeader";
import { usePreviewSettlement, useConfirmSettlement } from "@/features/cod-remittance/queries";
import { codRemittanceApi } from "@/features/cod-remittance/api";
import type { CodSettlementMode, SettlementPreviewItem, SettlementPreviewResponse } from "@/features/cod-remittance/types";
import { formatCurrency } from "@/lib/utils";

const EMPTY_SUMMARY: Required<SettlementPreviewResponse["summary"]> = {
  matched: 0,
  discrepancies: 0,
  notFound: 0,
  alreadyCredited: 0,
  alreadySettledBank: 0,
};

const CATEGORY_CONFIG = {
  matched: { color: "green", icon: <CheckCircle2 size={14} />, label: "Matched" },
  discrepancy: { color: "orange", icon: <AlertTriangle size={14} />, label: "Discrepancy" },
  not_found: { color: "red", icon: <XCircle size={14} />, label: "Not Found" },
  already_credited: { color: "default", icon: <Clock size={14} />, label: "Already Credited" },
  already_settled_bank: { color: "purple", icon: <Landmark size={14} />, label: "Settled with Bank" },
};

const PREVIEW_COLUMNS = [
  { title: "AWB Number", dataIndex: "awbNumber", key: "awb", width: 180 },
  {
    title: "Courier Amount",
    dataIndex: "courierAmount",
    key: "courierAmount",
    width: 140,
    render: (v: number) => formatCurrency(v),
  },
  {
    title: "Our Amount",
    dataIndex: "ourAmount",
    key: "ourAmount",
    width: 140,
    render: (v: number | undefined) => (v != null ? formatCurrency(v) : "—"),
  },
  {
    title: "Status",
    dataIndex: "category",
    key: "category",
    width: 150,
    render: (cat: keyof typeof CATEGORY_CONFIG) => {
      const cfg = CATEGORY_CONFIG[cat];
      return (
        <Tag color={cfg.color} icon={cfg.icon}>
          {cfg.label}
        </Tag>
      );
    },
  },
  {
    title: "Difference",
    dataIndex: "difference",
    key: "diff",
    width: 120,
    render: (v: number | undefined) =>
      v != null ? (
        <span className={v > 0 ? "text-emerald-600" : "text-red-600"}>
          {v > 0 ? "+" : ""}
          {formatCurrency(v)}
        </span>
      ) : "—",
  },
];

function parseCsv(text: string): Array<{ awbNumber: string; amount: number }> {
  const lines = text.trim().split("\n");
  if (lines.length < 2) return [];

  const headers = lines[0].toLowerCase().split(",").map((h) => h.trim());

  const awbIdx = headers.findIndex((h) =>
    ["awb", "waybill", "awb number", "awb_number", "docket"].some((k) => h.includes(k)),
  );
  const amountIdx = headers.findIndex((h) =>
    ["cod amount", "cod_amount", "net payable", "net settlement", "remittable", "amount"].some((k) => h.includes(k)),
  );

  if (awbIdx === -1 || amountIdx === -1) return [];

  return lines
    .slice(1)
    .map((line) => {
      const cols = line.split(",").map((c) => c.trim().replace(/"/g, ""));
      return { awbNumber: cols[awbIdx] || "", amount: parseFloat(cols[amountIdx]) || 0 };
    })
    .filter((r) => r.awbNumber && r.amount > 0);
}

export default function CourierInvoicePage() {
  const [step, setStep] = useState(0);
  const [previewItems, setPreviewItems] = useState<SettlementPreviewItem[]>([]);
  const [summary, setSummary] = useState(EMPTY_SUMMARY);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [utrNumber, setUtrNumber] = useState("");
  const [mode, setMode] = useState<CodSettlementMode>("wallet");
  const [isDragging, setIsDragging] = useState(false);

  const previewMutation = usePreviewSettlement();
  const confirmMutation = useConfirmSettlement();

  function reset() {
    setStep(0);
    setPreviewItems([]);
    setSummary(EMPTY_SUMMARY);
    setSelectedIds([]);
    setUtrNumber("");
    setMode("wallet");
  }

  function processFile(file: File) {
    if (!file.name.endsWith(".csv")) {
      message.error("Only .csv files are supported");
      return;
    }
    const reader = new FileReader();
    reader.onload = (e) => {
      const rows = parseCsv(e.target?.result as string);
      if (rows.length === 0) {
        message.error("No valid rows found. Ensure the CSV has AWB and amount columns.");
        return;
      }
      previewMutation.mutate(rows, {
        onSuccess: (data) => {
          setPreviewItems(data.items);
          setSummary({ ...EMPTY_SUMMARY, ...data.summary });
          const matched = data.items
            .filter((i) => i.category === "matched" && i.remittanceId)
            .map((i) => i.remittanceId!);
          setSelectedIds(matched);
          setStep(1);
        },
        onError: () => message.error("Failed to process CSV"),
      });
    };
    reader.readAsText(file);
  }

  function handleDrop(e: React.DragEvent) {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files[0];
    if (file) processFile(file);
  }

  function handleFileInput(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (file) processFile(file);
    e.target.value = "";
  }

  function handleConfirm() {
    if (mode === "wallet" && !utrNumber.trim()) {
      message.error("UTR number is required for wallet credit");
      return;
    }
    if (selectedIds.length === 0) {
      message.error("Select at least one remittance to settle");
      return;
    }
    confirmMutation.mutate(
      { remittanceIds: selectedIds, utrNumber: utrNumber.trim() || undefined, mode },
      {
        onSuccess: (data) => {
          message.success(data.message);
          reset();
        },
        onError: () => message.error("Failed to confirm settlement"),
      },
    );
  }

  const totalCourierAmount = previewItems.reduce((s, r) => s + r.courierAmount, 0);
  const selectedItems = previewItems.filter((i) => i.remittanceId && selectedIds.includes(i.remittanceId));
  const selectedAmount = selectedItems.reduce((s, r) => s + r.courierAmount, 0);

  return (
    <div className="space-y-5">
      <Link
        to="/seller-cod/courier-receipts"
        className="inline-flex items-center gap-1 text-xs text-muted hover:text-foreground transition-colors no-underline"
      >
        <ChevronLeft size={13} />
        Courier COD Receipts
      </Link>

      <PageHeader
        icon={FileUp}
        title="Courier Invoice Upload"
        subtitle="Upload COD remittance CSV from courier partners to match and settle AWBs"
      />

      <div className="rounded-xl border border-border bg-background-elevated p-6 space-y-6">
        <Steps
          current={step}
          size="small"
          items={[{ title: "Upload CSV" }, { title: "Review & Settle" }]}
        />

        {/* ── Step 0: Upload ── */}
        {step === 0 && (
          <div className="space-y-4">
            <div
              className={`relative border-2 border-dashed rounded-xl transition-colors cursor-pointer ${
                isDragging ? "border-primary bg-primary/5" : "border-border hover:border-primary/50"
              }`}
              onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={handleDrop}
              onClick={() => document.getElementById("courier-invoice-file")?.click()}
            >
              <input
                id="courier-invoice-file"
                type="file"
                accept=".csv"
                className="hidden"
                onChange={handleFileInput}
              />
              <div className="flex flex-col items-center gap-3 py-14">
                {previewMutation.isPending ? (
                  <div className="text-muted text-sm">Processing CSV…</div>
                ) : (
                  <>
                    <div className="w-14 h-14 rounded-2xl bg-surface-muted flex items-center justify-center">
                      <UploadCloud size={28} className="text-muted" />
                    </div>
                    <div className="text-center">
                      <p className="text-sm font-medium text-foreground">
                        Drop your courier remittance CSV here
                      </p>
                      <p className="text-xs text-muted mt-1">
                        or click to browse — .csv files only
                      </p>
                    </div>
                    <div className="text-xs text-muted bg-surface-muted rounded-lg px-3 py-2 max-w-md text-center">
                      Supported columns: AWB / Waybill / Docket + COD Amount / Net Payable / Remittable
                    </div>
                  </>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={() => codRemittanceApi.downloadCsvTemplate()}
              className="inline-flex items-center gap-1.5 text-xs text-primary hover:underline"
            >
              <Download size={13} />
              Download CSV template
            </button>
          </div>
        )}

        {/* ── Step 1: Review ── */}
        {step === 1 && (
          <div className="space-y-5">
            {/* Summary */}
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              {[
                { label: "Matched", value: summary.matched, color: "emerald" },
                { label: "Discrepancies", value: summary.discrepancies, color: "orange" },
                { label: "Not Found", value: summary.notFound, color: "red" },
                { label: "Already Credited", value: summary.alreadyCredited, color: "gray" },
                { label: "Settled w/ Bank", value: summary.alreadySettledBank, color: "purple" },
              ].map(({ label, value, color }) => (
                <div
                  key={label}
                  className={`p-3 rounded-lg border text-center border-${color}-200 bg-${color}-50`}
                >
                  <div className={`text-lg font-bold text-${color}-700`}>{value}</div>
                  <div className={`text-xs text-${color}-600`}>{label}</div>
                </div>
              ))}
            </div>

            {/* Totals */}
            <div className="flex flex-wrap gap-4 text-sm text-muted">
              <span>Total in CSV: <strong className="text-foreground">{formatCurrency(totalCourierAmount)}</strong></span>
              <span>Selected: <strong className="text-foreground">{formatCurrency(selectedAmount)}</strong> ({selectedIds.length} AWBs)</span>
            </div>

            {/* Mode */}
            <div className="space-y-2">
              <label className="block text-sm font-medium text-foreground">Settle as</label>
              <Radio.Group
                optionType="button"
                buttonStyle="solid"
                value={mode}
                onChange={(e) => setMode(e.target.value as CodSettlementMode)}
                options={[
                  { label: "Credit to wallet", value: "wallet" },
                  { label: "Settled with bank", value: "bank" },
                ]}
              />
              {mode === "bank" && (
                <Alert
                  type="warning"
                  showIcon
                  message="The seller's wallet will NOT be credited."
                  description="Selected entries are marked as paid to the seller's bank account. This is final."
                />
              )}
            </div>

            {/* UTR */}
            <div className="max-w-sm">
              <label className="block text-sm font-medium text-foreground mb-1">
                UTR / Reference Number{" "}
                {mode === "wallet" ? (
                  <span className="text-red-500">*</span>
                ) : (
                  <span className="text-muted font-normal">(optional)</span>
                )}
              </label>
              <Input
                value={utrNumber}
                onChange={(e) => setUtrNumber(e.target.value)}
                placeholder="e.g. NEFT20250320123456"
              />
            </div>

            {/* Table */}
            <Table
              columns={PREVIEW_COLUMNS}
              dataSource={previewItems}
              rowKey={(r) => r.remittanceId ?? `awb:${r.awbNumber}`}
              size="small"
              scroll={{ y: 340 }}
              pagination={false}
              rowSelection={{
                selectedRowKeys: selectedIds,
                onChange: (keys) =>
                  setSelectedIds((keys as string[]).filter((k) => !k.startsWith("awb:"))),
                getCheckboxProps: (r) => ({
                  disabled:
                    !r.remittanceId ||
                    r.category === "not_found" ||
                    r.category === "already_credited" ||
                    r.category === "already_settled_bank",
                }),
              }}
            />

            {/* Actions */}
            <div className="flex items-center gap-3 pt-2">
              <Button onClick={reset}>Back</Button>
              <Button
                type="primary"
                loading={confirmMutation.isPending}
                disabled={selectedIds.length === 0}
                onClick={handleConfirm}
              >
                {mode === "bank" ? "Mark Settled with Bank" : "Confirm Credit"} ({selectedIds.length})
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
