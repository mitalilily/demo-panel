import { useState, type ReactNode } from "react";
import { Alert, Input, InputNumber, Radio, Select, Tag, Tooltip, DatePicker, Popover, Dropdown, message, Modal, Form, Switch } from "antd";
import {
  Banknote,
  Landmark,
  IndianRupee,
  Clock,
  CheckCircle2,
  Users,
  Search,
  Upload,
  Download,
  Zap,
  CreditCard,
  StickyNote,
  MoreVertical,
  CalendarClock,
  Layers,
  Package,
  Plus,
  Minus,
} from "lucide-react";
import { Link } from "react-router-dom";

import PageHeader from "@/components/common/PageHeader";
import { useIsMobile } from "@/hooks/useIsMobile";
import { useCan } from "@/contexts/AuthContext";
import CollapsibleFilters from "@/components/common/CollapsibleFilters";
import ResponsiveTable, { type ResponsiveColumnsType } from "@/components/common/ResponsiveTable";
import { Skeleton, SkeletonBadge, SkeletonText, SkeletonListCard } from "@/components/common/Skeleton";
import { useDeferredFilters } from "@/hooks/useDeferredFilters";
import { useDebounce } from "@/hooks/useDebounce";
import { useAvailableHeight } from "@/hooks/useAvailableHeight";
import { DEFAULT_PAGE_SIZE } from "@/lib/config";
import { DateRangeFilter, toDateBounds } from "@/components/common/DateRangeFilter";
import { formatCourierDisplay, formatCurrency, formatDate } from "@/lib/utils";
import {
  useCodRemittanceStats,
  useCodRemittances,
  useAutoCredit,
  usePayoutCycles,
  useSavePayoutCycle,
  useUserWisePendingSettlements,
  useSettleUserPending,
  useSettleUsersPending,
  useConfirmSettlement,
} from "./queries";
import { codRemittanceApi } from "./api";
import type {
  CodRemittanceItem,
  CodRemittanceOrderItem,
  AdminCodSettlementItem,
  ListRemittancesParams,
  CodSettlementMode,
} from "./types";
import CreditModal from "./components/CreditModal";
import NotesModal from "./components/NotesModal";
import SettlementCsvModal from "./components/SettlementCsvModal";
import SettleBankModal from "./components/SettleBankModal";
import BatchOrdersTable from "./components/BatchOrdersTable";
import CopyableTransactionId from "./components/CopyableTransactionId";
import SellerBankDetails from "./components/SellerBankDetails";
import { groupStatusMeta, remittanceStatusMeta } from "./statusMeta";

const SETTLEMENT_MODE_OPTIONS = [
  { label: "Credit to wallet", value: "wallet" },
  { label: "Settled with bank", value: "bank" },
];

function BankModeWarning() {
  return (
    <Alert
      type="warning"
      showIcon
      message="The seller's wallet will NOT be credited."
    />
  );
}

const PAGE_SIZE_STORAGE_KEY = "demopanel.admin.codRemittance.pageSize";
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

const ACTION_BUTTON_CLASS =
  "inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-border-light text-muted hover:text-foreground hover:border-foreground/20 bg-background-elevated transition-colors";

export default function CodRemittancePage() {
  const isMobile = useIsMobile();
  // Server only sends walletBalance to admins with wallet.view; hide the column otherwise
  const canViewWallet = useCan("wallet.view");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(readStoredPageSize);
  const [sortField, setSortField] = useState<string | undefined>();
  const [sortOrder, setSortOrder] = useState<"asc" | "desc" | undefined>();

  const filters = useDeferredFilters(
    {
      search: "" as string,
      status: undefined as string | undefined,
      dateFrom: undefined as string | undefined,
      dateTo: undefined as string | undefined,
      nextDateFrom: undefined as string | undefined,
      nextDateTo: undefined as string | undefined,
    },
    () => setPage(1),
  );

  const debouncedSearch = useDebounce(filters.applied.search, 400);

  const params: ListRemittancesParams = {
    search: debouncedSearch || undefined,
    status: filters.applied.status,
    ...toDateBounds(filters.applied.dateFrom, filters.applied.dateTo),
    nextDateFrom: filters.applied.nextDateFrom,
    nextDateTo: filters.applied.nextDateTo,
    page,
    limit: pageSize,
    sortField,
    sortOrder,
  };

  const { data: statsData } = useCodRemittanceStats();
  const { data, isLoading, isPlaceholderData } = useCodRemittances(params);
  // Shimmer on first load and on every page/filter/sort change; background refreshes stay silent
  const showSkeleton = isLoading || isPlaceholderData;
  const { ref: tableAreaRef, height: tableBodyHeight } = useAvailableHeight<HTMLDivElement>(
    TABLE_CHROME_HEIGHT,
    TABLE_ROW_HEIGHT * TABLE_MIN_VISIBLE_ROWS,
  );
  const autoCredit = useAutoCredit();
  const { data: payoutCyclesData } = usePayoutCycles();
  const { data: userWiseData, isLoading: userWiseLoading } = useUserWisePendingSettlements();
  const savePayoutCycle = useSavePayoutCycle();
  const settleUserPending = useSettleUserPending();
  const settleUsersPending = useSettleUsersPending();

  const remittances = data?.remittances ?? [];
  const pagination = data?.pagination;

  // Auto-credit state
  const [autoCreditDays, setAutoCreditDays] = useState(30);
  const [autoCreditOpen, setAutoCreditOpen] = useState(false);
  const [exporting, setExporting] = useState(false);

  // Modal states
  const [creditTarget, setCreditTarget] = useState<CodRemittanceItem | null>(null);
  const [bankSettleTarget, setBankSettleTarget] = useState<CodRemittanceItem | null>(null);
  const [notesTarget, setNotesTarget] = useState<(CodRemittanceItem & { remittanceIds?: string[] }) | null>(null);
  const [csvModalOpen, setCsvModalOpen] = useState(false);
  const [cycleModalOpen, setCycleModalOpen] = useState(false);
  const [bulkModalOpen, setBulkModalOpen] = useState(false);
  const [batchCreditTarget, setBatchCreditTarget] = useState<AdminCodSettlementItem | null>(null);
  const [batchUtrNumber, setBatchUtrNumber] = useState("");
  const [batchCreditDate, setBatchCreditDate] = useState<string | undefined>(undefined);
  const [batchAmount, setBatchAmount] = useState<number | undefined>(undefined);
  const [batchNotes, setBatchNotes] = useState<string>("");
  const [batchMode, setBatchMode] = useState<CodSettlementMode>("wallet");
  // When set, the batch modal settles only these remittances (partial settlement)
  const [batchSelectedIds, setBatchSelectedIds] = useState<string[] | null>(null);
  // Orders ticked in each expanded batch, keyed by batch row id
  const [selectedOrderIds, setSelectedOrderIds] = useState<Record<string, string[]>>({});
  const [cycleForm] = Form.useForm();
  const [bulkForm] = Form.useForm();

  const confirmSettlement = useConfirmSettlement();

  function getRowNotes(record: AdminCodSettlementItem): string {
    const notesList = (record.orders || []).map((o) => o.notes).filter(Boolean);
    return notesList[0] || "";
  }

  function handleRowNotes(record: AdminCodSettlementItem) {
    const orders = record.orders || [];
    if (!orders.length) return;
    const existingNotes = getRowNotes(record);
    const firstOrder = orders[0];
    const item: CodRemittanceItem & { remittanceIds?: string[] } = {
      ...toCodRemittanceItem(record, firstOrder),
      notes: existingNotes,
      remittanceIds: orders.map((o) => o._id),
    };
    setNotesTarget(item);
  }

  function toCodRemittanceItem(parent: AdminCodSettlementItem, order: CodRemittanceOrderItem): CodRemittanceItem {
    return {
      _id: order._id,
      userId: parent.userId,
      orderId: order.orderId,
      orderType: "B2C",
      orderNumber: order.orderNumber,
      awbNumber: order.awbNumber,
      courierPartner: order.courierPartner,
      codAmount: order.codAmount,
      remittableAmount: order.remittableAmount,
      status: order.status,
      collectedAt: order.collectedAt || parent.collectedDateStr,
      expectedPayoutAt: null,
      creditedAt: order.creditedAt || undefined,
      bankSettledAt: order.bankSettledAt ?? null,
      bankSettledAmount: order.bankSettledAmount ?? null,
      utrNumber: order.utrNumber || undefined,
      notes: order.notes,
      user: parent.user
        ? {
          email: parent.user.email || "",
          name: parent.user.name ?? null,
          businessName: parent.user.businessName ?? null,
          merchantId: parent.user.merchantId ?? null,
        }
        : undefined,
      payoutCycle: parent.payoutCycle,
    };
  }

  function downloadBatchCsv(record: AdminCodSettlementItem) {
    const headers = [
      "Order Number",
      "AWB Number",
      "Courier",
      "COD Amount",
      "Remittable Amount",
      "Status",
      "UTR Number",
      "Collected At",
    ];
    const rows = (record.orders || []).map((o) => [
      o.orderNumber,
      o.awbNumber,
      formatCourierDisplay(o.courierPartner),
      o.codAmount,
      o.remittableAmount,
      remittanceStatusMeta(o.status).label,
      o.utrNumber || "",
      o.collectedAt ? formatDate(o.collectedAt) : record.collectedDateStr,
    ]);
    const csvContent =
      "data:text/csv;charset=utf-8," +
      [headers.join(","), ...rows.map((e) => e.map((val) => `"${val}"`).join(","))].join("\n");
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute(
      "download",
      `cod_settlement_${record.user?.merchantId || record.userId}_${record.collectedDateStr}.csv`,
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }

  /** Pending orders the batch modal will settle: the selected ones, or every pending order. */
  function batchTargetOrders(r: AdminCodSettlementItem, onlyIds: string[] | null): CodRemittanceOrderItem[] {
    const pending = (r.orders || []).filter((o) => o.status === "pending");
    if (!onlyIds) return pending;
    const ids = new Set(onlyIds);
    return pending.filter((o) => ids.has(o._id));
  }

  function openBatchSettlement(r: AdminCodSettlementItem, mode: CodSettlementMode, onlyIds: string[] | null = null) {
    const targetRemittable = batchTargetOrders(r, onlyIds).reduce((sum, o) => sum + (o.remittableAmount || 0), 0);
    setBatchCreditTarget(r);
    setBatchSelectedIds(onlyIds);
    setBatchMode(mode);
    setBatchUtrNumber("");
    setBatchCreditDate(undefined);
    setBatchAmount(targetRemittable > 0 ? targetRemittable : undefined);
    setBatchNotes("");
  }

  function closeBatchSettlement() {
    setBatchCreditTarget(null);
    setBatchSelectedIds(null);
    setBatchMode("wallet");
    setBatchUtrNumber("");
    setBatchCreditDate(undefined);
    setBatchAmount(undefined);
    setBatchNotes("");
  }

  function handleBatchCredit() {
    if (!batchCreditTarget) return;
    const remittanceIds = batchTargetOrders(batchCreditTarget, batchSelectedIds).map((o) => o._id);
    if (!remittanceIds.length) {
      message.warning(batchSelectedIds ? "None of the selected orders are still pending" : "No pending remittances in this batch");
      return;
    }
    const settledBatchId = batchCreditTarget._id;
    // Wallet mode keeps the old auto-generated reference; bank mode leaves UTR blank if not given.
    const utr = batchUtrNumber.trim() || (batchMode === "wallet" ? `BATCH-${Date.now()}` : undefined);
    confirmSettlement.mutate(
      {
        remittanceIds,
        utrNumber: utr,
        creditDate: batchCreditDate,
        amount: batchAmount,
        notes: batchNotes.trim() || undefined,
        settlementId: batchCreditTarget.settlementId,
        mode: batchMode,
      },
      {
        onSuccess: (res) => {
          message.success(res.message || `Successfully settled ${res.settled ?? res.credited} remittances`);
          setSelectedOrderIds((prev) => ({ ...prev, [settledBatchId]: [] }));
          closeBatchSettlement();
        },
        onError: (err: any) => {
          message.error(err?.message || "Failed to settle batch remittances");
        },
      },
    );
  }

  function handleAutoCredit() {
    autoCredit.mutate(autoCreditDays, {
      onSuccess: (data) => {
        message.success(data.message);
        setAutoCreditOpen(false);
      },
      onError: () => message.error("Auto-credit failed"),
    });
  }

  function handleExport() {
    codRemittanceApi.export({
      status: filters.applied.status,
      ...toDateBounds(filters.applied.dateFrom, filters.applied.dateTo),
      nextDateFrom: filters.applied.nextDateFrom,
      nextDateTo: filters.applied.nextDateTo,
    });
  }

  async function handleExportTable() {
    if (exporting) return;
    setExporting(true);
    try {
      // Same filters and sort as the table, without pagination
      await codRemittanceApi.exportTable({
        search: params.search,
        status: params.status,
        dateFrom: params.dateFrom,
        dateTo: params.dateTo,
        nextDateFrom: params.nextDateFrom,
        nextDateTo: params.nextDateTo,
        sortField,
        sortOrder,
      });
    } catch {
      message.error("Could not export COD remittances");
    } finally {
      setExporting(false);
    }
  }

  function handleSaveCycle(values: { name: string; daysAfterDelivery: number; description?: string; isActive?: boolean }) {
    savePayoutCycle.mutate(values, {
      onSuccess: () => {
        message.success("Payout cycle saved");
        cycleForm.resetFields();
      },
      onError: (err: Error) => message.error(err.message || "Could not save payout cycle"),
    });
  }

  function handleSettleUserWise(values: { userIds: string[]; utrNumber?: string; mode?: CodSettlementMode }) {
    settleUsersPending.mutate(
      { ...values, utrNumber: values.utrNumber?.trim() || undefined, mode: values.mode ?? "wallet" },
      {
        onSuccess: (data) => {
          message.success(data.message);
          bulkForm.resetFields();
          setBulkModalOpen(false);
        },
        onError: (err: Error) => message.error(err.message || "Could not settle seller remittances"),
      },
    );
  }

  const columns: ResponsiveColumnsType<AdminCodSettlementItem> = [
    {
      title: "Collected",
      dataIndex: "collectedDateStr",
      key: "collectedDateStr",
      width: 175,
      align: "left",
      sorter: true,
      render: (dateStr: string, r) => {
        return (
          <div>
            <div className="font-semibold text-foreground text-sm">{dateStr}</div>
            {r.settlementId && (
              <div className="text-xs font-mono text-primary font-medium tracking-tight" title={`Settlement ID: ${r.settlementId}`}>
                {r.settlementId}
              </div>
            )}
          </div>
        );
      },
    },
    {
      title: "User",
      key: "user",
      width: 190,
      align: "left",
      render: (_, r) => (
        <Link
          to={`/users-management/${r.userId}`}
          className="block min-w-0 group"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="text-sm font-medium text-foreground truncate group-hover:text-primary transition-colors">
            {r.user?.businessName || r.user?.name || r.user?.email || "—"}
          </div>
          {r.user?.email && (
            <div className="text-xs text-muted truncate">{r.user.email}</div>
          )}
          {r.user?.merchantId && (
            <div className="text-xs font-mono text-primary/80 truncate">
              ID: {r.user.merchantId}
            </div>
          )}
        </Link>
      ),
    },
    {
      title: "Couriers",
      dataIndex: "couriers",
      key: "couriers",
      width: 130,
      align: "left",
      mobileHidden: true,
      render: (couriers: string[]) => (
        <div className="flex flex-wrap gap-1 max-w-[130px]">
          {couriers?.length ? (
            couriers.map((c) => (
              <Tag key={c} bordered={false} className="text-xs m-0">
                {formatCourierDisplay(c)}
              </Tag>
            ))
          ) : (
            <span className="text-xs text-muted">—</span>
          )}
        </div>
      ),
    },
    {
      title: "Orders",
      key: "ordersCount",
      width: 90,
      align: "center",
      render: (_, r) => (
        <div className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-primary/10 text-primary border border-primary/20">
          <Package size={12} />
          <span>{r.ordersCount ?? r.totalOrders ?? 0}</span>
        </div>
      ),
    },
    {
      title: "COD Amount",
      key: "codAmount",
      width: 130,
      align: "right",
      sorter: true,
      render: (_, r) => (
        <span className="text-sm font-medium text-foreground tabular-nums">
          {formatCurrency(r.codAmount ?? r.codCollected ?? 0)}
        </span>
      ),
    },
    ...(canViewWallet
      ? [
        {
          title: "Wallet",
          dataIndex: "walletBalance",
          key: "walletBalance",
          width: 120,
          align: "right" as const,
          render: (balance: number | null | undefined) => {
            if (balance == null) return <span className="text-muted text-xs">—</span>;
            return (
              <Tooltip title="Seller's current wallet balance">
                <span
                  className={`text-sm font-semibold tabular-nums ${balance < 0 ? "text-red-600" : balance === 0 ? "text-muted" : "text-emerald-600"
                    }`}
                >
                  {formatCurrency(balance)}
                </span>
              </Tooltip>
            );
          },
        },
      ]
      : []),
    {
      title: "COD Cycle",
      key: "payoutCycle",
      width: 100,
      align: "center",
      mobileHidden: true,
      render: (_, r) => (
        <Tag bordered={false} color={r.payoutCycle?.name ? "blue" : "default"} className="m-0">
          {r.payoutCycle?.name || "D+7"}
        </Tag>
      ),
    },
    {
      title: "Next Date",
      dataIndex: "settlementDate",
      key: "settlementDate",
      width: 120,
      align: "left",
      sorter: true,
      render: (dateStr: string, r) => {
        if (r.pendingCount === 0) {
          return <span className="text-muted text-xs">—</span>;
        }
        return (
          <span className="text-xs font-medium text-foreground tabular-nums">
            {dateStr ? formatDate(dateStr) : "—"}
          </span>
        );
      },
    },
    {
      title: "Settled",
      dataIndex: "creditedAt",
      key: "creditedAt",
      width: 140,
      align: "left",
      sorter: true,
      render: (creditedAt: string | null | undefined, r) => {
        if (!creditedAt && !r.bankSettledAt) {
          return <span className="text-muted text-xs">—</span>;
        }
        // bankSettledAt can come from settled_bank OR settled_advance orders.
        // If bankSettledCount is 0, the date is from advance recovery only.
        const hasRealBankSettlement = (r.bankSettledCount ?? 0) > 0;
        return (
          <div className="space-y-0.5">
            {creditedAt && (
              <div className="text-xs font-medium text-emerald-600 tabular-nums" title="Credited to wallet">
                Wallet: {formatDate(creditedAt)}
              </div>
            )}
            {r.bankSettledAt && (
              hasRealBankSettlement ? (
                <div className="text-xs font-medium text-purple-600 tabular-nums" title="Settled with bank">
                  Bank: {formatDate(r.bankSettledAt)}
                </div>
              ) : (
                <div className="text-xs font-medium text-amber-500 tabular-nums" title="Advance Recovery">
                  {formatDate(r.bankSettledAt)}
                </div>
              )
            )}
          </div>
        );
      },
    },
    {
      title: "Transaction ID",
      dataIndex: "utrNumber",
      key: "utrNumber",
      width: 170,
      align: "left",
      render: (utrNumber: string | null | undefined, r) => {
        const utr = utrNumber || r.orders?.find((o) => o.utrNumber)?.utrNumber;
        if (!utr) {
          return <span className="text-muted text-xs">—</span>;
        }
        return <CopyableTransactionId value={utr} />;
      },
    },
    {
      title: "Status",
      dataIndex: "status",
      key: "status",
      width: 170,
      align: "center",
      render: (status: string, r) => {
        const meta = groupStatusMeta(status);
        const settledCount = r.creditedCount + (r.bankSettledCount ?? 0);
        const suffix =
          status === "partial"
            ? ` (${settledCount}/${r.ordersCount})`
            : status === "pending"
              ? ` (${r.pendingCount})`
              : "";
        return (
          <Tooltip
            title={
              status === "partial" || status === "settled"
                ? `Wallet: ${r.creditedCount} · Bank: ${r.bankSettledCount ?? 0} · Pending: ${r.pendingCount}`
                : undefined
            }
          >
            <Tag color={meta.color} bordered={false} className="m-0">
              {meta.label}
              {suffix}
            </Tag>
          </Tooltip>
        );
      },
    },
    {
      title: "Actions",
      key: "actions",
      width: 110,
      align: "right",
      fixed: "right",
      mobileMenu: (r: AdminCodSettlementItem) => {
        const rowNotes = getRowNotes(r);
        return [
          ...(r.pendingCount > 0
            ? [
              {
                key: "batch-credit",
                icon: <CreditCard size={14} />,
                label: "Credit Batch to Wallet",
                onClick: () => openBatchSettlement(r, "wallet"),
              },
              {
                key: "batch-bank",
                icon: <Landmark size={14} />,
                label: "Mark Batch Settled with Bank",
                onClick: () => openBatchSettlement(r, "bank"),
              },
            ]
            : []),
          {
            key: "notes",
            icon: <StickyNote size={14} />,
            label: rowNotes ? "Edit Notes" : "Add Notes",
            onClick: () => handleRowNotes(r),
          },
        ];
      },
      render: (_, r) => {
        const rowNotes = getRowNotes(r);
        return (
          <div className="flex items-center justify-end gap-1">
            {r.pendingCount > 0 && (
              <>
                <Tooltip title="Credit all pending in batch to wallet">
                  <button
                    type="button"
                    onClick={() => openBatchSettlement(r, "wallet")}
                    className="p-1.5 rounded hover:bg-background transition-colors text-muted hover:text-emerald-600"
                  >
                    <CreditCard size={15} />
                  </button>
                </Tooltip>
                <Tooltip title="Mark all pending in batch as settled with bank (no wallet credit)">
                  <button
                    type="button"
                    onClick={() => openBatchSettlement(r, "bank")}
                    className="p-1.5 rounded hover:bg-background transition-colors text-muted hover:text-purple-600"
                  >
                    <Landmark size={15} />
                  </button>
                </Tooltip>
              </>
            )}
            <Tooltip title={rowNotes ? `Notes: ${rowNotes}` : "Add notes"}>
              <button
                type="button"
                onClick={() => handleRowNotes(r)}
                className={`p-1.5 rounded hover:bg-background transition-colors ${rowNotes ? "text-amber-500" : "text-muted hover:text-foreground"
                  }`}
              >
                <StickyNote size={15} />
              </button>
            </Tooltip>
          </div>
        );
      },
    },
  ];

  function renderBatchOrders(record: AdminCodSettlementItem) {
    return (
      <BatchOrdersTable
        record={record}
        selectedIds={selectedOrderIds[record._id] ?? []}
        onSelectionChange={(ids) => setSelectedOrderIds((prev) => ({ ...prev, [record._id]: ids }))}
        onSettleSelected={(mode, ids) => openBatchSettlement(record, mode, ids)}
        onCreditOrder={(o) => setCreditTarget(toCodRemittanceItem(record, o))}
        onBankSettleOrder={(o) => setBankSettleTarget(toCodRemittanceItem(record, o))}
        onEditNotes={(o) => setNotesTarget(toCodRemittanceItem(record, o))}
        onDownloadCsv={() => downloadBatchCsv(record)}
      />
    );
  }

  // ── Shimmer placeholders (same columns/widths as the real table) ──
  const skeletonCells: Record<string, ReactNode> = {
    collectedDateStr: (
      <div className="space-y-1.5">
        <Skeleton className="h-3.5 w-24 rounded" />
        <SkeletonText className="w-16" />
      </div>
    ),
    user: (
      <div className="space-y-1.5">
        <SkeletonText className="w-36" />
        <SkeletonText className="w-24" />
      </div>
    ),
    couriers: <Skeleton className="h-5 w-20 rounded-md" />,
    ordersCount: <SkeletonText className="w-8" />,
    codAmount: <Skeleton className="h-3.5 w-16 rounded" />,
    walletBalance: <Skeleton className="h-3.5 w-16 rounded" />,
    payoutCycle: <SkeletonBadge className="h-5 w-14" />,
    settlementDate: <SkeletonText className="w-20" />,
    creditedAt: <SkeletonText className="w-20" />,
    utrNumber: <SkeletonText className="w-24" />,
    status: <SkeletonBadge className="h-5 w-24" />,
    actions: (
      <div className="flex justify-end gap-1.5">
        <Skeleton className="h-6 w-16 rounded" />
        <Skeleton className="h-6 w-6 rounded" />
      </div>
    ),
  };
  const skeletonColumns: ResponsiveColumnsType<AdminCodSettlementItem> = columns.map((col) => ({
    ...col,
    sorter: undefined,
    mobileMenu: undefined,
    render: () => skeletonCells[String(col.key)] ?? <SkeletonText className="w-16" />,
  }));
  const skeletonRows = Array.from(
    { length: Math.min(pageSize, SKELETON_ROW_COUNT) },
    (_, i) => ({ _id: `skeleton-${i}` }) as AdminCodSettlementItem,
  );

  return (
    <div className="space-y-4">
      <PageHeader
        icon={Banknote}
        title="COD Remittance"
        subtitle="Track and process COD settlements"
        stats={
          statsData
            ? [
              {
                icon: Clock,
                iconColor: "text-orange-500",
                value: statsData.totalPending,
                label: "pending (₹)",
              },
              {
                icon: CheckCircle2,
                iconColor: "text-emerald-500",
                value: statsData.todayCredited,
                label: "today credited (₹)",
              },
              {
                icon: IndianRupee,
                iconColor: "text-blue-500",
                value: statsData.totalCredited,
                label: "total credited (₹)",
              },
              {
                icon: Landmark,
                iconColor: "text-purple-500",
                value: statsData.totalBankSettled ?? 0,
                label: "settled with bank (₹)",
              },
              {
                icon: Users,
                iconColor: "text-purple-500",
                value: statsData.usersWithPending,
                label: "users pending",
              },
            ]
            : undefined
        }
        filters={
          <CollapsibleFilters
            activeCount={
              [
                filters.draft.status,
                filters.draft.dateFrom || filters.draft.dateTo,
                filters.draft.nextDateFrom || filters.draft.nextDateTo,
              ].filter(Boolean).length
            }
            onApply={filters.apply}
            onClearAll={filters.clearAll}
            primary={[
              {
                key: "search",
                label: "Search",
                width: "260px",
                // Pushes the whole filter group to the right end of the row
                alignEnd: true,
                render: (
                  <Input
                    placeholder="Order, AWB, email, merchant ID..."
                    prefix={<Search size={14} className="text-muted" />}
                    value={filters.draft.search}
                    onChange={(e) => filters.setFilter("search", e.target.value)}
                    allowClear
                    size="middle"
                  />
                ),
              },
              {
                key: "status",
                label: "Status",
                width: "140px",
                render: (
                  <Select
                    allowClear
                    placeholder="All"
                    value={filters.draft.status}
                    onChange={(v) => filters.setFilter("status", v || undefined)}
                    className="w-full"
                    size="middle"
                    options={[
                      { label: "Pending", value: "pending" },
                      { label: "Credited to Wallet", value: "credited" },
                      { label: "Settled with Bank", value: "settled_bank" },
                      { label: "Advance Recovery", value: "settled_advance" },
                    ]}
                  />
                ),
              },
              {
                key: "dates",
                label: "Date range",
                width: "360px",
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
              {
                key: "nextDates",
                label: "Next Date",
                width: "360px",
                render: (
                  <DateRangeFilter
                    allowAllTime

                    from={filters.draft.nextDateFrom ?? ""}
                    to={filters.draft.nextDateTo ?? ""}
                    onChange={(from, to) => {
                      filters.setFilter("nextDateFrom", from || undefined);
                      filters.setFilter("nextDateTo", to || undefined);
                    }}
                  />
                ),
              },
            ]}
            extra={
              isMobile ? (
                <Dropdown
                  menu={{
                    items: [
                      {
                        key: "cycles",
                        icon: <CalendarClock size={14} />,
                        label: "Payout Cycles",
                        onClick: () => setCycleModalOpen(true),
                      },
                      {
                        key: "bulk",
                        icon: <Layers size={14} />,
                        label: "Bulk Settlement",
                        onClick: () => setBulkModalOpen(true),
                      },
                      {
                        key: "csv",
                        icon: <Upload size={14} />,
                        label: "Upload CSV",
                        onClick: () => setCsvModalOpen(true),
                      },
                      {
                        key: "auto",
                        icon: <Zap size={14} />,
                        label: "Auto-Credit",
                        onClick: handleAutoCredit,
                      },
                      {
                        key: "export",
                        icon: <Download size={14} />,
                        label: "Export",
                        onClick: handleExport,
                      },
                      {
                        key: "export-table",
                        icon: <Download size={14} />,
                        label: "Export Table",
                        disabled: exporting,
                        onClick: handleExportTable,
                      },
                    ],
                  }}
                  trigger={["click"]}
                >
                  <button className="p-2 rounded-lg border border-border-light text-muted hover:text-foreground hover:border-foreground/20 bg-background-elevated transition-colors">
                    <MoreVertical size={14} />
                  </button>
                </Dropdown>
              ) : undefined
            }
          />
        }
      />

      {/* Actions — own row under the filters, left-aligned (mobile uses the ⋮ menu) */}
      {!isMobile && (
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            onClick={() => setCycleModalOpen(true)}
            className={ACTION_BUTTON_CLASS}
          >
            <CalendarClock size={13} />
            Payout Cycles
          </button>
          <button
            onClick={() => setBulkModalOpen(true)}
            className={ACTION_BUTTON_CLASS}
          >
            <Layers size={13} />
            Bulk Settlement
          </button>
          <button
            onClick={() => setCsvModalOpen(true)}
            className={ACTION_BUTTON_CLASS}
          >
            <Upload size={13} />
            Upload CSV
          </button>
          <Popover
            open={autoCreditOpen}
            onOpenChange={setAutoCreditOpen}
            trigger="click"
            placement="bottomLeft"
            content={
              <div className="w-56 space-y-3">
                <p className="text-xs text-muted">
                  Credit all pending remittances older than:
                </p>
                <div className="flex items-center gap-2">
                  <InputNumber
                    min={1}
                    max={365}
                    value={autoCreditDays}
                    onChange={(v) => v && setAutoCreditDays(v)}
                    size="small"
                    className="w-20"
                  />
                  <span className="text-sm text-foreground">days</span>
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    onClick={() => setAutoCreditOpen(false)}
                    className="px-2.5 py-1 text-xs rounded border border-border-light text-muted hover:text-foreground transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={handleAutoCredit}
                    disabled={autoCredit.isPending}
                    className="px-2.5 py-1 text-xs rounded bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50 transition-colors"
                  >
                    {autoCredit.isPending ? "Processing…" : "Credit Now"}
                  </button>
                </div>
              </div>
            }
          >
            <button
              className={ACTION_BUTTON_CLASS}
            >
              <Zap size={13} />
              Auto-Credit
            </button>
          </Popover>
          <button
            onClick={handleExport}
            className={ACTION_BUTTON_CLASS}
          >
            <Download size={13} />
            Export
          </button>
          <button
            onClick={handleExportTable}
            disabled={exporting}
            className={`${ACTION_BUTTON_CLASS} disabled:opacity-50`}
          >
            <Download size={13} />
            {exporting ? "Exporting…" : "Export Table"}
          </button>
        </div>
      )}

      <div ref={tableAreaRef}>
        {showSkeleton && isMobile ? (
          <div className="rounded-xl border border-border-light bg-background-elevated overflow-hidden" aria-busy="true" aria-label="Loading COD remittances">
            {Array.from({ length: SKELETON_ROW_COUNT }, (_, i) => <SkeletonListCard key={i} />)}
          </div>
        ) : (
          <ResponsiveTable
            columns={showSkeleton ? skeletonColumns : columns}
            dataSource={showSkeleton ? skeletonRows : remittances}
            rowKey="_id"
            loading={false}
            size="middle"
            expandable={{
              expandedRowRender: renderBatchOrders,
              rowExpandable: (r) => Boolean(r.orders && r.orders.length > 0),
              expandIcon: ({ expanded, onExpand, record }) => {
                if (!record.orders || record.orders.length === 0) {
                  return <span className="inline-block w-5" />;
                }
                return (
                  <button
                    type="button"
                    onClick={(e) => onExpand(record, e)}
                    className={`w-5 h-5 flex items-center justify-center rounded border transition-colors ${expanded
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
            scroll={isMobile ? { x: 1500 } : { x: 1500, y: tableBodyHeight }}
            locale={{ emptyText: "No remittances found" }}
          />
        )}
      </div>

      <CreditModal
        open={!!creditTarget}
        onClose={() => setCreditTarget(null)}
        remittance={creditTarget}
      />

      <SettleBankModal
        open={!!bankSettleTarget}
        onClose={() => setBankSettleTarget(null)}
        remittance={bankSettleTarget}
      />

      <NotesModal
        open={!!notesTarget}
        onClose={() => setNotesTarget(null)}
        remittance={notesTarget}
      />

      <SettlementCsvModal open={csvModalOpen} onClose={() => setCsvModalOpen(false)} />

      <Modal
        title={`${batchMode === "bank" ? "Settle Batch with Bank" : "Credit Batch to Wallet"} (${batchCreditTarget?.collectedDateStr})`}
        open={!!batchCreditTarget}
        onCancel={closeBatchSettlement}
        onOk={handleBatchCredit}
        confirmLoading={confirmSettlement.isPending}
        okText={
          batchSelectedIds
            ? batchMode === "bank"
              ? `Mark ${batchSelectedIds.length} Selected as Settled with Bank`
              : `Credit ${batchSelectedIds.length} Selected Orders`
            : batchMode === "bank"
              ? "Mark All Pending as Settled with Bank"
              : "Credit All Pending Orders"
        }
        destroyOnClose
        width={batchMode === "bank" ? 960 : 720}
      >
        {batchCreditTarget && (
          <div className="space-y-3">
            <Radio.Group
              optionType="button"
              buttonStyle="solid"
              options={SETTLEMENT_MODE_OPTIONS}
              value={batchMode}
              onChange={(e) => setBatchMode(e.target.value as CodSettlementMode)}
            />
            {batchMode === "bank" && <BankModeWarning />}
            {/* Settlement summary and seller bank details side by side (stacked on small screens) */}
            <div
              className={`grid grid-cols-1 gap-3 items-start ${batchMode === "bank" && batchCreditTarget.userId ? "md:grid-cols-2" : ""
                }`}
            >
              <div className="rounded-lg border border-border-light bg-background-elevated p-3 text-xs space-y-1.5">
                <div>
                  <span className="text-muted">Settlement ID:</span>{" "}
                  <span className="font-mono font-semibold text-primary">
                    {batchCreditTarget.settlementId || "—"}
                  </span>
                </div>
                <div>
                  <span className="text-muted">Seller:</span>{" "}
                  <span className="font-semibold text-foreground">
                    {batchCreditTarget.user?.businessName ||
                      batchCreditTarget.user?.name ||
                      batchCreditTarget.user?.email}
                  </span>
                  {batchCreditTarget.user?.merchantId && (
                    <span className="ml-2 font-mono text-xs text-muted">
                      ({batchCreditTarget.user.merchantId})
                    </span>
                  )}
                </div>
                <div>
                  <span className="text-muted">Date:</span>{" "}
                  <span className="font-semibold text-foreground">
                    {batchCreditTarget.collectedDateStr}
                  </span>
                </div>
                <div>
                  <span className="text-muted">COD Amount (Whole Day):</span>{" "}
                  <span className="font-semibold text-foreground">
                    {formatCurrency(batchCreditTarget.codAmount ?? batchCreditTarget.codCollected ?? 0)}
                  </span>
                </div>
                <div>
                  <span className="text-muted">
                    {batchSelectedIds ? "Selected Orders to Settle:" : "Pending Orders to Settle:"}
                  </span>{" "}
                  <span className="font-bold text-foreground">
                    {batchTargetOrders(batchCreditTarget, batchSelectedIds).length} of {batchCreditTarget.ordersCount}
                  </span>
                  {batchSelectedIds && (
                    <span className="ml-1 text-muted">
                      ({batchCreditTarget.orders.filter((o) => o.status === "pending").length} pending in batch)
                    </span>
                  )}
                </div>
                <div>
                  <span className="text-muted">COD Amount (Selected):</span>{" "}
                  <span className="font-semibold text-foreground">
                    {formatCurrency(
                      batchTargetOrders(batchCreditTarget, batchSelectedIds).reduce((sum, o) => sum + (o.codAmount || 0), 0),
                    )}
                  </span>
                </div>
                <div>
                  <span className="text-muted">Total Remittable Amount:</span>{" "}
                  <span className="font-bold text-emerald-600">
                    {formatCurrency(
                      batchTargetOrders(batchCreditTarget, batchSelectedIds).reduce(
                        (sum, o) => sum + (o.remittableAmount || 0),
                        0,
                      ),
                    )}
                  </span>
                </div>
              </div>
              {batchMode === "bank" && batchCreditTarget.userId && (
                <div className="max-h-72 overflow-y-auto pr-1">
                  <SellerBankDetails userId={batchCreditTarget.userId} />
                </div>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-foreground mb-1">
                  {batchMode === "bank" ? "UTR / bank reference (optional)" : "UTR Number"}
                </label>
                <Input
                  placeholder="Bank UTR or transaction ID"
                  value={batchUtrNumber}
                  onChange={(e) => setBatchUtrNumber(e.target.value)}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-foreground mb-1">
                  {batchMode === "bank" ? "Bank Transfer Date" : "Credit Date"}
                </label>
                <DatePicker
                  className="w-full"
                  placeholder="Defaults to now"
                  onChange={(date) => setBatchCreditDate(date ? date.toISOString() : undefined)}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-foreground mb-1">
                  Amount (override)
                </label>
                <InputNumber
                  className="w-full"
                  min={0.01}
                  precision={2}
                  prefix="₹"
                  value={batchAmount}
                  onChange={(val) => setBatchAmount(val ?? undefined)}
                  placeholder={batchMode === "bank" ? "Amount paid to bank" : "Amount to credit"}
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-foreground mb-1">
                Notes
              </label>
              <Input.TextArea
                rows={2}
                placeholder="Optional notes for this batch settlement"
                value={batchNotes}
                onChange={(e) => setBatchNotes(e.target.value)}
              />
            </div>
          </div>
        )}
      </Modal>

      <Modal
        title="COD payout cycles"
        open={cycleModalOpen}
        onCancel={() => setCycleModalOpen(false)}
        footer={null}
        width={720}
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {(payoutCyclesData?.cycles ?? []).map((cycle) => (
              <div key={cycle._id} className="rounded-lg border border-border-light bg-background p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-foreground">{cycle.name}</span>
                  <Tag bordered={false} color={cycle.isActive ? "green" : "default"}>
                    {cycle.isActive ? "Active" : "Hidden"}
                  </Tag>
                </div>
                <p className="mt-1 text-xs text-muted">
                  {cycle.daysAfterDelivery === 0 ? "Custom/manual cycle" : `${cycle.daysAfterDelivery} days after COD collection`}
                </p>
                {cycle.description && <p className="mt-1 text-xs text-muted">{cycle.description}</p>}
              </div>
            ))}
          </div>

          <Form
            form={cycleForm}
            layout="vertical"
            initialValues={{ name: "Custom", daysAfterDelivery: 0, isActive: true }}
            onFinish={handleSaveCycle}
            className="rounded-xl border border-border-light bg-background-elevated p-4"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Form.Item name="name" label="Cycle name" rules={[{ required: true }]}>
                <Input placeholder="D+5 or Weekend payout" />
              </Form.Item>
              <Form.Item name="daysAfterDelivery" label="Days after collection" rules={[{ required: true }]}>
                <InputNumber min={0} max={365} className="w-full" />
              </Form.Item>
            </div>
            <Form.Item name="description" label="Description">
              <Input.TextArea rows={2} placeholder="Shown to sellers while selecting the cycle" />
            </Form.Item>
            <div className="flex items-center justify-between gap-3">
              <Form.Item name="isActive" valuePropName="checked" className="!mb-0">
                <Switch checkedChildren="Active" unCheckedChildren="Hidden" />
              </Form.Item>
              <button
                type="submit"
                disabled={savePayoutCycle.isPending}
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-primary text-white hover:bg-primary-hover disabled:opacity-60 transition-colors"
              >
                {savePayoutCycle.isPending ? "Saving..." : "Save Cycle"}
              </button>
            </div>
          </Form>
        </div>
      </Modal>

      <Modal
        title="User-wise bulk settlement"
        open={bulkModalOpen}
        onCancel={() => setBulkModalOpen(false)}
        footer={null}
        width={820}
      >
        <Form form={bulkForm} layout="vertical" onFinish={handleSettleUserWise} className="space-y-3">
          <Form.Item
            name="userIds"
            label="Sellers"
            rules={[{ required: true, message: "Select at least one seller" }]}
          >
            <Select
              mode="multiple"
              showSearch
              loading={userWiseLoading}
              placeholder="Select sellers with pending COD"
              optionFilterProp="label"
              maxTagCount="responsive"
              options={(userWiseData?.users ?? []).map((row) => ({
                value: row.userId,
                label: `${[row.user?.merchantId, row.user?.businessName || row.user?.name || row.user?.email || row.userId].filter(Boolean).join(" - ")} - ${formatCurrency(row.pendingAmount)} pending`,
              }))}
            />
          </Form.Item>
          <Form.Item shouldUpdate noStyle>
            {({ getFieldValue }) => {
              const selectedIds = (getFieldValue("userIds") as string[] | undefined) ?? [];
              const selectedRows = (userWiseData?.users ?? []).filter((row) => selectedIds.includes(row.userId));
              const totalAmount = selectedRows.reduce((sum, row) => sum + row.pendingAmount, 0);
              const totalCount = selectedRows.reduce((sum, row) => sum + row.pendingCount, 0);
              return selectedIds.length ? (
                <div className="rounded-lg border border-border-light bg-background-elevated px-3 py-2 text-xs text-muted">
                  <span className="font-semibold text-foreground">{selectedIds.length}</span> sellers selected |{" "}
                  <span className="font-semibold text-foreground">{totalCount}</span> remittances |{" "}
                  <span className="font-semibold text-foreground">{formatCurrency(totalAmount)}</span>
                </div>
              ) : null;
            }}
          </Form.Item>
          <Form.Item name="mode" label="Settle as" initialValue="wallet">
            <Radio.Group optionType="button" buttonStyle="solid" options={SETTLEMENT_MODE_OPTIONS} />
          </Form.Item>
          <Form.Item shouldUpdate={(prev, next) => prev.mode !== next.mode} noStyle>
            {({ getFieldValue }) => {
              const isBank = getFieldValue("mode") === "bank";
              return (
                <>
                  {isBank && (
                    <div className="mb-3">
                      <BankModeWarning />
                    </div>
                  )}
                  <Form.Item
                    name="utrNumber"
                    label={isBank ? "UTR / bank reference (optional)" : "UTR / payout reference"}
                    rules={[{ required: !isBank, message: "UTR is required when crediting the wallet" }]}
                  >
                    <Input placeholder="Bank UTR or internal settlement reference" />
                  </Form.Item>
                  <button
                    type="submit"
                    disabled={settleUserPending.isPending || settleUsersPending.isPending}
                    className="w-full px-4 py-2 rounded-lg text-xs font-semibold bg-primary text-white hover:bg-primary-hover disabled:opacity-60 transition-colors"
                  >
                    {settleUsersPending.isPending
                      ? "Settling..."
                      : isBank
                        ? "Mark Selected Sellers Settled with Bank"
                        : "Credit Selected Sellers to Wallet"}
                  </button>
                </>
              );
            }}
          </Form.Item>
        </Form>

        <div className="mt-4 max-h-72 overflow-auto rounded-xl border border-border-light">
          {(userWiseData?.users ?? []).map((row) => (
            <div key={row.userId} className="flex items-center justify-between gap-3 border-b border-border-light last:border-0 p-3">
              <div className="min-w-0">
                <p className="text-sm font-medium text-foreground truncate">{row.user?.businessName || row.user?.name || row.user?.email || "Seller"}</p>
                <p className="text-xs text-muted">
                  {row.pendingCount} remittances | Cycle {row.payoutCycle?.name || "D+7"}
                  {row.expectedPayoutAt ? ` | Expected ${formatDate(row.expectedPayoutAt)}` : ""}
                </p>
              </div>
              <span className="text-sm font-bold text-foreground tabular-nums">{formatCurrency(row.pendingAmount)}</span>
            </div>
          ))}
        </div>
      </Modal>
    </div>
  );
}
