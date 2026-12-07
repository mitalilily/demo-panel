import { useState, useMemo, useEffect, type ReactNode } from "react";
import { motion } from "framer-motion";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Modal, Select, Tag, Tooltip, type MenuProps } from "antd";
import {
  Plus,
  Upload,
  ArrowRight,
  Package,
  Truck,
  CheckCircle2,
  RotateCcw,
  IndianRupee,
  MapPin,
  ClipboardCheck,
  X,
  Eye,
  FileText,
  Receipt,
  Download,
  Loader2,
  FileSpreadsheet,
  Trash2,
  User,
  Phone,
} from "lucide-react";
import { useOrders, useManifestOrders, useCancelOrder, useBulkCancelOrders, useBulkManifest, useBulkLabels, useRebookPendingOrder, useBulkDeleteCancelledOrders } from "@/queries/useOrders";
import { formatCurrency, formatKeyword } from "@/lib/utils";
import { ORDER_STATUS_CONFIG } from "@/lib/ordersConfig";
import type { Order } from "@/lib/ordersTypes";
import type { OrderStats } from "@/lib/ordersApi";
import { ordersApi } from "@/lib/ordersApi";
import { ratesApi, type AvailableCourier } from "@/lib/ratesApi";
import { usePickupAddresses } from "@/pages/settings/pickup-addresses/queries";
import {
  CollapsibleFilters,
  ResponsiveTable,
  CopyButton,
  DateRangeFilter,
  Skeleton,
  SkeletonBadge,
  SkeletonText,
  OrdersMobileSkeletonCard,
  StatusChips,
} from "@/components/common";
import { useIsMobile } from "@/hooks/useIsMobile";
import { useAvailableHeight } from "@/hooks/useAvailableHeight";
import type { FilterItem, ResponsiveColumnsType } from "@/components/common";
import { useDeferredFilters } from "@/hooks/useDeferredFilters";
import { useDebounce } from "@/hooks/useDebounce";
import { PAGE_LABELS, STATUS_OPTIONS, STATUS_TABS, PAYMENT_OPTIONS, canManifest, canCancel, canDownloadManifest, canDownloadLabel } from "./config";
import FilterSelect from "./components/FilterSelect";
import MultiTagSearchInput from "./components/MultiTagSearchInput";
import BulkAssignModal from "./components/BulkAssignModal";
import { toast } from "sonner";

const PAGE_SIZE = 20;
const PAGE_SIZE_STORAGE_KEY = "demopanel.orders.pageSize";
const PAGE_SIZE_OPTIONS = ["10", "20", "50", "100", "500"] as const;
const SKELETON_ROW_COUNT = 8;
const TABLE_CHROME_HEIGHT = 150;
const TABLE_ROW_HEIGHT = 78;
const TABLE_MIN_VISIBLE_ROWS = 10;
const TABLE_MIN_BODY_HEIGHT = TABLE_ROW_HEIGHT * TABLE_MIN_VISIBLE_ROWS;
const PAGE_SIZE_VALUES = PAGE_SIZE_OPTIONS.map(Number);

function resolveInitialPageSize(searchParams: URLSearchParams) {
  const fromUrl = Number(searchParams.get("limit"));
  if (PAGE_SIZE_VALUES.includes(fromUrl)) return fromUrl;

  if (typeof window !== "undefined") {
    const fromStorage = Number(window.localStorage.getItem(PAGE_SIZE_STORAGE_KEY));
    if (PAGE_SIZE_VALUES.includes(fromStorage)) return fromStorage;
  }

  return PAGE_SIZE;
}

const STATUS_TAG_COLORS: Record<string, string> = {
  created: "default",
  processing: "processing",
  booked: "blue",
  pickup_initiated: "cyan",
  shipped: "blue",
  in_transit: "blue",
  out_for_delivery: "geekblue",
  delivered: "green",
  cancelled: "default",
  rto_initiated: "orange",
  rto_in_transit: "orange",
  rto_delivered: "red",
  ndr: "volcano",
  lost: "red",
};

interface OrdersPageProps {
  type?: "b2b" | "b2c";
}

// ── Stat Card ──

function StatCard({
  icon: Icon,
  label,
  value,
  color,
  index,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: string | number;
  color: string;
  index: number;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: index * 0.06, duration: 0.3 }}
      className="flex items-center gap-2.5 px-3 py-2.5 rounded-xl bg-background-elevated border border-border-light"
    >
      <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${color}`}>
        <Icon className="w-4 h-4" />
      </div>
      <div className="min-w-0">
        <p className="text-sm font-semibold text-foreground tabular-nums leading-tight truncate">{value}</p>
        <p className="text-xs text-muted uppercase tracking-wide">{label}</p>
      </div>
    </motion.div>
  );
}

// ── Main Page ──

export function OrdersPage({ type }: OrdersPageProps) {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { title, description, icon } = PAGE_LABELS[type ?? "all"];
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(() => resolveInitialPageSize(searchParams));
  const [sortField, setSortField] = useState<string | undefined>();
  const [sortOrder, setSortOrder] = useState<"asc" | "desc" | undefined>();

  // Read initial filter values from URL params
  const initialStatus = searchParams.get("status") ?? "";
  const initialPayment = searchParams.get("payment") ?? "";
  const initialSearch = searchParams.get("search") ?? "";
  const initialPickupAddressId = searchParams.get("pickupAddressId") ?? "";
  const initialSearchField = searchParams.get("searchField") ?? "";

  const filters = useDeferredFilters(
    {
      search: initialSearch,
      searchField: initialSearchField,
      status: initialStatus,
      payment: initialPayment,
      courier: "" as string,
      dateFrom: "",
      dateTo: "",
      shipmentFlow: "",
      pickupAddressId: initialPickupAddressId,
    },
    () => setPage(1),
  );

  // Sync filters back to URL (keep URL in sync when filters change)
  useEffect(() => {
    const params = new URLSearchParams();
    if (filters.applied.status) params.set("status", filters.applied.status);
    if (filters.applied.payment) params.set("payment", filters.applied.payment);
    if (filters.applied.search) params.set("search", filters.applied.search);
    if (filters.applied.searchField) params.set("searchField", filters.applied.searchField);
    if (filters.applied.pickupAddressId) params.set("pickupAddressId", filters.applied.pickupAddressId);
    if (pageSize !== PAGE_SIZE) params.set("limit", String(pageSize));
    setSearchParams(params, { replace: true });
  }, [filters.applied.status, filters.applied.payment, filters.applied.search, filters.applied.searchField, filters.applied.pickupAddressId, pageSize, setSearchParams]);

  useEffect(() => {
    window.localStorage.setItem(PAGE_SIZE_STORAGE_KEY, String(pageSize));
  }, [pageSize]);

  const debouncedSearch = useDebounce(filters.applied.search, 400);

  const params = {
    search: debouncedSearch || undefined,
    searchField: filters.applied.searchField || undefined,
    status: filters.applied.status || undefined,
    orderType: type?.toUpperCase() || undefined,
    paymentType: filters.applied.payment || undefined,
    serviceProvider: filters.applied.courier || undefined,
    dateFrom: filters.applied.dateFrom || undefined,
    dateTo: filters.applied.dateTo || undefined,
    shipmentFlow: filters.applied.shipmentFlow || undefined,
    pickupAddressId: filters.applied.pickupAddressId || undefined,
    page,
    limit: pageSize,
    sortField,
    sortOrder,
  };

  const { data, isLoading, isFetching, isPlaceholderData } = useOrders(params);
  const isMobile = useIsMobile();
  // Table header + pagination bar + page bottom padding sit outside the scrolling rows
  const { ref: tableAreaRef, height: tableBodyHeight } = useAvailableHeight<HTMLDivElement>(TABLE_CHROME_HEIGHT, TABLE_MIN_BODY_HEIGHT);
  // Shimmer on first load and whenever page/filters/sort change; background refreshes stay silent
  const showSkeleton = isLoading || isPlaceholderData;
  const orders = data?.orders ?? [];
  const pagination = data?.pagination;
  const stats = data?.stats;

  const manifestOrders = useManifestOrders();
  const bulkManifest = useBulkManifest();
  const bulkLabels = useBulkLabels();
  const bulkCancel = useBulkCancelOrders();
  const bulkDeleteCancelled = useBulkDeleteCancelledOrders();
  const cancelOrder = useCancelOrder();
  const rebookPending = useRebookPendingOrder();
  const { data: pickupAddresses = [] } = usePickupAddresses();
  const [selectedRowKeys, setSelectedRowKeys] = useState<React.Key[]>([]);
  const [exportingCsv, setExportingCsv] = useState(false);
  const [assigningOrder, setAssigningOrder] = useState<Order | null>(null);
  const [assignCouriers, setAssignCouriers] = useState<AvailableCourier[]>([]);
  const [assignCourierId, setAssignCourierId] = useState<string | undefined>();
  const [loadingAssignCouriers, setLoadingAssignCouriers] = useState(false);

  // All must share a single service provider
  const BULK_MANIFEST_MAX = 500;
  const BULK_LABEL_MAX = 500;
  const BULK_CANCEL_MAX = 500;
  const BULK_ASSIGN_MAX = 500;
  const [bulkAssignModalOpen, setBulkAssignModalOpen] = useState(false);
  const selectedOrders = useMemo(
    () => orders.filter((o) => selectedRowKeys.includes(o._id)),
    [orders, selectedRowKeys],
  );
  const assignableSelected = useMemo(
    () => selectedOrders.filter((o) => !o.awb || o.awb.startsWith("PENDING-")),
    [selectedOrders],
  );
  const canBulkAssign = assignableSelected.length > 0 && assignableSelected.length <= BULK_ASSIGN_MAX;
  const labelableSelected = useMemo(
    () => selectedOrders.filter((o) => canDownloadLabel(o)),
    [selectedOrders],
  );
  const manifestableSelected = useMemo(
    () => selectedOrders.filter((o) => canManifest(o)),
    [selectedOrders],
  );
  const cancelableSelected = useMemo(
    () => selectedOrders.filter((o) => canCancel(o)),
    [selectedOrders],
  );
  const cancelledSelected = useMemo(
    () => selectedOrders.filter((o) => o.status === "cancelled"),
    [selectedOrders],
  );
  const selectedProviders = useMemo(
    () => new Set(manifestableSelected.map((o) => o.serviceProvider)),
    [manifestableSelected],
  );
  const canBulkManifest = manifestableSelected.length > 0
    && manifestableSelected.length <= BULK_MANIFEST_MAX
    && selectedProviders.size === 1;
  // Hide Labels if any selected AWB order is post-pickup (in_transit or beyond)
  const hasPostPickupSelected = useMemo(
    () => selectedOrders.some((o) => o.awb && !o.awb.startsWith("PENDING-") && !canDownloadLabel(o)),
    [selectedOrders],
  );
  const canBulkLabels = labelableSelected.length > 0 && !hasPostPickupSelected && labelableSelected.length <= BULK_LABEL_MAX;
  const canBulkCancel = cancelableSelected.length > 0 && cancelableSelected.length <= BULK_CANCEL_MAX;

  async function handleBulkManifest() {
    if (!canBulkManifest) return;
    const ids = manifestableSelected.map((o) => o._id);
    try {
      await bulkManifest.mutateAsync(ids);
      setSelectedRowKeys([]);
    } catch {
      // toast handled in hook
    }
  }

  async function handleBulkLabels() {
    if (!canBulkLabels) return;
    await bulkLabels.mutateAsync(labelableSelected.map((o) => o._id));
  }

  async function handleExportCsv() {
    setExportingCsv(true);
    try {
      await ordersApi.exportCsv(params);
    } finally {
      setExportingCsv(false);
    }
  }

  async function openAssignCourier(order: Order) {
    const pickup = pickupAddresses.find((item) => item.id === order.pickupAddressId);
    if (!pickup) {
      toast.error("Pickup address not found", { description: "Update the pickup address and try again." });
      return;
    }
    setAssigningOrder(order);
    setAssignCouriers([]);
    setAssignCourierId(undefined);
    setLoadingAssignCouriers(true);
    try {
      const list = await ratesApi.getAvailableCouriers({
        origin: pickup.pincode,
        destination: order.deliveryAddress.pincode,
        weight: order.weight,
        length: order.length,
        breadth: order.breadth,
        height: order.height,
        paymentType: order.paymentType,
        orderAmount: order.orderAmount,
        orderType: order.orderType,
        shipmentFlow: order.shipmentFlow,
      });
      setAssignCouriers(list);
      setAssignCourierId(list[0]?.courierId);
      if (!list.length) toast.error("No courier is serviceable for this pending order");
    } catch (err) {
      toast.error("Could not load couriers", { description: (err as Error).message });
    } finally {
      setLoadingAssignCouriers(false);
    }
  }

  async function handleAssignCourier() {
    if (!assigningOrder || !assignCourierId) return;
    const courier = assignCouriers.find((item) => item.courierId === assignCourierId);
    if (!courier) return;
    await rebookPending.mutateAsync({
      id: assigningOrder._id,
      payload: {
        courierId: courier.courierId,
        chargeableWeight: courier.chargeableWeight,
        rate: {
          forward: courier.rate.forward,
          rto: courier.rate.rto,
          codCharges: courier.rate.codCharges,
          otherCharges: courier.rate.otherCharges,
          taxCharges: courier.rate.taxCharges,
          freightCharge: courier.rate.freightCharge,
          totalCharge: courier.rate.totalCharge,
          zone: courier.zone.code,
        },
      },
    });
    setAssigningOrder(null);
  }

  function handleBulkCancel() {
    if (!canBulkCancel) return;
    const orderIds = cancelableSelected.map((order) => order._id);
    Modal.confirm({
      title: `Cancel ${orderIds.length} selected order${orderIds.length !== 1 ? "s" : ""}?`,
      content: "Cancellation requests will be sent to each courier. Wallet refunds are issued only after the courier accepts the cancellation.",
      okText: "Cancel orders",
      cancelText: "Keep orders",
      okButtonProps: { danger: true },
      centered: true,
      onOk: async () => {
        const result = await bulkCancel.mutateAsync({ orderIds, reason: "Bulk cancellation by seller" });
        const failedIds = new Set(
          result.results.filter((item) => item.outcome === "failed").map((item) => item.orderId),
        );
        setSelectedRowKeys((current) => current.filter((key) => failedIds.has(String(key))));
      },
    });
  }

  function handleBulkDeleteCancelled() {
    if (cancelledSelected.length === 0) return;
    const orderIds = cancelledSelected.map((order) => order._id);
    Modal.confirm({
      title: `Permanently delete ${orderIds.length} cancelled order${orderIds.length !== 1 ? "s" : ""}?`,
      content: "These cancelled orders will be removed permanently from your order history. This action cannot be undone.",
      okText: "Delete permanently",
      cancelText: "Keep orders",
      okButtonProps: { danger: true },
      centered: true,
      onOk: async () => {
        await bulkDeleteCancelled.mutateAsync(orderIds);
        setSelectedRowKeys((current) => current.filter((key) => !orderIds.includes(String(key))));
      },
    });
  }

  // Derive courier options from visible orders
  const courierOptions = useMemo(() => {
    const set = new Set(data?.couriers ?? orders.map((o) => o.serviceProvider));
    return [
      { value: "", label: "All Couriers" },
      ...[...set].sort().map((sp) => ({ value: sp, label: formatKeyword(sp) })),
    ];
  }, [orders, data?.couriers]);
  const warehouseOptions = useMemo(
    () => [
      { value: "", label: "All Warehouses" },
      ...pickupAddresses
        .filter((address) => address.isActive !== false)
        .map((address) => ({
          value: address.id,
          label: `${address.nickname || address.contactName}${address.isPrimary ? " (Primary)" : ""}`,
        })),
    ],
    [pickupAddresses],
  );

  const activeFilterCount = [
    filters.applied.status,
    filters.applied.payment,
    filters.applied.courier,
    filters.applied.pickupAddressId,
    filters.applied.dateFrom || filters.applied.dateTo,
    filters.applied.shipmentFlow,
    filters.applied.search,
  ].filter(Boolean).length;

  // Filter by courier client-side (since server doesn't have courier filter)
  const filteredOrders = useMemo(() => {
    if (!filters.applied.courier) return orders;
    return orders.filter((o) => o.serviceProvider === filters.applied.courier);
  }, [orders, filters.applied.courier]);

  const statusCounts = useMemo(() => {
    const source = stats as Record<string, number> | undefined;
    return STATUS_TABS.reduce<Record<string, number>>((acc, tab) => {
      acc[tab.value || "all"] = (tab.statKeys ?? []).reduce((sum, key) => sum + Number(source?.[key] ?? 0), 0);
      return acc;
    }, {});
  }, [stats]);

  // ── Filters ──

  const primaryFilters: FilterItem[] = [
    {
      key: "search",
      label: "Search",
      width: "310px",
      render: (
        <MultiTagSearchInput
          fieldValue={filters.draft.searchField}
          onFieldChange={(field) => {
            filters.setFilter("searchField", field);
            filters.setFilter("search", "");
          }}
          searchValue={filters.draft.search}
          onSearchChange={(value) => filters.setFilter("search", value)}
        />
      ),
    },
    {
      key: "status",
      label: "Status",
      width: "150px",
      render: <FilterSelect value={filters.draft.status} onChange={(v) => filters.setFilter("status", v)} options={STATUS_OPTIONS} />,
    },
    {
      key: "payment",
      label: "Payment",
      width: "130px",
      render: <FilterSelect value={filters.draft.payment} onChange={(v) => filters.setFilter("payment", v)} options={PAYMENT_OPTIONS} />,
    },
    {
      key: "courier",
      label: "Courier",
      width: "150px",
      render: <FilterSelect value={filters.draft.courier} onChange={(v) => filters.setFilter("courier", v)} options={courierOptions} />,
    },
    {
      key: "warehouse",
      label: "Warehouse",
      width: "170px",
      render: <FilterSelect value={filters.draft.pickupAddressId} onChange={(v) => filters.setFilter("pickupAddressId", v)} options={warehouseOptions} />,
    },
    {
      key: "shipmentFlow", label: "Shipment", width: "150px",
      render: <FilterSelect value={filters.draft.shipmentFlow} onChange={value => filters.setFilter("shipmentFlow", value)}
        options={[{ value: "", label: "All shipments" }, { value: "forward", label: "Forward" }, { value: "reverse", label: "Reverse" }]} />,
    },
  ];

  const dateFilterRender = (
    <DateRangeFilter
      allowAllTime
      height={34}
      from={filters.draft.dateFrom}
      to={filters.draft.dateTo}
      onChange={(from, to) => {
        filters.setFilter("dateFrom", from);
        filters.setFilter("dateTo", to);
      }}
    />
  );

  // Date shown inline on desktop (right of status chips); also injected into mobile bottom sheet
  const mobileOnlyFilters: FilterItem[] = [{
    key: "dates", label: "Date range", width: "100%",
    render: dateFilterRender,
  }];

  const secondaryFilters: FilterItem[] = [];

  // ── Stats ──

  function buildStats(s: OrderStats) {
    const inTransit = s.shipped + s.in_transit + s.out_for_delivery;
    const rto = s.rto_initiated + s.rto_in_transit + s.rto_delivered;
    return [
      { icon: Package, label: "Total", value: s.total, color: "bg-violet-500/10 text-violet-500" },
      { icon: Truck, label: "Booked", value: s.booked + s.pickup_initiated, color: "bg-blue-500/10 text-blue-500" },
      { icon: Truck, label: "In Transit", value: inTransit, color: "bg-blue-500/10 text-blue-500" },
      { icon: CheckCircle2, label: "Delivered", value: s.delivered, color: "bg-emerald-500/10 text-emerald-500" },
      { icon: RotateCcw, label: "RTO", value: rto, color: "bg-orange-500/10 text-orange-500" },
      { icon: IndianRupee, label: "Revenue", value: formatCurrency(s.totalRevenue), color: "bg-amber-500/10 text-amber-600" },
    ];
  }

  // ── Download helpers ──

  async function handleDownload(type: "label" | "invoice", order: Order, e: React.MouseEvent) {
    e.stopPropagation();
    if (type === "label") await ordersApi.downloadLabel(order._id, order.awb);
    else await ordersApi.downloadInvoice(order._id, order.orderId);
  }

  // Rendered widths (px) of each inline action, tightly fitted with no extra margin/padding
  const ACTION_WIDTHS = { pending: 60, assign: 60, manifest: 68, cancel: 60, icon: 22 } as const;
  const ACTION_GAP = 3;
  const ACTION_CELL_PADDING = 8; // minimal snug padding
  const ACTIONS_MIN_WIDTH = 70; // compact minimum width to fit neatly on all screen sizes

  // Sized exactly to the widest row on the current page, with zero wasted whitespace
  const actionsColumnWidth = useMemo(() => {
    const rowWidth = (r: Order) => {
      const bookingPending = !r.awb || r.awb.startsWith("PENDING-");
      const parts: number[] = [ACTION_WIDTHS.icon]; // Download Invoice
      if (bookingPending) {
        parts.push(ACTION_WIDTHS.pending, ACTION_WIDTHS.assign);
      } else if (canDownloadLabel(r)) {
        parts.push(ACTION_WIDTHS.icon); // Download Label
      }
      if (canManifest(r) || canDownloadManifest(r)) {
        parts.push(ACTION_WIDTHS.manifest);
      }
      if (canCancel(r)) {
        parts.push(ACTION_WIDTHS.cancel);
      }
      return parts.reduce((a, b) => a + b, 0) + ACTION_GAP * (parts.length - 1);
    };
    const widest = filteredOrders.reduce((max, r) => Math.max(max, rowWidth(r)), 0);
    return Math.max(ACTIONS_MIN_WIDTH, widest + ACTION_CELL_PADDING);
  }, [filteredOrders]);

  // Mobile card ⋮ menu items
  function buildRowActions(r: Order): NonNullable<MenuProps["items"]> {
    const bookingPending = !r.awb || r.awb.startsWith("PENDING-");
    const items: NonNullable<MenuProps["items"]> = [];

    if (bookingPending) {
      items.push({
        key: "pending-info",
        disabled: true,
        label: (
          <div className="max-w-[240px] whitespace-normal text-xs leading-snug text-amber-600">
            {r.cancellationError || "Courier booking failed. Assign a courier to retry booking."}
          </div>
        ),
      });
    }

    items.push({
      key: "view",
      icon: <Eye size={14} />,
      label: "View Details",
      onClick: () => navigate(`/orders/${r._id}`),
    });

    if (bookingPending) {
      items.push({
        key: "assign",
        icon: <Truck size={14} />,
        label: "Assign Courier",
        onClick: () => openAssignCourier(r),
      });
    }

    if (canManifest(r)) {
      items.push({
        key: "manifest",
        icon: <ClipboardCheck size={14} />,
        label: "Manifest & Ship",
        onClick: async () => { await manifestOrders.mutateAsync([r._id]); },
      });
    }

    if (canDownloadManifest(r)) {
      items.push({
        key: "download-manifest",
        icon: <Download size={14} />,
        label: "Download Manifest",
        onClick: () => ordersApi.downloadManifest([r._id]),
      });
    }

    items.push({ key: "d1", type: "divider" });

    if (canDownloadLabel(r)) {
      items.push({
        key: "label",
        icon: <FileText size={14} />,
        label: "Download Label",
        onClick: () => ordersApi.downloadLabel(r._id, r.awb),
      });
    }

    items.push({
      key: "invoice",
      icon: <Receipt size={14} />,
      label: "Download Invoice",
      onClick: () => ordersApi.downloadInvoice(r._id, r.orderId),
    });

    if (canCancel(r)) {
      items.push(
        { key: "d2", type: "divider" },
        {
          key: "cancel",
          icon: <X size={14} />,
          label: "Cancel Order",
          danger: true,
          onClick: async () => { await cancelOrder.mutateAsync({ id: r._id }); },
        },
      );
    }

    return items;
  }

  // ── Table columns ──

  const columns: ResponsiveColumnsType<Order> = [
    {
      title: "Order",
      key: "order",
      width: 180,
      mobileTitle: true,
      sorter: true,
      sortDirections: ["descend", "ascend"] as const,
      render: (_, r) => {
        const date = new Date(r.createdAt).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
        return (
          <div className="min-w-0">
            <div className="flex items-center gap-1">
              <Link to={`/orders/${r._id}`} className="text-sm font-medium text-primary hover:text-primary/80 truncate no-underline">
                {r.orderId}
              </Link>
              <CopyButton text={r.orderId} title="Copy Order ID" />
            </div>
            {r.channelOrderName && (
              <div className="flex items-center gap-1 mt-0.5">
                <span className="text-xs text-muted font-medium shrink-0">Seller Order ID:</span>
                <span className="text-xs font-medium text-foreground bg-surface-muted px-1.5 py-0.5 rounded truncate">
                  {r.channelOrderName}
                </span>
                <CopyButton text={r.channelOrderName} title="Copy Seller Order ID" />
              </div>
            )}
            <span className="text-xs text-muted block mt-0.5">
              {date}
              {r.shipmentFlow === "reverse" && (
                <span className="ml-1.5 text-primary font-semibold">Reverse Pickup</span>
              )}
            </span>
          </div>
        );
      },
    },
    {
      title: "Customer",
      key: "customer",
      width: 160,
      render: (_, r) => (
        <div className="min-w-0 flex flex-col gap-0.5">
          <span className="text-xs font-medium text-foreground flex items-center gap-1.5 truncate">
            <User size={12} className="text-muted shrink-0" />
            <span className="truncate">{r.deliveryAddress.contactName || "—"}</span>
          </span>
          <span className="text-xs text-muted flex items-center gap-1">
            <Phone size={12} className="text-muted shrink-0" />
            <span>{r.deliveryAddress.phone || "—"}</span>
            {r.deliveryAddress.phone && <CopyButton text={r.deliveryAddress.phone} title="Copy phone number" />}
          </span>
        </div>
      ),
    },
    {
      title: "Status",
      key: "status",
      width: 120,
      render: (_, r) => {
        const cfg = ORDER_STATUS_CONFIG[r.status];
        return (
          <div className="flex flex-col gap-1 items-start">
            <Tag color={STATUS_TAG_COLORS[r.status] ?? "default"} bordered={false}>
              {cfg?.label ?? r.status}
            </Tag>
            {r.channelOrderStatus && (
              <span className="text-xs text-muted font-medium bg-muted/30 px-1.5 py-0.5 rounded border border-border/40">
                {r.channelOrderStatus}
              </span>
            )}
          </div>
        );
      },
    },
    {
      title: "Payment",
      key: "payment",
      width: 90,
      render: (_, r) => (
        <Tag bordered={false} color={r.paymentType === "cod" ? "orange" : "green"}>
          {r.paymentType.toUpperCase()}
        </Tag>
      ),
    },
    {
      title: "Location",
      key: "destination",
      width: 150,
      render: (_, r) => (
        <span className="text-xs text-muted flex items-center gap-1.5">
          <MapPin size={13} className="text-muted shrink-0" />
          <span className="truncate">
            {r.shipmentFlow === "reverse" ? "Pickup: " : ""}
            {r.deliveryAddress.city}, {r.deliveryAddress.state}
          </span>
        </span>
      ),
    },
    {
      title: "Courier",
      key: "courier",
      width: 110,
      render: (_, record) => {
        const sp = record.serviceProvider?.trim();
        if (!sp || sp.toLowerCase() === "unassigned") {
          return <span className="text-xs text-muted">—</span>;
        }
        return <Tag bordered={false}>{formatKeyword(sp)}</Tag>;
      },
    },
    {
      title: "AWB",
      key: "awb",
      width: 160,
      render: (_, r) =>
        r.awb ? (
          <div className="flex items-center gap-1">
            <span className="text-xs font-mono text-foreground truncate">{r.awb}</span>
            <CopyButton text={r.awb} title="Copy AWB" />
          </div>
        ) : (
          <span className="text-xs text-muted">—</span>
        ),
    },
    {
      title: "Order Value",
      key: "amount",
      width: 120,
      align: "right",
      sorter: true,
      sortDirections: ["descend", "ascend"] as const,
      render: (_, r) => (
        <span className="text-sm font-medium text-foreground tabular-nums">
          {formatCurrency(r.orderAmount)}
        </span>
      ),
    },
    {
      title: "Freight",
      key: "freight",
      width: 110,
      align: "right",
      sorter: true,
      sortDirections: ["descend", "ascend"] as const,
      render: (_, r) => (
        <span className="text-sm font-medium text-muted tabular-nums">
          {formatCurrency(r.rate.freightCharge)}
        </span>
      ),
    },
    {
      title: "Actions",
      key: "actions",
      width: actionsColumnWidth,
      align: "right",
      fixed: "right",
      mobileMenu: (r: Order) => buildRowActions(r),
      render: (_, r) => (
        <div className="flex items-center justify-end gap-1 px-0.5" onClick={(e) => e.stopPropagation()}>
          {(!r.awb || r.awb.startsWith("PENDING-")) && (
            <Tooltip title={r.cancellationError || "Courier booking failed. Reassign from bulk upload retry or create the shipment again."}>
              <span className="px-1.5 py-0.5 text-xs font-medium rounded text-amber-700 bg-amber-50 border border-amber-200 shrink-0">
                Pending
              </span>
            </Tooltip>
          )}
          {(!r.awb || r.awb.startsWith("PENDING-")) && (
            <Tooltip title="Assign courier and retry booking">
              <button
                onClick={(e) => { e.stopPropagation(); openAssignCourier(r); }}
                className="px-1.5 py-0.5 text-xs font-medium rounded bg-primary text-white hover:bg-primary/90 transition-colors shrink-0"
              >
                Assign
              </button>
            </Tooltip>
          )}
          {canManifest(r) && (
            <Tooltip title="Manifest & Ship">
              <button
                onClick={async (e) => { e.stopPropagation(); await manifestOrders.mutateAsync([r._id]); }}
                className="px-2 py-0.5 text-xs font-medium rounded bg-primary text-white hover:bg-primary/90 transition-colors shrink-0"
              >
                Manifest
              </button>
            </Tooltip>
          )}
          {canDownloadManifest(r) && (
            <Tooltip title="Download Manifest">
              <button
                onClick={(e) => { e.stopPropagation(); ordersApi.downloadManifest([r._id]); }}
                className="px-2 py-0.5 text-xs font-medium rounded border border-border bg-background-elevated hover:bg-muted text-foreground transition-colors shrink-0"
              >
                Manifest
              </button>
            </Tooltip>
          )}
          {canCancel(r) && (
            <Tooltip title="Cancel Order">
              <button
                onClick={async (e) => { e.stopPropagation(); await cancelOrder.mutateAsync({ id: r._id }); }}
                className="px-2 py-0.5 text-xs font-medium rounded text-red-500 border border-red-200 bg-background-elevated hover:bg-red-50 dark:hover:bg-red-500/10 transition-colors shrink-0"
              >
                Cancel
              </button>
            </Tooltip>
          )}
          {canDownloadLabel(r) && (
            <Tooltip title="Download Label">
              <button
                onClick={(e) => handleDownload("label", r, e)}
                className="p-1 rounded hover:bg-surface-muted transition-colors text-muted hover:text-foreground shrink-0"
              >
                <FileText size={13} />
              </button>
            </Tooltip>
          )}
          <Tooltip title="Download Invoice">
            <button
              onClick={(e) => handleDownload("invoice", r, e)}
              className="p-1 rounded hover:bg-surface-muted transition-colors text-muted hover:text-foreground shrink-0"
            >
              <Receipt size={13} />
            </button>
          </Tooltip>
        </div>
      ),
    },
  ];

  // ── Shimmer placeholders (same columns/widths as the real table) ──

  const skeletonCells: Record<string, ReactNode> = {
    order: (
      <div className="space-y-1.5">
        <Skeleton className="h-3.5 w-36 rounded" />
        <SkeletonText className="w-20" />
      </div>
    ),
    customer: (
      <div className="space-y-1.5">
        <SkeletonText className="w-24" />
        <SkeletonText className="w-20" />
      </div>
    ),
    status: <SkeletonBadge className="h-5 w-20" />,
    payment: <Skeleton className="h-5 w-12 rounded-md" />,
    destination: <SkeletonText className="w-32" />,
    courier: <Skeleton className="h-5 w-20 rounded-md" />,
    awb: <SkeletonText className="w-28" />,
    amount: <Skeleton className="h-3.5 w-16 rounded ml-auto" />,
    freight: <Skeleton className="h-3.5 w-12 rounded ml-auto" />,
    actions: (
      <div className="flex justify-end gap-1.5">
        <Skeleton className="h-6 w-6 rounded" />
        <Skeleton className="h-6 w-6 rounded" />
      </div>
    ),
  };

  const skeletonColumns: ResponsiveColumnsType<Order> = columns.map((col) => ({
    ...col,
    mobileMenu: undefined,
    render: () => skeletonCells[String(col.key)] ?? <SkeletonText className="w-16" />,
  }));

  const skeletonRows = Array.from({ length: SKELETON_ROW_COUNT }, (_, i) => ({ _id: `skeleton-${i}` }) as Order);

  // ── Empty States ──

  if (!isLoading && stats?.total === 0) {
    return (
      <motion.div
        key={type ?? "all"}
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35 }}
      >
        <div className="flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-0 sm:justify-between mb-5">
          <div>
            <h1 className="text-lg font-bold text-foreground">{title}</h1>
            <p className="text-xs text-muted mt-0.5">{description}</p>
          </div>
          <div className="flex items-center gap-2 w-full sm:w-auto">
            {(type === "b2c" || type === "b2b") && (
              <Link
                to={`/orders/${type}/bulk-upload`}
                className="flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl text-sm font-semibold text-foreground border border-border-light hover:bg-surface-muted transition-colors no-underline"
              >
                <Upload className="w-4 h-4" />
                Bulk Upload
              </Link>
            )}
            <Link
              to="/orders/create"
              className="flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold text-white bg-primary hover:bg-primary-hover shadow-sm hover:shadow-md transition-shadow no-underline flex-1 sm:flex-initial"
            >
              <Plus className="w-4 h-4" />
              Create Order
            </Link>
          </div>
        </div>
        <div className="bg-background-elevated rounded-2xl border border-border-light p-12 sm:p-16 flex flex-col items-center text-center">
          <div className="w-16 h-16 rounded-2xl bg-primary/10 flex items-center justify-center mb-5">
            {icon}
          </div>
          <h2 className="text-base font-bold text-foreground mb-2">
            No {type ? `${type.toUpperCase()} ` : ""}orders yet
          </h2>
          <p className="text-sm text-muted max-w-sm mb-6">
            Once you create your first shipping order, it will appear here.
          </p>
          <div className="flex flex-col sm:flex-row items-center gap-2">
            {(type === "b2c" || type === "b2b") && (
              <Link
                to={`/orders/${type}/bulk-upload`}
                className="flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-semibold text-primary border-2 border-primary/20 hover:bg-primary/[0.04] transition-colors no-underline"
              >
                <Upload className="w-4 h-4" />
                Bulk Upload
              </Link>
            )}
            <Link
              to="/orders/create"
              className="flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-semibold text-white bg-primary hover:bg-primary-hover transition-colors no-underline"
            >
              Create your first order
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        </div>
      </motion.div>
    );
  }

  return (
    <motion.div
      key={type ?? "all"}
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35 }}
      className="space-y-4"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-lg font-bold text-foreground">{title}</h1>
          <p className="text-xs text-muted mt-0.5">{description}</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Tooltip title={exportingCsv ? "Exporting…" : "Export CSV"}>
            <button
              type="button"
              aria-label="Export CSV"
              onClick={handleExportCsv}
              disabled={exportingCsv || isFetching}
              className="inline-flex items-center justify-center w-10 h-10 rounded-xl text-foreground border border-border-light bg-background-elevated hover:bg-surface-muted hover:border-primary/40 transition-colors disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
            >
              {exportingCsv ? <Loader2 className="w-[18px] h-[18px] animate-spin" /> : <FileSpreadsheet className="w-[18px] h-[18px]" />}
            </button>
          </Tooltip>
          {(type === "b2c" || type === "b2b") && (
            <Tooltip title="Bulk Upload">
              <Link
                to={`/orders/${type}/bulk-upload`}
                aria-label="Bulk Upload"
                className="inline-flex items-center justify-center w-10 h-10 rounded-xl text-foreground border border-border-light bg-background-elevated hover:bg-surface-muted hover:border-primary/40 transition-colors no-underline focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
              >
                <Upload className="w-[18px] h-[18px]" />
              </Link>
            </Tooltip>
          )}
          <Tooltip title="Create Order">
            <Link
              to="/orders/create"
              aria-label="Create Order"
              className="inline-flex items-center justify-center w-10 h-10 rounded-xl text-white bg-primary hover:bg-primary-hover shadow-sm hover:shadow-md transition-shadow no-underline focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
            >
              <Plus className="w-5 h-5" />
            </Link>
          </Tooltip>
        </div>
      </div>

      {/* Filters */}
      <CollapsibleFilters
        compactRow
        primary={primaryFilters}
        secondary={secondaryFilters}
        mobileOnlyFilters={mobileOnlyFilters}
        activeCount={activeFilterCount}
        onApply={filters.apply}
        onClearAll={filters.clearAll}
        extra={
          pagination ? (
            <span className="text-xs font-medium text-muted tabular-nums">
              {pagination.total} order{pagination.total !== 1 ? "s" : ""}
            </span>
          ) : null
        }
      />

      {/* Status chips row — date filter sits inline on the right on desktop */}
      <div className="flex items-end gap-3">
        <div className="flex-1 min-w-0">
          <StatusChips
            ariaLabel="Filter orders by status"
            active={filters.applied.status}
            onChange={(value) => filters.commitFilter("status", value)}
            items={STATUS_TABS.map((tab) => ({
              value: tab.value,
              label: tab.label,
              count: statusCounts[tab.value || "all"] ?? 0,
              negative: tab.value === "cancelled" || tab.value === "failed",
            }))}
          />
        </div>
        {/* Date filter — desktop only (mobile: accessible via bottom sheet) */}
        <div className="hidden lg:block shrink-0 pb-1 w-[340px]">
          <label className="text-xs font-medium text-muted block mb-1">Date range</label>
          {dateFilterRender}
        </div>
      </div>

      {/* Selection action bar */}
      {selectedRowKeys.length > 0 && (
        <div className="flex flex-wrap items-center gap-3 px-3 py-2 rounded-xl bg-primary/[0.04] border border-primary/20 text-xs">
          <span className="font-medium text-foreground">
            {selectedRowKeys.length} selected
          </span>
          {labelableSelected.length > 0 && !hasPostPickupSelected && (
            <span className="text-muted">
              · {labelableSelected.length} label-ready
            </span>
          )}
          {assignableSelected.length > 0 && (
            <span className="text-muted">· {assignableSelected.length} assignable</span>
          )}
          {cancelableSelected.length > 0 && (
            <span className="text-muted">· {cancelableSelected.length} cancellable</span>
          )}
          {selectedRowKeys.length > BULK_LABEL_MAX && (
            <span className="text-amber-600">
              · max {BULK_LABEL_MAX} labels per download
            </span>
          )}
          {manifestableSelected.length > 0 && (
            <>
              <span className="text-muted">
                · {manifestableSelected.length} manifestable
              </span>
              {selectedProviders.size > 1 && (
                <span className="text-amber-600">
                  · mixed couriers - manifest per courier
                </span>
              )}
              {manifestableSelected.length > BULK_MANIFEST_MAX && (
                <span className="text-amber-600">
                  · max {BULK_MANIFEST_MAX} per bulk manifest
                </span>
              )}
            </>
          )}
          <div className="ml-auto flex items-center gap-2">
            <button
              onClick={() => setSelectedRowKeys([])}
              className="text-xs text-muted hover:text-foreground"
            >
              Clear
            </button>
            <Tooltip
              title={
                !canBulkAssign
                  ? assignableSelected.length === 0
                    ? "No selected orders need courier assignment"
                    : `Select at most ${BULK_ASSIGN_MAX} orders`
                  : "Assign couriers & book selected pending orders"
              }
            >
              <button
                onClick={() => setBulkAssignModalOpen(true)}
                disabled={!canBulkAssign}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold bg-primary text-white disabled:opacity-40 disabled:cursor-not-allowed hover:bg-primary/90 transition-colors"
              >
                <Truck className="w-3.5 h-3.5" />
                Assign {assignableSelected.length > 0 ? `(${assignableSelected.length})` : ""}
              </button>
            </Tooltip>
            {labelableSelected.length > 0 && !hasPostPickupSelected && (
              <Tooltip
                title={
                  labelableSelected.length > BULK_LABEL_MAX
                    ? `Select at most ${BULK_LABEL_MAX} orders`
                    : "Download selected labels in one PDF"
                }
              >
                <button
                  onClick={handleBulkLabels}
                  disabled={!canBulkLabels || bulkLabels.isPending}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold bg-background border border-primary/30 text-primary disabled:opacity-40 disabled:cursor-not-allowed hover:bg-primary/[0.06] transition-colors"
                >
                  {bulkLabels.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                  Labels
                </button>
              </Tooltip>
            )}
            <Tooltip
              title={
                !canBulkCancel
                  ? cancelableSelected.length > BULK_CANCEL_MAX
                    ? `Select at most ${BULK_CANCEL_MAX} cancellable orders`
                    : "No selected orders can be cancelled"
                  : "Cancel all selected cancellable orders"
              }
            >
              <button
                onClick={handleBulkCancel}
                disabled={!canBulkCancel || bulkCancel.isPending}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold bg-background border border-red-300 text-red-600 disabled:opacity-40 disabled:cursor-not-allowed hover:bg-red-50 dark:hover:bg-red-500/10 transition-colors"
              >
                {bulkCancel.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <X className="w-3.5 h-3.5" />}
                Cancel
              </button>
            </Tooltip>
            {cancelledSelected.length > 0 && (
              <Tooltip title={`Permanently delete ${cancelledSelected.length} cancelled order${cancelledSelected.length !== 1 ? "s" : ""}`}>
                <button
                  onClick={handleBulkDeleteCancelled}
                  disabled={bulkDeleteCancelled.isPending}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold bg-red-600 text-white disabled:opacity-40 disabled:cursor-not-allowed hover:bg-red-700 transition-colors shadow-sm"
                >
                  {bulkDeleteCancelled.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                  Delete ({cancelledSelected.length})
                </button>
              </Tooltip>
            )}
            <Tooltip
              title={
                !canBulkManifest
                  ? selectedProviders.size > 1
                    ? "All selected orders must use the same courier"
                    : manifestableSelected.length > BULK_MANIFEST_MAX
                      ? `Select at most ${BULK_MANIFEST_MAX}`
                      : "Select orders that are ready to manifest"
                  : ""
              }
            >
              <button
                onClick={handleBulkManifest}
                disabled={!canBulkManifest || bulkManifest.isPending}
                className="px-3 py-1.5 rounded-md text-xs font-semibold bg-primary text-white disabled:opacity-40 disabled:cursor-not-allowed hover:bg-primary/90 transition-colors"
              >
                {bulkManifest.isPending ? "Manifesting…" : `Manifest ${manifestableSelected.length || ""}`}
              </button>
            </Tooltip>
          </div>
        </div>
      )}

      {/* Stats */}
      {isLoading && !stats && (
        <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-2" aria-busy="true" aria-label="Loading order summary">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="flex items-center gap-2.5 px-3 py-2.5 rounded-xl bg-background-elevated border border-border-light">
              <Skeleton className="w-8 h-8 rounded-lg shrink-0" />
              <div className="flex-1 space-y-1.5">
                <Skeleton className="h-3.5 w-14 rounded" />
                <SkeletonText className="w-12" />
              </div>
            </div>
          ))}
        </div>
      )}
      {stats && stats.total > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-2">
          {buildStats(stats).map((s, i) => (
            <StatCard key={s.label} icon={s.icon} label={s.label} value={s.value} color={s.color} index={i} />
          ))}
        </div>
      )}

      {/* Table */}

      <div ref={tableAreaRef}>
        {showSkeleton && isMobile ? (
          <div className="rounded-xl border border-border-light bg-background-elevated overflow-hidden" aria-busy="true" aria-label="Loading orders">
            {Array.from({ length: SKELETON_ROW_COUNT }, (_, i) => <OrdersMobileSkeletonCard key={i} />)}
          </div>
        ) : (
          <ResponsiveTable
            columns={showSkeleton ? skeletonColumns : columns}
            dataSource={showSkeleton ? skeletonRows : filteredOrders}
            rowKey="_id"
            loading={false}
            size="small"
            rowSelection={
              {
                selectedRowKeys,
                onChange: setSelectedRowKeys,
                getCheckboxProps: () => ({ disabled: showSkeleton }),
              }
            }
            onChange={(_pagination, _filters, sorter) => {
              if (!Array.isArray(sorter) && sorter.order) {
                const fieldMap: Record<string, string> = { order: "createdAt", amount: "orderAmount", freight: "rate.freightCharge" };
                setSortField(fieldMap[sorter.columnKey as string] ?? "createdAt");
                setSortOrder(sorter.order === "ascend" ? "asc" : "desc");
              } else {
                setSortField(undefined);
                setSortOrder(undefined);
              }
            }}
            onRow={(record) => (showSkeleton ? {} : {
              onClick: () => navigate(`/orders/${record._id}`),
              className: "cursor-pointer",
            })}
            pagination={
              pagination
                ? {
                  // Local state so the pager moves immediately while the next page loads
                  current: page,
                  pageSize,
                  total: pagination.total,
                  onChange: (p: number, size: number) => {
                    if (size !== pageSize) {
                      setPageSize(size);
                      setPage(1);
                    } else {
                      setPage(p);
                    }
                  },
                  showSizeChanger: true,
                  pageSizeOptions: [...PAGE_SIZE_OPTIONS],
                  showTotal: (total: number, range: [number, number]) =>
                    `${range[0]}–${range[1]} of ${total}`,
                }
                : false
            }
            scroll={isMobile ? { x: 1300 } : { x: 1300, y: tableBodyHeight }}
            locale={{ emptyText: "No matching orders" }}
          />
        )}
      </div>

      <Modal
        title="Assign courier"
        open={!!assigningOrder}
        onCancel={() => setAssigningOrder(null)}
        onOk={handleAssignCourier}
        okText={rebookPending.isPending ? "Booking..." : "Book Shipment"}
        okButtonProps={{ disabled: !assignCourierId || loadingAssignCouriers, loading: rebookPending.isPending }}
        centered
      >
        <div className="space-y-3">
          {assigningOrder && (
            <div className="rounded-xl border border-border-light bg-surface-muted/30 px-3 py-2">
              <p className="text-xs text-muted">Pending order</p>
              <p className="text-sm font-semibold text-foreground">{assigningOrder.orderId}</p>
              {assigningOrder.cancellationError && (
                <p className="text-xs text-amber-700 mt-1">{assigningOrder.cancellationError}</p>
              )}
            </div>
          )}
          <div>
            <label className="text-xs font-semibold text-muted">Courier</label>
            <Select
              className="w-full mt-1"
              loading={loadingAssignCouriers}
              value={assignCourierId}
              onChange={setAssignCourierId}
              placeholder="Select courier"
              options={assignCouriers.map((courier) => ({
                value: courier.courierId,
                label: `${courier.name} - ${formatCurrency(courier.rate.totalCharge)}`,
              }))}
            />
          </div>
        </div>
      </Modal>

      <BulkAssignModal
        open={bulkAssignModalOpen}
        orders={assignableSelected}
        pickupAddresses={pickupAddresses}
        onClose={() => setBulkAssignModalOpen(false)}
        onSuccess={(bookedIds) => {
          setSelectedRowKeys((prev) => prev.filter((k) => !bookedIds.includes(String(k))));
        }}
      />
    </motion.div>
  );
}
