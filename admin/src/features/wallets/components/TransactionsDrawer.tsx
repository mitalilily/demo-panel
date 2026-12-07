import { useState, type ReactNode } from "react";
import { Drawer, Tag, Select } from "antd";
import { TrendingUp, TrendingDown } from "lucide-react";
import ResponsiveTable, { type ResponsiveColumnsType } from "@/components/common/ResponsiveTable";
import { Skeleton, SkeletonBadge, SkeletonText, SkeletonListCard } from "@/components/common/Skeleton";
import { DateRangeFilter, toDateBounds } from "@/components/common/DateRangeFilter";
import { useIsMobile } from "@/hooks/useIsMobile";
import { useAvailableHeight } from "@/hooks/useAvailableHeight";
import { formatCurrency } from "@/lib/utils";
import { useWalletTransactions } from "../queries";
import type { WalletTransaction } from "../types";
import dayjs from "dayjs";

interface Props {
  open: boolean;
  onClose: () => void;
  userId: string | null;
  userName: string | null;
}

const PAGE_SIZE_VALUES = [10, 20, 50, 100];
const DEFAULT_PAGE_SIZE = 20;
// Table header + pagination bar + drawer bottom padding sit outside the scrolling rows
const TABLE_CHROME_HEIGHT = 120;
const TABLE_MIN_BODY_HEIGHT = 300;
const SKELETON_ROW_COUNT = 8;

export default function TransactionsDrawer({
  open,
  onClose,
  userId,
  userName,
}: Props) {
  return (
    <Drawer
      title={`Transactions — ${userName ?? "User"}`}
      open={open}
      onClose={onClose}
      width={800}
      destroyOnClose
    >
      {/* Mounted only while open, so filters reset and the scroll area measures the drawer */}
      {userId && <TransactionsContent userId={userId} />}
    </Drawer>
  );
}

function TransactionsContent({ userId }: { userId: string }) {
  const isMobile = useIsMobile();
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const [type, setType] = useState<"credit" | "debit" | undefined>();
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");

  const { data, isLoading, isPlaceholderData } = useWalletTransactions({
    userId,
    type,
    ...toDateBounds(dateFrom, dateTo),
    page,
    limit: pageSize,
  });
  // Shimmer on first load and on every page/filter change
  const showSkeleton = isLoading || isPlaceholderData;
  const { ref: tableAreaRef, height: tableBodyHeight } = useAvailableHeight<HTMLDivElement>(
    TABLE_CHROME_HEIGHT,
    TABLE_MIN_BODY_HEIGHT,
  );

  const columns: ResponsiveColumnsType<WalletTransaction> = [
    {
      title: "Date",
      dataIndex: "createdAt",
      key: "createdAt",
      width: 160,
      render: (val: string) => (
        <span className="text-xs text-muted">
          {dayjs(val).format("DD MMM YYYY, hh:mm A")}
        </span>
      ),
    },
    {
      title: "Type",
      dataIndex: "type",
      key: "type",
      width: 80,
      render: (t: string) => (
        <Tag color={t === "credit" ? "green" : "red"}>
          {t === "credit" ? "+ Credit" : "− Debit"}
        </Tag>
      ),
    },
    {
      title: "Amount",
      dataIndex: "amount",
      key: "amount",
      width: 120,
      align: "right",
      render: (amt: number, record) => (
        <span
          className={`text-sm font-medium ${record.type === "credit" ? "text-green-600" : "text-red-600"}`}
        >
          {record.type === "credit" ? "+" : "−"}₹
          {amt.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
        </span>
      ),
    },
    {
      title: "Reason",
      dataIndex: "reason",
      key: "reason",
      render: (reason: string) => (
        <span className="text-sm text-foreground">{reason}</span>
      ),
    },
    {
      title: "Ref",
      dataIndex: "ref",
      key: "ref",
      width: 140,
      render: (ref: string) =>
        ref ? (
          <span className="text-xs text-muted font-mono">{ref}</span>
        ) : (
          <span className="text-xs text-muted">—</span>
        ),
    },
  ];

  // ── Shimmer placeholders (same columns/widths as the real table) ──
  const skeletonCells: Record<string, ReactNode> = {
    createdAt: <SkeletonText className="w-32" />,
    type: <SkeletonBadge className="h-5 w-16" />,
    amount: <Skeleton className="h-3.5 w-20 rounded ml-auto" />,
    reason: <SkeletonText className="w-48" />,
    ref: <SkeletonText className="w-24" />,
  };
  const skeletonColumns: ResponsiveColumnsType<WalletTransaction> = columns.map((col) => ({
    ...col,
    render: () => skeletonCells[String(col.key)] ?? <SkeletonText className="w-16" />,
  }));
  const skeletonRows = Array.from(
    { length: Math.min(pageSize, SKELETON_ROW_COUNT) },
    (_, i) => ({ _id: `skeleton-${i}` }) as WalletTransaction,
  );

  const stats = data?.stats;

  return (
    <>
      {/* Credit / Debit summary */}
      <div className="grid grid-cols-2 gap-3 mb-4">
        <div className="flex items-center gap-2.5 rounded-lg border border-border-light bg-background-elevated px-4 py-3">
          <div className="flex-shrink-0 w-8 h-8 rounded-full bg-emerald-100 dark:bg-emerald-950 flex items-center justify-center">
            <TrendingUp size={15} className="text-emerald-600" />
          </div>
          <div className="min-w-0">
            <div className="text-xs text-muted">Seller paid to us</div>
            <div className="text-sm font-semibold text-emerald-600 tabular-nums">
              {showSkeleton ? <Skeleton className="h-3.5 w-20 rounded" /> : formatCurrency(stats?.totalCredits ?? 0)}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2.5 rounded-lg border border-border-light bg-background-elevated px-4 py-3">
          <div className="flex-shrink-0 w-8 h-8 rounded-full bg-red-100 dark:bg-red-950 flex items-center justify-center">
            <TrendingDown size={15} className="text-red-500" />
          </div>
          <div className="min-w-0">
            <div className="text-xs text-muted">We charged (debits)</div>
            <div className="text-sm font-semibold text-red-500 tabular-nums">
              {showSkeleton ? <Skeleton className="h-3.5 w-20 rounded" /> : formatCurrency(stats?.totalDebits ?? 0)}
            </div>
          </div>
        </div>
      </div>

      {/* Filters — same date range picker as the list pages, right-aligned */}
      <div className="flex flex-wrap items-center justify-end gap-3 mb-4">
        <Select
          placeholder="All types"
          allowClear
          style={{ width: 140 }}
          value={type}
          onChange={(val) => {
            setType(val);
            setPage(1);
          }}
          options={[
            { label: "Credit", value: "credit" },
            { label: "Debit", value: "debit" },
          ]}
        />
        <DateRangeFilter
          allowAllTime
          from={dateFrom}
          to={dateTo}
          onChange={(from, to) => {
            setDateFrom(from);
            setDateTo(to);
            setPage(1);
          }}
          className="w-full sm:w-[360px]"
        />
      </div>

      <div ref={tableAreaRef}>
        {showSkeleton && isMobile ? (
          <div className="rounded-xl border border-border-light bg-background-elevated overflow-hidden" aria-busy="true" aria-label="Loading transactions">
            {Array.from({ length: SKELETON_ROW_COUNT }, (_, i) => <SkeletonListCard key={i} />)}
          </div>
        ) : (
          <ResponsiveTable
            columns={showSkeleton ? skeletonColumns : columns}
            dataSource={showSkeleton ? skeletonRows : data?.transactions ?? []}
            rowKey="_id"
            loading={false}
            size="small"
            pagination={{
              // Local state so the pager moves immediately while the next page loads
              current: page,
              pageSize,
              total: data?.pagination.total ?? 0,
              showTotal: (t: number, range: [number, number]) => `${range[0]}–${range[1]} of ${t}`,
              onChange: (p: number, size: number) => {
                if (size !== pageSize) {
                  setPageSize(size);
                  setPage(1);
                } else {
                  setPage(p);
                }
              },
              showSizeChanger: true,
              pageSizeOptions: PAGE_SIZE_VALUES,
            }}
            scroll={isMobile ? { x: 700 } : { x: 700, y: tableBodyHeight }}
            locale={{ emptyText: "No transactions found" }}
          />
        )}
      </div>
    </>
  );
}
