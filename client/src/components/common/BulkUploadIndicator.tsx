import { useEffect } from "react";
import { Link } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ordersApi, type ActiveBulkBatch, type BulkBatchProgressEvent } from "@/lib/ordersApi";
import { connectSocket } from "@/lib/socket";
import { useAuth } from "@/contexts/AuthContext";

const ACTIVE_BATCHES_KEY = ["bulk-batches", "active"] as const;
/** Fallback only — live counts arrive over the socket. */
const FALLBACK_REFETCH_MS = 60_000;

const uploadPath = (b: ActiveBulkBatch) =>
  `/orders/${b.flow === "B2B" ? "b2b" : "b2c"}/bulk-upload?batch=${encodeURIComponent(b.batchId)}`;

/**
 * Header pill shown while a bulk upload is still being booked, from any page.
 * Uploads run in the background, so without it a seller who navigates away has
 * no sign the upload is still going — and may upload the same file again.
 */
export function BulkUploadIndicator() {
  const { user } = useAuth();
  const qc = useQueryClient();

  const { data: active = [] } = useQuery({
    queryKey: ACTIVE_BATCHES_KEY,
    queryFn: ordersApi.getActiveBulkBatches,
    enabled: !!user,
    refetchInterval: (query) => ((query.state.data?.length ?? 0) > 0 ? FALLBACK_REFETCH_MS : false),
    refetchOnWindowFocus: true,
  });

  useEffect(() => {
    if (!user) return;
    let socket: ReturnType<typeof connectSocket>;
    try {
      socket = connectSocket();
    } catch {
      return;
    }

    const onProgress = (event: BulkBatchProgressEvent) => {
      const list = qc.getQueryData<ActiveBulkBatch[]>(ACTIVE_BATCHES_KEY) ?? [];
      const known = list.some((b) => b.batchId === event.batchId);
      const finished = event.status === "cancelled"
        || (["completed", "partial", "failed"].includes(event.status)
          && event.processedCount >= event.totalOrders);

      // A batch started elsewhere (another tab, a teammate) — fetch it properly.
      if (!known) {
        if (!finished) void qc.invalidateQueries({ queryKey: ACTIVE_BATCHES_KEY });
        return;
      }

      qc.setQueryData<ActiveBulkBatch[]>(ACTIVE_BATCHES_KEY, (prev = []) =>
        finished
          ? prev.filter((b) => b.batchId !== event.batchId)
          : prev.map((b) =>
            b.batchId === event.batchId && event.processedCount >= b.processedCount
              ? { ...b, status: event.status, processedCount: event.processedCount, successCount: event.successCount, failedCount: event.failedCount }
              : b,
          ),
      );
    };

    socket.on("bulk:progress", onProgress);
    return () => {
      socket.off("bulk:progress", onProgress);
    };
  }, [user, qc]);

  if (active.length === 0) return null;

  const first = active[0];
  const processed = active.reduce((sum, b) => sum + b.processedCount, 0);
  const total = active.reduce((sum, b) => sum + b.totalOrders, 0);
  const label = active.length === 1 ? "Uploading" : `${active.length} uploads`;

  return (
    <Link
      to={uploadPath(first)}
      title={active.map((b) => `${b.fileName || b.batchId}: ${b.processedCount} / ${b.totalOrders}`).join("\n")}
      className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-primary/10 border border-primary/20 text-primary hover:bg-primary/15 transition-all no-underline"
    >
      <Loader2 className="w-3.5 h-3.5 animate-spin" />
      <span className="hidden sm:inline text-xs font-semibold">
        {label} {processed.toLocaleString("en-IN")} / {total.toLocaleString("en-IN")}
      </span>
      <span className="sm:hidden text-xs font-semibold">
        {total > 0 ? Math.floor((processed / total) * 100) : 0}%
      </span>
    </Link>
  );
}
