import { useState, useMemo, useCallback, useRef, useEffect } from "react";
import { motion } from "framer-motion";
import { Link, useNavigate, useSearchParams, useLocation } from "react-router-dom";
import { Tag, Popover, Select, Alert, Button, Steps, Collapse, Progress, Modal } from "antd";
import {
  Upload, Download, FileText, X, CheckCircle2, AlertTriangle,
  ArrowLeft, ArrowRight, Package, Loader2, MapPin, BookOpen, Clock, XCircle,
} from "lucide-react";
import { usePickupAddresses } from "@/pages/settings/pickup-addresses/queries";
import type { PickupAddress } from "@/pages/settings/pickup-addresses/types";
import { formatCurrency, formatKeyword } from "@/lib/utils";
import { toast } from "sonner";
import { ResponsiveTable } from "@/components/common";
import type { ResponsiveColumnsType } from "@/components/common";
import { useQuery } from "@tanstack/react-query";
import { ordersApi, type BulkCreateResponse } from "@/lib/ordersApi";
import type {
  BulkUploadConfig, ParsedRow, GenericCourierOption, RowError,
} from "./types";
import {
  readOrdersFromFile, buildTemplateWorkbook, downloadWorkbook, buildSampleCsv,
  downloadTextFile, buildFailedRowsCsv,
} from "./xlsxIo";
import { useBulkBatchProgress, batchFinished, labelsInProgress } from "./useBulkBatchProgress";

// Narrower alias for readability
type Row<B, C extends GenericCourierOption> = ParsedRow<B, C>;
const MAX_BULK_ORDER_ROWS = 5000;

/** "45s", "3m 20s" — rough on purpose; it is an estimate. */
function formatEta(seconds: number): string {
  if (seconds < 60) return `${Math.max(1, Math.round(seconds))}s`;
  const m = Math.floor(seconds / 60);
  const r = Math.round(seconds % 60);
  return r ? `${m}m ${r}s` : `${m}m`;
}

/**
 * Compact, scannable issue list. Each row becomes a short summary line with
 * the full message revealed in a Popover — so the cell stays one-line-per-issue
 * regardless of message length, no single-word-per-line wrapping.
 */
function IssuesCell({ errors }: { errors: RowError[] }) {
  const MAX_INLINE = 3;
  const preview = errors.slice(0, MAX_INLINE);
  const restCount = errors.length - preview.length;

  const fullList = (
    <div className="max-w-sm space-y-1.5">
      {errors.map((e, i) => (
        <div key={i} className="flex items-start gap-2 text-xs">
          <span className="shrink-0 px-1.5 py-0.5 rounded bg-red-500/10 text-red-600 font-medium">
            {formatKeyword(e.field)}
          </span>
          <span className="text-foreground leading-snug">{e.message}</span>
        </div>
      ))}
    </div>
  );

  return (
    <Popover content={fullList} title={`${errors.length} issue${errors.length > 1 ? "s" : ""}`} trigger="hover" placement="leftTop" mouseEnterDelay={0.15}>
      <div className="space-y-0.5 cursor-help">
        {preview.map((e, i) => (
          <div key={i} className="flex items-center gap-1.5 text-xs leading-tight">
            <AlertTriangle size={11} className="shrink-0 text-red-500" />
            <span className="truncate">
              <span className="font-medium text-red-600">{formatKeyword(e.field)}:</span>{" "}
              <span className="text-foreground">{e.message}</span>
            </span>
          </div>
        ))}
        {restCount > 0 && (
          <div className="text-xs text-red-500 pl-[18px]">+{restCount} more — hover to see all</div>
        )}
      </div>
    </Popover>
  );
}

/**
 * Why a row cannot be ordered, as one sentence for the failed-rows download.
 * Returns null for a row that is fine. Local validation problems come first —
 * they are what the seller has to fix in the sheet — then the server's reason,
 * then serviceability.
 */
function failureReason<B, C extends GenericCourierOption>(row: Row<B, C>): string | null {
  if (row.errors.length) {
    return row.errors.map((e) => `${formatKeyword(e.field)}: ${e.message}`).join("; ");
  }
  if (row.serverErrors?.length) return row.serverErrors.map((e) => e.message).join("; ");
  if (row.status === "unserviceable") return row.note ?? "No courier is serviceable for this route";
  if (row.status === "rate_error") return row.note ?? "Courier rates could not be fetched for this row";
  if (!row.selectedCourier) return "No courier selected for this row";
  return null;
}

interface Props<TBase, TCourier extends GenericCourierOption, TPayload> {
  config: BulkUploadConfig<TBase, TCourier, TPayload>;
}

export function BulkUploadWizard<TBase, TCourier extends GenericCourierOption, TPayload>({
  config,
}: Props<TBase, TCourier, TPayload>) {
  const navigate = useNavigate();
  const [step, setStep] = useState<0 | 1 | 2>(0);
  const [rows, setRows] = useState<Row<TBase, TCourier>[]>([]);
  const [fileName, setFileName] = useState<string | null>(null);
  /** The uploaded sheet's columns (its own headings + the key each maps to),
   *  so failed rows can be written back in exactly the format sent in. */
  const [sheetColumns, setSheetColumns] = useState<Array<{ label: string; key: string }>>([]);
  /** True once the failed rows have been downloaded, so the warnings can stop.
   *  Those rows live only in this component — see `warnBeforeLosingFailedRows`. */
  const [failuresSaved, setFailuresSaved] = useState(false);
  const [submitResult, setSubmitResult] = useState<BulkCreateResponse | null>(null);
  const [validating, setValidating] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [downloadingFailures, setDownloadingFailures] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const { data: pickupAddresses = [], isLoading: pickupsLoading } = usePickupAddresses();

  const location = useLocation();

  // The batch being followed lives in the URL, so a refresh, a shared link or
  // the back button lands on the same upload instead of losing it.
  const [searchParams, setSearchParams] = useSearchParams();
  const activeBatchId = searchParams.get("batch");
  const followBatch = (batchId: string | null) =>
    setSearchParams(batchId ? { batch: batchId } : {}, { replace: !batchId });

  // When navigated here with pre-parsed rows (e.g. from "Push to Orders" or partner
  // direct upload), ingest them into the wizard once pickup addresses have loaded.
  const preloadRef = useRef((() => {
    const s = location.state as { preloadRows?: Record<string, string>[]; preloadFileName?: string; preloadIsReferral?: boolean } | null;
    return s?.preloadRows?.length ? { rows: s.preloadRows, fileName: s.preloadFileName ?? "partner-orders.csv", isReferral: s.preloadIsReferral ?? false } : null;
  })());
  const isReferralRef = useRef(preloadRef.current?.isReferral ?? false);
  const preloadDoneRef = useRef(false);

  const {
    batch: batchStatus,
    failures: batchFailures,
    ordersPerSecond,
    etaSeconds,
    loadError: batchLoadError,
  } = useBulkBatchProgress(activeBatchId, (b) => {
    if (b.status === "cancelled") return;
    toast.success(`Batch ${b.batchId} complete! ${b.successCount} of ${b.totalOrders} AWBs generated.`);
  });
  const [cancelling, setCancelling] = useState(false);
  const [cancelledOrderCount, setCancelledOrderCount] = useState<number | undefined>(undefined);

  // Sync cancelledOrderCount from the batch status
  useEffect(() => {
    if (batchStatus?.cancelledOrderCount !== undefined) {
      setCancelledOrderCount(batchStatus.cancelledOrderCount);
    }
  }, [batchStatus?.cancelledOrderCount]);

  // Fast-poll (every 3 s) to track order-level cancel progress after upload cancel
  useEffect(() => {
    if (!activeBatchId || batchStatus?.status !== "cancelled") return;
    if (!batchStatus.successCount) return;
    if ((batchStatus.cancelledOrderCount ?? 0) >= batchStatus.successCount) return;

    const poll = setInterval(async () => {
      try {
        const fresh = await ordersApi.getBulkBatchStatus(activeBatchId);
        if (fresh.cancelledOrderCount !== undefined) {
          setCancelledOrderCount(fresh.cancelledOrderCount);
        }
        if ((fresh.cancelledOrderCount ?? 0) >= fresh.successCount) clearInterval(poll);
      } catch { /* silent */ }
    }, 3000);

    return () => clearInterval(poll);
  }, [activeBatchId, batchStatus?.status, batchStatus?.successCount, batchStatus?.cancelledOrderCount]);

  // Uploads still running for this account — offered on the upload screen so a
  // seller who left mid-upload resumes it instead of uploading the file again.
  const { data: activeBatches = [] } = useQuery({
    queryKey: ["bulk-batches", "active"],
    queryFn: ordersApi.getActiveBulkBatches,
    enabled: !activeBatchId,
    refetchOnWindowFocus: true,
  });

  // ── Step 0 → 1: parse file ──
  const ingest = useCallback((raws: Array<Record<string, string>>, label: string) => {
    setFileName(label);
    setSubmitResult(null);
    const parsed: Row<TBase, TCourier>[] = [];
    const seenIds = new Map<string, number>();
    raws.forEach((raw, idx) => {
      const rowNumber = idx + 1;
      const v = config.validateRow(raw, pickupAddresses);
      const errors: RowError[] = [...v.errors];
      const normId = (raw.orderId ?? "").trim().toLowerCase();
      if (normId) {
        if (seenIds.has(normId)) errors.push({ field: "orderId", message: `Duplicate of row ${seenIds.get(normId)}` });
        else seenIds.set(normId, rowNumber);
      }
      parsed.push({
        rowNumber, raw, errors, status: "pending",
        pickup: v.pickup, itemsSummary: v.itemsSummary, base: v.base, extras: v.extras,
      });
    });
    setRows(parsed);
    setFailuresSaved(false);
    setStep(1);
  }, [config, pickupAddresses]);

  // Ingest pre-parsed rows when navigated here from "Push to Orders" or partner
  // direct upload. Must run after `ingest` is declared and after pickup addresses load.
  useEffect(() => {
    if (preloadDoneRef.current || !preloadRef.current || pickupsLoading) return;
    preloadDoneRef.current = true;
    ingest(preloadRef.current.rows, preloadRef.current.fileName);
    preloadRef.current = null;
    window.history.replaceState({}, "");
  }, [pickupsLoading, ingest]);

  const handleFile = useCallback(async (file: File) => {
    try {
      const { header, labels, rows: data } = await readOrdersFromFile(file);
      const missing = config.requiredColumns.filter((c) => !header.includes(c));
      if (missing.length) {
        toast.error(`Missing columns: ${missing.slice(0, 5).join(", ")}${missing.length > 5 ? "…" : ""}`, {
          description: "Download the template to see required columns.",
        });
        return;
      }
      if (data.length === 0) { toast.error("No data rows found in Orders sheet"); return; }
      if (data.length > MAX_BULK_ORDER_ROWS) {
        toast.error(`Bulk upload supports up to ${MAX_BULK_ORDER_ROWS} orders at once`, {
          description: `Your file has ${data.length} data rows. Split it into smaller files and upload again.`,
        });
        return;
      }
      setSheetColumns(header.map((key, i) => ({ label: labels[i] ?? key, key })));
      ingest(data, file.name);
    } catch (err) {
      toast.error("Could not read file", { description: (err as Error).message });
    }
  }, [config.requiredColumns, ingest]);

  const handleDownloadTemplate = useCallback(() => {
    const wb = buildTemplateWorkbook(
      config.templateColumns,
      pickupAddresses,
      config.templateHeaderRows,
      config.sampleRows,
    );
    downloadWorkbook(wb, config.templateFileName);
  }, [config.templateColumns, config.templateFileName, config.templateHeaderRows, config.sampleRows, pickupAddresses]);

  const handleDownloadSampleCsv = useCallback(() => {
    if (!config.sampleCsvFileName) return;
    downloadTextFile(buildSampleCsv(config.templateColumns, config.sampleRows ?? []), config.sampleCsvFileName);
  }, [config.sampleCsvFileName, config.templateColumns, config.sampleRows]);

  // ── Step 1 → 2: fetch couriers for every row ──
  // Rows go to the config in one call so it can batch them server-side instead
  // of issuing one HTTP request per row.
  async function validateAndFetch() {
    setValidating(true);
    setRows((prev) => prev.map((r) => (r.errors.length ? r : { ...r, status: "validating" })));

    const out: Row<TBase, TCourier>[] = [...rows];

    // Only rows that passed local validation have a base + pickup to price.
    const eligible: Array<{ rowIndex: number; base: TBase; pickup: PickupAddress }> = [];
    rows.forEach((r, i) => {
      if (!r.errors.length && r.base && r.pickup) {
        eligible.push({ rowIndex: i, base: r.base, pickup: r.pickup });
      }
    });

    if (eligible.length > 0) {
      const results = await config.fetchCouriers(
        eligible.map(({ base, pickup }) => ({ base, pickup })),
      );

      eligible.forEach(({ rowIndex }, i) => {
        const r = rows[rowIndex];
        const result = results[i];

        if (!result || !result.ok) {
          out[rowIndex] = { ...r, status: "rate_error", note: result?.error ?? "Could not fetch couriers" };
          return;
        }
        if (!result.couriers.length) {
          out[rowIndex] = {
            ...r,
            status: "unserviceable",
            note: "No courier serviceable for this route",
            availableCouriers: [],
          };
          return;
        }

        const preferred = config.matchCourierByPreference(result.couriers, r.raw);
        const pick = preferred ?? result.couriers[0];
        const note = preferred
          ? undefined
          : (r.raw.courier_name
              ? `"${r.raw.courier_name}" not serviceable - using your courier priority "${pick.name}"`
              : undefined);
        out[rowIndex] = { ...r, status: "ready", note, availableCouriers: result.couriers, selectedCourier: pick };
      });
    }

    setRows(out);
    setFailuresSaved(false);
    setValidating(false);
    const okCount = out.filter((r) => r.status === "ready").length;
    if (okCount === 0) toast.error("No rows are ready", { description: "Fix issues or try different couriers." });
    else toast.success(`${okCount} row${okCount !== 1 ? "s" : ""} ready`);
    setStep(2);
  }

  // ── Step 2: submit ──
  /** Creating orders replaces this screen, taking the failed rows with it, so
   *  offer the download once more rather than losing them silently. */
  function confirmThenSubmit() {
    if (!unsavedFailures) { void submit(); return; }
    Modal.confirm({
      title: `${failedRows.length} row${failedRows.length !== 1 ? "s" : ""} will not be ordered`,
      content: "These rows are not saved anywhere — once the orders are created you cannot get them back from this page. Download them first so you can fix and re-upload them.",
      okText: "Download, then create",
      cancelText: "Go back",
      centered: true,
      onOk: () => { handleDownloadFailedRows(); void submit(); },
    });
  }

  async function submit() {
    const payloads: TPayload[] = [];
    // Maps position in `payloads` → client rowNumber, so the server's per-row
    // response (rowNumber = payload index + 1) can be mapped back to the table.
    const payloadRowMap: number[] = [];
    for (const r of rows) {
      if (r.errors.length || !r.base || !r.pickup || !r.selectedCourier) continue;
      // Include previously-failed rows so users can retry after upstream fixes.
      if (r.status !== "ready" && r.status !== "submit_failed") continue;
      payloads.push(config.toPayload(r));
      payloadRowMap.push(r.rowNumber);
    }
    if (payloads.length === 0) { toast.error("No rows to submit"); return; }

    // Referral orders always go through the batch path so the server can create
    // them as Pending (no courier booking) without touching the normal B2C flow.
    if (isReferralRef.current || payloads.length >= 100) {
      setSubmitting(true);
      try {
        const batchRes = await ordersApi.createBulkBatch({
          flow: config.flow,
          fileName: fileName ?? undefined,
          orders: payloads as any,
          isReferral: isReferralRef.current,
        });
        toast.success(`${batchRes.totalOrders} orders queued successfully!`, {
          description: isReferralRef.current
            ? "Partner orders are being saved as Pending — assign couriers from the Orders page."
            : "Orders are being created in the background — you can safely leave this page.",
        });
        followBatch(batchRes.batchId);
      } catch (err: any) {
        toast.error("Failed to queue bulk batch", { description: err.message });
      } finally {
        setSubmitting(false);
      }
      return;
    }

    setSubmitting(true);
    // Clear previous server errors on ready rows before the attempt.
    setRows((prev) => prev.map((r) => r.serverErrors ? { ...r, serverErrors: undefined, status: "ready" as const } : r));
    try {
      const result = await config.submit(payloads);

      const failureByRow = new Map<number, RowError[]>();
      result.results.forEach((rr, idx) => {
        if (!rr.success) {
          const clientRowNum = payloadRowMap[idx] ?? rr.rowNumber;
          failureByRow.set(clientRowNum, [{ field: "order", message: rr.error ?? "Order creation failed" }]);
        }
      });

      if (result.failedCount === 0) {
        setSubmitResult(result);
      } else {
        setRows((prev) => prev.map((r) => {
          const errs = failureByRow.get(r.rowNumber);
          return errs ? { ...r, serverErrors: errs, status: "submit_failed" as const } : r;
        }));
        toast.warning(
          `${result.successCount} of ${result.total} created — ${result.failedCount} failed`,
          { description: "See the Issues column for each failing row." },
        );
      }
    } catch (err) {
      // Map express-validator path like `orders[2].buyerName` back to the client row.
      const validationErrors = (err as { validationErrors?: Array<{ path?: string; msg?: string }> }).validationErrors;
      const byPayloadIdx = new Map<number, RowError[]>();
      if (Array.isArray(validationErrors)) {
        for (const v of validationErrors) {
          const match = typeof v.path === "string" && v.path.match(/^orders\[(\d+)\](?:\.(.+))?$/);
          if (!match) continue;
          const idx = Number(match[1]);
          const field = match[2] ?? "order";
          const entry: RowError = { field, message: v.msg ?? "Invalid" };
          if (!byPayloadIdx.has(idx)) byPayloadIdx.set(idx, []);
          byPayloadIdx.get(idx)!.push(entry);
        }
      }

      if (byPayloadIdx.size > 0) {
        setRows((prev) => prev.map((r) => {
          const payloadIdx = payloadRowMap.indexOf(r.rowNumber);
          if (payloadIdx < 0) return r;
          const errs = byPayloadIdx.get(payloadIdx);
          if (!errs?.length) return r;
          return { ...r, serverErrors: errs, status: "submit_failed" as const };
        }));
        toast.error("Validation failed — fix the highlighted rows");
      } else {
        const message = (err as Error)?.message ?? "Bulk create failed";
        setRows((prev) => prev.map((r) => {
          if (!payloadRowMap.includes(r.rowNumber)) return r;
          return { ...r, serverErrors: [{ field: "order", message }], status: "submit_failed" as const };
        }));
        toast.error("Could not submit batch", { description: message });
      }
    } finally {
      setSubmitting(false);
    }
  }

  function updateCourier(rowNumber: number, courierId: string) {
    setRows((prev) => prev.map((r) => {
      if (r.rowNumber !== rowNumber || !r.availableCouriers) return r;
      const picked = r.availableCouriers.find((c) => c.courierId === courierId);
      if (!picked) return r;
      return { ...r, selectedCourier: picked, status: "ready", note: undefined };
    }));
  }

  // ── Derived ──
  const errorCount = rows.filter((r) => r.errors.length > 0).length;
  const validCount = rows.length - errorCount;
  const readyCount = rows.filter((r) => (r.status === "ready" || r.status === "submit_failed") && r.selectedCourier).length;
  const submitFailedCount = rows.filter((r) => r.status === "submit_failed").length;
  // Rows that will not become orders. Before couriers are fetched only local
  // sheet problems are known; after, serviceability and server rejections too.
  const failedRows = useMemo(() => {
    const unusable = rows.filter((r) => (step === 1 ? r.errors.length > 0 : !!failureReason(r)));
    return unusable.map((r) => ({ raw: r.raw, reason: failureReason(r) ?? "Not ordered" }));
  }, [rows, step]);

  const handleDownloadFailedRows = useCallback(() => {
    if (failedRows.length === 0) return;
    const base = (fileName ?? "orders").replace(/\.[^.]+$/, "");
    downloadTextFile(buildFailedRowsCsv(sheetColumns, failedRows), `${base}-not-ordered.csv`);
    setFailuresSaved(true);
    toast.success(`${failedRows.length} row${failedRows.length !== 1 ? "s" : ""} downloaded`, {
      description: "Fix the reason in the last column, then upload the file again.",
    });
  }, [failedRows, fileName, sheetColumns]);

  /**
   * Rows that cannot be ordered are never sent to the server, so this component
   * holds the only copy: a refresh, a closed tab or submitting the batch loses
   * them for good. Until they have been downloaded the browser asks for
   * confirmation before unloading the page. In-app navigation cannot be caught
   * this way — the app mounts a plain BrowserRouter, so useBlocker is
   * unavailable — which is why the review screen also warns on screen.
   */
  const unsavedFailures = failedRows.length > 0 && !failuresSaved;
  const reviewing = !activeBatchId && !submitResult;
  useEffect(() => {
    if (!unsavedFailures || !reviewing) return;
    // Both calls are needed: older browsers only prompt on a truthy
    // returnValue, newer ones only on preventDefault. The text is never shown.
    const confirmUnload = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = "unsaved"; };
    window.addEventListener("beforeunload", confirmUnload);
    return () => window.removeEventListener("beforeunload", confirmUnload);
  }, [unsavedFailures, reviewing]);
  const totalShipping = useMemo(
    () => rows.reduce((s, r) => s + (r.selectedCourier?.totalCharge ?? 0), 0),
    [rows],
  );

  // ── Columns (shared between steps 1 & 2) ──
  const extraColumnKeys = useMemo(() => {
    const keys = new Set<string>();
    rows.forEach((r) => { if (r.extras) Object.keys(r.extras).forEach((k) => keys.add(k)); });
    return Array.from(keys);
  }, [rows]);

  const columns: ResponsiveColumnsType<Row<TBase, TCourier>> = [
    { title: "#", dataIndex: "rowNumber", key: "row", width: 50 },
    {
      title: "Status", key: "status", width: 140,
      render: (_: unknown, r: Row<TBase, TCourier>) => {
        if (r.errors.length) return <Tag color="red" icon={<AlertTriangle size={12} className="inline mr-1" />}>{r.errors.length} issue{r.errors.length > 1 ? "s" : ""}</Tag>;
        if (r.status === "submit_failed") return <Tag color="red" icon={<AlertTriangle size={12} className="inline mr-1" />}>Failed</Tag>;
        if (r.status === "validating") return <Tag color="processing" icon={<Loader2 size={12} className="inline mr-1 animate-spin" />}>Checking…</Tag>;
        if (r.status === "ready") return <Tag color="green">Ready</Tag>;
        if (r.status === "needs_courier") return <Tag color="gold">Review courier</Tag>;
        if (r.status === "unserviceable") return <Tag color="red">Unserviceable</Tag>;
        if (r.status === "rate_error") return <Tag color="orange">Rate error</Tag>;
        return <Tag>Pending</Tag>;
      },
    },
    { title: "Order ID", dataIndex: ["raw", "orderId"], key: "orderId", width: 150 },
    {
      title: "Buyer", key: "buyer", width: 180,
      render: (_: unknown, r: Row<TBase, TCourier>) => (
        <div className="min-w-0">
          <div className="text-sm font-medium text-foreground truncate">{r.raw.buyerName || "—"}</div>
          <div className="text-xs text-muted">{r.raw.buyerPhone}</div>
        </div>
      ),
    },
    {
      title: "Route", key: "route", width: 220,
      render: (_: unknown, r: Row<TBase, TCourier>) => (
        <div className="text-xs">
          <div className="text-muted truncate">
            <MapPin size={11} className="inline -mt-0.5 mr-1" />
            {r.pickup
              ? `${r.pickup.nickname} (${r.pickup.pincode})`
              : <span className="text-red-500">{r.raw.warehouse_name || "—"}</span>}
          </div>
          <div className="text-foreground truncate">→ {r.raw.city}, {r.raw.state} · {r.raw.pincode}</div>
        </div>
      ),
    },
    {
      title: "Items", key: "items", width: 200,
      render: (_: unknown, r: Row<TBase, TCourier>) => (
        <div className="text-xs text-foreground truncate">{r.itemsSummary || <span className="text-muted">—</span>}</div>
      ),
    },
    ...extraColumnKeys.map((key) => ({
      title: key,
      key: `extra_${key}`,
      width: 110,
      render: (_: unknown, r: Row<TBase, TCourier>) => (
        <span className="text-xs text-foreground">{r.extras?.[key] ?? ""}</span>
      ),
    })),
    {
      title: "Payment", dataIndex: ["raw", "paymentType"], key: "payment", width: 90,
      render: (v: string) => <Tag bordered={false} color={v?.toLowerCase() === "cod" ? "orange" : "green"}>{v?.toUpperCase()}</Tag>,
    },
    {
      title: "Courier", key: "courier", width: 240,
      render: (_: unknown, r: Row<TBase, TCourier>) => {
        if (!r.availableCouriers?.length) {
          return r.raw.courier_name
            ? <span className="text-xs text-muted truncate">Wanted: {r.raw.courier_name}</span>
            : <span className="text-xs text-muted">—</span>;
        }
        return (
          <div className="space-y-1">
            <Select
              size="small"
              value={r.selectedCourier?.courierId}
              onChange={(v) => updateCourier(r.rowNumber, v)}
              className="w-full"
              options={r.availableCouriers.map((c) => ({
                value: c.courierId,
                label: `${c.name} — ${formatCurrency(c.totalCharge)}`,
              }))}
            />
            {r.note && (
              <div className="flex items-start gap-1 text-xs text-amber-600 leading-snug">
                <AlertTriangle size={10} className="shrink-0 mt-[3px]" />
                <span>{r.note}</span>
              </div>
            )}
          </div>
        );
      },
    },
    {
      title: "Shipping", key: "shipping", width: 100, align: "right" as const,
      render: (_: unknown, r: Row<TBase, TCourier>) =>
        r.selectedCourier
          ? <span className="text-xs font-medium tabular-nums text-primary">{formatCurrency(r.selectedCourier.totalCharge)}</span>
          : <span className="text-xs text-muted">—</span>,
    },
    {
      title: "Issues", key: "issues", width: 320,
      render: (_: unknown, r: Row<TBase, TCourier>) => {
        if (r.errors.length) return <IssuesCell errors={r.errors} />;
        if (r.serverErrors?.length) return <IssuesCell errors={r.serverErrors} />;
        if (r.status === "unserviceable") {
          return (
            <div className="flex items-start gap-1.5 text-xs text-red-600 leading-snug">
              <AlertTriangle size={12} className="shrink-0 mt-0.5" />
              <span>No courier serviceable for this route</span>
            </div>
          );
        }
        return <span className="text-xs text-muted">—</span>;
      },
    },
  ];

  // ── Background Batch Progress screen ──
  if (activeBatchId) {
    const startOver = () => {
      followBatch(null);
      setSubmitResult(null);
      setRows([]);
      setSheetColumns([]);
      setFileName(null);
      setStep(0);
    };

    if (!batchStatus) {
      return (
        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="space-y-4">
          <div className="bg-background-elevated rounded-2xl border border-border-light p-8 text-center space-y-4">
            {batchLoadError ? (
              <>
                <AlertTriangle className="w-8 h-8 mx-auto text-amber-500" />
                <p className="text-sm text-foreground">We couldn&apos;t load upload {activeBatchId}.</p>
                <p className="text-xs text-muted">{batchLoadError}</p>
                <Button onClick={startOver}>Upload a file</Button>
              </>
            ) : (
              <>
                <Loader2 className="w-8 h-8 mx-auto animate-spin text-primary" />
                <p className="text-sm text-muted">Loading upload {activeBatchId}…</p>
              </>
            )}
          </div>
        </motion.div>
      );
    }

    const isDone = batchFinished(batchStatus);
    const remaining = Math.max(0, batchStatus.totalOrders - batchStatus.processedCount);
    const failuresShown = batchFailures.length;

    return (
      <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="space-y-4">
        <button onClick={() => navigate(config.backTo)} className="inline-flex items-center gap-1.5 text-xs text-muted hover:text-foreground">
          <ArrowLeft size={14} /> Back to orders
        </button>

        <div className="bg-background-elevated rounded-2xl border border-border-light p-8 text-center space-y-5">
          <div className={`w-16 h-16 rounded-2xl mx-auto flex items-center justify-center ${
            isDone
              ? batchStatus.status === "completed"
                ? "bg-emerald-500/10 text-emerald-500"
                : batchStatus.status === "cancelled"
                ? "bg-gray-500/10 text-gray-500"
                : "bg-amber-500/10 text-amber-500"
              : "bg-primary/10 text-primary"
          }`}>
            {isDone ? (
              batchStatus.status === "completed"
                ? <CheckCircle2 className="w-8 h-8" />
                : batchStatus.status === "cancelled"
                ? <XCircle className="w-8 h-8" />
                : <AlertTriangle className="w-8 h-8" />
            ) : (
              <Loader2 className="w-8 h-8 animate-spin" />
            )}
          </div>

          <div>
            <div className="flex items-center justify-center gap-2 mb-2">
              <span className="font-mono text-xs font-semibold px-2.5 py-1 rounded bg-background border border-border-light text-primary">
                {batchStatus.batchId}
              </span>
              <Tag color={
                batchStatus.status === "completed"
                  ? "green"
                  : batchStatus.status === "failed"
                  ? "red"
                  : batchStatus.status === "partial"
                  ? "orange"
                  : batchStatus.status === "cancelled"
                  ? "default"
                  : "processing"
              }>
                {(isDone ? batchStatus.status : "processing").toUpperCase()}
              </Tag>
            </div>
            <h2 className="text-xl font-bold text-foreground">
              {batchStatus.status === "cancelled"
                ? `Upload cancelled - ${batchStatus.successCount} of ${batchStatus.totalOrders} orders were created`
                : isDone
                ? `${batchStatus.successCount} of ${batchStatus.totalOrders} Orders Created`
                : `Booking orders with couriers (${batchStatus.processedCount} / ${batchStatus.totalOrders})`}
            </h2>
            <p className="text-xs text-muted mt-1 max-w-md mx-auto">
              {batchStatus.status === "cancelled"
                ? "The upload was cancelled. Orders already created are being cancelled and charges refunded."
                : isDone
                ? `Finished processing ${batchStatus.fileName ? `"${batchStatus.fileName}"` : `batch ${batchStatus.batchId}`}.`
                : "Orders are created in the background. You can safely leave this page — progress is saved and you can come back to it."}
            </p>
          </div>

          {/* Progress bar */}
          <div className="max-w-md mx-auto space-y-1.5">
            <Progress
              percent={batchStatus.progressPercent}
              status={isDone ? (batchStatus.failedCount > 0 ? "exception" : "success") : "active"}
              strokeColor={{ "0%": "#10b981", "100%": "#059669" }}
            />
            <div className="flex justify-between text-xs text-muted">
              <span>
                {batchStatus.status === "cancelled"
                  ? `${batchStatus.successCount} created, ${batchStatus.failedCount} failed`
                  : `${batchStatus.processedCount} processed`}
              </span>
              <span>
                {isDone
                  ? "Done"
                  : etaSeconds !== null
                  ? `${remaining} remaining · ~${formatEta(etaSeconds)} left`
                  : `${remaining} remaining`}
              </span>
            </div>
            {!isDone && ordersPerSecond !== null && (
              <div className="text-xs text-muted text-right">{ordersPerSecond.toFixed(1)} orders/sec</div>
            )}
          </div>

          {/* Order cancellation progress — shown while background cancel runs */}
          {batchStatus.status === "cancelled" && batchStatus.successCount > 0 && (
            <div className="max-w-md mx-auto space-y-1.5">
              <div className="flex justify-between text-xs text-muted">
                <span>Cancelling created orders</span>
                <span>
                  {cancelledOrderCount ?? 0} / {batchStatus.successCount} cancelled
                  {(cancelledOrderCount ?? 0) >= batchStatus.successCount ? " ✓" : ""}
                </span>
              </div>
              <Progress
                percent={batchStatus.successCount > 0
                  ? Math.round(((cancelledOrderCount ?? 0) / batchStatus.successCount) * 100)
                  : 0}
                status={(cancelledOrderCount ?? 0) >= batchStatus.successCount ? "success" : "active"}
                strokeColor={{ "0%": "#6b7280", "100%": "#374151" }}
              />
            </div>
          )}

          {/* Labels are built once booking finishes */}
          {isDone && labelsInProgress(batchStatus) && (
            <div className="max-w-md mx-auto space-y-1.5">
              <div className="flex justify-between text-xs text-muted">
                <span className="flex items-center gap-1.5">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" /> Generating shipping labels…
                </span>
                <span>
                  {batchStatus.labelsBuilt ?? 0} / {batchStatus.labelsTotal ?? batchStatus.successCount}
                </span>
              </div>
              <Progress
                size="small"
                showInfo={false}
                percent={
                  (batchStatus.labelsTotal ?? 0) > 0
                    ? Math.round(((batchStatus.labelsBuilt ?? 0) / (batchStatus.labelsTotal ?? 1)) * 100)
                    : 0
                }
              />
            </div>
          )}
          {isDone && batchStatus.labelsStatus === "done" && batchStatus.successCount > 0 && (
            <div className="flex items-center justify-center gap-1.5 text-xs text-emerald-600 dark:text-emerald-400">
              <CheckCircle2 className="w-3.5 h-3.5" /> Shipping labels ready
            </div>
          )}

          {/* Stat counters */}
          <div className="grid grid-cols-3 gap-3 max-w-md mx-auto pt-2">
            <div className="p-3 rounded-xl bg-background border border-border-light text-center">
              <div className="text-xs text-muted">Total</div>
              <div className="text-lg font-bold text-foreground">{batchStatus.totalOrders}</div>
            </div>
            <div className="p-3 rounded-xl bg-emerald-500/5 border border-emerald-500/20 text-center">
              <div className="text-xs text-emerald-600 dark:text-emerald-400">Success</div>
              <div className="text-lg font-bold text-emerald-600 dark:text-emerald-400">{batchStatus.successCount}</div>
            </div>
            <div className="p-3 rounded-xl bg-red-500/5 border border-red-500/20 text-center">
              <div className="text-xs text-red-600 dark:text-red-400">Failed</div>
              <div className="text-lg font-bold text-red-600 dark:text-red-400">{batchStatus.failedCount}</div>
            </div>
          </div>

          {/* Safe background banner */}
          {!isDone && (
            <div className="p-3 rounded-xl bg-blue-500/10 border border-blue-500/20 text-blue-600 dark:text-blue-400 text-xs max-w-lg mx-auto flex items-center gap-2 text-left">
              <Clock className="w-5 h-5 flex-shrink-0" />
              <span>
                <strong>Running in the background:</strong> you can close this tab or browse elsewhere — the server keeps booking every order, and this page picks up where it left off when you return.
              </span>
            </div>
          )}

          {/* Action buttons */}
          <div className="flex gap-2 justify-center pt-2 flex-wrap">
            {!isDone && (
              <Button
                danger
                icon={<XCircle className="w-3.5 h-3.5" />}
                loading={cancelling}
                onClick={() => {
                  Modal.confirm({
                    title: "Cancel this upload?",
                    content: "Remaining orders will not be created. Orders already created will be cancelled and any wallet charges refunded.",
                    okText: "Yes, cancel upload",
                    okButtonProps: { danger: true },
                    cancelText: "Keep uploading",
                    centered: true,
                    onOk: async () => {
                      setCancelling(true);
                      try {
                        await ordersApi.cancelBulkBatch(activeBatchId!);
                        toast.success("Upload cancelled. Already-created orders are being cancelled.");
                      } catch (err) {
                        toast.error("Could not cancel upload", { description: (err as Error).message });
                      } finally {
                        setCancelling(false);
                      }
                    },
                  });
                }}
              >
                Cancel upload
              </Button>
            )}
            <Button onClick={startOver}>
              Upload another file
            </Button>
            <Button type="primary" onClick={() => navigate(config.backTo)}>
              Go to orders
            </Button>
          </div>
        </div>

        {/* Failed rows — streamed in while the upload runs */}
        {(batchStatus.reassigned?.length ?? 0) > 0 && (
          <div className="space-y-2">
            <h3 className="text-sm font-semibold text-foreground">
              Shipped on a different courier ({batchStatus.reassigned!.length})
            </h3>
            <p className="text-xs text-muted">
              Your first-choice courier refused these shipments, so they were booked on the next courier in your{" "}
              <Link to="/settings/courier-priority" className="text-primary hover:underline">courier priority</Link>{" "}
              instead. The charge is that courier's rate, which may differ from the quote.
            </p>
            <ResponsiveTable
              size="small"
              rowKey="rowNumber"
              pagination={{ pageSize: 10 }}
              dataSource={batchStatus.reassigned}
              columns={[
                { title: "Row #", dataIndex: "rowNumber", width: 70 },
                { title: "Order ID", dataIndex: "orderId", width: 160, render: (v) => v || "—" },
                { title: "AWB", dataIndex: "awb", width: 170, render: (v) => v || "—" },
                {
                  title: "What happened",
                  dataIndex: "note",
                  render: (note: string) => <span className="text-xs text-foreground">{note}</span>,
                },
              ]}
            />
          </div>
        )}

        {failuresShown > 0 && (
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-foreground">
                Failed Rows ({batchStatus.failedCount})
                {failuresShown < batchStatus.failedCount && (
                  <span className="ml-2 text-xs font-normal text-muted">showing {failuresShown}</span>
                )}
              </h3>
              <div className="flex items-center gap-2">
              {batchFailures.some((f) => f.pendingOrderId) && (
                <Button size="small" type="primary" onClick={() => navigate(`${config.backTo}?status=created`)}>
                  Reassign couriers
                </Button>
              )}
              <Button
                size="small"
                icon={<Download className="w-3.5 h-3.5" />}
                loading={downloadingFailures}
                onClick={async () => {
                  setDownloadingFailures(true);
                  try {
                    await ordersApi.downloadBulkBatchFailures(batchStatus.batchId);
                  } catch (err) {
                    toast.error("Could not download failed rows", { description: (err as Error).message });
                  } finally {
                    setDownloadingFailures(false);
                  }
                }}
              >
                Download CSV
              </Button>
              </div>
            </div>
            {batchFailures.some((f) => f.pendingOrderId) && (
              <p className="text-xs text-muted">
                Orders a courier rejected are saved under <strong>Pending</strong> — assign another courier from your
                Orders page, no re-upload needed. Rows marked "Fix &amp; re-upload" had data problems.
              </p>
            )}
            <ResponsiveTable
              size="small"
              rowKey="rowNumber"
              pagination={{ pageSize: 10 }}
              dataSource={batchFailures}
              columns={[
                { title: "Row #", dataIndex: "rowNumber", width: 70 },
                { title: "Order ID", dataIndex: "orderId", width: 160, render: (v) => v || "—" },
                {
                  title: "Next step",
                  dataIndex: "pendingOrderId",
                  width: 170,
                  render: (pendingOrderId?: string) =>
                    pendingOrderId ? (
                      <Link to={`${config.backTo}?search=${encodeURIComponent(pendingOrderId)}`}>
                        <Tag color="gold" className="cursor-pointer">Pending · reassign</Tag>
                      </Link>
                    ) : (
                      <Tag>Fix &amp; re-upload</Tag>
                    ),
                },
                { title: "Reason", dataIndex: "error", render: (e?: string) => <span className="text-xs text-red-600 dark:text-red-400">{e || "Unknown error"}</span> },
              ]}
            />
          </div>
        )}
      </motion.div>
    );
  }

  // ── Result screen ──
  if (submitResult) {
    return (
      <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="space-y-4">
        <button onClick={() => navigate(config.backTo)} className="inline-flex items-center gap-1.5 text-xs text-muted hover:text-foreground">
          <ArrowLeft size={14} /> Back to orders
        </button>
        <div className="bg-background-elevated rounded-2xl border border-border-light p-8 text-center">
          <div className={`w-14 h-14 rounded-2xl mx-auto mb-4 flex items-center justify-center ${submitResult.failedCount === 0 ? "bg-emerald-500/10 text-emerald-500" : "bg-amber-500/10 text-amber-500"}`}>
            {submitResult.failedCount === 0 ? <CheckCircle2 className="w-7 h-7" /> : <AlertTriangle className="w-7 h-7" />}
          </div>
          <h2 className="text-lg font-bold text-foreground">{submitResult.successCount} of {submitResult.total} orders created</h2>
          {submitResult.failedCount > 0 && <p className="text-sm text-muted mt-1">{submitResult.failedCount} failed — see details below.</p>}
          <div className="flex gap-2 justify-center mt-5">
            <Button onClick={() => { setSubmitResult(null); setRows([]); setFileName(null); setSheetColumns([]); setStep(0); }}>Upload another batch</Button>
            <Button type="primary" onClick={() => navigate(config.backTo)}>View orders</Button>
          </div>
        </div>
        <ResponsiveTable
          size="small" rowKey="rowNumber" pagination={false}
          dataSource={submitResult.results}
          columns={[
            { title: "#", dataIndex: "rowNumber", width: 50 },
            { title: "Order ID", dataIndex: "orderId", width: 160 },
            {
              title: "Result", key: "result",
              render: (_: unknown, r: BulkCreateResponse["results"][number]) => r.success
                ? <Tag color="green">Created · AWB {r.order?.awb ?? "—"}</Tag>
                : <Tag color="red">Failed</Tag>,
            },
            { title: "Message", dataIndex: "error", render: (e?: string) => e ?? <span className="text-xs text-muted">OK</span> },
          ]}
        />
      </motion.div>
    );
  }

  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="space-y-4">
      {/* Header */}
      <div className="flex items-start justify-between gap-3">
        <div>
          <Link to={config.backTo} className="inline-flex items-center gap-1.5 text-xs text-muted hover:text-foreground no-underline">
            <ArrowLeft size={14} /> Back to {config.flow} orders
          </Link>
          <h1 className="text-lg font-bold text-foreground mt-1">{config.title}</h1>
          <p className="text-xs text-muted mt-0.5">{config.subtitle}</p>
        </div>
        <div className="flex flex-wrap gap-2 justify-end">
          {config.sampleCsvFileName && (
            <Button icon={<FileText size={14} />} onClick={handleDownloadSampleCsv}>
              Sample CSV
            </Button>
          )}
          <Button icon={<Download size={14} />} onClick={handleDownloadTemplate}>
            Template (.xlsx)
          </Button>
        </div>
      </div>

      {config.guide?.length ? (
        <Collapse
          bordered={false}
          className="bg-background-elevated rounded-2xl border border-border-light overflow-hidden"
          expandIconPosition="end"
          items={[
            {
              key: "bulk-upload-guide",
              label: (
                <div className="flex flex-wrap items-center gap-3 py-1">
                  <div className="w-9 h-9 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                    <BookOpen size={17} />
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-sm font-bold text-foreground">Bulk upload column guide</h2>
                      <Tag bordered={false} color="green">Columns with * are mandatory</Tag>
                    </div>
                    <p className="text-xs text-muted mt-0.5">
                      Expand to review accepted CSV/XLSX columns, examples, and required fields.
                    </p>
                  </div>
                </div>
              ),
              children: (
                <div className="pt-1">
                  <p className="text-xs text-muted">
                    Use the same column names as the SearchCraft order sheet. Optional pickup/courier fields can be blank; the system will use your primary pickup and courier-priority setting.
                  </p>
                  <div className="mt-3 max-h-[360px] overflow-y-auto pr-1">
                    <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
                      {config.guide.map((item) => (
                        <div key={item.column} className="rounded-xl border border-border-light bg-surface-muted/30 px-3 py-2">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-semibold text-foreground truncate">{item.column}</span>
                            {item.required && <Tag className="m-0" bordered={false} color="red">Required</Tag>}
                          </div>
                          <p className="text-xs text-muted leading-snug mt-1">{item.description}</p>
                          {item.example ? <p className="text-xs text-primary mt-1 truncate">Example: {item.example}</p> : null}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              ),
            },
          ]}
        />
      ) : null}

      {activeBatches.length > 0 && (
        <Alert
          type="info"
          showIcon
          message={activeBatches.length === 1 ? "An upload is still in progress" : `${activeBatches.length} uploads are still in progress`}
          description={
            <div className="space-y-1.5">
              {activeBatches.map((b) => (
                <div key={b.batchId} className="flex items-center justify-between gap-3 text-xs">
                  <span className="truncate">
                    <span className="font-medium">{b.fileName || b.batchId}</span>
                    {" — "}
                    {b.processedCount} / {b.totalOrders} processed
                  </span>
                  <Button size="small" onClick={() => followBatch(b.batchId)}>View progress</Button>
                </div>
              ))}
              <div className="text-xs text-muted">
                No need to upload these again — they are still being booked in the background.
              </div>
            </div>
          }
        />
      )}

      <Steps
        size="small"
        current={step}
        items={[
          { title: "Upload file", description: `${config.flow} template (.xlsx)` },
          { title: "Validate rows", description: "Pickups, order IDs, couriers" },
          { title: "Review & submit", description: "Edit couriers, send batch" },
        ]}
      />

      {step === 0 && (
        <div
          onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) handleFile(f); }}
          onDragOver={(e) => e.preventDefault()}
          onClick={() => inputRef.current?.click()}
          className="bg-background-elevated rounded-2xl border-2 border-dashed border-border-light hover:border-primary/40 transition-colors p-10 text-center cursor-pointer"
        >
          <input ref={inputRef} type="file" accept=".xlsx,.xls,.csv" hidden
            onChange={(e) => { const f = e.target.files?.[0]; if (f) handleFile(f); }} />
          <div className="w-14 h-14 rounded-2xl bg-primary/10 text-primary mx-auto mb-3 flex items-center justify-center">
            <Upload className="w-6 h-6" />
          </div>
          <h2 className="text-base font-bold text-foreground">Drop your Excel file here</h2>
          <p className="text-sm text-muted mt-1">
            Accepts .xlsx, .xls, or .csv — up to 5000 rows.
          </p>
          <p className="text-xs text-muted mt-3">
            Sheet 1 <span className="text-foreground font-medium">Orders</span> holds your orders.{" "}
            Sheet 2 <span className="text-foreground font-medium">Pickup Locations</span> lists the{" "}
            pickup address IDs and nicknames you can use.
          </p>
        </div>
      )}

      {step > 0 && (
        <>
          <div className="bg-background-elevated rounded-2xl border border-border-light p-4 space-y-3">
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
              <FileText size={14} />
              <span className="font-medium text-foreground">{fileName}</span>
              <span>·</span>
              <span>{rows.length} rows</span>
              <Tag color="green" bordered={false}>{validCount} valid</Tag>
              {errorCount > 0 && <Tag color="red" bordered={false}>{errorCount} with issues</Tag>}
              {step === 2 && <Tag color="blue" bordered={false}>{readyCount} ready</Tag>}
              {step === 2 && failedRows.length > 0 && (
                <Tag color="volcano" bordered={false}>{failedRows.length} not orderable</Tag>
              )}
              {submitFailedCount > 0 && <Tag color="red" bordered={false}>{submitFailedCount} failed</Tag>}
              <button
                onClick={() => { setRows([]); setFileName(null); setSheetColumns([]); setStep(0); }}
                className="ml-auto text-xs text-muted hover:text-foreground flex items-center gap-1"
              >
                <X size={13} /> Start over
              </button>
            </div>

            {errorCount > 0 && (
              <Alert type="warning" showIcon
                message={`${errorCount} row${errorCount > 1 ? "s" : ""} have issues and will be skipped.`}
                description="Fix the problems listed in the Issues column — affected rows won't be submitted."
              />
            )}

            {unsavedFailures && (
              <Alert type="info" showIcon
                message={`Download the ${failedRows.length} row${failedRows.length !== 1 ? "s" : ""} that won't be ordered`}
                description="They are only held on this screen — refreshing the page or creating the orders clears them. The CSV keeps your own columns and adds the reason for each row."
              />
            )}

            <div className="flex flex-wrap gap-2">
              {failedRows.length > 0 && (
                <Button icon={<Download size={14} />} onClick={handleDownloadFailedRows}>
                  Download {failedRows.length} failed row{failedRows.length !== 1 ? "s" : ""} (CSV)
                </Button>
              )}
              {step === 1 && (
                <Button
                  type="primary"
                  onClick={validateAndFetch}
                  loading={validating}
                  disabled={validCount === 0}
                  icon={<ArrowRight size={14} />}
                >
                  Validate &amp; fetch couriers
                </Button>
              )}
              {step === 2 && (
                <>
                  <Button onClick={() => setStep(1)} icon={<ArrowLeft size={14} />}>Back</Button>
                  <Button
                    type="primary"
                    icon={<Package size={14} />}
                    onClick={confirmThenSubmit}
                    disabled={readyCount === 0}
                    loading={submitting}
                  >
                    Create {readyCount} orders · {formatCurrency(totalShipping)}
                  </Button>
                </>
              )}
            </div>
          </div>

          <ResponsiveTable<Row<TBase, TCourier>>
            size="small"
            rowKey="rowNumber"
            dataSource={rows}
            columns={columns}
            pagination={{ pageSize: 25, showSizeChanger: false }}
            rowClassName={(r) => (r.errors.length || r.status === "submit_failed" ? "bg-red-500/[0.06]" : r.status === "unserviceable" ? "bg-amber-500/[0.06]" : "")}
            scroll={{ x: 1300 + extraColumnKeys.length * 110 }}
          />
        </>
      )}
    </motion.div>
  );
}
