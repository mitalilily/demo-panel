import { useEffect, useRef, useState } from "react";
import {
  ordersApi,
  type BulkBatchFailure,
  type BulkBatchProgressEvent,
  type BulkBatchStatusResponse,
} from "@/lib/ordersApi";
import { connectSocket } from "@/lib/socket";

/** Safety net only — the socket carries progress while it is connected. */
const FALLBACK_POLL_MS = 15_000;
/** Rate is measured over this trailing window, so the ETA follows recent speed. */
const RATE_WINDOW_MS = 15_000;

type Counts = Pick<BulkBatchStatusResponse, "status" | "processedCount" | "totalOrders">;

/** Finished only once every row has an outcome — a terminal status alone is not enough. */
export const batchFinished = (b: Counts) =>
  b.status === "cancelled" ||
  (["completed", "partial", "failed"].includes(b.status) && b.processedCount >= b.totalOrders);

/** Booking is done but label PDFs are still being built. */
export const labelsInProgress = (b: Pick<BulkBatchStatusResponse, "labelsStatus">) =>
  b.labelsStatus === "pending" || b.labelsStatus === "building";

export interface BulkBatchProgressView {
  batch: BulkBatchStatusResponse | null;
  failures: BulkBatchFailure[];
  ordersPerSecond: number | null;
  etaSeconds: number | null;
  loadError: string | null;
}

/**
 * Follows one bulk upload. Loads it over REST, then applies `bulk:progress`
 * pushes; resyncs over REST whenever the socket (re)connects, since pushes are
 * not replayed; and polls slowly as a fallback in case the socket is down.
 */
export function useBulkBatchProgress(
  batchId: string | null,
  onFinished?: (batch: BulkBatchStatusResponse) => void,
): BulkBatchProgressView {
  const [batch, setBatch] = useState<BulkBatchStatusResponse | null>(null);
  const [failures, setFailures] = useState<BulkBatchFailure[]>([]);
  const [rate, setRate] = useState<number | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const onFinishedRef = useRef(onFinished);
  onFinishedRef.current = onFinished;

  useEffect(() => {
    setBatch(null);
    setFailures([]);
    setRate(null);
    setLoadError(null);
    if (!batchId) return;

    let cancelled = false;
    let finishedNotified = false;
    // Only announce completion if it happened while we were watching — opening a
    // link to an upload that finished earlier should not pop a "complete" toast.
    let sawRunning = false;
    let current: BulkBatchStatusResponse | null = null;
    const samples: Array<{ at: number; processed: number }> = [];

    const addFailures = (incoming: BulkBatchFailure[] | undefined) => {
      if (!incoming?.length) return;
      setFailures((prev) => {
        const byRow = new Map(prev.map((f) => [f.rowNumber, f]));
        for (const f of incoming) byRow.set(f.rowNumber, f);
        return [...byRow.values()].sort((a, b) => a.rowNumber - b.rowNumber);
      });
    };

    const measureRate = (processed: number) => {
      const now = Date.now();
      samples.push({ at: now, processed });
      while (samples.length > 2 && now - samples[0].at > RATE_WINDOW_MS) samples.shift();
      const first = samples[0];
      const spanSeconds = (now - first.at) / 1000;
      if (spanSeconds >= 2 && processed > first.processed) {
        setRate((processed - first.processed) / spanSeconds);
      }
    };

    // Socket pushes and REST responses can arrive out of order. Counts only grow,
    // so never let an older snapshot move the bar backwards — except a finished
    // one: the server settles final counts from the rows, and that is the truth.
    const apply = (next: Partial<BulkBatchStatusResponse> & Counts) => {
      if (cancelled) return;
      const terminal = ["completed", "partial", "failed", "cancelled"].includes(next.status);
      if (current && next.processedCount < current.processedCount && !terminal) return;

      const merged = { ...(current ?? {}), ...next } as BulkBatchStatusResponse;
      merged.progressPercent = merged.totalOrders > 0
        ? Math.min(100, Math.round((merged.processedCount / merged.totalOrders) * 100))
        : 0;
      current = merged;
      setBatch(merged);

      if (!batchFinished(merged)) {
        sawRunning = true;
        measureRate(merged.processedCount);
        return;
      }

      setRate(null);
      if (!finishedNotified) {
        finishedNotified = true;
        // One last REST read for the authoritative error list.
        void refresh().then(() => {
          if (sawRunning) onFinishedRef.current?.(current ?? merged);
        });
      }
    };

    const refresh = async () => {
      try {
        const res = await ordersApi.getBulkBatchStatus(batchId);
        apply(res);
        addFailures(res.errors);
      } catch (err) {
        if (!current && !cancelled) setLoadError((err as Error).message || "Could not load this upload");
      }
    };

    void refresh();

    let socket: ReturnType<typeof connectSocket> | null = null;
    const onProgress = (event: BulkBatchProgressEvent) => {
      if (event.batchId !== batchId) return;
      const { newFailures, ...counts } = event;
      apply(counts);
      addFailures(newFailures);
    };
    const onReconnect = () => void refresh();
    try {
      socket = connectSocket();
      socket.on("bulk:progress", onProgress);
      socket.on("connect", onReconnect);
    } catch {
      // No session token yet — the fallback poll covers it.
    }

    const poll = setInterval(() => {
      // Keep going after booking finishes while labels are still being built.
      if (current && batchFinished(current) && !labelsInProgress(current)) return;
      void refresh();
    }, FALLBACK_POLL_MS);

    return () => {
      cancelled = true;
      clearInterval(poll);
      socket?.off("bulk:progress", onProgress);
      socket?.off("connect", onReconnect);
    };
  }, [batchId]);

  const remaining = batch ? Math.max(0, batch.totalOrders - batch.processedCount) : 0;
  const etaSeconds = rate && rate > 0 && remaining > 0 ? Math.ceil(remaining / rate) : null;

  return { batch, failures, ordersPerSecond: rate, etaSeconds, loadError };
}
