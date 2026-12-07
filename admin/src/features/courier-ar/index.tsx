import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Alert, Button, Popconfirm, Select } from "antd";
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  FileBarChart2,
  IndianRupee,
  Loader2,
  Rows3,
  Trash2,
  Upload,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import PageHeader from "@/components/common/PageHeader";
import { Skeleton } from "@/components/common/Skeleton";
import { formatCurrency, formatCourierDisplay, formatDate } from "@/lib/utils";
import { useCan } from "@/contexts/AuthContext";
import { PERMISSIONS } from "@/features/admin-staff/permissions";
import { useCourierArBatches, useDeleteCourierArBatch } from "./queries";
import UploadModal from "./components/UploadModal";
import type { ArBatchStatus, BatchFilters, CourierArBatch } from "./types";

const STATUS_CFG: Record<ArBatchStatus, { color: string; icon: React.ReactNode; label: string }> = {
  processing: {
    color: "#3B82F6",
    icon: <Loader2 size={13} className="animate-spin" />,
    label: "Processing",
  },
  done: {
    color: "#10B981",
    icon: <CheckCircle2 size={13} />,
    label: "Done",
  },
  error: {
    color: "#EF4444",
    icon: <XCircle size={13} />,
    label: "Error",
  },
};

function BatchCard({ batch, onDelete }: { batch: CourierArBatch; onDelete: (id: string) => void }) {
  const navigate = useNavigate();
  const status = STATUS_CFG[batch.status];
  const hasDiscrepancy = batch.discrepancyCount > 0;
  const hasUnmatched = batch.unmatchedCount > 0;

  return (
    <div
      className="group relative rounded-xl border border-border bg-background-elevated overflow-hidden cursor-pointer transition-all duration-200 hover:border-primary/40 hover:shadow-lg hover:-translate-y-0.5"
      onClick={() => navigate(`/courier-ar/${batch._id}`)}
    >
      {/* Top accent bar based on status */}
      <div className="h-0.5 w-full" style={{ backgroundColor: status.color }} />

      <div className="p-4 space-y-3">
        {/* Header row */}
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-foreground truncate">{batch.batchLabel}</p>
            <p className="text-xs text-muted mt-0.5">{formatCourierDisplay(batch.courierSlug)}</p>
          </div>
          <div
            className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium shrink-0"
            style={{ backgroundColor: `${status.color}18`, color: status.color }}
          >
            {status.icon}
            {status.label}
          </div>
        </div>

        {/* Stats row */}
        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-lg bg-surface-muted px-3 py-2">
            <div className="flex items-center gap-1 text-xs text-muted mb-0.5">
              <Rows3 size={10} /> Rows
            </div>
            <div className="text-sm font-semibold text-foreground">{batch.totalRows.toLocaleString("en-IN")}</div>
          </div>
          <div className="rounded-lg bg-surface-muted px-3 py-2">
            <div className="flex items-center gap-1 text-xs text-muted mb-0.5">
              <IndianRupee size={10} /> Total COD
            </div>
            <div className="text-sm font-semibold text-foreground">{formatCurrency(batch.totalCodAmount)}</div>
          </div>
        </div>

        {/* Match breakdown or error message */}
        {batch.status === "error" && batch.errorMessage ? (
          <p className="text-xs text-red-500 line-clamp-2">{batch.errorMessage}</p>
        ) : (
          <div className="flex items-center gap-3 text-xs">
            <span className="flex items-center gap-1 text-green-600">
              <CheckCircle2 size={12} />
              {batch.matchedCount} matched
            </span>
            {hasDiscrepancy && (
              <span className="flex items-center gap-1 text-orange-500 font-medium">
                <AlertTriangle size={12} />
                {batch.discrepancyCount} discrepancy
              </span>
            )}
            {hasUnmatched && (
              <span className="flex items-center gap-1 text-red-500 font-medium">
                <XCircle size={12} />
                {batch.unmatchedCount} unmatched
              </span>
            )}
          </div>
        )}

        {/* Footer */}
        <div className="flex items-center justify-between pt-1 border-t border-border-light">
          <span className="text-xs text-muted">{formatDate(batch.createdAt)}</span>

          <div
            className="flex items-center gap-1"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              className="p-1.5 rounded-md text-muted hover:text-primary hover:bg-primary/10 transition-colors"
              title="View batch"
              onClick={() => navigate(`/courier-ar/${batch._id}`)}
            >
              <Eye size={14} />
            </button>
            <Popconfirm
              title="Delete this batch and all its entries?"
              onConfirm={() => onDelete(batch._id)}
              okText="Delete"
              okButtonProps={{ danger: true }}
            >
              <button
                className="p-1.5 rounded-md text-muted hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors"
                title="Delete batch"
              >
                <Trash2 size={14} />
              </button>
            </Popconfirm>
          </div>
        </div>
      </div>
    </div>
  );
}

function SkeletonCard() {
  return (
    <div className="rounded-xl border border-border bg-background-elevated overflow-hidden">
      <div className="h-0.5 w-full skeleton" />
      <div className="p-4 space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div className="space-y-1.5 flex-1">
            <Skeleton className="h-4 w-40 rounded" />
            <Skeleton className="h-3 w-24 rounded" />
          </div>
          <Skeleton className="h-5 w-20 rounded-full" />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Skeleton className="h-12 rounded-lg" />
          <Skeleton className="h-12 rounded-lg" />
        </div>
        <Skeleton className="h-3 w-48 rounded" />
        <div className="flex justify-between pt-1 border-t border-border-light">
          <Skeleton className="h-3 w-20 rounded" />
          <Skeleton className="h-5 w-12 rounded" />
        </div>
      </div>
    </div>
  );
}

export default function CourierArPage() {
  const canManage = useCan(PERMISSIONS.COURIER_AR_MANAGE);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [filters, setFilters] = useState<BatchFilters>({ page: 1, limit: 20 });

  const { data, isLoading } = useCourierArBatches(filters);
  const deleteBatch = useDeleteCourierArBatch();

  async function handleDelete(id: string) {
    try {
      await deleteBatch.mutateAsync(id);
      toast.success("Batch deleted");
    } catch {
      toast.error("Failed to delete batch");
    }
  }

  if (!canManage) {
    return (
      <div className="space-y-4">
        <PageHeader icon={FileBarChart2} title="Courier A/R" subtitle="Courier COD remittance tracking" />
        <Alert type="warning" showIcon message="You don't have permission to access Courier A/R." />
      </div>
    );
  }

  const batches = data?.batches ?? [];

  return (
    <div className="space-y-5">
      <PageHeader
      card ={false}
        icon={FileBarChart2}
        title="Courier A/R"
        subtitle="Upload and reconcile courier COD remittance statements"
        titleExtra={
          <Button type="primary" icon={<Upload className="w-4 h-4" />} onClick={() => setUploadOpen(true)}>
            Upload
          </Button>
        }
      />

      <div className="flex items-center gap-2">
        <Select
          allowClear
          placeholder="Filter by courier"
          style={{ width: 180 }}
          options={[
            { value: "delhivery", label: "Delhivery" },
            { value: "ekart", label: "Ekart" },
            { value: "shadowfax", label: "Shadowfax" },
            { value: "xpressbees", label: "Xpressbees" },
            { value: "amazon", label: "Amazon Shipping" },
            { value: "fship", label: "Fship" },
            { value: "shipexindia", label: "ShipEx India" },
          ]}
          onChange={(v) => setFilters((f) => ({ ...f, courierSlug: v ?? undefined, page: 1 }))}
        />
        {data && (
          <span className="text-xs text-muted">{data.total} batch{data.total !== 1 ? "es" : ""}</span>
        )}
      </div>

      {/* Grid */}
      {isLoading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {Array.from({ length: 6 }, (_, i) => <SkeletonCard key={i} />)}
        </div>
      ) : batches.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-16 text-muted gap-3">
          <FileBarChart2 size={32} className="opacity-30" />
          <p className="text-sm">No batches yet — upload a courier statement to get started</p>
          <Button type="primary" icon={<Upload className="w-4 h-4" />} onClick={() => setUploadOpen(true)}>
            Upload
          </Button>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {batches.map((b) => (
            <BatchCard key={b._id} batch={b} onDelete={handleDelete} />
          ))}
        </div>
      )}

      {/* Pagination */}
      {(data?.total ?? 0) > (filters.limit ?? 20) && (
        <div className="flex justify-center gap-2 pt-2">
          <Button
            size="small"
            disabled={filters.page === 1}
            onClick={() => setFilters((f) => ({ ...f, page: (f.page ?? 1) - 1 }))}
          >
            Previous
          </Button>
          <span className="text-xs text-muted self-center">
            Page {filters.page} of {Math.ceil((data?.total ?? 0) / (filters.limit ?? 20))}
          </span>
          <Button
            size="small"
            disabled={(filters.page ?? 1) * (filters.limit ?? 20) >= (data?.total ?? 0)}
            onClick={() => setFilters((f) => ({ ...f, page: (f.page ?? 1) + 1 }))}
          >
            Next
          </Button>
        </div>
      )}

      <UploadModal open={uploadOpen} onClose={() => setUploadOpen(false)} />
    </div>
  );
}
