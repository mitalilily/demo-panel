import { useMemo, useState, type ElementType, type ReactNode } from "react";
import { Button, DatePicker, Input, Tag } from "antd";
import dayjs, { type Dayjs } from "dayjs";
import { TrendingUp, Search, BarChart3, Truck, IndianRupee, ShoppingBag, AlertCircle, TrendingDown } from "lucide-react";
import PageHeader from "@/components/common/PageHeader";
import SellerCard, { SellerCardGrid, SellerCardStats } from "@/components/common/SellerCard";

import { useDebounce } from "@/hooks/useDebounce";
import { formatCurrency } from "@/lib/utils";
import { useSellerPnlReport } from "./queries";
import type { SellerPnlRow } from "./types";
import type { PeriodParams } from "./api";
import SellerPnlDrawer from "./components/SellerPnlDrawer";
import NotCostedModal from "./components/NotCostedModal";
import { BreakdownTable, notCostedReasons } from "./components/figures";

const { RangePicker } = DatePicker;

const MARGIN_TONES = {
  profit: { icon: TrendingUp, text: "text-success", bg: "bg-success-bg" },
  loss: { icon: TrendingDown, text: "text-danger", bg: "bg-danger-bg" },
};

function formatPeriodLabel(from: string, to: string): string {
  const f = dayjs(from);
  const t = dayjs(to);
  if (f.isSame(t, "month") && f.date() === 1 && t.isSame(f.endOf("month"), "day")) {
    return f.format("MMMM YYYY");
  }
  return `${f.format("DD MMM")} – ${t.format("DD MMM YYYY")}`;
}

export default function SellerPnlPage() {
  const today = dayjs();
  const [dateRange, setDateRange] = useState<[Dayjs, Dayjs]>([today.startOf("month"), today]);
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebounce(search, 250);
  const [detailUserId, setDetailUserId] = useState<string | null>(null);
  const [notCostedOpen, setNotCostedOpen] = useState(false);

  const period: PeriodParams = {
    from: dateRange[0].format("YYYY-MM-DD"),
    to: dateRange[1].format("YYYY-MM-DD"),
  };
  const periodLabel = formatPeriodLabel(period.from, period.to);

  const { data, isLoading, isPlaceholderData } = useSellerPnlReport(period);
  const showSkeleton = isLoading || isPlaceholderData;
  const totals = data?.totals;

  const sellers = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    const rows = data?.sellers ?? [];
    if (!q) return rows;
    return rows.filter((r) =>
      [r.businessName, r.name, r.merchantId].some((v) => v?.toLowerCase().includes(q)),
    );
  }, [data, debouncedSearch]);

  const hasPartial = !showSkeleton && !!totals && totals.costedOrders < totals.orders;
  const marginTone = totals?.margin ? (totals.margin.total < 0 ? MARGIN_TONES.loss : MARGIN_TONES.profit) : null;

  return (
    <div className="space-y-6">
      {/* ── Header ── */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <PageHeader
          card={false}
          icon={TrendingUp}
          title="Seller P&L"
          subtitle="Revenue from sellers, courier cost, and margin"
        />
        <RangePicker
          value={dateRange}
          onChange={(vals) => vals && vals[0] && vals[1] && setDateRange([vals[0], vals[1]])}
          disabledDate={(d) => d.isAfter(today, "day")}
          allowClear={false}
          format="DD MMM YYYY"
          className="mt-1 shrink-0"
          presets={[
            { label: "This month", value: [today.startOf("month"), today] },
            { label: "Last month", value: [today.subtract(1, "month").startOf("month"), today.subtract(1, "month").endOf("month")] },
            { label: "Last 7 days", value: [today.subtract(6, "day"), today] },
            { label: "Last 30 days", value: [today.subtract(29, "day"), today] },
            { label: "Last 90 days", value: [today.subtract(89, "day"), today] },
          ]}
        />
      </div>

      {/* ── Summary cards ── */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <SummaryCard
          icon={IndianRupee}
          color="#168594"
          label="Seller Paid"
          hint={totals ? `incl. GST ${formatCurrency(totals.gst)}` : undefined}
          loading={showSkeleton}
        >
          {totals ? formatCurrency(totals.sellerPaid.total) : "—"}
        </SummaryCard>

        <SummaryCard
          icon={Truck}
          color="#F59E0B"
          label="Courier Cost"
          hint={
            totals?.courierCost === null
              ? "No cost rates set"
              : hasPartial
                ? `On ${totals!.costedOrders} of ${totals!.orders} orders`
                : undefined
          }
          loading={showSkeleton}
        >
          {totals?.courierCost ? formatCurrency(totals.courierCost.total) : "—"}
        </SummaryCard>

        <SummaryCard
          icon={marginTone?.icon ?? TrendingUp}
          color={totals?.margin && totals.margin.total < 0 ? "#EF4444" : "#10B981"}
          label="Margin"
          hint={totals?.marginPercent != null ? `${totals.marginPercent}% of seller paid` : undefined}
          loading={showSkeleton}
          valueClass={marginTone?.text}
        >
          {totals?.margin ? formatCurrency(totals.margin.total) : "—"}
        </SummaryCard>

        <SummaryCard
          icon={ShoppingBag}
          color="#3B82F6"
          label="Orders"
          hint={totals ? `${totals.codOrders} COD · ${totals.returnedOrders} returned` : undefined}
          loading={showSkeleton}
        >
          {totals ? totals.orders : "—"}
        </SummaryCard>
      </div>

      {/* ── Breakdown table ── */}
      {totals && !showSkeleton && totals.orders > 0 && <BreakdownTable f={totals} />}

      {/* ── Partial cost warning ── */}
      {hasPartial && totals && (
        <div className="flex items-start gap-3 rounded-xl bg-accent-bg border border-border-light px-4 py-3">
          <AlertCircle size={16} className="text-muted mt-0.5 shrink-0" />
          <div className="flex-1 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-medium text-foreground">
                {totals.orders - totals.costedOrders} of {totals.orders} orders have no courier cost — excluded from margin
              </span>
              <Button size="small" onClick={() => setNotCostedOpen(true)}>View orders</Button>
            </div>
            <ul className="mt-1.5 text-xs text-muted list-disc pl-4 space-y-0.5">
              {notCostedReasons(totals).map((line) => <li key={line}>{line}</li>)}
            </ul>
          </div>
        </div>
      )}

      {/* ── Search bar ── */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="text-sm font-medium text-foreground">{periodLabel}</span>
          <Tag className="text-xs bg-primary-bg text-primary border-0">
            {sellers.length} seller{sellers.length === 1 ? "" : "s"}
          </Tag>
        </div>
        <Input
          placeholder="Search seller or merchant ID..."
          prefix={<Search size={13} className="text-muted" />}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          allowClear
          className="w-full sm:w-64"
        />
      </div>

      {/* ── Grid ── */}
      <SellerCardGrid loading={showSkeleton} isEmpty={sellers.length === 0} empty="No booked B2C orders in this period">
        {sellers.map((r) => (
          <PnlSellerCard key={r.userId} row={r} onDetail={() => setDetailUserId(r.userId)} />
        ))}
      </SellerCardGrid>

      <NotCostedModal
        open={notCostedOpen}
        onClose={() => setNotCostedOpen(false)}
        period={period}
        periodLabel={periodLabel}
      />
      <SellerPnlDrawer
        open={!!detailUserId}
        onClose={() => setDetailUserId(null)}
        userId={detailUserId}
        period={period}
        periodLabel={periodLabel}
      />
    </div>
  );
}

// ── Seller card ──

function PnlSellerCard({ row, onDetail }: { row: SellerPnlRow; onDetail: () => void }) {
  const { margin, courierCost, marginPercent } = row;
  const marginClass = margin ? (margin.total >= 0 ? "text-success" : "text-danger") : "text-muted";

  return (
    <SellerCard
      title={row.businessName || row.name || "—"}
      subtitle={[row.businessName ? row.name : null, row.merchantId].filter(Boolean).join(" · ") || "—"}
      href={`/users-management/${row.userId}`}
      aside={
        <>
          <div className="text-base font-bold text-foreground tabular-nums">{row.orders}</div>
          <div className="text-xs text-muted uppercase tracking-wide">orders</div>
        </>
      }
      footer={
        <>
          {margin && marginPercent !== null ? (
            <span className={`text-xs font-semibold ${marginClass}`}>
              {marginPercent >= 0 ? "+" : ""}
              {marginPercent}% margin
            </span>
          ) : (
            <span className="text-xs text-muted italic">cost not configured</span>
          )}
          <Button size="small" icon={<BarChart3 size={13} />} onClick={onDetail} className="text-xs">
            Details
          </Button>
        </>
      }
    >
      <SellerCardStats
        stats={[
          { label: "Paid", value: formatCurrency(row.sellerPaid.total) },
          { label: "Cost", value: courierCost ? formatCurrency(courierCost.total) : "—", muted: !courierCost },
          { label: "Margin", value: margin ? formatCurrency(margin.total) : "—", valueClass: marginClass },
        ]}
      />
    </SellerCard>
  );
}


// ── Summary card (same visual language as Admin Dashboard & Seller Performance) ──

function SummaryCard({
  icon: Icon,
  color = "#168594",
  label,
  hint,
  loading,
  valueClass,
  children,
}: {
  icon: ElementType;
  color?: string;
  label: string;
  hint?: string;
  loading?: boolean;
  valueClass?: string;
  children: ReactNode;
}) {
  const dotGrid = `radial-gradient(circle, ${color}28 1.2px, transparent 1.2px)`;

  return (
    <div
      className="group relative rounded-xl border border-border overflow-hidden transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md"
      style={{
        backgroundColor: `${color}09`,
        boxShadow: `0 2px 10px ${color}18, 0 1px 3px ${color}10`,
      }}
    >
      {/* Top accent line */}
      <div className="absolute top-0 left-0 right-0 h-[2px]" style={{ backgroundColor: color }} />

      {/* Left dot-grid fade */}
      <div
        className="absolute left-0 top-0 bottom-0 w-20 pointer-events-none"
        style={{
          backgroundImage: dotGrid,
          backgroundSize: "10px 10px",
          WebkitMaskImage: "linear-gradient(to right, rgba(0,0,0,0.7) 0%, transparent 100%)",
          maskImage: "linear-gradient(to right, rgba(0,0,0,0.7) 0%, transparent 100%)",
        }}
      />

      {/* Right dot-grid fade */}
      <div
        className="absolute right-0 top-0 bottom-0 w-20 pointer-events-none"
        style={{
          backgroundImage: dotGrid,
          backgroundSize: "10px 10px",
          WebkitMaskImage: "linear-gradient(to left, rgba(0,0,0,0.7) 0%, transparent 100%)",
          maskImage: "linear-gradient(to left, rgba(0,0,0,0.7) 0%, transparent 100%)",
        }}
      />

      {/* Content */}
      <div className="relative px-4 pt-4 pb-3">
        <div className="flex items-start justify-between gap-3">
          <p className="text-xs text-muted leading-none">{label}</p>
          <div
            className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 transition-transform duration-200 group-hover:scale-105"
            style={{
              backgroundColor: `${color}18`,
              border: `1.5px solid ${color}35`,
            }}
          >
            <Icon size={16} style={{ color }} />
          </div>
        </div>

        {loading ? (
          <div className="h-6 w-24 mt-2 rounded skeleton" />
        ) : (
          <div className={`text-xl sm:text-2xl font-bold tabular-nums leading-none mt-2 ${valueClass ?? "text-foreground"}`}>{children}</div>
        )}

        {hint && !loading && (
          <p className="text-xs text-muted leading-snug mt-1.5 truncate" title={hint}>
            {hint}
          </p>
        )}
      </div>
    </div>
  );
}
