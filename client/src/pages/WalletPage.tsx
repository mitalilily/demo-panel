import { useState, useMemo, useCallback, type ReactNode } from "react";
import { motion } from "framer-motion";
import { Select, Button, Dropdown } from "antd";
import type { MenuProps } from "antd";
import { Download, FileText, ListFilter } from "lucide-react";
import dayjs from "dayjs";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import {
  useWalletBalance,
  useWalletTransactions,
  useCreateRechargeOrder,
  useVerifyRecharge,
} from "@/queries/useWallet";
import { useDeferredFilters } from "@/hooks/useDeferredFilters";
import { useIsMobile } from "@/hooks/useIsMobile";
import { useAvailableHeight } from "@/hooks/useAvailableHeight";
import {
  ResponsiveTable,
  CollapsibleFilters,
  DateRangeFilter,
  Skeleton,
  SkeletonBadge,
  SkeletonText,
  OrdersMobileSkeletonCard,
} from "@/components/common";
import type { ResponsiveColumnsType } from "@/components/common/ResponsiveTable";
import {
  BalanceCard,
  RechargeCard,
  WalletStatCards,
  transactionColumns,
  MobileTransactionCard,
} from "@/components/wallet";
import { walletApi, type WalletTransaction } from "@/lib/walletApi";
import { formatCurrency, formatKeyword } from "@/lib/utils";
import { loadRazorpayScript, openRazorpayCheckout } from "@/lib/razorpay";

// ── Constants ──

const PAGE_SIZE = 10;
const PAGE_SIZE_STORAGE_KEY = "demopanel.wallet.pageSize";
const PAGE_SIZE_OPTIONS = ["10", "20", "50", "100"] as const;
const PAGE_SIZE_VALUES = PAGE_SIZE_OPTIONS.map(Number);

const SKELETON_ROW_COUNT = 8;

// ── Shimmer placeholders for the passbook (same columns/widths as the real table) ──

const skeletonTransactionCells: Record<string, ReactNode> = {
  reason: (
    <div className="flex items-center gap-2.5">
      <Skeleton className="h-8 w-8 rounded-full shrink-0" />
      <div className="flex-1 space-y-1.5">
        <Skeleton className="h-3.5 w-40 rounded" />
        <SkeletonText className="w-20" />
      </div>
    </div>
  ),
  createdAt: (
    <div className="space-y-1.5">
      <SkeletonText className="w-20" />
      <SkeletonText className="w-14" />
    </div>
  ),
  type: <SkeletonBadge className="h-5 w-14" />,
  amount: <Skeleton className="h-3.5 w-20 rounded ml-auto" />,
};

const skeletonTransactionColumns: ResponsiveColumnsType<WalletTransaction> = transactionColumns.map((col) => ({
  ...col,
  render: () => skeletonTransactionCells[String(col.key)] ?? <SkeletonText className="w-16" />,
}));

const skeletonTransactionRows = Array.from(
  { length: SKELETON_ROW_COUNT },
  (_, i) => ({ _id: `skeleton-${i}` }) as WalletTransaction,
);

function readStoredPageSize(): number {
  try {
    const stored = Number(window.localStorage.getItem(PAGE_SIZE_STORAGE_KEY));
    return PAGE_SIZE_VALUES.includes(stored) ? stored : PAGE_SIZE;
  } catch {
    return PAGE_SIZE;
  }
}
// Table header + pagination bar + page bottom padding sit outside the scrolling rows
const TABLE_CHROME_HEIGHT = 150;
const TABLE_ROW_HEIGHT = 64;
const TABLE_MIN_VISIBLE_ROWS = 10;

type Filters = {
  [key: string]: unknown;
  type: "credit" | "debit" | undefined;
  serviceProvider: string | undefined;
  dateFrom: string | undefined;
  dateTo: string | undefined;
};

const INITIAL_FILTERS: Filters = {
  type: undefined,
  serviceProvider: undefined,
  dateFrom: undefined,
  dateTo: undefined,
};

// ── Page ──

export function WalletPage() {
  const { user } = useAuth();
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(readStoredPageSize);
  const [amount, setAmount] = useState("");
  const [isProcessing, setIsProcessing] = useState(false);
  const [sortField, setSortField] = useState<string | undefined>();
  const [sortOrder, setSortOrder] = useState<"asc" | "desc" | undefined>();
  const [isExporting, setIsExporting] = useState(false);

  const isMobile = useIsMobile();
  const { ref: tableAreaRef, height: tableBodyHeight } = useAvailableHeight<HTMLDivElement>(
    TABLE_CHROME_HEIGHT,
    TABLE_ROW_HEIGHT * TABLE_MIN_VISIBLE_ROWS,
  );

  const { draft, applied, setFilter, apply, clearAll } = useDeferredFilters<Filters>(
    INITIAL_FILTERS,
    () => setPage(1),
  );

  const { data: walletData, isLoading: balanceLoading } = useWalletBalance();
  const { data: txnData, isLoading: txnLoading, isPlaceholderData: txnPlaceholder } = useWalletTransactions({
    type: applied.type,
    serviceProvider: applied.serviceProvider,
    // Server filters createdAt between these instants, so cover the whole selected days
    dateFrom: applied.dateFrom ? dayjs(applied.dateFrom).startOf("day").toISOString() : undefined,
    dateTo: applied.dateTo ? dayjs(applied.dateTo).endOf("day").toISOString() : undefined,
    page,
    limit: pageSize,
    sortField,
    sortOrder,
  });

  const createOrder = useCreateRechargeOrder();
  const verifyRecharge = useVerifyRecharge();

  const transactions = txnData?.transactions ?? [];
  // Shimmer on first load and on every page/filter/sort change; background refreshes stay silent
  const showTxnSkeleton = txnLoading || txnPlaceholder;
  const pagination = txnData?.pagination;

  const courierOptions = useMemo(() => {
    return (txnData?.courierOptions ?? []).map((sp) => ({
      label: formatKeyword(sp),
      value: sp,
    }));
  }, [txnData?.courierOptions]);

  const activeCount = useMemo(() => {
    let count = 0;
    if (applied.type) count++;
    if (applied.serviceProvider) count++;
    if (applied.dateFrom || applied.dateTo) count++;
    return count;
  }, [applied]);

  // ── Export handler ──

  const buildExportParams = useCallback((withFilters: boolean) => {
    if (!withFilters) return undefined;
    return {
      type: applied.type,
      serviceProvider: applied.serviceProvider,
      dateFrom: applied.dateFrom ? dayjs(applied.dateFrom).startOf("day").toISOString() : undefined,
      dateTo: applied.dateTo ? dayjs(applied.dateTo).endOf("day").toISOString() : undefined,
    };
  }, [applied]);

  const handleExport = useCallback(async (withFilters: boolean) => {
    setIsExporting(true);
    try {
      await walletApi.exportTransactions(buildExportParams(withFilters));
    } catch {
      toast.error("Failed to export transactions");
    } finally {
      setIsExporting(false);
    }
  }, [buildExportParams]);

  const exportMenuItems: MenuProps["items"] = useMemo(() => [
    {
      key: "filtered",
      label: (
        <div className="flex items-start gap-2.5 py-0.5">
          <ListFilter size={14} className="text-primary mt-0.5 shrink-0" />
          <div>
            <div className="text-xs font-medium text-foreground leading-snug">
              {activeCount > 0 ? `With filters (${activeCount} active)` : "With filters"}
            </div>
            <div className="text-xs text-muted leading-snug mt-0.5">Export current filtered view</div>
          </div>
        </div>
      ),
      onClick: () => handleExport(true),
    },
    {
      key: "all",
      label: (
        <div className="flex items-start gap-2.5 py-0.5">
          <FileText size={14} className="text-muted mt-0.5 shrink-0" />
          <div>
            <div className="text-xs font-medium text-foreground leading-snug">All transactions</div>
            <div className="text-xs text-muted leading-snug mt-0.5">Complete transaction history</div>
          </div>
        </div>
      ),
      onClick: () => handleExport(false),
    },
  ], [activeCount, handleExport]);

  // ── Recharge handler ──

  const handleRecharge = useCallback(async () => {
    const numAmount = Number(amount);
    if (!numAmount || numAmount < 100) {
      toast.error("Minimum recharge amount is ₹100");
      return;
    }
    if (numAmount > 500000) {
      toast.error("Maximum recharge amount is ₹5,00,000");
      return;
    }

    setIsProcessing(true);

    try {
      await loadRazorpayScript();
      const order = await createOrder.mutateAsync(numAmount);

      openRazorpayCheckout({
        key: order.keyId,
        amount: order.amount * 100,
        currency: order.currency,
        order_id: order.orderId,
        name: "SearchCraft",
        description: `Wallet Recharge - ${formatCurrency(order.amount)}`,
        prefill: {
          name: user?.name ?? "",
          email: user?.email ?? "",
          contact: user?.phone ?? "",
        },
        theme: { color: "#168594" },
        handler: async (response) => {
          try {
            const result = await verifyRecharge.mutateAsync({
              razorpayOrderId: response.razorpay_order_id,
              razorpayPaymentId: response.razorpay_payment_id,
              razorpaySignature: response.razorpay_signature,
            });
            toast.success(`${formatCurrency(result.creditedAmount)} added to wallet`, {
              description: `New balance: ${formatCurrency(result.balance)}`,
            });
            setAmount("");
          } catch {
            toast.error("Payment verification failed. Contact support if amount was deducted.");
          } finally {
            setIsProcessing(false);
          }
        },
        modal: {
          ondismiss: () => setIsProcessing(false),
        },
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to initiate payment");
      setIsProcessing(false);
    }
  }, [amount, user, createOrder, verifyRecharge]);

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35 }}
      className="max-w-5xl mx-auto"
    >
      {/* Header */}
      <div className="mb-6">
        <h1 className="text-lg font-bold text-foreground">Wallet</h1>
        <p className="text-xs text-muted mt-0.5">
          Manage your wallet balance and view transaction history
        </p>
      </div>

      {/* Balance + Recharge */}
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-4 mb-6">
        <BalanceCard
          balance={walletData?.balance}
          creditLimit={walletData?.creditLimit}
          usedCredit={walletData?.usedCredit}
          availableBalance={walletData?.availableBalance}
          isLoading={balanceLoading}
        />
        <RechargeCard
          amount={amount}
          onAmountChange={setAmount}
          onRecharge={handleRecharge}
          isProcessing={isProcessing}
        />
      </div>

      {/* Stats */}
      <WalletStatCards
        balance={walletData?.balance}
        creditLimit={walletData?.creditLimit}
        usedCredit={walletData?.usedCredit}
        availableCredit={walletData?.availableCredit}
        balanceLoading={balanceLoading}
      />

      {/* Filters */}
      <div className="mb-4">
        <CollapsibleFilters
          primary={[
            {
              key: "type",
              label: "Type",
              width: "160px",
              render: (
                <Select
                  value={draft.type}
                  onChange={(val) => setFilter("type", val)}
                  placeholder="All types"
                  allowClear
                  className="w-full"
                  options={[
                    { label: "Credit", value: "credit" },
                    { label: "Debit", value: "debit" },
                  ]}
                />
              ),
            },
            {
              key: "serviceProvider",
              label: "Courier",
              width: "180px",
              render: (
                <Select
                  value={draft.serviceProvider}
                  onChange={(val) => setFilter("serviceProvider", val)}
                  placeholder="All couriers"
                  allowClear
                  className="w-full"
                  options={courierOptions}
                />
              ),
            },
            {
              key: "dates",
              label: "Date range",
              width: "380px",
              render: (
                <DateRangeFilter
                  allowAllTime
                  from={draft.dateFrom ?? ""}
                  to={draft.dateTo ?? ""}
                  onChange={(from, to) => {
                    setFilter("dateFrom", from || undefined);
                    setFilter("dateTo", to || undefined);
                  }}
                />
              ),
            },
          ]}
          activeCount={activeCount}
          onApply={apply}
          onClearAll={clearAll}
          extra={
            <div className="flex items-center gap-2">
              {pagination && (
                <span className="inline-flex items-center h-6 px-2.5 rounded-full border border-border-light bg-background-elevated text-xs font-medium text-muted tabular-nums">
                  {pagination.total.toLocaleString("en-IN")} txn{pagination.total !== 1 ? "s" : ""}
                </span>
              )}
              <Dropdown menu={{ items: exportMenuItems }} trigger={["click"]} disabled={isExporting} placement="bottomRight">
                <div className="relative inline-flex">
                  <Button
                    size="small"
                    icon={<Download size={13} />}
                    loading={isExporting}
                    className="flex items-center gap-1"
                  >
                    Export CSV
                  </Button>
                  {activeCount > 0 && !isExporting && (
                    <span className="pointer-events-none absolute -top-1.5 -right-1.5 flex items-center justify-center w-[18px] h-[18px] rounded-full bg-primary text-[9px] font-bold text-white leading-none">
                      {activeCount}
                    </span>
                  )}
                </div>
              </Dropdown>
            </div>
          }
        />
      </div>

      {/* Transaction Table */}
      <div ref={tableAreaRef}>
        {showTxnSkeleton && isMobile ? (
          <div className="rounded-xl border border-border-light bg-background-elevated overflow-hidden" aria-busy="true" aria-label="Loading transactions">
            {Array.from({ length: SKELETON_ROW_COUNT }, (_, i) => <OrdersMobileSkeletonCard key={i} />)}
          </div>
        ) : (
          <ResponsiveTable<WalletTransaction>
            columns={showTxnSkeleton ? skeletonTransactionColumns : transactionColumns}
            dataSource={showTxnSkeleton ? skeletonTransactionRows : transactions}
            loading={false}
            rowKey="_id"
            scroll={isMobile ? undefined : { y: tableBodyHeight }}
            onChange={(_p, _f, sorter) => {
              if (!Array.isArray(sorter) && sorter.order) {
                setSortField(sorter.columnKey as string);
                setSortOrder(sorter.order === "ascend" ? "asc" : "desc");
              } else {
                setSortField(undefined);
                setSortOrder(undefined);
              }
            }}
            pagination={
              pagination
                ? {
                    current: page,
                    pageSize,
                    total: pagination.total,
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
                    showSizeChanger: true,
                    pageSizeOptions: [...PAGE_SIZE_OPTIONS],
                    showTotal: (total: number, range: [number, number]) =>
                      `${range[0]}–${range[1]} of ${total}`,
                  }
                : false
            }
            locale={{ emptyText: "No transactions yet" }}
            mobileCard={(record, index) => (
              <MobileTransactionCard record={record} index={index} />
            )}
          />
        )}
      </div>
    </motion.div>
  );
}
