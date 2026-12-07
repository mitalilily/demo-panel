import { useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { Tag, Input, Select, Modal, Button } from "antd";
import { RotateCcw, Search, ArrowRight } from "lucide-react";
import PageHeader from "@/components/common/PageHeader";
import ResponsiveTable, { type ResponsiveColumnsType } from "@/components/common/ResponsiveTable";
import { Skeleton, SkeletonBadge, SkeletonText, SkeletonListCard } from "@/components/common/Skeleton";
import { useRtoOrders, useUpdateRtoPhase } from "@/features/orders/queries";
import { formatCurrency } from "@/lib/utils";
import { useDebounce } from "@/hooks/useDebounce";
import { useIsMobile } from "@/hooks/useIsMobile";
import { useAvailableHeight } from "@/hooks/useAvailableHeight";
import { DEFAULT_PAGE_SIZE } from "@/lib/config";
import type { OrderListItem } from "@/features/orders/types";

const PAGE_SIZE_STORAGE_KEY = "demopanel.admin.rto.pageSize";
const PAGE_SIZE_VALUES = [10, 20, 50, 100];
// Table header + pagination bar + page bottom padding sit outside the scrolling rows
const TABLE_CHROME_HEIGHT = 150;
const TABLE_ROW_HEIGHT = 60;
const TABLE_MIN_VISIBLE_ROWS = 10;
const SKELETON_ROW_COUNT = 8;

function readStoredPageSize(): number {
  try {
    const stored = Number(window.localStorage.getItem(PAGE_SIZE_STORAGE_KEY));
    return PAGE_SIZE_VALUES.includes(stored) ? stored : DEFAULT_PAGE_SIZE;
  } catch {
    return DEFAULT_PAGE_SIZE;
  }
}

const RTO_PHASE_OPTIONS = [
  { value: "", label: "All Phases" },
  { value: "initiated", label: "Initiated" },
  { value: "in_transit", label: "In Transit" },
  { value: "delivered", label: "Delivered" },
];

const PHASE_COLORS: Record<string, string> = {
  initiated: "orange",
  in_transit: "purple",
  delivered: "red",
};

export default function RtoPage() {
  const navigate = useNavigate();
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(readStoredPageSize);
  const [search, setSearch] = useState("");
  const [rtoPhase, setRtoPhase] = useState("");
  const [sortField, setSortField] = useState<string | undefined>();
  const [sortOrder, setSortOrder] = useState<"asc" | "desc" | undefined>();
  const debouncedSearch = useDebounce(search);
  const { data, isLoading, isPlaceholderData } = useRtoOrders({ page, limit: pageSize, search: debouncedSearch, rtoPhase: rtoPhase || undefined, sortField, sortOrder });
  // Shimmer on first load and on every page/filter/sort change; background refreshes stay silent
  const showSkeleton = isLoading || isPlaceholderData;
  const isMobile = useIsMobile();
  const { ref: tableAreaRef, height: tableBodyHeight } = useAvailableHeight<HTMLDivElement>(
    TABLE_CHROME_HEIGHT,
    TABLE_ROW_HEIGHT * TABLE_MIN_VISIBLE_ROWS,
  );

  const [phaseTarget, setPhaseTarget] = useState<{ order: OrderListItem; nextPhase: string } | null>(null);
  const [phaseRemarks, setPhaseRemarks] = useState("");
  const [rtoCharges, setRtoCharges] = useState<number | null>(null);
  const updatePhase = useUpdateRtoPhase();

  const handlePhaseUpdate = () => {
    if (!phaseTarget) return;
    updatePhase.mutate(
      {
        id: phaseTarget.order._id,
        phase: phaseTarget.nextPhase as "initiated" | "in_transit" | "delivered",
        remarks: phaseRemarks,
        rtoCharges: rtoCharges ?? undefined,
      },
      { onSuccess: () => { setPhaseTarget(null); setPhaseRemarks(""); setRtoCharges(null); } },
    );
  };

  const getNextPhase = (order: OrderListItem): string | null => {
    const status = order.status;
    if (status === "rto_initiated") return "in_transit";
    if (status === "rto_in_transit") return "delivered";
    return null;
  };

  const columns: ResponsiveColumnsType<OrderListItem> = [
    {
      title: "Order ID",
      dataIndex: "orderId",
      key: "orderId",
      width: 140,
      mobileTitle: true,
      render: (val: string) => <span className="font-mono text-xs font-semibold">{val}</span>,
    },
    { title: "AWB", dataIndex: "awb", key: "awb", width: 160, render: (val: string) => <span className="font-mono text-xs">{val}</span> },
    {
      title: "RTO Phase",
      key: "rtoPhase",
      width: 130,
      render: (_: unknown, r: any) => {
        const phase = r.rtoStatus || "initiated";
        return <Tag color={PHASE_COLORS[phase]}>{phase === "initiated" ? "Initiated" : phase === "in_transit" ? "In Transit" : "Delivered"}</Tag>;
      },
    },
    {
      title: "Customer",
      key: "customer",
      width: 160,
      render: (_: unknown, r: OrderListItem) => r.deliveryAddress?.contactName || "—",
    },
    { title: "Courier", dataIndex: "serviceProvider", key: "sp", width: 120 },
    {
      title: "Amount",
      dataIndex: "orderAmount",
      key: "amount",
      width: 100,
      sorter: true,
      sortDirections: ["descend", "ascend"] as const,
      render: (val: number) => formatCurrency(val),
    },
    {
      title: "Actions",
      key: "actions",
      align: "right" as const,
      width: 150,
      mobileActions: true,
      render: (_: unknown, record: OrderListItem) => {
        const next = getNextPhase(record);
        if (!next) return <Tag color="default">Completed</Tag>;
        return (
          <Button
            size="small"
            type="primary"
            icon={<ArrowRight size={14} />}
            onClick={(e: React.MouseEvent) => { e.stopPropagation(); setPhaseTarget({ order: record, nextPhase: next }); }}
          >
            Move to {next === "in_transit" ? "In Transit" : "Delivered"}
          </Button>
        );
      },
    },
  ];

  // ── Shimmer placeholders (same columns/widths as the real table) ──
  const skeletonCells: Record<string, ReactNode> = {
    orderId: <Skeleton className="h-3.5 w-28 rounded" />,
    awb: <SkeletonText className="w-32" />,
    rtoPhase: <SkeletonBadge className="h-5 w-20" />,
    customer: <SkeletonText className="w-28" />,
    sp: <SkeletonText className="w-20" />,
    amount: <Skeleton className="h-3.5 w-16 rounded" />,
    actions: <Skeleton className="h-6 w-32 rounded ml-auto" />,
  };
  const skeletonColumns: ResponsiveColumnsType<OrderListItem> = columns.map((col) => ({
    ...col,
    render: () => skeletonCells[String(col.key)] ?? <SkeletonText className="w-16" />,
  }));
  const skeletonRows = Array.from(
    { length: Math.min(pageSize, SKELETON_ROW_COUNT) },
    (_, i) => ({ _id: `skeleton-${i}` }) as OrderListItem,
  );

  return (
    <div className="space-y-5">
      <PageHeader
        icon={RotateCcw}
        title="RTO Management"
        subtitle="Return to origin — track and manage returned shipments"
        stats={[
          { label: "Total RTO", value: data?.total ?? 0, icon: RotateCcw, iconColor: "text-orange-500" },
        ]}
      />

      <div className="flex items-center gap-3 px-1">
        <Input
          placeholder="Search by order ID, AWB, customer..."
          prefix={<Search size={16} className="text-muted-foreground" />}
          value={search}
          onChange={(e) => { setSearch(e.target.value); setPage(1); }}
          className="max-w-xs"
          allowClear
        />
        <Select
          value={rtoPhase}
          onChange={(val) => { setRtoPhase(val); setPage(1); }}
          options={RTO_PHASE_OPTIONS}
          className="w-40"
        />
      </div>

      <div ref={tableAreaRef}>
      {showSkeleton && isMobile ? (
        <div className="rounded-xl border border-border-light bg-background-elevated overflow-hidden" aria-busy="true" aria-label="Loading RTO orders">
          {Array.from({ length: SKELETON_ROW_COUNT }, (_, i) => <SkeletonListCard key={i} />)}
        </div>
      ) : (
      <ResponsiveTable
        columns={showSkeleton ? skeletonColumns : columns}
        dataSource={showSkeleton ? skeletonRows : data?.orders ?? []}
        rowKey="_id"
        loading={false}
        size="middle"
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
          total: data?.total ?? 0,
          onChange: (p, size) => {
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
          showSizeChanger: true,
          pageSizeOptions: PAGE_SIZE_VALUES,
          showTotal: (total, range) => `${range[0]}–${range[1]} of ${total}`,
        }}
        locale={{ emptyText: "No RTO orders found" }}
        scroll={isMobile ? { x: 1000 } : { x: 1000, y: tableBodyHeight }}
        onRow={(record) => (showSkeleton ? {} : {
          onClick: () => navigate(`/orders/${record._id}`),
          className: "cursor-pointer",
        })}
      />
      )}
      </div>

      {/* Phase Update Modal */}
      <Modal
        title={`Update RTO Phase → ${phaseTarget?.nextPhase === "in_transit" ? "In Transit" : "Delivered"}`}
        open={!!phaseTarget}
        onCancel={() => { setPhaseTarget(null); setPhaseRemarks(""); setRtoCharges(null); }}
        onOk={handlePhaseUpdate}
        confirmLoading={updatePhase.isPending}
        okText="Update Phase"
      >
        <div className="space-y-3 py-2">
          <div className="text-sm text-muted-foreground">
            Order: <span className="font-mono font-semibold">{phaseTarget?.order?.orderId}</span> — AWB: <span className="font-mono">{phaseTarget?.order?.awb}</span>
          </div>
          <Input.TextArea
            placeholder="Remarks (optional)"
            value={phaseRemarks}
            onChange={(e) => setPhaseRemarks(e.target.value)}
            rows={2}
          />
          {phaseTarget?.nextPhase === "delivered" && (
            <div className="rounded-md border border-green-200 bg-green-50 p-3 text-sm text-green-700">
              Package will be marked as returned to origin.
            </div>
          )}
        </div>
      </Modal>
    </div>
  );
}
