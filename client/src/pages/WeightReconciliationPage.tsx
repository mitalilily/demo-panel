import { useMemo, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import { Button, Input, Modal, Select, Tag, Tooltip } from "antd";
import dayjs from "dayjs";
import { CheckCircle2, FileSpreadsheet, IndianRupee, Scale, Search, Settings, TriangleAlert } from "lucide-react";
import {
  CollapsibleFilters,
  ResponsiveTable,
  DateRangeFilter,
  Skeleton,
  SkeletonBadge,
  SkeletonText,
  OrdersMobileSkeletonCard,
} from "@/components/common";
import type { ResponsiveColumnsType } from "@/components/common";
import { useDebounce } from "@/hooks/useDebounce";
import { useDeferredFilters } from "@/hooks/useDeferredFilters";
import { useIsMobile } from "@/hooks/useIsMobile";
import { useAvailableHeight } from "@/hooks/useAvailableHeight";
import { formatCourierDisplay, formatCurrency, formatDate } from "@/lib/utils";
import { weightDiscrepancyApi, type WeightDiscrepancyItem } from "@/lib/weightDiscrepancyApi";
import { useAcceptWeightDiscrepancy, useDisputeWeightDiscrepancy, useWeightDiscrepancies } from "@/queries/useWeightDiscrepancies";

const DEFAULT_PAGE_SIZE = 10;
const PAGE_SIZE_STORAGE_KEY = "demopanel.weightReconciliation.pageSize";
const PAGE_SIZE_OPTIONS = ["10", "20", "50", "100"] as const;
const PAGE_SIZE_VALUES = PAGE_SIZE_OPTIONS.map(Number);
// Table header + pagination bar + page bottom padding sit outside the scrolling rows
const TABLE_CHROME_HEIGHT = 150;
const TABLE_ROW_HEIGHT = 66;
const TABLE_MIN_VISIBLE_ROWS = 10;
const SKELETON_ROW_COUNT = 8;

const statusColors: Record<string, string> = {
  pending: "gold",
  accepted: "green",
  disputed: "red",
  resolved: "blue",
  rejected: "default",
};

function readStoredPageSize(): number {
  try {
    const stored = Number(window.localStorage.getItem(PAGE_SIZE_STORAGE_KEY));
    return PAGE_SIZE_VALUES.includes(stored) ? stored : DEFAULT_PAGE_SIZE;
  } catch {
    return DEFAULT_PAGE_SIZE;
  }
}

function StatCard({ icon: Icon, label, value, tone, index }: { icon: typeof Scale; label: string; value: string | number; tone: string; index: number }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: index * 0.06 }}
      className="rounded-xl border border-border-light bg-background-elevated p-4 flex items-center gap-3"
    >
      <div className={`h-10 w-10 rounded-lg flex items-center justify-center ${tone}`}>
        <Icon size={19} className="text-white" />
      </div>
      <div>
        <p className="text-xs text-muted">{label}</p>
        <p className="text-lg font-bold text-foreground tabular-nums">{value}</p>
      </div>
    </motion.div>
  );
}

function StatCardSkeleton() {
  return (
    <div className="rounded-xl border border-border-light bg-background-elevated p-4 flex items-center gap-3">
      <Skeleton className="h-10 w-10 rounded-lg shrink-0" />
      <div className="flex-1 space-y-1.5">
        <SkeletonText className="w-20" />
        <Skeleton className="h-5 w-16 rounded" />
      </div>
    </div>
  );
}

export function WeightReconciliationPage() {
  const navigate = useNavigate();
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(readStoredPageSize);
  const [sortField, setSortField] = useState<string | undefined>();
  const [sortOrder, setSortOrder] = useState<"asc" | "desc" | undefined>();
  const [disputeTarget, setDisputeTarget] = useState<WeightDiscrepancyItem | null>(null);
  const [reason, setReason] = useState("");
  const [comment, setComment] = useState("");

  const isMobile = useIsMobile();
  const { ref: tableAreaRef, height: tableBodyHeight } = useAvailableHeight<HTMLDivElement>(
    TABLE_CHROME_HEIGHT,
    TABLE_ROW_HEIGHT * TABLE_MIN_VISIBLE_ROWS,
  );

  const filters = useDeferredFilters(
    {
      search: "",
      status: undefined as string | undefined,
      hasDispute: undefined as boolean | undefined,
      // Calendar days (YYYY-MM-DD); converted to full-day instants for the API below
      dateFrom: undefined as string | undefined,
      dateTo: undefined as string | undefined,
    },
    () => setPage(1),
  );
  const debouncedSearch = useDebounce(filters.applied.search, 400);
  const params = {
    search: debouncedSearch || undefined,
    status: filters.applied.status,
    hasDispute: filters.applied.hasDispute,
    // Server filters createdAt between these instants, so cover the whole selected days
    dateFrom: filters.applied.dateFrom ? dayjs(filters.applied.dateFrom).startOf("day").toISOString() : undefined,
    dateTo: filters.applied.dateTo ? dayjs(filters.applied.dateTo).endOf("day").toISOString() : undefined,
    page,
    limit: pageSize,
    sortField,
    sortOrder,
  };
  const { data, isLoading, isPlaceholderData } = useWeightDiscrepancies(params);
  const acceptMutation = useAcceptWeightDiscrepancy();
  const disputeMutation = useDisputeWeightDiscrepancy();

  // Shimmer on first load and on every page/filter/sort change; background refreshes stay silent
  const showSkeleton = isLoading || isPlaceholderData;

  const activeCount = useMemo(
    () =>
      [filters.applied.status, filters.applied.hasDispute].filter((v) => v !== undefined).length +
      (filters.applied.dateFrom || filters.applied.dateTo ? 1 : 0),
    [filters.applied],
  );

  const columns: ResponsiveColumnsType<WeightDiscrepancyItem> = [
    {
      title: "Order #",
      key: "order",
      width: 150,
      mobileTitle: true,
      render: (_, r) => (
        <div>
          <div className="font-mono text-xs font-semibold text-foreground">{r.orderNumber}</div>
          <div className="font-mono text-xs text-muted">AWB: {r.awbNumber}</div>
        </div>
      ),
    },
    { title: "Courier", dataIndex: "courierPartner", key: "courier", width: 120, render: (provider: string) => <span>{formatCourierDisplay(provider)}</span> },
    { title: "Declared (gm)", dataIndex: "declaredWeightKg", key: "declaredWeightKg", width: 120, sorter: true, render: (v: number) => v.toFixed(2) },
    { title: "Charged (gm)", dataIndex: "chargedWeightKg", key: "chargedWeightKg", width: 120, sorter: true, render: (v: number) => v.toFixed(2) },
    { title: "Difference (gm)", dataIndex: "differenceKg", key: "differenceKg", width: 130, sorter: true, render: (v: number) => <span className="font-semibold text-orange-600">+{v.toFixed(2)}</span> },
    { title: "Extra Charge", dataIndex: "extraCharge", key: "extraCharge", width: 130, align: "right", sorter: true, render: (v: number) => <span className="font-semibold">{formatCurrency(v)}</span> },
    { title: "Status", dataIndex: "status", key: "status", width: 110, render: (v: string) => <Tag color={statusColors[v]} bordered={false} className="capitalize">{v}</Tag> },
    { title: "Date", dataIndex: "createdAt", key: "createdAt", width: 120, sorter: true, mobileHidden: true, render: (v: string) => <span className="text-xs text-muted">{formatDate(v)}</span> },
    {
      title: "Actions",
      key: "actions",
      width: 180,
      align: "right",
      mobileActions: true,
      render: (_, r) => (
        <div className="flex justify-end gap-1.5">
          {["pending", "disputed"].includes(r.status) && (
            <Button size="small" icon={<CheckCircle2 size={14} />} onClick={() => acceptMutation.mutate(r._id)}>
              Accept
            </Button>
          )}
          {["pending", "accepted"].includes(r.status) && (
            <Button size="small" danger icon={<TriangleAlert size={14} />} onClick={() => setDisputeTarget(r)}>
              Dispute
            </Button>
          )}
        </div>
      ),
    },
  ];

  // ── Shimmer placeholders (same columns/widths as the real table) ──

  const skeletonCells: Record<string, ReactNode> = {
    order: (
      <div className="space-y-1.5">
        <Skeleton className="h-3.5 w-28 rounded" />
        <SkeletonText className="w-24" />
      </div>
    ),
    courier: <SkeletonText className="w-20" />,
    declaredWeightKg: <SkeletonText className="w-12" />,
    chargedWeightKg: <SkeletonText className="w-12" />,
    differenceKg: <SkeletonText className="w-12" />,
    extraCharge: <Skeleton className="h-3.5 w-16 rounded ml-auto" />,
    status: <SkeletonBadge className="h-5 w-16" />,
    createdAt: <SkeletonText className="w-20" />,
    actions: (
      <div className="flex justify-end gap-1.5">
        <Skeleton className="h-6 w-16 rounded" />
        <Skeleton className="h-6 w-16 rounded" />
      </div>
    ),
  };

  const skeletonColumns: ResponsiveColumnsType<WeightDiscrepancyItem> = columns.map((col) => ({
    ...col,
    render: () => skeletonCells[String(col.key)] ?? <SkeletonText className="w-16" />,
  }));

  const skeletonRows = Array.from({ length: SKELETON_ROW_COUNT }, (_, i) => ({ _id: `skeleton-${i}` }) as WeightDiscrepancyItem);

  function submitDispute() {
    if (!disputeTarget || !reason.trim()) return;
    disputeMutation.mutate(
      { id: disputeTarget._id, reason: reason.trim(), comment: comment.trim() || undefined },
      { onSuccess: () => { setDisputeTarget(null); setReason(""); setComment(""); } },
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl font-bold text-foreground flex items-center gap-2"><Scale size={22} /> Weight Reconciliation</h1>
          <p className="text-sm text-muted mt-1">Review shipment weight differences, accept charges, or raise disputes.</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Tooltip title="Export CSV">
            <button
              type="button"
              aria-label="Export CSV"
              onClick={() => weightDiscrepancyApi.export(params)}
              className="inline-flex items-center justify-center w-10 h-10 rounded-xl text-foreground border border-border-light bg-background-elevated hover:bg-surface-muted hover:border-primary/40 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
            >
              <FileSpreadsheet className="w-[18px] h-[18px]" />
            </button>
          </Tooltip>
          <Tooltip title="Settings">
            <button
              type="button"
              aria-label="Settings"
              onClick={() => navigate("/reconciliation/weight/settings")}
              className="inline-flex items-center justify-center w-10 h-10 rounded-xl text-white bg-primary hover:bg-primary-hover shadow-sm hover:shadow-md transition-shadow focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
            >
              <Settings className="w-[18px] h-[18px]" />
            </button>
          </Tooltip>
        </div>
      </div>

      {isLoading ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3" aria-busy="true" aria-label="Loading summary">
          {Array.from({ length: 4 }, (_, i) => <StatCardSkeleton key={i} />)}
        </div>
      ) : data?.stats && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <StatCard icon={Scale} label="Total Cases" value={data.stats.total} tone="bg-[#168594]" index={0} />
          <StatCard icon={TriangleAlert} label="Pending" value={data.stats.pending} tone="bg-amber-500" index={1} />
          <StatCard icon={IndianRupee} label="Extra Charges" value={formatCurrency(data.stats.totalExtraCharge)} tone="bg-rose-500" index={2} />
          <StatCard icon={CheckCircle2} label="Resolved" value={data.stats.resolved + data.stats.accepted} tone="bg-emerald-500" index={3} />
        </div>
      )}

      {/* All filters in one right-aligned row — no secondary "More filters" group */}
      <CollapsibleFilters
        alignRight
        activeCount={activeCount}
        onApply={filters.apply}
        onClearAll={filters.clearAll}
        primary={[
          { key: "search", label: "Search", width: "260px", render: <Input placeholder="Search orders..." prefix={<Search size={14} />} value={filters.draft.search} onChange={(e) => filters.setFilter("search", e.target.value)} allowClear /> },
          { key: "status", label: "Status", width: "170px", render: <Select allowClear placeholder="All statuses" value={filters.draft.status} onChange={(v) => filters.setFilter("status", v || undefined)} className="w-full" options={["pending", "accepted", "disputed", "resolved", "rejected"].map((s) => ({ label: s[0].toUpperCase() + s.slice(1), value: s }))} /> },
          { key: "hasDispute", label: "Has Dispute", width: "150px", render: <Select allowClear placeholder="All" value={filters.draft.hasDispute} onChange={(v) => filters.setFilter("hasDispute", v)} className="w-full" options={[{ label: "Yes", value: true }, { label: "No", value: false }]} /> },
          {
            key: "dates",
            label: "Date range",
            width: "380px",
            render: (
              <DateRangeFilter
                allowAllTime
                from={filters.draft.dateFrom ?? ""}
                to={filters.draft.dateTo ?? ""}
                onChange={(from, to) => {
                  filters.setFilter("dateFrom", from || undefined);
                  filters.setFilter("dateTo", to || undefined);
                }}
              />
            ),
          },
        ]}
      />

      <div ref={tableAreaRef}>
        {showSkeleton && isMobile ? (
          <div className="rounded-xl border border-border-light bg-background-elevated overflow-hidden" aria-busy="true" aria-label="Loading reconciliation records">
            {Array.from({ length: SKELETON_ROW_COUNT }, (_, i) => <OrdersMobileSkeletonCard key={i} />)}
          </div>
        ) : (
          <ResponsiveTable
            columns={showSkeleton ? skeletonColumns : columns}
            dataSource={showSkeleton ? skeletonRows : data?.discrepancies ?? []}
            rowKey="_id"
            loading={false}
            onChange={(_p, _f, sorter) => {
              if (!Array.isArray(sorter) && sorter.order) {
                setSortField(sorter.columnKey as string);
                setSortOrder(sorter.order === "ascend" ? "asc" : "desc");
              } else {
                setSortField(undefined);
                setSortOrder(undefined);
              }
            }}
            pagination={{
              // Local state so the pager moves immediately while the next page loads
              current: page,
              pageSize,
              total: data?.pagination.total ?? 0,
              showSizeChanger: true,
              pageSizeOptions: [...PAGE_SIZE_OPTIONS],
              onChange: (p: number, size: number) => {
                if (size !== pageSize) {
                  setPageSize(size);
                  setPage(1);
                  try {
                    window.localStorage.setItem(PAGE_SIZE_STORAGE_KEY, String(size));
                  } catch { /* preference just won't persist */ }
                } else {
                  setPage(p);
                }
              },
              showTotal: (total: number, range: [number, number]) => `${range[0]}–${range[1]} of ${total}`,
            }}
            scroll={isMobile ? { x: 1050 } : { x: 1050, y: tableBodyHeight }}
            locale={{ emptyText: "No records found. Try adjusting your filters or search terms." }}
          />
        )}
      </div>

      <Modal title="Dispute Weight Difference" open={!!disputeTarget} onCancel={() => setDisputeTarget(null)} onOk={submitDispute} confirmLoading={disputeMutation.isPending} okText="Submit Dispute">
        <div className="space-y-3">
          <Input placeholder="Reason" value={reason} onChange={(e) => setReason(e.target.value)} />
          <Input.TextArea rows={4} placeholder="Comment or proof details" value={comment} onChange={(e) => setComment(e.target.value)} />
        </div>
      </Modal>
    </div>
  );
}
