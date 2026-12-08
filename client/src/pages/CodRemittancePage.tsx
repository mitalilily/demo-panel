import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { motion } from "framer-motion";
import { Select, Tooltip } from "antd";
import { toast } from "sonner";
import {
  Banknote,
  IndianRupee,
  Clock,
  CheckCircle2,
  Hourglass,
  Download,
  FileSpreadsheet,
  TrendingUp,
  CalendarClock,
  Package,
  Plus,
  Minus,
  Copy,
  Check,
  Landmark,
  HandCoins,
  type LucideIcon,
} from "lucide-react";
import {
  ResponsiveTable,
  DateRangeFilter,
  Skeleton,
  SkeletonBadge,
  SkeletonText,
  OrdersMobileSkeletonCard,
} from "@/components/common";
import type { ResponsiveColumnsType } from "@/components/common";
import { useDeferredFilters } from "@/hooks/useDeferredFilters";
import { useIsMobile } from "@/hooks/useIsMobile";
import { useAvailableHeight } from "@/hooks/useAvailableHeight";
import { formatCourierDisplay, formatCurrency, formatDate } from "@/lib/utils";
import { useCodRemittanceStats, useCodRemittances } from "@/queries/useCodRemittance";
import { codRemittanceApi } from "@/lib/codRemittanceApi";
import type { CodSettlementItem } from "@/lib/codRemittanceApi";

const DEFAULT_PAGE_SIZE = 10;
const PAGE_SIZE_STORAGE_KEY = "demopanel.codRemittance.pageSize";
const PAGE_SIZE_OPTIONS = ["10", "20", "50", "100"] as const;
const PAGE_SIZE_VALUES = PAGE_SIZE_OPTIONS.map(Number);
// Table header + pagination bar + page bottom padding sit outside the scrolling rows
const TABLE_CHROME_HEIGHT = 150;
const TABLE_ROW_HEIGHT = 72;
const TABLE_MIN_VISIBLE_ROWS = 10;
const SKELETON_ROW_COUNT = 8;

type StatusDisplay = { label: string; className: string; icon: LucideIcon };

// Day-level settlement status
const GROUP_STATUS_DISPLAY: Record<string, StatusDisplay> = {
  pending: { label: "Processing", className: "bg-amber-500/10 text-amber-500", icon: Hourglass },
  partial: { label: "Partially Settled", className: "bg-blue-500/10 text-blue-500", icon: Clock },
  credited: { label: "Credited to Wallet", className: "bg-emerald-500/10 text-emerald-500", icon: CheckCircle2 },
  settled_bank: { label: "Settled with Bank", className: "bg-purple-500/10 text-purple-500", icon: Landmark },
  settled_advance: { label: "Advance Recovery", className: "bg-amber-500/10 text-amber-600", icon: Landmark },
  settled: { label: "Settled (Wallet + Bank)", className: "bg-teal-500/10 text-teal-500", icon: CheckCircle2 },
};

// Per-order remittance status
const ORDER_STATUS_DISPLAY: Record<string, StatusDisplay> = {
  pending: GROUP_STATUS_DISPLAY.pending,
  credited: GROUP_STATUS_DISPLAY.credited,
  settled_bank: GROUP_STATUS_DISPLAY.settled_bank,
  settled_advance: GROUP_STATUS_DISPLAY.settled_advance,
};

function readStoredPageSize(): number {
  try {
    const stored = Number(window.localStorage.getItem(PAGE_SIZE_STORAGE_KEY));
    return PAGE_SIZE_VALUES.includes(stored) ? stored : DEFAULT_PAGE_SIZE;
  } catch {
    return DEFAULT_PAGE_SIZE;
  }
}

type Filters = {
  [key: string]: unknown;
  status: string | undefined;
  dateFrom: string | undefined;
  dateTo: string | undefined;
};

const INITIAL_FILTERS: Filters = {
  status: undefined,
  dateFrom: undefined,
  dateTo: undefined,
};

function CopyableTransactionId({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = (e: React.MouseEvent) => {
    e.stopPropagation();
    navigator.clipboard.writeText(value);
    setCopied(true);
    toast.success("Transaction ID copied to clipboard");
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <Tooltip title={copied ? "Copied!" : "Click to copy"}>
      <button
        type="button"
        onClick={handleCopy}
        className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded border border-border-light bg-surface-muted/60 hover:bg-surface-muted text-xs font-mono font-medium text-foreground hover:border-primary/40 hover:text-primary transition-all max-w-[155px] group cursor-pointer text-left"
      >
        <span className="truncate">{value}</span>
        {copied ? (
          <Check size={12} className="text-emerald-500 shrink-0" />
        ) : (
          <Copy size={12} className="text-muted group-hover:text-primary shrink-0 opacity-70 group-hover:opacity-100" />
        )}
      </button>
    </Tooltip>
  );
}

// ── Stat Card ──

function StatCard({
  icon: Icon,
  iconBg,
  label,
  value,
  subtext,
  index,
}: {
  icon: typeof Banknote;
  iconBg: string;
  label: string;
  value: string;
  subtext?: string;
  index: number;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: index * 0.08, duration: 0.3 }}
      className="flex items-start sm:items-center gap-2 sm:gap-3 p-3 sm:p-4 rounded-xl border border-border-light bg-background-elevated"
    >
      <div className={`w-8 h-8 sm:w-10 sm:h-10 rounded-lg flex items-center justify-center shrink-0 ${iconBg}`}>
        <Icon size={16} className="text-white sm:hidden" />
        <Icon size={20} className="text-white hidden sm:block" />
      </div>
      <div className="min-w-0">
        <p className="text-xs sm:text-xs text-muted leading-tight">{label}</p>
        <p className="text-sm sm:text-lg font-bold text-foreground tabular-nums">{value}</p>
        {subtext && <p className="text-xs sm:text-xs text-muted">{subtext}</p>}
      </div>
    </motion.div>
  );
}

// ── Page ──

export function CodRemittancePage() {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(readStoredPageSize);
  const [sortField, setSortField] = useState<string | undefined>();
  const [sortOrder, setSortOrder] = useState<"asc" | "desc" | undefined>();

  const isMobile = useIsMobile();
  const { ref: tableAreaRef, height: tableBodyHeight } = useAvailableHeight<HTMLDivElement>(
    TABLE_CHROME_HEIGHT,
    TABLE_ROW_HEIGHT * TABLE_MIN_VISIBLE_ROWS,
  );

  const { draft, applied, commitFilter } = useDeferredFilters<Filters>(
    INITIAL_FILTERS,
    () => setPage(1),
  );

  const { data: stats, isLoading: statsLoading } = useCodRemittanceStats();
  const { data, isLoading, isPlaceholderData } = useCodRemittances({
    status: applied.status,
    dateFrom: applied.dateFrom,
    dateTo: applied.dateTo,
    page,
    limit: pageSize,
    sortField,
    sortOrder,
  });

  const settlements: CodSettlementItem[] = data?.settlements || data?.remittances || [];
  const pagination = data?.pagination;

  // Client-side CSV download for a single settlement row's orders
  const downloadRowCsv = (record: CodSettlementItem) => {
    const orders = record.orders || [];
    const rows = [
      ["Order Number", "AWB", "Courier", "Collected Date", "COD Amount", "Remittable Amount", "Status", "Credited At", "UTR Number", "Bank Settled At"],
      ...orders.map((o) => [
        o.orderNumber,
        o.awbNumber,
        o.courierPartner,
        o.collectedAt ? new Date(o.collectedAt).toISOString().slice(0, 10) : "",
        o.codAmount.toFixed(2),
        o.remittableAmount.toFixed(2),
        ORDER_STATUS_DISPLAY[o.status]?.label ?? o.status,
        o.creditedAt ? new Date(o.creditedAt).toISOString().slice(0, 10) : "",
        o.utrNumber || "",
        o.bankSettledAt ? new Date(o.bankSettledAt).toISOString().slice(0, 10) : "",
      ]),
    ];
    const csv = rows.map((r) => r.join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `orders-${record.collectedDateStr || record.settlementDate}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Main settlement columns (1 row per settlement date)
  const columns: ResponsiveColumnsType<CodSettlementItem> = [
    {
      title: "Collected",
      key: "collectedAt",
      width: 140,
      mobileTitle: true,
      sorter: true,
      sortDirections: ["ascend", "descend"] as const,
      render: (_: unknown, record: CodSettlementItem) => {
        const dateStr = record.collectedDateStr;
        if (!dateStr) return <span className="text-muted">—</span>;
        return (
          <div>
            <div className="text-sm font-medium text-foreground">{formatDate(dateStr)}</div>
            {record.settlementId && (
              <div className="text-xs font-mono text-primary font-medium tracking-tight mt-0.5" title={`Settlement ID: ${record.settlementId}`}>
                {record.settlementId}
              </div>
            )}
          </div>
        );
      },
    },
    {
      title: "Courier",
      dataIndex: "couriers",
      key: "courier",
      width: 135,
      render: (couriers: string[] | undefined, record) => {
        const list =
          couriers && couriers.length > 0
            ? couriers
            : [...new Set((record.orders || []).map((o) => o.courierPartner).filter(Boolean))];
        if (list.length === 0) return <span className="text-muted">—</span>;
        return (
          <div className="flex flex-wrap gap-1">
            {list.map((c) => (
              <span
                key={c}
                className="px-2 py-0.5 rounded text-xs font-medium bg-surface-muted border border-border-light text-foreground"
              >
                {formatCourierDisplay(c)}
              </span>
            ))}
          </div>
        );
      },
    },
    {
      title: "Total Orders",
      dataIndex: "ordersCount",
      key: "ordersCount",
      width: 110,
      align: "center",
      render: (v: number) => (
        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-primary/10 text-primary">
          <Package size={12} />
          {v} {v === 1 ? "order" : "orders"}
        </span>
      ),
    },
    {
      title: "COD Amount",
      dataIndex: "codAmount",
      key: "codAmount",
      width: 130,
      align: "right",
      sorter: true,
      sortDirections: ["ascend", "descend"] as const,
      render: (_, r) => {
        const amount = r.codAmount ?? r.codCollected ?? 0;
        return (
          <div className="text-right">
            <span className="text-xs tabular-nums text-foreground">
              {formatCurrency(amount)}
            </span>
          </div>
        );
      },
    },
    {
      title: "Remittable",
      dataIndex: "remittableAmount",
      key: "remittableAmount",
      width: 130,
      align: "right",
      sorter: true,
      sortDirections: ["ascend", "descend"] as const,
      render: (v: number) => (
        <span className="text-sm font-bold text-emerald-500 tabular-nums">{formatCurrency(v)}</span>
      ),
    },
    {
      title: "Status",
      dataIndex: "status",
      key: "status",
      width: 150,
      render: (status: string) => {
        const display = GROUP_STATUS_DISPLAY[status] ?? GROUP_STATUS_DISPLAY.pending;
        const Icon = display.icon;
        return (
          <Tooltip
            title={
              status === "settled_bank" || status === "settled"
                ? "Bank-settled amounts were paid directly to your bank account and are not added to your wallet."
                : status === "settled_advance"
                ? "This COD was used to recover a bank advance. The amount has been adjusted against your advance balance."
                : undefined
            }
          >
            <span
              className={`inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1 rounded-full ${display.className}`}
            >
              <Icon size={12} />
              {display.label}
            </span>
          </Tooltip>
        );
      },
    },
    {
      title: "Next Date",
      dataIndex: "settlementDate",
      key: "settlementDate",
      width: 125,
      render: (v: string) => (
        <div>
          <span className="text-xs text-muted">{formatDate(v)}</span>
        </div>
      ),
    },
    {
      title: "Settled At",
      dataIndex: "creditedAt",
      key: "creditedAt",
      width: 140,
      render: (v: string | null | undefined, record: CodSettlementItem) => {
        if (!v && !record.bankSettledAt) return <span className="text-muted text-xs">—</span>;
        return (
          <div className="space-y-0.5">
            {v && (
              <div className="text-sm text-emerald-500 font-medium" title="Credited to wallet">
                {formatDate(v)}
              </div>
            )}
            {record.bankSettledAt && (
              <div className="text-xs text-purple-500 font-medium" title="Settled with bank">
                Bank: {formatDate(record.bankSettledAt)}
              </div>
            )}
          </div>
        );
      },
    },
    {
      title: "Transaction ID",
      dataIndex: "utrNumber",
      key: "utrNumber",
      width: 165,
      render: (utrNumber: string | null | undefined, record: CodSettlementItem) => {
        const utr = utrNumber || record.orders?.find((o) => o.utrNumber)?.utrNumber;
        if (!utr) return <span className="text-muted text-xs">—</span>;
        return <CopyableTransactionId value={utr} />;
      },
    },
    {
      title: "",
      key: "actions",
      width: 50,
      align: "center" as const,
      mobileActions: true,
      render: (_: unknown, record: CodSettlementItem) => (
        <button
          onClick={(e) => { e.stopPropagation(); downloadRowCsv(record); }}
          title="Download order details for this row"
          className="w-7 h-7 flex items-center justify-center rounded-lg border border-border-light bg-background-elevated hover:bg-background hover:border-primary/40 hover:text-primary transition-all text-muted"
        >
          <Download size={13} />
        </button>
      ),
    },
  ];

  // Render underlying order breakdown for a settlement row
  function SettlementOrdersTable({
    record,
    onDownload,
  }: {
    record: CodSettlementItem;
    onDownload: () => void;
  }) {
    const [orderPage, setOrderPage] = useState(1);
    const pageSize = 10;
    const orders = record.orders || [];

    if (orders.length === 0) {
      return <div className="text-xs text-muted py-2">No underlying orders found.</div>;
    }

    const totalPages = Math.ceil(orders.length / pageSize);
    const currentOrders = orders.slice((orderPage - 1) * pageSize, orderPage * pageSize);

    return (
      <div className="p-3 sm:p-4 bg-surface-muted/60 rounded-xl border border-border-light my-2 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
          <div className="text-xs font-semibold text-foreground flex items-center gap-2">
            <span>Orders for Collected Date: {formatDate(record.collectedDateStr || record.settlementDate)}</span>
            <span className="text-muted font-normal">({orders.length} {orders.length === 1 ? "order" : "orders"})</span>
          </div>
          <div className="flex items-center gap-3">
            <div className="text-xs text-muted">
              Total COD: <span className="font-semibold text-foreground">{formatCurrency(record.codCollected)}</span>
            </div>
            <button
              onClick={onDownload}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold border border-border-light bg-background-elevated hover:bg-background transition-colors text-foreground"
            >
              <Download size={11} />
              Download Orders
            </button>
          </div>
        </div>

        <div className="rounded-lg border border-border-light bg-background-elevated overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-separate border-spacing-0 text-xs table-fixed min-w-[820px]">
              <colgroup>
                <col className="w-[18%]" />
                <col className="w-[15%]" />
                <col className="w-[13%]" />
                <col className="w-[12%]" />
                <col className="w-[11%]" />
                <col className="w-[11%]" />
                <col className="w-[10%]" />
                <col className="w-[10%]" />
              </colgroup>
              <thead>
                <tr className="bg-surface-muted/70">
                  <th className="py-2.5 px-3 text-left font-semibold text-muted border-b border-border-light text-xs tracking-wider uppercase">Order ID</th>
                  <th className="py-2.5 px-3 text-left font-semibold text-muted border-b border-border-light text-xs tracking-wider uppercase">AWB</th>
                  <th className="py-2.5 px-3 text-left font-semibold text-muted border-b border-border-light text-xs tracking-wider uppercase">Courier</th>
                  <th className="py-2.5 px-3 text-left font-semibold text-muted border-b border-border-light text-xs tracking-wider uppercase">Delivered Date</th>
                  <th className="py-2.5 px-3 text-right font-semibold text-muted border-b border-border-light text-xs tracking-wider uppercase">COD Amount</th>
                  <th className="py-2.5 px-3 text-right font-semibold text-muted border-b border-border-light text-xs tracking-wider uppercase">Remittable</th>
                  <th className="py-2.5 px-3 text-center font-semibold text-muted border-b border-border-light text-xs tracking-wider uppercase">Status</th>
                  <th className="py-2.5 px-3 text-left font-semibold text-muted border-b border-border-light text-xs tracking-wider uppercase">Transaction ID</th>
                </tr>
              </thead>
              <tbody>
                {currentOrders.map((o, idx) => (
                  <tr
                    key={o._id}
                    className={`hover:bg-primary-bg/25 transition-colors ${
                      idx !== currentOrders.length - 1 ? "border-b border-border-light" : ""
                    }`}
                  >
                    <td className="py-2.5 px-3 truncate border-b border-border-light">
                      <Link
                        to={`/orders/${o.orderId}`}
                        className="font-medium text-primary hover:underline"
                      >
                        {o.orderNumber}
                      </Link>
                    </td>
                    <td className="py-2.5 px-3 font-mono text-xs text-foreground truncate border-b border-border-light">
                      {o.awbNumber}
                    </td>
                    <td className="py-2.5 px-3 text-foreground truncate border-b border-border-light">
                      {formatCourierDisplay(o.courierPartner)}
                    </td>
                    <td className="py-2.5 px-3 text-muted border-b border-border-light">
                      {formatDate(o.deliveredDate || o.collectedAt || "")}
                    </td>
                    <td className="py-2.5 px-3 text-right font-semibold tabular-nums text-foreground border-b border-border-light">
                      {formatCurrency(o.codAmount)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-bold tabular-nums text-emerald-500 border-b border-border-light">
                      {formatCurrency(o.remittableAmount)}
                    </td>
                    <td className="py-2.5 px-3 text-center border-b border-border-light">
                      <Tooltip
                        title={
                          o.status === "settled_bank"
                            ? `Paid directly to your bank${o.bankSettledAt ? ` on ${formatDate(o.bankSettledAt)}` : ""} — not added to wallet`
                            : o.status === "settled_advance"
                            ? `Recovered against bank advance${o.bankSettledAt ? ` on ${formatDate(o.bankSettledAt)}` : ""} — not added to wallet`
                            : undefined
                        }
                      >
                        <span
                          className={`inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full ${
                            (ORDER_STATUS_DISPLAY[o.status] ?? ORDER_STATUS_DISPLAY.pending).className
                          }`}
                        >
                          {(ORDER_STATUS_DISPLAY[o.status] ?? ORDER_STATUS_DISPLAY.pending).label}
                        </span>
                      </Tooltip>
                    </td>
                    <td className="py-2.5 px-3 border-b border-border-light">
                      {o.utrNumber ? <CopyableTransactionId value={o.utrNumber} /> : <span className="text-muted text-xs">—</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {orders.length > pageSize && (
            <div className="flex flex-col sm:flex-row items-center justify-between gap-2 p-2.5 border-t border-border-light bg-surface-muted/30 text-xs text-muted">
              <div>
                Showing {(orderPage - 1) * pageSize + 1}–{Math.min(orderPage * pageSize, orders.length)} of {orders.length} orders
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={orderPage === 1}
                  onClick={() => setOrderPage((p) => Math.max(1, p - 1))}
                  className="px-2.5 py-1 rounded-md border border-border-light bg-background-elevated hover:bg-background disabled:opacity-40 disabled:cursor-not-allowed font-medium transition-colors text-foreground"
                >
                  Previous
                </button>
                <span className="px-2 py-1 font-medium text-foreground">
                  Page {orderPage} of {totalPages}
                </span>
                <button
                  type="button"
                  disabled={orderPage >= totalPages}
                  onClick={() => setOrderPage((p) => Math.min(totalPages, p + 1))}
                  className="px-2.5 py-1 rounded-md border border-border-light bg-background-elevated hover:bg-background disabled:opacity-40 disabled:cursor-not-allowed font-medium transition-colors text-foreground"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  const renderSettlementOrders = (record: CodSettlementItem) => {
    return <SettlementOrdersTable record={record} onDownload={() => downloadRowCsv(record)} />;
  };

  // ── Shimmer placeholders (same columns/widths as the real table) ──
  // First load and every page/filter/sort change; background refreshes stay silent
  const showSkeleton = isLoading || isPlaceholderData;

  const skeletonCells: Record<string, ReactNode> = {
    collectedAt: (
      <div className="space-y-1.5">
        <Skeleton className="h-3.5 w-24 rounded" />
        <SkeletonText className="w-32" />
      </div>
    ),
    courier: <Skeleton className="h-5 w-20 rounded-md" />,
    ordersCount: <SkeletonText className="w-8" />,
    codAmount: <Skeleton className="h-3.5 w-16 rounded" />,
    remittableAmount: <Skeleton className="h-3.5 w-16 rounded" />,
    status: <SkeletonBadge className="h-5 w-24" />,
    settlementDate: <SkeletonText className="w-20" />,
    creditedAt: <SkeletonText className="w-20" />,
    utrNumber: <SkeletonText className="w-24" />,
    actions: <Skeleton className="h-6 w-6 rounded" />,
  };

  const skeletonColumns: ResponsiveColumnsType<CodSettlementItem> = columns.map((col) => ({
    ...col,
    render: () => skeletonCells[String(col.key)] ?? <SkeletonText className="w-16" />,
  }));

  // No `orders`, so the expand toggle renders as an empty spacer on placeholder rows
  const skeletonRows = Array.from(
    { length: SKELETON_ROW_COUNT },
    (_, i) => ({ _id: `skeleton-${i}` }) as CodSettlementItem,
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl font-bold text-foreground">COD Remittance</h1>
          <p className="text-sm text-muted mt-0.5">
            Track your Cash-on-Delivery collections and settlements
          </p>
        </div>
        <Tooltip title="Export CSV">
          <button
            type="button"
            aria-label="Export CSV"
            onClick={() =>
              codRemittanceApi.exportSettlements({
                status: applied.status,
                dateFrom: applied.dateFrom,
                dateTo: applied.dateTo,
              })
            }
            className="inline-flex shrink-0 items-center justify-center w-10 h-10 rounded-xl text-foreground border border-border-light bg-background-elevated hover:bg-surface-muted hover:border-primary/40 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
          >
            <FileSpreadsheet className="w-[18px] h-[18px]" />
          </button>
        </Tooltip>
      </div>

      {/* Stats */}
      {statsLoading && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2 sm:gap-3" aria-busy="true" aria-label="Loading COD summary">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="flex items-start sm:items-center gap-2 sm:gap-3 p-3 sm:p-4 rounded-xl border border-border-light bg-background-elevated">
              <Skeleton className="w-8 h-8 sm:w-10 sm:h-10 rounded-lg shrink-0" />
              <div className="min-w-0 flex-1 space-y-1.5">
                <SkeletonText className="w-24" />
                <Skeleton className="h-4 sm:h-5 w-20 rounded" />
                <SkeletonText className="w-14" />
              </div>
            </div>
          ))}
        </div>
      )}
      {stats && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2 sm:gap-3">
          <StatCard
            icon={IndianRupee}
            iconBg="bg-purple-500"
            label="Remitted Till Date"
            value={formatCurrency(stats.remittedTillDate)}
            subtext={
              stats.bankSettledCount
                ? `${stats.remittedCount} orders to wallet · ${formatCurrency(stats.bankSettledAmount ?? 0)} settled with bank`
                : `${stats.remittedCount} orders`
            }
            index={0}
          />
          <StatCard
            icon={TrendingUp}
            iconBg="bg-gray-500"
            label="Last Remittance"
            value={formatCurrency(stats.lastRemittanceAmount)}
            index={1}
          />
          <StatCard
            icon={Clock}
            iconBg="bg-pink-500"
            label="Next Remittance (Expected)"
            value={formatCurrency(stats.pendingAmount)}
            subtext={`${stats.pendingCount} orders`}
            index={2}
          />
          <StatCard
            icon={CalendarClock}
            iconBg="bg-orange-500"
            label="COD Payout Cycle"
            value={stats.payoutPreference?.cycle?.name || "D+7"}
            subtext={stats.payoutPreference?.cycle?.daysAfterDelivery
              ? `${stats.payoutPreference.cycle.daysAfterDelivery} days after collection`
              : "Admin managed"}
            index={3}
          />
          {(stats.bankAdvance ?? 0) > 0 && (
            <StatCard
              icon={HandCoins}
              iconBg="bg-cyan-600"
              label="Bank Advance"
              value={formatCurrency(stats.bankAdvance ?? 0)}
              subtext="Outstanding advance from SearchCraft"
              index={4}
            />
          )}
        </div>
      )}

      {/* Filters — right-aligned; both apply immediately on every screen size */}
      <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-end sm:justify-end gap-3">
        <div className="space-y-1 w-full sm:w-[180px]">
          <label className="text-xs font-medium text-muted">Status</label>
          <Select
            allowClear
            placeholder="All statuses"
            value={draft.status}
            onChange={(v) => commitFilter("status", v || undefined)}
            className="w-full"
            size="middle"
            options={[
              { label: "Processing", value: "pending" },
              { label: "Credited to Wallet", value: "credited" },
              { label: "Settled with Bank", value: "settled_bank" },
            ]}
          />
        </div>
        <div className="space-y-1 w-full sm:w-[380px]">
          <label className="text-xs font-medium text-muted">Date range</label>
          <DateRangeFilter
            allowAllTime
            from={draft.dateFrom ?? ""}
            to={draft.dateTo ?? ""}
            onChange={(from, to) => {
              commitFilter("dateFrom", from || undefined);
              commitFilter("dateTo", to || undefined);
            }}
          />
        </div>
      </div>

      {/* Table */}
      <div ref={tableAreaRef}>
      {showSkeleton && isMobile ? (
        <div className="rounded-xl border border-border-light bg-background-elevated overflow-hidden" aria-busy="true" aria-label="Loading COD remittances">
          {Array.from({ length: SKELETON_ROW_COUNT }, (_, i) => <OrdersMobileSkeletonCard key={i} />)}
        </div>
      ) : (
      <ResponsiveTable
        columns={showSkeleton ? skeletonColumns : columns}
        dataSource={showSkeleton ? skeletonRows : settlements}
        rowKey="_id"
        loading={false}
        size="middle"
        expandable={{
          expandedRowRender: renderSettlementOrders,
          rowExpandable: (record) => Boolean(record.orders && record.orders.length > 0),
          expandIcon: ({ expanded, onExpand, record }) => {
            if (!record.orders || record.orders.length === 0) {
              return <span className="inline-block w-5" />;
            }
            return (
              <button
                type="button"
                onClick={(e) => onExpand(record, e)}
                className={`w-5 h-5 flex items-center justify-center rounded border transition-colors ${
                  expanded
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-border-light bg-background-elevated text-muted hover:border-primary hover:text-primary"
                }`}
                title={expanded ? "Collapse orders" : "Expand orders"}
                aria-label={expanded ? "Collapse orders" : "Expand orders"}
              >
                {expanded ? <Minus size={11} strokeWidth={2.5} /> : <Plus size={11} strokeWidth={2.5} />}
              </button>
            );
          },
        }}
        onChange={(_p, _f, sorter) => {
          const SORTABLE_KEYS = ["collectedAt", "codAmount", "remittableAmount"];
          if (!Array.isArray(sorter) && sorter.columnKey && SORTABLE_KEYS.includes(sorter.columnKey as string)) {
            if (sorter.order) {
              setSortField(sorter.columnKey as string);
              setSortOrder(sorter.order === "ascend" ? "asc" : "desc");
            } else {
              setSortField(undefined);
              setSortOrder(undefined);
            }
          }
        }}
        pagination={
          pagination
            ? {
                // Local state so the pager moves immediately while the next page loads
                current: page,
                pageSize,
                total: pagination.total,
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
                showTotal: (total: number, range: [number, number]) =>
                  `${range[0]}–${range[1]} of ${total}`,
              }
            : false
        }
        scroll={isMobile ? { x: 1120 } : { x: 1120, y: tableBodyHeight }}
        locale={{ emptyText: "No COD remittances yet" }}
      />
      )}
      </div>
    </div>
  );
}
