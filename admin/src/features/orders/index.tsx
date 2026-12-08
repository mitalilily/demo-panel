import { useState, type ReactNode } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Tag, Input, Select, Tooltip, Button, message } from "antd";
import { downloadResponse } from "@/features/operations/shared";
import {
  Package,
  Search,
  MapPin,
  Truck,
  CheckCircle2,
  PackageX,
  RotateCcw,
  IndianRupee,
  FileSpreadsheet,
  Plus,
} from "lucide-react";
import { Skeleton, SkeletonBadge, SkeletonText, SkeletonListCard } from "@/components/common/Skeleton";
import { useIsMobile } from "@/hooks/useIsMobile";
import { useAvailableHeight } from "@/hooks/useAvailableHeight";
import { DateRangeFilter } from "@/components/common/DateRangeFilter";
import ServiceProviderBadge from "@/components/common/ServiceProviderBadge";
import PageHeader from "@/components/common/PageHeader";
import CollapsibleFilters from "@/components/common/CollapsibleFilters";
import { CopyButton } from "@/components/common/CopyButton";
import ResponsiveTable, { type ResponsiveColumnsType } from "@/components/common/ResponsiveTable";
import { formatCurrency, formatDate, exportToCsv } from "@/lib/utils";
import { useDebounce } from "@/hooks/useDebounce";
import { useDeferredFilters } from "@/hooks/useDeferredFilters";
import { DEFAULT_PAGE_SIZE } from "@/lib/config";
import { useAdminOrders } from "./queries";
import { useUsers } from "@/features/users/queries";
import type { OrderListItem, OrderStatus } from "./types";
import { STATUS_CONFIG, STATUS_OPTIONS } from "./config";

const PAGE_SIZE_STORAGE_KEY = "demopanel.admin.orders.pageSize";
const PAGE_SIZE_VALUES = [10, 20, 50, 100];
// Table header + pagination bar + page bottom padding sit outside the scrolling rows
const TABLE_CHROME_HEIGHT = 150;
const TABLE_ROW_HEIGHT = 78;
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

// ── Shimmer placeholders (same columns/widths as the real table) ──
const skeletonCells: Record<string, ReactNode> = {
  order: (
    <div className="space-y-1.5">
      <Skeleton className="h-3.5 w-32 rounded" />
      <SkeletonText className="w-24" />
      <SkeletonText className="w-16" />
    </div>
  ),
  status: <SkeletonBadge className="h-5 w-20" />,
  type: (
    <div className="flex gap-1">
      <Skeleton className="h-5 w-9 rounded" />
      <Skeleton className="h-5 w-10 rounded" />
    </div>
  ),
  destination: <SkeletonText className="w-28" />,
  serviceProvider: <Skeleton className="h-5 w-24 rounded-md" />,
  awb: <SkeletonText className="w-28" />,
  charge: <Skeleton className="h-3.5 w-14 rounded ml-auto" />,
  createdAt: <SkeletonText className="w-20" />,
};

export default function OrdersPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(readStoredPageSize);
  const [documentRows, setDocumentRows] = useState<OrderListItem[]>([]);
  const [documentsBusy, setDocumentsBusy] = useState(false);
  const [sortField, setSortField] = useState<string | undefined>();
  const [sortOrder, setSortOrder] = useState<"asc" | "desc" | undefined>();

  const filters = useDeferredFilters(
    {
      search: (searchParams.get("search") || "") as string,
      status: (searchParams.get("status") || undefined) as string | undefined,
      orderType: undefined as string | undefined,
      paymentType: undefined as string | undefined,
      userId: undefined as string | undefined,
      dateFrom: undefined as string | undefined,
      dateTo: undefined as string | undefined,
    },
    () => setPage(1),
  );
  const debouncedSearch = useDebounce(filters.applied.search);

  const { data: usersData } = useUsers({ limit: 500 });
  const userOptions = (usersData?.users ?? []).map((u) => ({
    label: [u.merchantId, u.businessName || u.name || u.email || u.phone || u.id].filter(Boolean).join(" - "),
    value: u.id,
  }));

  const { data, isLoading, isPlaceholderData } = useAdminOrders(
    {
      search: debouncedSearch || undefined,
      status: filters.applied.status,
      orderType: filters.applied.orderType,
      paymentType: filters.applied.paymentType,
      userId: filters.applied.userId,
      dateFrom: filters.applied.dateFrom,
      dateTo: filters.applied.dateTo,
      page,
      limit: pageSize,
      sortField,
      sortOrder,
    },
    { keepPrevious: true },
  );
  // Shimmer on first load and on every page/filter/sort change; background refreshes stay silent
  const showSkeleton = isLoading || isPlaceholderData;

  const isMobile = useIsMobile();
  const { ref: tableAreaRef, height: tableBodyHeight } = useAvailableHeight<HTMLDivElement>(
    TABLE_CHROME_HEIGHT,
    TABLE_ROW_HEIGHT * TABLE_MIN_VISIBLE_ROWS,
  );

  const orders = data?.orders ?? [];
  const pagination = data?.pagination;
  const stats = data?.stats;

  function handleExportCsv() {
    exportToCsv(orders as unknown as Record<string, unknown>[], "orders", [
      { key: "orderId", label: "Order ID" },
      { key: "status", label: "Status" },
      { key: "orderType", label: "Type" },
      { key: "paymentType", label: "Payment" },
      { key: "serviceProvider", label: "Courier Partner" },
      { key: "awb", label: "AWB" },
      { key: "weight", label: "Weight (gm)" },
      { key: "chargeableWeight", label: "Chargeable Weight (gm)" },
      { key: "orderAmount", label: "Order Amount" },
      { key: "codAmount", label: "COD Amount" },
      { key: "createdAt", label: "Created At" },
    ]);
  }

  const columns: ResponsiveColumnsType<OrderListItem> = [
    {
      title: "Order",
      key: "order",
      width: 200,
      render: (_, record) => {
        const user = record.userId;
        const displayName = user?.name || user?.businessName || user?.email || user?.phone || "—";
        return (
          <div className="min-w-0">
            <span className="text-sm font-semibold text-foreground block truncate">
              {record.orderId}
            </span>
            <span className="text-xs text-muted truncate block mt-0.5">
              {displayName}
            </span>
            {user?.merchantId && (
              <span className="text-xs font-mono text-tertiary truncate block mt-0.5">
                {user.merchantId}
              </span>
            )}
          </div>
        );
      },
    },
    {
      title: "Status",
      dataIndex: "status",
      key: "status",
      width: 140,
      render: (status: OrderStatus) => {
        const config = STATUS_CONFIG[status];
        return (
          <Tag color={config.color} bordered={false}>
            {config.label}
          </Tag>
        );
      },
    },
    {
      title: "Type",
      key: "type",
      width: 100,
      render: (_, record) => (
        <div className="flex flex-wrap gap-1">
          <Tag bordered={false} color={record.orderType === "B2B" ? "geekblue" : "purple"}>
            {record.orderType}
          </Tag>
          {record.shipmentFlow === "reverse" && (
            <Tag bordered={false} color="cyan" className="!text-xs">
              Reverse
            </Tag>
          )}
          <Tag bordered={false} color={record.paymentType === "cod" ? "orange" : "green"} className="!text-xs">
            {record.paymentType.toUpperCase()}
          </Tag>
        </div>
      ),
    },
    {
      title: "Destination",
      key: "destination",
      width: 160,
      render: (_, record) => (
        <span className="text-sm text-foreground flex items-center gap-1.5">
          <MapPin size={13} className="text-muted shrink-0" />
          <span className="truncate">
            {record.deliveryAddress.city}, {record.deliveryAddress.state}
          </span>
        </span>
      ),
    },
    {
      title: "Provider",
      key: "serviceProvider",
      width: 140,
      render: (_, record) => (
        <ServiceProviderBadge slug={record.serviceProvider} />
      ),
    },
    {
      title: "AWB",
      dataIndex: "awb",
      key: "awb",
      width: 160,
      render: (awb: string) =>
        awb ? (
          <div className="flex items-center gap-1">
            <span className="text-xs font-mono text-foreground">{awb}</span>
            <CopyButton text={awb} title="Copy AWB" />
          </div>
        ) : (
          <span className="text-xs text-muted">—</span>
        ),
    },
    {
      title: "Charge",
      key: "charge",
      width: 100,
      align: "right",
      sorter: true,
      sortDirections: ["descend", "ascend"] as const,
      render: (_, record) => (
        <span className="text-sm font-semibold text-foreground tabular-nums">
          {formatCurrency(record.rate.totalCharge)}
        </span>
      ),
    },
    {
      title: "Created",
      key: "createdAt",
      width: 150,
      sorter: true,
      sortDirections: ["descend", "ascend"] as const,
      render: (_, record) => (
        <Tooltip title={record.createdAt}>
          <span className="text-sm text-muted">{formatDate(record.createdAt)}</span>
        </Tooltip>
      ),
    },
  ];

  const skeletonColumns: ResponsiveColumnsType<OrderListItem> = columns.map((col) => ({
    ...col,
    render: () => skeletonCells[String(col.key)] ?? <SkeletonText className="w-16" />,
  }));
  const skeletonRows = Array.from({ length: SKELETON_ROW_COUNT }, (_, i) => ({ _id: `skeleton-${i}` }) as OrderListItem);

  const headerActions = (
    <div className="flex items-center gap-2">
      {documentRows.length > 0 && <Select placeholder={`${documentRows.length} selected · documents`} style={{ width: 225 }} loading={documentsBusy} value={undefined} options={[{ value: "labels", label: "Download shipping labels" }, { value: "invoices", label: "Download invoices" }, { value: "manifest", label: "Download manifest PDF" }]} onChange={async type => { setDocumentsBusy(true); try { await downloadResponse("/orders/documents", `searchcraft-${type}.pdf`, { orderIds: documentRows.map(row => row._id), type }); } catch (error) { message.error((error as Error).message); } finally { setDocumentsBusy(false); } }} />}
      <Button onClick={() => setDocumentRows(documentRows.length ? [] : orders.filter(row => Boolean(row.awb)))}>{documentRows.length ? "Clear selection" : "Select page"}</Button>
      <Tooltip title="Export CSV">
        <button
          type="button"
          aria-label="Export CSV"
          onClick={handleExportCsv}
          disabled={!orders.length || showSkeleton}
          className="inline-flex items-center justify-center w-10 h-10 rounded-xl text-foreground border border-border-light bg-background-elevated hover:bg-surface-muted hover:border-primary/40 transition-colors disabled:opacity-50 disabled:cursor-not-allowed focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
        >
          <FileSpreadsheet size={18} />
        </button>
      </Tooltip>
      <Tooltip title="Create Shipment">
        <button
          type="button"
          aria-label="Create Shipment"
          onClick={() => navigate("/orders/create")}
          className="inline-flex items-center justify-center w-10 h-10 rounded-xl text-white bg-primary hover:bg-primary-hover shadow-sm hover:shadow-md transition-shadow focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
        >
          <Plus size={20} />
        </button>
      </Tooltip>
    </div>
  );

  return (
    <div className="space-y-4">
      <PageHeader
        icon={Package}
        title="Orders"
        subtitle="View and manage all orders across users"
        titleExtra={headerActions}
        stats={
          stats
            ? [
                { icon: Package, iconColor: "text-indigo-500", value: stats.total, label: "total" },
                { icon: Truck, iconColor: "text-blue-500", value: stats.shipped + stats.in_transit + stats.out_for_delivery, label: "in transit" },
                { icon: CheckCircle2, iconColor: "text-emerald-500", value: stats.delivered, label: "delivered" },
                { icon: PackageX, iconColor: "text-red-400", value: stats.cancelled, label: "cancelled" },
                { icon: RotateCcw, iconColor: "text-orange-500", value: stats.rto_initiated + stats.rto_delivered, label: "RTO" },
                { icon: IndianRupee, iconColor: "text-emerald-600", value: Math.round(stats.totalRevenue), label: "revenue" },
              ]
            : undefined
        }
        filters={
          <CollapsibleFilters
            activeCount={
              [filters.draft.status, filters.draft.orderType, filters.draft.paymentType, filters.draft.userId].filter(Boolean).length +
              (filters.draft.dateFrom || filters.draft.dateTo ? 1 : 0)
            }
            onApply={filters.apply}
            onClearAll={filters.clearAll}
            primary={[
              {
                key: "search",
                label: "Search",
                width: "200px",
                grow: true,
                render: (
                  <Input
                    prefix={<Search size={14} className="text-muted" />}
                    placeholder="Order ID, AWB, merchant ID, name, city..."
                    value={filters.draft.search}
                    onChange={(e) => filters.setFilter("search", e.target.value)}
                    allowClear
                    className="w-full"
                    size="middle"
                  />
                ),
              },
              {
                key: "status",
                label: "Status",
                width: "150px",
                render: (
                  <Select
                    allowClear
                    placeholder="All statuses"
                    value={filters.draft.status}
                    onChange={(val) => filters.setFilter("status", val || undefined)}
                    className="w-full"
                    size="middle"
                    options={STATUS_OPTIONS}
                  />
                ),
              },
              {
                key: "userId",
                label: "User",
                width: "170px",
                render: (
                  <Select
                    allowClear
                    showSearch
                    optionFilterProp="label"
                    placeholder="All users / merchant ID"
                    value={filters.draft.userId}
                    onChange={(val) => filters.setFilter("userId", val || undefined)}
                    className="w-full"
                    size="middle"
                    options={userOptions}
                  />
                ),
              },
              {
                key: "payment",
                label: "Payment",
                width: "120px",
                render: (
                  <Select
                    allowClear
                    placeholder="All"
                    value={filters.draft.paymentType}
                    onChange={(val) => filters.setFilter("paymentType", val || undefined)}
                    className="w-full"
                    size="middle"
                    options={[
                      { label: "Prepaid", value: "prepaid" },
                      { label: "COD", value: "cod" },
                    ]}
                  />
                ),
              },
              {
                key: "dates",
                label: "Date range",
                width: "360px",
                alignEnd: true,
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
            secondary={[
              {
                key: "orderType",
                label: "Order Type",
                width: "160px",
                render: (
                  <Select
                    allowClear
                    placeholder="All types"
                    value={filters.draft.orderType}
                    onChange={(val) => filters.setFilter("orderType", val || undefined)}
                    className="w-full"
                    size="middle"
                    options={[
                      { label: "B2B", value: "B2B" },
                      { label: "B2C", value: "B2C" },
                    ]}
                  />
                ),
              },
            ]}
          />
        }
      />

      <div ref={tableAreaRef}>
      {showSkeleton && isMobile ? (
        <div className="rounded-xl border border-border-light bg-background-elevated overflow-hidden" aria-busy="true" aria-label="Loading orders">
          {Array.from({ length: SKELETON_ROW_COUNT }, (_, i) => <SkeletonListCard key={i} />)}
        </div>
      ) : (
      <ResponsiveTable
        columns={showSkeleton ? skeletonColumns : columns}
        dataSource={showSkeleton ? skeletonRows : orders}
        rowKey="_id"
        rowSelection={showSkeleton ? undefined : { selectedRowKeys: documentRows.map(row => row._id), onChange: (_, rows) => setDocumentRows(rows), getCheckboxProps: row => ({ disabled: !row.awb }) }}
        loading={false}
        size="middle"
        onChange={(_p, _f, sorter) => {
          if (!Array.isArray(sorter) && sorter.order) {
            const fieldMap: Record<string, string> = { charge: "rate.totalCharge", createdAt: "createdAt" };
            setSortField(fieldMap[sorter.columnKey as string] ?? "createdAt");
            setSortOrder(sorter.order === "ascend" ? "asc" : "desc");
          } else {
            setSortField(undefined);
            setSortOrder(undefined);
          }
        }}
        pagination={
          pagination
            ? {
                // Local state so the pager moves immediately while the next page loads
                current: page,
                pageSize,
                total: pagination.total,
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
              }
            : false
        }
        locale={{ emptyText: "No orders found" }}
        scroll={isMobile ? { x: 1100 } : { x: 1100, y: tableBodyHeight }}
        mobileHref={showSkeleton ? undefined : (record) => `/orders/${record._id}`}
        onRow={(record) => (showSkeleton ? {} : {
          onClick: (event) => { if (!(event.target as HTMLElement).closest(".ant-checkbox-wrapper,.ant-table-selection-column,button,a")) navigate(`/orders/${record._id}`); },
          className: "cursor-pointer",
        })}
      />
      )}
      </div>
    </div>
  );
}
