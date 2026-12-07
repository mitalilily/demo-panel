import { useState } from "react";
import { DatePicker, Table } from "antd";
import type { ColumnsType } from "antd/es/table";
import dayjs, { type Dayjs } from "dayjs";
import { IndianRupee, ShoppingBag, TrendingDown, TrendingUp, Truck } from "lucide-react";
import { Skeleton } from "@/components/common/Skeleton";
import { formatCurrency, formatCourierDisplay } from "@/lib/utils";
import { useIsSuperadmin } from "@/contexts/AuthContext";
import { PaidCell, CostCell, MarginCell, BreakdownTable } from "@/features/seller-pnl/components/figures";
import { useCourierPnl } from "../../queries";
import type { CourierPnlRow } from "../../types";

const { RangePicker } = DatePicker;

function SummaryCard({ icon: Icon, label, hint, loading, children }: {
  icon: typeof IndianRupee; label: string; hint?: string; loading?: boolean; children: React.ReactNode;
}) {
  return (
    <div className="rounded-xl border border-border-light p-4">
      <div className="flex items-center gap-1.5 text-xs text-muted mb-2">
        <Icon size={13} /> {label}
      </div>
      {loading ? <Skeleton className="h-6 w-28" /> : <div className="text-xl font-bold text-foreground tabular-nums">{children}</div>}
      {hint && <p className="text-xs text-muted mt-1">{hint}</p>}
    </div>
  );
}

/** Company-wide "Courier-wise P&L": what every seller paid us vs. each courier's cost. Superadmin only, like Seller P&L. */
export default function CourierPnlTab() {
  const isSuperadmin = useIsSuperadmin();
  const today = dayjs();
  const [dateRange, setDateRange] = useState<[Dayjs, Dayjs]>([today.startOf("month"), today]);

  const period = { from: dateRange[0].format("YYYY-MM-DD"), to: dateRange[1].format("YYYY-MM-DD") };
  const { data, isLoading, isPlaceholderData } = useCourierPnl(period);
  const showSkeleton = isLoading || isPlaceholderData;
  const totals = data?.totals;

  if (!isSuperadmin) {
    return <p className="text-sm text-muted">Courier-wise P&L is only available to superadmins (it's built on confidential courier costs).</p>;
  }

  const columns: ColumnsType<CourierPnlRow> = [
    {
      title: "Courier",
      key: "courier",
      render: (_: unknown, row: CourierPnlRow) => (
        <div>
          <div className="font-medium text-sm text-foreground">{formatCourierDisplay(row.courier)}</div>
          <div className="text-xs text-muted">{row.orders.toLocaleString("en-IN")} orders</div>
        </div>
      ),
    },
    { title: "Seller Paid", key: "paid", render: (_: unknown, row: CourierPnlRow) => <PaidCell f={row} /> },
    { title: "Courier Cost", key: "cost", render: (_: unknown, row: CourierPnlRow) => <CostCell f={row} /> },
    { title: "Margin", key: "margin", render: (_: unknown, row: CourierPnlRow) => <MarginCell f={row} strong /> },
  ];

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <RangePicker
          value={dateRange}
          onChange={(vals) => vals && vals[0] && vals[1] && setDateRange([vals[0], vals[1]])}
          disabledDate={(d) => d.isAfter(today, "day")}
          allowClear={false}
          format="DD MMM YYYY"
          presets={[
            { label: "This month", value: [today.startOf("month"), today] },
            { label: "Last month", value: [today.subtract(1, "month").startOf("month"), today.subtract(1, "month").endOf("month")] },
            { label: "Last 30 days", value: [today.subtract(29, "day"), today] },
          ]}
        />
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <SummaryCard icon={ShoppingBag} label="Orders" loading={showSkeleton}>
          {totals?.orders.toLocaleString("en-IN") ?? "—"}
        </SummaryCard>
        <SummaryCard icon={IndianRupee} label="Seller Paid" loading={showSkeleton}>
          {totals ? formatCurrency(totals.sellerPaid.total) : "—"}
        </SummaryCard>
        <SummaryCard
          icon={Truck}
          label="Courier Cost"
          hint={totals?.courierCost === null ? "No cost rates set" : totals && totals.costedOrders < totals.orders ? `On ${totals.costedOrders} of ${totals.orders} orders` : undefined}
          loading={showSkeleton}
        >
          {totals?.courierCost ? formatCurrency(totals.courierCost.total) : "—"}
        </SummaryCard>
        <SummaryCard icon={totals?.margin && totals.margin.total < 0 ? TrendingDown : TrendingUp} label="Margin" loading={showSkeleton}>
          {totals?.margin ? formatCurrency(totals.margin.total) : "—"}
          {totals?.marginPercent !== null && totals?.marginPercent !== undefined && (
            <span className="text-xs font-normal text-muted ml-1">({totals.marginPercent}%)</span>
          )}
        </SummaryCard>
      </div>

      <Table
        columns={columns}
        dataSource={data?.couriers ?? []}
        rowKey="courier"
        loading={showSkeleton}
        pagination={false}
        size="small"
        expandable={{ expandedRowRender: (row) => <div className="py-2"><BreakdownTable f={row} /></div> }}
        locale={{ emptyText: "No courier shipments in this period." }}
      />
    </div>
  );
}
