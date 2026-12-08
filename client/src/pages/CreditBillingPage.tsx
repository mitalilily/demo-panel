import { useState, type ReactNode } from "react";
import { Button, Tag } from "antd";
import { motion } from "framer-motion";
import { CreditCard, Download, Landmark, WalletCards } from "lucide-react";
import { toast } from "sonner";
import {
  ResponsiveTable,
  Skeleton,
  SkeletonBadge,
  SkeletonText,
  OrdersMobileSkeletonCard,
} from "@/components/common";
import { useIsMobile } from "@/hooks/useIsMobile";
import type { ResponsiveColumnsType } from "@/components/common/ResponsiveTable";
import { useAuth } from "@/contexts/AuthContext";
import {
  useCreateCreditRazorpayOrder,
  useCreditStatements,
  useCreditSummary,
  useVerifyCreditRazorpay,
  useBankAdvances,
} from "@/queries/useCreditBilling";
import type { BankAdvance, CreditStatement } from "@/lib/creditBillingApi";
import { formatCurrency, formatDate } from "@/lib/utils";
import { loadRazorpayScript, openRazorpayCheckout } from "@/lib/razorpay";
import { toApiUrl } from "@/lib/api";

const DEFAULT_PAGE_SIZE = 20;
const PAGE_SIZE_STORAGE_KEY = "demopanel.creditBilling.pageSize";
const PAGE_SIZE_OPTIONS = ["10", "20", "50", "100"] as const;
const PAGE_SIZE_VALUES = PAGE_SIZE_OPTIONS.map(Number);
const SKELETON_ROW_COUNT = 8;

function readStoredPageSize(): number {
  try {
    const stored = Number(window.localStorage.getItem(PAGE_SIZE_STORAGE_KEY));
    return PAGE_SIZE_VALUES.includes(stored) ? stored : DEFAULT_PAGE_SIZE;
  } catch {
    return DEFAULT_PAGE_SIZE;
  }
}

const statusColor: Record<string, string> = {
  open: "blue",
  partially_settled: "gold",
  settled: "green",
  overdue: "red",
};

const statusBadgeColors: Record<string, string> = {
  pending: "bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400",
  partial: "bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400",
  recovered: "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400",
};

export function CreditBillingPage() {
  const { user } = useAuth();
  const isMobile = useIsMobile();
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(readStoredPageSize);
  const [baPage, setBaPage] = useState(1);
  const { data: summary, isLoading: summaryLoading } = useCreditSummary();
  const { data, isLoading, isPlaceholderData } = useCreditStatements({ page, limit: pageSize });
  const { data: baData, isLoading: baLoading } = useBankAdvances({ page: baPage, limit: 10 });
  // Shimmer on first load and on every page change; background refreshes stay silent
  const showSkeleton = isLoading || isPlaceholderData;
  const createOrder = useCreateCreditRazorpayOrder();
  const verifyPayment = useVerifyCreditRazorpay();

  async function pay(statement: CreditStatement) {
    try {
      await loadRazorpayScript();
      const order = await createOrder.mutateAsync({ statementId: statement._id });
      openRazorpayCheckout({
        key: order.keyId,
        amount: order.amount * 100,
        currency: order.currency,
        order_id: order.orderId,
        name: "SearchCraft",
        description: `Credit settlement - ${statement.statementNumber}`,
        prefill: {
          name: user?.name ?? "",
          email: user?.email ?? "",
          contact: user?.phone ?? "",
        },
        theme: { color: "#168594" },
        handler: async (response) => {
          await verifyPayment.mutateAsync({
            statementId: statement._id,
            razorpayOrderId: response.razorpay_order_id,
            razorpayPaymentId: response.razorpay_payment_id,
            razorpaySignature: response.razorpay_signature,
          });
          toast.success("Credit statement payment received");
        },
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Unable to start payment");
    }
  }

  const columns: ResponsiveColumnsType<CreditStatement> = [
    { title: "Statement", dataIndex: "statementNumber", key: "statementNumber" },
    {
      title: "Period",
      key: "period",
      render: (_, r) =>
        `${new Date(r.periodStart).toLocaleDateString()} - ${new Date(r.periodEnd).toLocaleDateString()}`,
    },
    { title: "Amount Due", dataIndex: "amountDue", key: "amountDue", align: "right", render: (v) => formatCurrency(Number(v)) },
    { title: "Pending", dataIndex: "pendingBalance", key: "pendingBalance", align: "right", render: (v) => formatCurrency(Number(v)) },
    {
      title: "Status",
      dataIndex: "status",
      key: "status",
      render: (v) => <Tag color={statusColor[v] ?? "default"}>{String(v).replace("_", " ")}</Tag>,
    },
    { title: "Due Date", dataIndex: "dueDate", key: "dueDate", render: (v) => new Date(String(v)).toLocaleDateString() },
    {
      title: "Action",
      key: "action",
      align: "right",
      render: (_, r) =>
        r.pendingBalance > 0 ? (
          <Button size="small" type="primary" icon={<CreditCard size={14} />} onClick={() => pay(r)}>
            Pay
          </Button>
        ) : (
          <Tag color="green">Paid</Tag>
        ),
    },
  ];

  // ── Shimmer placeholders (same columns as the real table) ──
  const skeletonCells: Record<string, ReactNode> = {
    statementNumber: <Skeleton className="h-3.5 w-28 rounded" />,
    period: <SkeletonText className="w-40" />,
    amountDue: <Skeleton className="h-3.5 w-20 rounded ml-auto" />,
    pendingBalance: <Skeleton className="h-3.5 w-20 rounded ml-auto" />,
    status: <SkeletonBadge className="h-5 w-20" />,
    dueDate: <SkeletonText className="w-20" />,
    action: <Skeleton className="h-6 w-14 rounded ml-auto" />,
  };
  const skeletonColumns: ResponsiveColumnsType<CreditStatement> = columns.map((col) => ({
    ...col,
    render: () => skeletonCells[String(col.key)] ?? <SkeletonText className="w-16" />,
  }));
  const skeletonRows = Array.from(
    { length: Math.min(pageSize, SKELETON_ROW_COUNT) },
    (_, i) => ({ _id: `skeleton-${i}` }) as CreditStatement,
  );

  return (
    <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="max-w-6xl mx-auto space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-lg font-bold text-foreground">Prepaid Billing Credit</h1>
          <p className="text-xs text-muted mt-0.5">Track assigned credit, dues, and settlements.</p>
        </div>
        <a className="inline-flex items-center gap-2 text-sm text-primary" href={toApiUrl("/credit-billing/statements/export")}>
          <Download size={16} /> Export statements
        </a>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
        {[
          ["Wallet Balance", summary?.balance ?? 0],
          ["Credit Limit", summary?.creditLimit ?? 0],
          ["Used Credit", summary?.usedCredit ?? 0],
          ["Available Credit", summary?.availableCredit ?? 0],
        ].map(([label, value]) => (
          <div key={String(label)} className="rounded-xl border border-border-light bg-background-elevated p-4">
            <div className="flex items-center gap-2 text-xs text-muted">
              <WalletCards size={15} className="text-primary" />
              {label}
            </div>
            {summaryLoading ? (
              <Skeleton className="mt-2 h-7 w-28 rounded" />
            ) : (
              <p className="mt-2 text-xl font-bold text-foreground">{formatCurrency(Number(value))}</p>
            )}
          </div>
        ))}
      </div>

      {showSkeleton && isMobile ? (
        <div className="rounded-xl border border-border-light bg-background-elevated overflow-hidden" aria-busy="true" aria-label="Loading statements">
          {Array.from({ length: SKELETON_ROW_COUNT }, (_, i) => <OrdersMobileSkeletonCard key={i} />)}
        </div>
      ) : (
        <ResponsiveTable
          columns={showSkeleton ? skeletonColumns : columns}
          dataSource={showSkeleton ? skeletonRows : data?.statements ?? []}
          rowKey="_id"
          loading={false}
          pagination={{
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
          locale={{ emptyText: "No credit statements yet" }}
        />
      )}

      {/* ── Bank Advances ── */}
      {(baLoading || (baData?.advances && baData.advances.length > 0)) && (
        <div className="space-y-3">
          <div>
            <h2 className="text-base font-semibold text-foreground flex items-center gap-2">
              <Landmark size={16} className="text-primary" />
              Bank Advances
            </h2>
            <p className="text-xs text-muted mt-0.5">Direct bank disbursements issued to your account</p>
          </div>

          {baLoading ? (
            <div className="rounded-xl border border-border-light bg-background-elevated p-4 space-y-3">
              {Array.from({ length: 3 }, (_, i) => (
                <div key={i} className="flex items-center justify-between gap-4">
                  <Skeleton className="h-4 w-32 rounded" />
                  <Skeleton className="h-4 w-24 rounded" />
                  <Skeleton className="h-4 w-24 rounded" />
                  <Skeleton className="h-5 w-16 rounded" />
                </div>
              ))}
            </div>
          ) : (
            <>
              <div className="rounded-xl border border-border-light bg-background-elevated overflow-hidden">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-border-light bg-surface-muted/50">
                      <th className="px-4 py-3 font-semibold text-muted uppercase tracking-wide">Advance ID</th>
                      <th className="px-4 py-3 font-semibold text-muted uppercase tracking-wide text-right">Amount</th>
                      <th className="px-4 py-3 font-semibold text-muted uppercase tracking-wide text-right">Recovered</th>
                      <th className="px-4 py-3 font-semibold text-muted uppercase tracking-wide text-right">Outstanding</th>
                      <th className="px-4 py-3 font-semibold text-muted uppercase tracking-wide">Status</th>
                      <th className="px-4 py-3 font-semibold text-muted uppercase tracking-wide">Date</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(baData?.advances ?? []).map((adv: BankAdvance, idx) => (
                      <tr
                        key={adv._id}
                        className={`${idx < (baData?.advances.length ?? 0) - 1 ? "border-b border-border-light" : ""}`}
                      >
                        <td className="px-4 py-3">
                          <span className="font-mono text-primary font-medium">{adv.advanceId ?? "—"}</span>
                        </td>
                        <td className="px-4 py-3 text-right font-medium tabular-nums">{formatCurrency(adv.amount)}</td>
                        <td className="px-4 py-3 text-right tabular-nums text-green-600">{formatCurrency(adv.recoveredAmount)}</td>
                        <td className="px-4 py-3 text-right tabular-nums text-amber-600">
                          {formatCurrency(Math.max(0, adv.amount - adv.recoveredAmount))}
                        </td>
                        <td className="px-4 py-3">
                          <span className={`inline-block px-2 py-0.5 rounded-full text-xs font-medium capitalize ${statusBadgeColors[adv.status] ?? ""}`}>
                            {adv.status}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-muted">{formatDate(adv.createdAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {(baData?.total ?? 0) > 10 && (
                <div className="flex justify-end">
                  <div className="flex items-center gap-2 text-xs text-muted">
                    <button
                      type="button"
                      disabled={baPage <= 1}
                      onClick={() => setBaPage((p) => p - 1)}
                      className="px-2.5 py-1 rounded border border-border-light bg-background-elevated hover:bg-surface-muted disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                    >
                      Previous
                    </button>
                    <span>Page {baPage} of {Math.ceil((baData?.total ?? 0) / 10)}</span>
                    <button
                      type="button"
                      disabled={baPage >= Math.ceil((baData?.total ?? 0) / 10)}
                      onClick={() => setBaPage((p) => p + 1)}
                      className="px-2.5 py-1 rounded border border-border-light bg-background-elevated hover:bg-surface-muted disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </motion.div>
  );
}
