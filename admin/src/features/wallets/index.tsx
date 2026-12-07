import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Input, Tag, Tooltip } from "antd";
import {
  Wallet,
  IndianRupee,
  WalletCards,
  Search,
  ArrowUpDown,
  History,
  ArrowUpCircle,
  ArrowDownCircle,
} from "lucide-react";
import PageHeader from "@/components/common/PageHeader";
import CollapsibleFilters from "@/components/common/CollapsibleFilters";
import ResponsiveTable, { type ResponsiveColumnsType } from "@/components/common/ResponsiveTable";
import { Skeleton, SkeletonBadge, SkeletonText, SkeletonListCard } from "@/components/common/Skeleton";
import { useDeferredFilters } from "@/hooks/useDeferredFilters";
import { useIsMobile } from "@/hooks/useIsMobile";
import { useAvailableHeight } from "@/hooks/useAvailableHeight";
import { formatCurrency } from "@/lib/utils";
import { DEFAULT_PAGE_SIZE, PLAN_COLORS } from "@/lib/config";
import { useWallets } from "./queries";
import type { WalletListItem, ListWalletsParams } from "./types";
import AdjustWalletModal from "./components/AdjustWalletModal";
import TransactionsDrawer from "./components/TransactionsDrawer";

const PAGE_SIZE_STORAGE_KEY = "demopanel.admin.wallets.pageSize";
const PAGE_SIZE_VALUES = [10, 20, 50, 100];
// Table header + pagination bar + page bottom padding sit outside the scrolling rows
const TABLE_CHROME_HEIGHT = 150;
const TABLE_ROW_HEIGHT = 72;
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

export default function WalletsPage() {
  const isMobile = useIsMobile();
  const [params, setParams] = useState<ListWalletsParams>(() => ({
    page: 1,
    limit: readStoredPageSize(),
    sortBy: "createdAt",
    sortOrder: "desc",
  }));
  const pageSize = params.limit ?? DEFAULT_PAGE_SIZE;

  const filters = useDeferredFilters(
    { search: "" as string },
    () => setParams((p) => ({ ...p, page: 1 })),
  );

  // Modal/drawer state
  const [adjustTarget, setAdjustTarget] = useState<{ wallet: WalletListItem; type: "credit" | "debit" } | null>(null);
  const [txnTarget, setTxnTarget] = useState<WalletListItem | null>(null);

  const { data, isLoading, isPlaceholderData } = useWallets({ ...params, search: filters.applied.search || undefined });
  // Shimmer on first load and on every page/search/sort change; background refreshes stay silent
  const showSkeleton = isLoading || isPlaceholderData;
  const { ref: tableAreaRef, height: tableBodyHeight } = useAvailableHeight<HTMLDivElement>(
    TABLE_CHROME_HEIGHT,
    TABLE_ROW_HEIGHT * TABLE_MIN_VISIBLE_ROWS,
  );

  const wallets = data?.wallets ?? [];
  const stats = data?.stats;
  const pagination = data?.pagination;

  const columns: ResponsiveColumnsType<WalletListItem> = [
    {
      title: "User",
      key: "user",
      width: 220,
      render: (_, record) => {
        const displayName = record.userName || "—";
        const initials = displayName !== "—"
          ? displayName.split(" ").map((w) => w[0]).join("").toUpperCase().slice(0, 2)
          : "?";
        return (
          <Link to={`/users-management/${record.userId}`} className="flex items-center gap-2.5 group">
            <div className="w-8 h-8 rounded-full bg-primary-bg flex items-center justify-center text-xs font-semibold text-primary shrink-0">
              {initials}
            </div>
            <div className="min-w-0">
              <div className="text-sm font-medium text-foreground truncate group-hover:text-primary transition-colors">{displayName}</div>
              {record.merchantId && (
                <div className="text-xs font-mono text-tertiary truncate">{record.merchantId}</div>
              )}
              <div className="text-xs text-muted truncate">{record.userEmail || record.userPhone || "—"}</div>
            </div>
          </Link>
        );
      },
    },
    {
      title: "Business",
      dataIndex: "businessName",
      key: "businessName",
      width: 160,
      mobileHidden: true,
      render: (val: string | null) => (
        <span className="text-sm text-foreground">{val || "—"}</span>
      ),
    },
    {
      title: "Plan",
      dataIndex: "plan",
      key: "plan",
      width: 100,
      mobileHidden: true,
      render: (plan: string) => (
        <Tag color={PLAN_COLORS[plan] ?? "default"} bordered={false} className="capitalize">{plan}</Tag>
      ),
    },
    {
      title: "Balance",
      dataIndex: "balance",
      key: "balance",
      width: 140,
      align: "right",
      sorter: true,
      render: (balance: number) => (
        <span
          className={`text-sm font-bold tabular-nums ${balance > 0 ? "text-emerald-600" : balance === 0 ? "text-muted" : "text-red-600"}`}
        >
          {formatCurrency(balance)}
        </span>
      ),
    },
    {
      title: "Status",
      key: "status",
      width: 90,
      mobileHidden: true,
      render: (_, record) => (
        <Tag color={record.isActive ? "green" : "default"} bordered={false}>
          {record.isActive ? "Active" : "Inactive"}
        </Tag>
      ),
    },
    {
      title: "Action",
      key: "actions",
      width: 120,
      align: "right",
      fixed: "right",
      mobileMenu: (_: WalletListItem) => {
        const record = _ as WalletListItem;
        return [
          {
            key: "history",
            icon: <History size={14} />,
            label: "Transaction History",
            onClick: () => setTxnTarget(record),
          },
          { key: "d1", type: "divider" as const },
          {
            key: "credit",
            icon: <ArrowUpCircle size={14} />,
            label: "Credit Wallet",
            onClick: () => setAdjustTarget({ wallet: record, type: "credit" }),
          },
          {
            key: "debit",
            icon: <ArrowDownCircle size={14} />,
            label: "Debit Wallet",
            onClick: () => setAdjustTarget({ wallet: record, type: "debit" }),
          },
        ];
      },
      render: (_, record) => (
        <div className="flex items-center justify-end gap-1">
          <Tooltip title="Transaction History">
            <button
              type="button"
              onClick={() => setTxnTarget(record)}
              className="p-1.5 rounded hover:bg-background transition-colors text-muted hover:text-foreground"
            >
              <History size={15} />
            </button>
          </Tooltip>
          <Tooltip title="Credit">
            <button
              type="button"
              onClick={() => setAdjustTarget({ wallet: record, type: "credit" })}
              className="p-1.5 rounded hover:bg-background transition-colors text-muted hover:text-emerald-600"
            >
              <ArrowUpCircle size={15} />
            </button>
          </Tooltip>
          <Tooltip title="Debit">
            <button
              type="button"
              onClick={() => setAdjustTarget({ wallet: record, type: "debit" })}
              className="p-1.5 rounded hover:bg-background transition-colors text-muted hover:text-red-500"
            >
              <ArrowDownCircle size={15} />
            </button>
          </Tooltip>
        </div>
      ),
    },
  ];

  // ── Shimmer placeholders (same columns/widths as the real table) ──
  const skeletonCells: Record<string, ReactNode> = {
    user: (
      <div className="flex items-center gap-2.5">
        <Skeleton className="w-8 h-8 !rounded-full shrink-0" />
        <div className="space-y-1.5">
          <Skeleton className="h-3.5 w-28 rounded" />
          <SkeletonText className="w-20 h-2.5" />
          <SkeletonText className="w-32" />
        </div>
      </div>
    ),
    businessName: <SkeletonText className="w-28" />,
    plan: <SkeletonBadge className="h-5 w-14" />,
    balance: <Skeleton className="h-3.5 w-20 rounded ml-auto" />,
    status: <SkeletonBadge className="h-5 w-14" />,
    actions: (
      <div className="flex justify-end gap-1.5">
        <Skeleton className="h-6 w-6 rounded" />
        <Skeleton className="h-6 w-6 rounded" />
        <Skeleton className="h-6 w-6 rounded" />
      </div>
    ),
  };
  const skeletonColumns: ResponsiveColumnsType<WalletListItem> = columns.map((col) => ({
    ...col,
    sorter: undefined,
    mobileMenu: undefined,
    render: () => skeletonCells[String(col.key)] ?? <SkeletonText className="w-16" />,
  }));
  const skeletonRows = Array.from(
    { length: Math.min(pageSize, SKELETON_ROW_COUNT) },
    (_, i) => ({ id: `skeleton-${i}` }) as WalletListItem,
  );

  return (
    <div className="space-y-4">
      <PageHeader
        icon={Wallet}
        title="Wallet Management"
        subtitle="View and manage merchant wallets"
        stats={[
          {
            icon: WalletCards,
            iconColor: "text-blue-500",
            value: stats?.totalWallets ?? 0,
            label: "total wallets",
          },
          {
            icon: IndianRupee,
            iconColor: "text-green-500",
            value: stats?.totalBalance ?? 0,
            label: "total balance (₹)",
          },
          {
            icon: ArrowUpDown,
            iconColor: "text-amber-500",
            value: stats?.walletsWithBalance ?? 0,
            label: "with balance",
          },
        ]}
        filters={
          <CollapsibleFilters
            activeCount={0}
            onApply={filters.apply}
            onClearAll={filters.clearAll}
            primary={[
              {
                key: "search",
                label: "Search",
                width: "280px",
                // Pushes the filter group to the right end of the row
                alignEnd: true,
                render: (
                  <Input
                    placeholder="Search by name, email, phone, merchant ID..."
                    prefix={<Search size={14} className="text-muted" />}
                    value={filters.draft.search}
                    onChange={(e) => filters.setFilter("search", e.target.value)}
                    allowClear
                    className="w-full"
                    size="middle"
                  />
                ),
              },
            ]}
          />
        }
      />

      <div ref={tableAreaRef}>
      {showSkeleton && isMobile ? (
        <div className="rounded-xl border border-border-light bg-background-elevated overflow-hidden" aria-busy="true" aria-label="Loading wallets">
          {Array.from({ length: SKELETON_ROW_COUNT }, (_, i) => <SkeletonListCard key={i} />)}
        </div>
      ) : (
      <ResponsiveTable
        columns={showSkeleton ? skeletonColumns : columns}
        dataSource={showSkeleton ? skeletonRows : wallets}
        rowKey="id"
        loading={false}
        size="middle"
        pagination={{
          // Local state so the pager moves immediately while the next page loads
          current: params.page ?? 1,
          pageSize,
          total: pagination?.total ?? 0,
          showTotal: (t, range) => `${range[0]}–${range[1]} of ${t}`,
          onChange: (p, ps) => {
            if (ps !== pageSize) {
              setParams((prev) => ({ ...prev, page: 1, limit: ps }));
              try {
                window.localStorage.setItem(PAGE_SIZE_STORAGE_KEY, String(ps));
              } catch { /* preference just won't persist */ }
            } else {
              setParams((prev) => ({ ...prev, page: p }));
            }
          },
          showSizeChanger: true,
          pageSizeOptions: PAGE_SIZE_VALUES,
        }}
        onChange={(_p, _f, sorter: any) => {
          if (!Array.isArray(sorter) && sorter.order) {
            setParams((prev) => ({
              ...prev,
              sortBy: sorter.columnKey as ListWalletsParams["sortBy"],
              sortOrder: sorter.order === "ascend" ? "asc" : "desc",
            }));
          } else {
            setParams((prev) => ({
              ...prev,
              sortBy: "createdAt",
              sortOrder: "desc",
            }));
          }
        }}
        scroll={isMobile ? { x: 900 } : { x: 900, y: tableBodyHeight }}
        locale={{ emptyText: "No wallets found" }}
      />
      )}
      </div>

      <AdjustWalletModal
        open={!!adjustTarget}
        onClose={() => setAdjustTarget(null)}
        userId={adjustTarget?.wallet.userId ?? null}
        userName={adjustTarget?.wallet.userName ?? null}
        currentBalance={adjustTarget?.wallet.balance ?? 0}
        initialType={adjustTarget?.type ?? "credit"}
      />

      <TransactionsDrawer
        open={!!txnTarget}
        onClose={() => setTxnTarget(null)}
        userId={txnTarget?.userId ?? null}
        userName={txnTarget?.userName ?? null}
      />
    </div>
  );
}
