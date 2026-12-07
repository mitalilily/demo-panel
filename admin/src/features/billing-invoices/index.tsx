import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Input, Tag, Tooltip, Button, Dropdown, message } from "antd";
import {
  FileText,
  Search,
  FilePlus2,
  Eye,
  FileDown,
  FileSpreadsheet,
  XCircle,
  MoreVertical,
} from "lucide-react";
import { useIsMobile } from "@/hooks/useIsMobile";
import PageHeader from "@/components/common/PageHeader";
import CollapsibleFilters from "@/components/common/CollapsibleFilters";
import ResponsiveTable, { type ResponsiveColumnsType } from "@/components/common/ResponsiveTable";
import { Skeleton, SkeletonBadge, SkeletonText, SkeletonListCard } from "@/components/common/Skeleton";
import { useDeferredFilters } from "@/hooks/useDeferredFilters";
import { useDebounce } from "@/hooks/useDebounce";
import { useAvailableHeight } from "@/hooks/useAvailableHeight";
import { DEFAULT_PAGE_SIZE } from "@/lib/config";
import { formatCurrency, formatDate } from "@/lib/utils";
import { useBillingInvoices, useVoidInvoice } from "./queries";
import { billingInvoicesApi } from "./api";
import type { BillingInvoiceItem, ListInvoicesParams } from "./types";
import StatementDrawer from "./components/StatementDrawer";
import GenerateInvoiceModal from "./components/GenerateInvoiceModal";

const statusColors: Record<string, string> = {
  generated: "blue",
  void: "default",
};

const PAGE_SIZE_STORAGE_KEY = "demopanel.admin.billingInvoices.pageSize";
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

export default function BillingInvoicesPage() {
  const isMobile = useIsMobile();
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(readStoredPageSize);
  const [sortField, setSortField] = useState<string | undefined>();
  const [sortOrder, setSortOrder] = useState<"asc" | "desc" | undefined>();

  const filters = useDeferredFilters(
    { search: "" as string },
    () => setPage(1),
  );

  const debouncedSearch = useDebounce(filters.applied.search, 400);

  const params: ListInvoicesParams = {
    search: debouncedSearch || undefined,
    page,
    limit: pageSize,
    sortField,
    sortOrder,
  };

  const { data, isLoading, isPlaceholderData } = useBillingInvoices(params);
  // Shimmer on first load and on every page/search/sort change; background refreshes stay silent
  const showSkeleton = isLoading || isPlaceholderData;
  const { ref: tableAreaRef, height: tableBodyHeight } = useAvailableHeight<HTMLDivElement>(
    TABLE_CHROME_HEIGHT,
    TABLE_ROW_HEIGHT * TABLE_MIN_VISIBLE_ROWS,
  );
  const invoices = data?.invoices ?? [];
  const pagination = data?.pagination;

  const [statementId, setStatementId] = useState<string | null>(null);
  const [generateOpen, setGenerateOpen] = useState(false);

  const voidInvoice = useVoidInvoice();

  function handleVoid(id: string) {
    voidInvoice.mutate(id, {
      onSuccess: () => message.success("Invoice voided"),
      onError: (err: any) => message.error(err?.response?.data?.error || "Cannot void invoice"),
    });
  }

  const columns: ResponsiveColumnsType<BillingInvoiceItem> = [
    {
      title: "Invoice #",
      key: "invoiceNumber",
      width: 160,
      render: (_, r) => (
        <button type="button" onClick={() => setStatementId(r._id)} className="text-left group">
          <span className="text-sm font-medium text-foreground group-hover:text-primary transition-colors">{r.invoiceNumber}</span>
        </button>
      ),
    },
    {
      title: "User",
      key: "user",
      width: 180,
      render: (_, r) => (
        <Link to={`/users-management/${r.userId}`} className="block min-w-0 group" onClick={(e) => e.stopPropagation()}>
          <div className="text-sm text-foreground truncate group-hover:text-primary transition-colors">{r.user?.email || "—"}</div>
          <div className="text-xs text-muted truncate">{r.user?.businessName || ""}</div>
          {r.user?.merchantId && (
            <div className="text-xs font-mono text-tertiary truncate">{r.user.merchantId}</div>
          )}
        </Link>
      ),
    },
    {
      title: "Period",
      key: "period",
      width: 220,
      mobileHidden: true,
      render: (_, r) => (
        <div className="flex items-center gap-1.5">
          <span className="text-xs font-medium px-1.5 py-0.5 rounded bg-surface-muted/50 text-muted border border-border-light/40">
            {formatDate(r.periodStart)}
          </span>
          <span className="text-muted/50">→</span>
          <span className="text-xs font-medium px-1.5 py-0.5 rounded bg-surface-muted/50 text-muted border border-border-light/40">
            {formatDate(r.periodEnd)}
          </span>
        </div>
      ),
    },
    {
      title: "Status",
      dataIndex: "status",
      key: "status",
      width: 100,
      render: (status: string) => (
        <Tag color={statusColors[status]} bordered={false} className="capitalize">
          {status}
        </Tag>
      ),
    },
    {
      title: "Orders",
      dataIndex: "orderCount",
      key: "orderCount",
      width: 80,
      align: "center",
      mobileHidden: true,
      render: (v: number) => <span className="text-sm tabular-nums text-muted">{v}</span>,
    },
    {
      title: "Total Amount",
      dataIndex: "totalAmount",
      key: "totalAmount",
      width: 130,
      align: "right",
      sorter: true,
      sortDirections: ["descend", "ascend"] as const,
      render: (v: number) => <span className="text-sm font-medium tabular-nums text-foreground">{formatCurrency(v)}</span>,
    },
    {
      title: "Actions",
      key: "actions",
      width: 120,
      align: "right",
      fixed: "right",
      mobileMenu: (r: BillingInvoiceItem) => [
        { key: "pdf", icon: <FileDown size={14} />, label: "Download PDF", onClick: () => billingInvoicesApi.downloadDoc(r._id, "pdf", r.invoiceNumber).catch((e: Error) => message.error(e.message || "Failed to download PDF")) },
        { key: "csv", icon: <FileSpreadsheet size={14} />, label: "Download CSV", onClick: () => billingInvoicesApi.downloadDoc(r._id, "csv", r.invoiceNumber).catch((e: Error) => message.error(e.message || "Failed to download CSV")) },
        { key: "d1", type: "divider" as const },
        { key: "view", icon: <Eye size={14} />, label: "View Details", onClick: () => setStatementId(r._id) },
        ...(r.status === "generated"
          ? [{ key: "void", icon: <XCircle size={14} />, label: "Void Invoice", onClick: () => handleVoid(r._id) }]
          : []),
      ],
      render: (_, r) => {
        const menuItems = r.status === "generated"
          ? [{ key: "void", icon: <XCircle size={14} />, label: "Void Invoice", onClick: () => handleVoid(r._id) }]
          : [];

        return (
          <div className="flex items-center justify-end gap-0.5">
            <Tooltip title="Download PDF">
              <button
                type="button"
                onClick={() => billingInvoicesApi.downloadDoc(r._id, "pdf", r.invoiceNumber).catch((e: Error) => message.error(e.message || "Failed to download PDF"))}
                className="p-1.5 rounded hover:bg-red-500/10 transition-colors text-red-400 hover:text-red-500"
              >
                <FileDown size={14} />
              </button>
            </Tooltip>
            <Tooltip title="Download CSV">
              <button
                type="button"
                onClick={() => billingInvoicesApi.downloadDoc(r._id, "csv", r.invoiceNumber).catch((e: Error) => message.error(e.message || "Failed to download CSV"))}
                className="p-1.5 rounded hover:bg-emerald-500/10 transition-colors text-emerald-400 hover:text-emerald-500"
              >
                <FileSpreadsheet size={14} />
              </button>
            </Tooltip>
            <Tooltip title="View Details">
              <button
                type="button"
                onClick={() => setStatementId(r._id)}
                className="p-1.5 rounded hover:bg-teal-500/10 transition-colors text-teal-400 hover:text-teal-500"
              >
                <Eye size={14} />
              </button>
            </Tooltip>
            {menuItems.length > 0 && (
              <Dropdown menu={{ items: menuItems }} trigger={["click"]} placement="bottomRight">
                <button
                  type="button"
                  className="p-1.5 rounded hover:bg-background transition-colors text-muted hover:text-foreground"
                >
                  <MoreVertical size={14} />
                </button>
              </Dropdown>
            )}
          </div>
        );
      },
    },
  ];

  // ── Shimmer placeholders (same columns/widths as the real table) ──
  const skeletonCells: Record<string, ReactNode> = {
    invoiceNumber: <Skeleton className="h-3.5 w-28 rounded" />,
    user: (
      <div className="space-y-1.5">
        <SkeletonText className="w-36" />
        <SkeletonText className="w-24" />
        <SkeletonText className="w-20 h-2.5" />
      </div>
    ),
    period: (
      <div className="flex items-center gap-1.5">
        <Skeleton className="h-5 w-20 rounded" />
        <Skeleton className="h-5 w-20 rounded" />
      </div>
    ),
    status: <SkeletonBadge className="h-5 w-20" />,
    orderCount: <SkeletonText className="w-8 mx-auto" />,
    totalAmount: <Skeleton className="h-3.5 w-20 rounded ml-auto" />,
    actions: (
      <div className="flex justify-end gap-1.5">
        <Skeleton className="h-6 w-6 rounded" />
        <Skeleton className="h-6 w-6 rounded" />
        <Skeleton className="h-6 w-6 rounded" />
      </div>
    ),
  };
  const skeletonColumns: ResponsiveColumnsType<BillingInvoiceItem> = columns.map((col) => ({
    ...col,
    sorter: undefined,
    mobileMenu: undefined,
    render: () => skeletonCells[String(col.key)] ?? <SkeletonText className="w-16" />,
  }));
  const skeletonRows = Array.from(
    { length: Math.min(pageSize, SKELETON_ROW_COUNT) },
    (_, i) => ({ _id: `skeleton-${i}` }) as BillingInvoiceItem,
  );

  const generateButton = (
    <Tooltip title="Generate Invoice">
      <Button
        type="primary"
        icon={<FilePlus2 size={16} />}
        onClick={() => setGenerateOpen(true)}
        aria-label="Generate Invoice"
      />
    </Tooltip>
  );

  return (
    <div className="space-y-4">
      <PageHeader
        icon={FileText}
        title="Billing Invoices"
        subtitle="Monthly invoices of charges deducted from seller wallets, issued automatically for the previous month at 11 AM on the 1st, or on demand"
        titleExtra={!isMobile ? generateButton : undefined}
        filters={
          <CollapsibleFilters
            activeCount={0}
            onApply={filters.apply}
            onClearAll={filters.clearAll}
            primary={[
              {
                key: "search",
                label: "Search",
                width: "260px",
                render: (
                  <Input
                    placeholder="Invoice #, email, business, merchant ID..."
                    prefix={<Search size={14} className="text-muted" />}
                    value={filters.draft.search}
                    onChange={(e) => filters.setFilter("search", e.target.value)}
                    allowClear
                    size="middle"
                  />
                ),
              },
            ]}
            extra={isMobile ? generateButton : undefined}
          />
        }
      />

      <div ref={tableAreaRef}>
      {showSkeleton && isMobile ? (
        <div className="rounded-xl border border-border-light bg-background-elevated overflow-hidden" aria-busy="true" aria-label="Loading invoices">
          {Array.from({ length: SKELETON_ROW_COUNT }, (_, i) => <SkeletonListCard key={i} />)}
        </div>
      ) : (
      <ResponsiveTable
        columns={showSkeleton ? skeletonColumns : columns}
        dataSource={showSkeleton ? skeletonRows : invoices}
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
          total: pagination?.total ?? 0,
          showTotal: (t, range) => `${range[0]}–${range[1]} of ${t}`,
          onChange: (p, ps) => {
            if (ps !== pageSize) {
              setPageSize(ps);
              setPage(1);
              try {
                window.localStorage.setItem(PAGE_SIZE_STORAGE_KEY, String(ps));
              } catch { /* preference just won't persist */ }
            } else {
              setPage(p);
            }
          },
          showSizeChanger: true,
          pageSizeOptions: PAGE_SIZE_VALUES,
        }}
        scroll={isMobile ? { x: 1100 } : { x: 1100, y: tableBodyHeight }}
        locale={{ emptyText: "No invoices found" }}
      />
      )}
      </div>

      <StatementDrawer
        open={!!statementId}
        onClose={() => setStatementId(null)}
        invoiceId={statementId}
      />

      <GenerateInvoiceModal
        open={generateOpen}
        onClose={() => setGenerateOpen(false)}
      />
    </div>
  );
}
