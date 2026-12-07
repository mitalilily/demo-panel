import { Link } from "react-router-dom";
import { Tag } from "antd";
import {
  BookOpen,
  ChevronLeft,
  FileUp,
  IndianRupee,
  Truck,
} from "lucide-react";
import PageHeader from "@/components/common/PageHeader";
import ResponsiveTable, { type ResponsiveColumnsType } from "@/components/common/ResponsiveTable";
import { Skeleton } from "@/components/common/Skeleton";
import { formatCurrency, formatCourierDisplay } from "@/lib/utils";
import { useCourierLedger } from "@/features/cod-remittance/queries";
import type { CourierLedgerRow } from "@/features/cod-remittance/types";

const COLUMNS: ResponsiveColumnsType<CourierLedgerRow> = [
  {
    title: "Courier Partner",
    dataIndex: "courierPartner",
    key: "courierPartner",
    render: (v: string) => (
      <span className="font-medium text-foreground">{formatCourierDisplay(v)}</span>
    ),
  },
  {
    title: "COD Collected",
    dataIndex: "totalCodCollected",
    key: "totalCodCollected",
    render: (v: number) => <span className="font-semibold">{formatCurrency(v)}</span>,
    sorter: (a: CourierLedgerRow, b: CourierLedgerRow) => a.totalCodCollected - b.totalCodCollected,
  },
  {
    title: "Settled to Wallet",
    dataIndex: "settledToWallet",
    key: "settledToWallet",
    render: (v: number) => <span className="text-green-600 font-medium">{formatCurrency(v)}</span>,
  },
  {
    title: "Settled to Bank",
    dataIndex: "settledToBank",
    key: "settledToBank",
    render: (v: number) => <span className="text-blue-600 font-medium">{formatCurrency(v)}</span>,
  },
  {
    title: "Total Settled",
    dataIndex: "totalSettled",
    key: "totalSettled",
    render: (v: number) => <span className="font-semibold">{formatCurrency(v)}</span>,
    sorter: (a: CourierLedgerRow, b: CourierLedgerRow) => a.totalSettled - b.totalSettled,
  },
  {
    title: "Outstanding",
    dataIndex: "pendingAmount",
    key: "pendingAmount",
    render: (v: number) => (
      <span className={v > 0 ? "text-orange-500 font-semibold" : "text-muted"}>
        {formatCurrency(v)}
      </span>
    ),
    sorter: (a: CourierLedgerRow, b: CourierLedgerRow) => a.pendingAmount - b.pendingAmount,
  },
  {
    title: "Orders",
    key: "orders",
    render: (_: unknown, row: CourierLedgerRow) => (
      <div className="flex items-center gap-1.5">
        <span className="text-foreground">{row.totalCount.toLocaleString("en-IN")}</span>
        {row.pendingCount > 0 && (
          <Tag color="orange">{row.pendingCount} pending</Tag>
        )}
      </div>
    ),
  },
];

export default function CourierAccountLedgerPage() {
  const { data, isLoading } = useCourierLedger();
  const rows = data?.ledger ?? [];

  const totalCollected = rows.reduce((s, r) => s + r.totalCodCollected, 0);
  const totalSettled = rows.reduce((s, r) => s + r.totalSettled, 0);
  const totalPending = rows.reduce((s, r) => s + r.pendingAmount, 0);

  return (
    <div className="space-y-5">
      <Link to="/seller-cod/courier-receipts" className="inline-flex items-center gap-1 text-xs text-muted hover:text-foreground transition-colors no-underline">
        <ChevronLeft size={13} />
        Courier COD Receipts
      </Link>

      <div className="flex items-center justify-between gap-3">
        <PageHeader
          icon={BookOpen}
          title="Courier Account Ledger"
          subtitle="Per-courier COD balance — collected, settled and outstanding"
        />
        <Link
          to="/seller-cod/courier-invoice"
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium text-white no-underline transition-colors"
          style={{ backgroundColor: "var(--color-primary)" }}
        >
          <FileUp size={15} />
          Upload Courier Invoice
        </Link>
      </div>

      {/* ── Summary tiles ── */}
      <div className="grid grid-cols-3 gap-3">
        {[
          { label: "Total COD Collected", value: totalCollected, icon: Truck, color: "#168594" },
          { label: "Total Settled to Sellers", value: totalSettled, icon: IndianRupee, color: "#10B981" },
          { label: "Outstanding (Pending)", value: totalPending, icon: IndianRupee, color: "#F59E0B" },
        ].map(({ label, value, icon: Icon, color }) => (
          <div
            key={label}
            className="relative rounded-xl border border-border overflow-hidden"
            style={{ backgroundColor: `${color}09`, boxShadow: `0 2px 10px ${color}18` }}
          >
            <div className="px-4 pt-4 pb-3">
              <div className="flex items-start justify-between gap-3">
                <p className="text-xs text-muted">{label}</p>
                <div className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
                  style={{ backgroundColor: `${color}18`, border: `1.5px solid ${color}35` }}>
                  <Icon size={16} style={{ color }} />
                </div>
              </div>
              {isLoading ? (
                <div className="h-6 w-24 mt-2 rounded skeleton" />
              ) : (
                <div className="text-xl font-bold text-foreground mt-2">{formatCurrency(value)}</div>
              )}
            </div>
          </div>
        ))}
      </div>

      {/* ── Ledger table ── */}
      <div className="rounded-xl border border-border bg-background-elevated overflow-hidden">
        {isLoading ? (
          <div className="p-4 space-y-3">
            {Array.from({ length: 5 }, (_, i) => <Skeleton key={i} className="h-10 rounded-lg" />)}
          </div>
        ) : (
          <ResponsiveTable
            dataSource={rows}
            columns={COLUMNS}
            rowKey="courierPartner"
            pagination={false}
            size="small"
            locale={{ emptyText: "No COD remittance data yet" }}
          />
        )}
      </div>
    </div>
  );
}
