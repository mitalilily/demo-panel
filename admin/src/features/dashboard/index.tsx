import { DashboardOperations } from "@/features/operations/OperationalReportsPage";
import { useState } from "react";
import { Typography, Card, Table, Tag, Tabs, Select } from "antd";
import {
  PackageOpen,
  Users,
  Truck,
  IndianRupee,
  AlertTriangle,
  Award,
  TrendingUp,
  TrendingDown,
  FileCheck,
  Landmark,
  Wallet,
  HelpCircle,
  ExternalLink,
} from "lucide-react";
import { Link } from "react-router-dom";
import {
  BarChart,
  Bar,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from "recharts";
import { useAdminDashboard } from "./queries";
import { StatusDonut } from "./components/StatusDonut";
import { CourierDonut } from "./components/CourierDonut";
import { PaymentSplit } from "./components/PaymentSplit";
import { DateRangeFilter, getPresetRange, formatDateRangeLabel } from "@/components/common/DateRangeFilter";
import { formatCourierDisplay, formatCurrency, formatKeyword } from "@/lib/utils";
import { useAuth } from "@/contexts/AuthContext";
import { PERMISSIONS } from "@/features/admin-staff/permissions";
import type {
  CourierInsight,
  CourierMargin,
  SellerRow,
  FailureSpike,
  TrendPoint,
  StateData,
  StatusBucket,
} from "./types";

const { Title, Text } = Typography;


const STATUS_COLORS_MAP: Record<string, string> = {
  created: "#6B7280",
  processing: "#3B82F6",
  booked: "#3B82F6",
  pickup_initiated: "#8B5CF6",
  shipped: "#6366F1",
  in_transit: "#0EA5E9",
  out_for_delivery: "#F59E0B",
  delivered: "#10B981",
  ndr: "#EF4444",
  rto_initiated: "#73C6CC",
  rto_in_transit: "#73C6CC",
  rto_delivered: "#DC2626",
  cancelled: "#9CA3AF",
  lost: "#7C3AED",
};

const tooltipStyle: React.CSSProperties = {
  backgroundColor: "var(--color-bg-elevated, #fff)",
  border: "1px solid var(--color-border, #e5e7eb)",
  borderRadius: 8,
  color: "var(--color-text, #0f172a)",
  fontSize: 12,
  boxShadow: "0 4px 12px rgba(0,0,0,0.15)",
};

// ── Helpers ──
function trendDelta(current: number, previous: number): { value: string; positive: boolean } {
  if (previous === 0) return { value: current > 0 ? "New" : "—", positive: current > 0 };
  const delta = ((current - previous) / previous) * 100;
  return { value: `${delta > 0 ? "+" : ""}${Math.round(delta * 10) / 10}%`, positive: delta >= 0 };
}

// ── Stat Card with Trend ──
function StatCard({
  label,
  value,
  subtitle,
  trend,
  icon: Icon,
  color,
}: {
  label: string;
  value: string;
  subtitle?: string;
  trend?: { value: string; positive: boolean };
  icon: React.ComponentType<{ size?: number | string; style?: React.CSSProperties }>;
  color: string;
}) {

  return (
    <div
      className="relative rounded-xl border border-border overflow-hidden"
      style={{
        backgroundColor: "var(--color-bg-elevated)",
        boxShadow: "none",
      }}
    >
      {/* Content */}
      <div className="relative px-4 pt-4 pb-3">
        {/* Top row: label + icon */}
        <div className="flex items-start justify-between gap-3">
          <Text className="text-muted text-sm leading-none">{label}</Text>
          <div
            className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
            style={{
              backgroundColor: `${color}18`,
              border: `1.5px solid ${color}35`,
            }}
          >
            <Icon size={16} style={{ color }} />
          </div>
        </div>
        {/* Value + trend inline */}
        <div className="flex items-baseline gap-2">
          <div className="text-xl sm:text-2xl font-bold text-foreground leading-none">
            {value}
          </div>
          {trend && trend.value !== "—" && (
            <span className={`inline-flex items-center gap-0.5 text-xs font-semibold ${trend.positive ? "text-[var(--color-success)]" : "text-[var(--color-danger)]"
              }`}>
              {trend.positive ? <TrendingUp size={11} /> : <TrendingDown size={11} />}
              {trend.value}
            </span>
          )}
        </div>
        {/* Subtitle (full text, wraps if needed) */}
        {subtitle && (
          <p className="text-xs text-muted leading-snug mt-1">{subtitle}</p>
        )}
      </div>
    </div>
  );
}

// ── Courier Performance Cards ──
const COURIER_DEFAULT_COUNT = 3;

function CourierPerformanceCards({ data }: { data: CourierInsight[] }) {
  const [showAll, setShowAll] = useState(false);
  const sorted = [...data].sort((a, b) => b.totalOrders - a.totalOrders);
  const visible = showAll ? sorted : sorted.slice(0, COURIER_DEFAULT_COUNT);
  const hasMore = sorted.length > COURIER_DEFAULT_COUNT;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
        {visible.map((c) => (
          <div
            key={c.courier}
            className="rounded-xl border border-border flex flex-col gap-0 bg-background hover:border-primary/40 hover:shadow-sm transition-all"
          >
            {/* Header */}
            <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-border">
              <p className="text-sm font-bold text-foreground leading-tight truncate">
                {formatCourierDisplay(c.courier)}
              </p>
              <span
                className="text-xs font-semibold shrink-0 px-2 py-0.5 rounded-full"
                style={{ backgroundColor: "var(--color-primary-bg)", color: "var(--color-primary)" }}
              >
                {c.totalOrders.toLocaleString("en-IN")} orders
              </span>
            </div>

            {/* Stats */}
            <div className="grid grid-cols-2 gap-2 p-4">
              {/* Delivered — always success green */}
              <div className="rounded-lg px-3 py-2" style={{ backgroundColor: "rgba(22,163,74,0.1)" }}>
                <p className="text-xs font-medium uppercase tracking-wide" style={{ color: "#16A34A" }}>Delivered</p>
                <p className="text-base font-bold mt-0.5 leading-none" style={{ color: "#16A34A" }}>
                  {c.delivered.toLocaleString("en-IN")}
                </p>
                {c.attempted > 0 && (
                  <p className="text-xs font-semibold mt-0.5" style={{ color: "#16A34A" }}>{c.successRate}%</p>
                )}
              </div>

              {/* Failed — always danger red */}
              <div className="rounded-lg px-3 py-2" style={{ backgroundColor: "#bc25253c" }}>
                <p className="text-xs font-medium uppercase tracking-wide" style={{ color: "#bc2525" }}>Failed</p>
                <p className="text-base font-bold mt-0.5 leading-none" style={{ color: "#bc2525" }}>
                  {c.failed.toLocaleString("en-IN")}
                </p>
                {c.attempted > 0 && (
                  <p className="text-xs font-semibold mt-0.5" style={{ color: "#bc2525" }}>{c.failureRate}%</p>
                )}
              </div>

              {/* Attempted */}
              <div className="rounded-lg px-3 py-2 bg-surface-muted">
                <p className="text-xs font-medium uppercase tracking-wide text-muted">Attempted</p>
                <p className="text-base font-bold text-foreground mt-0.5 leading-none">
                  {c.attempted.toLocaleString("en-IN")}
                </p>
              </div>

              {/* Avg Delivery */}
              <div className="rounded-lg px-3 py-2 bg-surface-muted">
                <p className="text-xs font-medium uppercase tracking-wide text-muted">Avg Delivery</p>
                <p className="text-base font-bold text-foreground mt-0.5 leading-none">
                  {c.avgDeliveryDays != null ? `${c.avgDeliveryDays}d` : "—"}
                </p>
              </div>

              {/* Revenue — full width */}
              <div
                className="col-span-2 rounded-lg px-3 py-2"
                style={{ backgroundColor: "var(--color-accent-bg)" }}
              >
                <p className="text-xs font-medium uppercase tracking-wide text-muted">Revenue</p>
                <p className="text-base font-bold text-foreground mt-0.5 leading-none">{formatCurrency(c.revenue)}</p>
              </div>
            </div>
          </div>
        ))}
      </div>

      {hasMore && (
        <div className="flex justify-center pt-1">
          <button
            type="button"
            onClick={() => setShowAll((v) => !v)}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:text-primary-hover border border-border hover:border-primary/40 rounded-lg px-4 py-2 bg-background hover:bg-primary/5 transition-colors"
          >
            {showAll ? "Show less" : `Load ${sorted.length - COURIER_DEFAULT_COUNT} more couriers`}
          </button>
        </div>
      )}
    </div>
  );
}

// ── Revenue Margins Table ──
function MarginsTable({ data }: { data: CourierMargin[] }) {
  const columns = [
    {
      title: "Courier",
      dataIndex: "courier",
      key: "courier",
      render: (provider: string) => <span className="font-medium">{formatCourierDisplay(provider)}</span>,
    },
    {
      title: "Revenue",
      dataIndex: "revenue",
      key: "revenue",
      render: (v: number) => formatCurrency(v),
    },
    {
      title: "Cost",
      dataIndex: "cost",
      key: "cost",
      render: (v: number) => formatCurrency(v),
    },
    {
      title: "Margin",
      dataIndex: "margin",
      key: "margin",
      render: (v: number) => (
        <span className={v >= 0 ? "text-green-600 font-medium" : "text-red-500 font-medium"}>
          {formatCurrency(v)}
        </span>
      ),
    },
    {
      title: "Margin %",
      dataIndex: "marginPercent",
      key: "marginPercent",
      sorter: (a: CourierMargin, b: CourierMargin) => a.marginPercent - b.marginPercent,
      render: (v: number) => (
        <Tag color={v >= 20 ? "green" : v >= 10 ? "blue" : v >= 0 ? "orange" : "red"}>
          {v}%
        </Tag>
      ),
    },
    {
      title: "Rev/Order",
      dataIndex: "revenuePerOrder",
      key: "revenuePerOrder",
      render: (v: number) => formatCurrency(v),
    },
  ];

  return (
    <Table
      dataSource={data}
      columns={columns}
      rowKey="courier"
      pagination={false}
      size="small"
      scroll={{ x: 600 }}
    />
  );
}

// ── Seller Table (shared for top sellers and high RTO) ──
function SellerTable({ data, showRevenue = false }: { data: SellerRow[]; showRevenue?: boolean }) {
  const columns = [
    {
      title: "Seller",
      key: "name",
      render: (_: unknown, r: SellerRow) => (
        <div>
          <div className="font-medium text-foreground">{r.name || "—"}</div>
          <div className="text-xs text-muted">{r.email}</div>
        </div>
      ),
    },
    { title: "Orders", dataIndex: "totalOrders", key: "totalOrders" },
    ...(showRevenue
      ? [{
        title: "Revenue",
        dataIndex: "revenue" as const,
        key: "revenue",
        render: (v: number) => formatCurrency(v),
      }]
      : []),
    {
      title: "RTO %",
      dataIndex: "rtoRate",
      key: "rtoRate",
      render: (v: number) => (
        <Tag color={v > 25 ? "red" : v > 15 ? "orange" : "blue"}>{v}%</Tag>
      ),
    },
  ];

  return (
    <Table
      dataSource={data}
      columns={columns}
      rowKey="id"
      pagination={false}
      size="small"
      scroll={{ x: 400 }}
    />
  );
}

// ── Trend Charts (tabbed: Orders vs Revenue) ──
function TrendCharts({ data }: { data: TrendPoint[] }) {
  const formatted = data.map((d) => ({
    ...d,
    label: new Date(d.date).toLocaleDateString("en-IN", { day: "2-digit", month: "short" }),
  }));

  const commonXAxis = (
    <XAxis
      dataKey="label"
      stroke="var(--color-text-secondary, #94a3b8)"
      fontSize={11}
      tickLine={false}
      axisLine={false}
      interval={Math.max(0, Math.floor(formatted.length / 8) - 1)}
    />
  );

  return (
    <Tabs
      size="small"
      items={[
        {
          key: "orders",
          label: "Orders",
          children: (
            <ResponsiveContainer width="100%" height={280}>
              <AreaChart data={formatted}>
                <defs>
                  <linearGradient id="gradOrders" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#168594" stopOpacity={0.25} />
                    <stop offset="100%" stopColor="#168594" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="gradDelivered" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#10B981" stopOpacity={0.25} />
                    <stop offset="100%" stopColor="#10B981" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="gradRto" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#EF4444" stopOpacity={0.25} />
                    <stop offset="100%" stopColor="#EF4444" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border, #e5e7eb)" vertical={false} />
                {commonXAxis}
                <YAxis stroke="var(--color-text-secondary, #94a3b8)" fontSize={11} tickLine={false} axisLine={false} allowDecimals={false} />
                <Tooltip contentStyle={tooltipStyle} />
                <Legend wrapperStyle={{ fontSize: 12, color: "var(--color-text-secondary, #94a3b8)" }} />
                <Area type="monotone" dataKey="orders" stroke="#168594" strokeWidth={2} fill="url(#gradOrders)" name="Orders" dot={false} activeDot={{ r: 4, strokeWidth: 2 }} />
                <Area type="monotone" dataKey="delivered" stroke="#10B981" strokeWidth={2} fill="url(#gradDelivered)" name="Delivered" dot={false} activeDot={{ r: 4, strokeWidth: 2 }} />
                <Area type="monotone" dataKey="rto" stroke="#EF4444" strokeWidth={2} fill="url(#gradRto)" name="RTO" dot={false} activeDot={{ r: 4, strokeWidth: 2 }} />
              </AreaChart>
            </ResponsiveContainer>
          ),
        },
        {
          key: "revenue",
          label: "Revenue",
          children: (
            <ResponsiveContainer width="100%" height={280}>
              <AreaChart data={formatted}>
                <defs>
                  <linearGradient id="gradRevenue" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#73C6CC" stopOpacity={0.25} />
                    <stop offset="100%" stopColor="#73C6CC" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border, #e5e7eb)" vertical={false} />
                {commonXAxis}
                <YAxis stroke="var(--color-text-secondary, #94a3b8)" fontSize={11} tickLine={false} axisLine={false} tickFormatter={(v) => `₹${(v / 1000).toFixed(0)}k`} />
                <Tooltip contentStyle={tooltipStyle} formatter={(value) => [formatCurrency(Number(value)), "Revenue"]} />
                <Area type="monotone" dataKey="revenue" stroke="#73C6CC" strokeWidth={2} fill="url(#gradRevenue)" name="Revenue" dot={false} activeDot={{ r: 4, strokeWidth: 2 }} />
              </AreaChart>
            </ResponsiveContainer>
          ),
        },
      ]}
    />
  );
}

// ── Courier Split Pie ──
// ── Revenue vs Cost Bar Chart ──
function RevenueCostChart({ data }: { data: CourierMargin[] }) {
  return (
    <ResponsiveContainer width="100%" height={300}>
      <BarChart data={data}>
        <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border, #e5e7eb)" />
        <XAxis dataKey="courier" stroke="var(--color-text-secondary, #94a3b8)" fontSize={11} tickFormatter={(provider) => formatCourierDisplay(String(provider))} />
        <YAxis stroke="var(--color-text-secondary, #94a3b8)" fontSize={11} tickFormatter={(v) => `₹${(v / 1000).toFixed(0)}k`} />
        <Tooltip contentStyle={tooltipStyle} formatter={(value) => [formatCurrency(Number(value))]} />
        <Legend wrapperStyle={{ fontSize: 12, color: "var(--color-text-secondary, #94a3b8)" }} />
        <Bar dataKey="revenue" fill="#168594" radius={[4, 4, 0, 0]} name="Revenue" />
        <Bar dataKey="cost" fill="#73C6CC" radius={[4, 4, 0, 0]} name="Cost" />
      </BarChart>
    </ResponsiveContainer>
  );
}

// ── Top States Table ──
/** Rate cell: percentage over the attempted base, with the "x of y attempted" counts underneath. */
function attemptedRateCell(rate: number, count: number, attempted: number, colorClass: string) {
  if (!attempted) return <span className="text-muted">—</span>;
  return (
    <div className={`leading-tight ${colorClass}`}>
      <span className="font-medium">{rate}%</span>
      <div className="text-xs opacity-80">
        {count.toLocaleString("en-IN")} of {attempted.toLocaleString("en-IN")} attempted
      </div>
    </div>
  );
}

function TopStatesTable({ data }: { data: StateData[] }) {
  const columns = [
    {
      title: "State",
      dataIndex: "state",
      key: "state",
      render: (v: string) => <span className="font-medium">{v}</span>,
    },
    { title: "Orders", dataIndex: "orders", key: "orders" },
    {
      title: "Delivered %",
      dataIndex: "deliveryRate",
      key: "deliveryRate",
      render: (v: number, row: StateData) =>
        attemptedRateCell(v, row.delivered, row.attempted, "text-green-600"),
    },
    {
      title: "NDR %",
      dataIndex: "ndrRate",
      key: "ndrRate",
      render: (v: number, row: StateData) => attemptedRateCell(v, row.ndr, row.attempted, "text-orange-500"),
    },
    {
      title: "RTO %",
      dataIndex: "rtoRate",
      key: "rtoRate",
      render: (v: number, row: StateData) => attemptedRateCell(v, row.rto, row.attempted, "text-red-500"),
    },
    {
      title: "Revenue",
      dataIndex: "revenue",
      key: "revenue",
      render: (v: number) => formatCurrency(v),
    },
  ];

  return (
    <Table
      dataSource={data}
      columns={columns}
      rowKey="state"
      pagination={false}
      size="small"
      scroll={{ x: 640 }}
    />
  );
}

// ── Alerts Panel ──
function AlertsPanel({ alerts }: { alerts: { failureSpikes: FailureSpike[]; delayedShipments: number; ndrPending: number } }) {
  const items: { label: string; value: string; severity: "error" | "warning"; href: string }[] = [];

  if (alerts.ndrPending > 0) {
    items.push({ label: "NDR orders pending action", value: String(alerts.ndrPending), severity: "error", href: "/orders?status=ndr" });
  }
  if (alerts.delayedShipments > 0) {
    items.push({ label: "Shipments delayed > 5 days", value: String(alerts.delayedShipments), severity: "warning", href: "/orders?status=in_transit" });
  }
  alerts.failureSpikes.forEach((s) => {
    items.push({
      label: `${formatCourierDisplay(s.courier)} - ${s.failureRate}% failure rate this week`,
      value: `${s.failed}/${s.total} orders`,
      severity: "error",
      href: `/orders?courier=${s.courier}`,
    });
  });

  if (!items.length) return null;

  return (
    <>
      {items.map((item, i) => {
        const isError = item.severity === "error";
        const color = isError ? "#bc2525" : "#f59e0b";
        return (
          <Link
            key={i}
            to={item.href}
            className="group flex items-center gap-3 h-12 px-3 rounded-xl border border-border no-underline overflow-hidden transition-all hover:border-[var(--color-border-hover)]"
            style={{
              backgroundColor: `${color}14`,
              boxShadow: `0 1px 3px ${color}1A`,
            }}
          >
            <div
              className="w-6 h-6 rounded-md flex items-center justify-center shrink-0"
              style={{ backgroundColor: `${color}26`, border: `1.5px solid ${color}59` }}
            >
              <AlertTriangle size={12} style={{ color }} />
            </div>
            <div className="flex items-center gap-2 min-w-0 flex-1">
              <span className="text-xs font-medium text-foreground leading-none truncate">{item.label}</span>
              <span className="text-base font-bold tabular-nums leading-none" style={{ color }}>{item.value}</span>
            </div>

            <ExternalLink size={12} className="shrink-0 text-muted group-hover:text-foreground transition-colors" />
          </Link>
        );
      })}
    </>
  );
}

// ── Content skeleton (theme shimmer) — mirrors KPIs, status/alerts, revenue and bottom rows ──
function Bone({ className = "" }: { className?: string }) {
  return <div className={`skeleton ${className}`} />;
}

function DashboardContentSkeleton() {
  return (
    <div className="space-y-5" aria-busy="true" aria-label="Loading dashboard">
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="relative rounded-xl border border-border overflow-hidden bg-background-elevated">
            <Bone className="absolute top-0 left-0 right-0 h-[3px] rounded-none" />
            <div className="px-4 pt-4 pb-3 space-y-2">
              <div className="flex items-start justify-between gap-3">
                <Bone className="h-3 w-20 rounded" />
                <Bone className="w-8 h-8 rounded-lg shrink-0" />
              </div>
              <Bone className="h-6 w-24 rounded" />
              <Bone className="h-3 w-28 rounded" />
              <Bone className="h-3 w-10 rounded" />
            </div>
          </div>
        ))}
      </div>

      <Card className="!border-border" title={<Bone className="h-4 w-36 rounded" />}>
        <Bone className="h-[320px] rounded-lg" />
      </Card>

      <Card className="!border-border" title={<Bone className="h-4 w-32 rounded" />}>
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
          {Array.from({ length: 6 }, (_, j) => (
            <Bone key={j} className="h-[120px] rounded-xl" />
          ))}
        </div>
      </Card>

      <Card className="!border-border" title={<Bone className="h-4 w-32 rounded" />}>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mb-6">
          {Array.from({ length: 3 }, (_, i) => (
            <Bone key={i} className="h-16 rounded-lg" />
          ))}
        </div>
        <Bone className="h-[200px] rounded-lg" />
      </Card>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {Array.from({ length: 2 }, (_, i) => (
          <Card key={i} className="!border-border" title={<Bone className="h-4 w-28 rounded" />}>
            <div className="space-y-3">
              {Array.from({ length: 3 }, (_, j) => (
                <Bone key={j} className="h-12 rounded" />
              ))}
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}

// ── Main Dashboard Page ──
export default function DashboardPage() {
  const [defaultFrom, defaultTo] = getPresetRange("last7");
  const [dateFrom, setDateFrom] = useState(defaultFrom);
  const [dateTo, setDateTo] = useState(defaultTo);
  const [courier, setCourier] = useState<string | undefined>();
  const [payment, setPayment] = useState<string | undefined>();

  const { can, isSuperadmin, user } = useAuth();
  const canViewSellerCount =
    isSuperadmin ||
    user?.canAccessAllSellers === true ||
    can(PERMISSIONS.SELLER_TOGGLE_ACTIVE) ||
    can(PERMISSIONS.SELLER_UPDATE_PLAN) ||
    can(PERMISSIONS.SELLER_MANAGE_TEAM_MEMBERS) ||
    can(PERMISSIONS.SELLER_RESET_PASSWORD) ||
    can(PERMISSIONS.SELLER_MANAGE_COURIERS);

  const filters = {
    from: dateFrom,
    to: dateTo,
    serviceProvider: courier,
    paymentType: payment,
  };

  const { data, isLoading, isPlaceholderData } = useAdminDashboard(filters);
  const periodLabel = formatDateRangeLabel(dateFrom, dateTo);

  // Header + filters stay interactive while the content area loads
  const header = (
    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
      <div>
        <Title level={3} className="!text-foreground !mb-0.5 !text-lg sm:!text-xl">Dashboard</Title>
        <Text className="text-muted text-xs sm:text-sm">Platform overview</Text>
      </div>
      <div className="flex items-center gap-2 flex-wrap">
        <Select
          placeholder="All couriers"
          allowClear
          value={courier}
          onChange={(v) => setCourier(v || undefined)}
          style={{ minWidth: 140 }}
          options={
            data?.courierInsights.map((c) => ({
              label: formatCourierDisplay(c.courier),
              value: c.courier,
            })) ?? []
          }
        />
        <Select
          placeholder="Payment"
          allowClear
          value={payment}
          onChange={(v) => setPayment(v || undefined)}
          style={{ minWidth: 120 }}
          options={[
            { label: "Prepaid", value: "prepaid" },
            { label: "COD", value: "cod" },
          ]}
        />
        <DateRangeFilter
          from={dateFrom}
          to={dateTo}
          onChange={(f, t) => { setDateFrom(f); setDateTo(t); }}
          className="w-full sm:w-[390px]"
        />
      </div>
    </div>
  );

  // Shimmer on first load and whenever the period / courier / payment filter changes
  if (isLoading || isPlaceholderData || !data) {
    return (
      <div className="space-y-5">
        {header}
        <DashboardContentSkeleton />
      </div>
    );
  }

  const { overview, courierInsights, trends, revenue, sellers, alerts, pendingActions, paymentSplit, topStates, statusDistribution } = data;

  const ordersTrend = trendDelta(overview.totalOrders, overview.previousOrders);
  const revenueTrend = trendDelta(overview.revenue, overview.previousRevenue);
  const deliveryTrend = trendDelta(overview.deliveryRate, overview.previousDeliveryRate);

  const statusChartData = (statusDistribution ?? [])
    .filter((s: StatusBucket) => s.count > 0)
    .map((s: StatusBucket) => ({
      name: formatKeyword(s.status),
      status: s.status,
      count: s.count,
      fill: STATUS_COLORS_MAP[s.status] ?? "#94A3B8",
    }));

  return (
    <div className="space-y-5">
      {header}

      {/* ── 1. Platform KPIs ── */}
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
        <StatCard
          label={`Orders (${periodLabel})`}
          value={overview.totalOrders.toLocaleString()}
          subtitle={`${overview.ordersToday} today`}
          trend={ordersTrend}
          icon={PackageOpen}
          color="#168594"
        />
        <StatCard
          label="Active Sellers"
          value={canViewSellerCount ? overview.activeSellers.toLocaleString() : "—"}
          icon={Users}
          color="#3B82F6"
        />
        <StatCard
          label={`Revenue (${periodLabel})`}
          value={formatCurrency(overview.revenue)}
          trend={revenueTrend}
          icon={IndianRupee}
          color="#10B981"
        />
        <StatCard
          label="Delivery Rate"
          value={`${overview.deliveryRate}%`}
          subtitle={[
            `${overview.delivered.toLocaleString()} of ${overview.attemptedOrders.toLocaleString()} attempted`,
            overview.avgDeliveryDays != null ? `Avg ${overview.avgDeliveryDays}d` : null,
          ].filter(Boolean).join(" · ")}
          trend={deliveryTrend}
          icon={Truck}
          color="#D97706"
        />
      </div>

      {/* ── 2. Order Status Distribution + Alerts & Actions ── */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <Card
          className="xl:col-span-2 !border-border"
          title={
            <div className="flex items-center gap-2">
              <PackageOpen size={16} className="text-primary" />
              <span>Orders by Status ({periodLabel})</span>
              <Tag>{statusChartData.reduce((s, d) => s + d.count, 0).toLocaleString()}</Tag>
            </div>
          }
        >
          <StatusDonut distribution={statusDistribution ?? []} />
        </Card>

        <Card
          className="!border-border"
          styles={{
            body: { padding: 13 },
            header: { padding: "0 13px" },
          }}
          title={
            <div className="flex items-center gap-2">
              <AlertTriangle size={16} className="text-[var(--color-danger)]" />
              <span>Alerts & Actions</span>
              {(alerts.totalAlerts > 0 || pendingActions.kycPending + pendingActions.bankApprovalsPending + pendingActions.codRemittancesPending + (pendingActions.supportTicketsPending ?? 0) > 0) && (
                <Tag color="red">
                  {alerts.totalAlerts + (pendingActions.kycPending > 0 ? 1 : 0) + (pendingActions.bankApprovalsPending > 0 ? 1 : 0) + (pendingActions.codRemittancesPending > 0 ? 1 : 0) + ((pendingActions.supportTicketsPending ?? 0) > 0 ? 1 : 0)}
                </Tag>
              )}
            </div>
          }
        >
          <div className="space-y-2">
            {/* Alerts */}
            {alerts.totalAlerts > 0 && <AlertsPanel alerts={alerts} />}

            {/* Pending actions inline */}
            {pendingActions.kycPending > 0 && (
              <Link
                to="/users-management?tab=pending_kyc"
                className="group flex items-center gap-3 h-12 px-3 rounded-xl border border-border no-underline overflow-hidden transition-all hover:border-[var(--color-border-hover)]"
                style={{
                  backgroundColor: "rgba(59, 130, 246, 0.08)",
                  boxShadow: "0 1px 3px rgba(59, 130, 246, 0.1)",
                }}
              >
                <div className="w-6 h-6 rounded-md flex items-center justify-center shrink-0" style={{ backgroundColor: "rgba(59,130,246,0.15)", border: "1.5px solid rgba(59,130,246,0.35)" }}>
                  <FileCheck size={12} className="text-[#3B82F6]" />
                </div>
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <span className="text-xs font-medium text-foreground leading-none truncate">KYC verifications pending</span>
                  <span className="text-base font-bold tabular-nums leading-none text-[#3B82F6]">{pendingActions.kycPending}</span>
                </div>

                <ExternalLink size={12} className="shrink-0 text-muted group-hover:text-foreground transition-colors" />
              </Link>
            )}
            {pendingActions.bankApprovalsPending > 0 && (
              <Link
                to="/users-management"
                className="group flex items-center gap-3 h-12 px-3 rounded-xl border border-border no-underline overflow-hidden transition-all hover:border-[var(--color-border-hover)]"
                style={{
                  backgroundColor: "rgba(245, 158, 11, 0.08)",
                  boxShadow: "0 1px 3px rgba(245, 158, 11, 0.1)",
                }}
              >
                <div className="w-6 h-6 rounded-md flex items-center justify-center shrink-0" style={{ backgroundColor: "rgba(245,158,11,0.15)", border: "1.5px solid rgba(245,158,11,0.35)" }}>
                  <Landmark size={12} className="text-[#F59E0B]" />
                </div>
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <span className="text-xs font-medium text-foreground leading-none truncate">Bank approvals pending</span>
                  <span className="text-base font-bold tabular-nums leading-none text-[#F59E0B]">{pendingActions.bankApprovalsPending}</span>
                </div>

                <ExternalLink size={12} className="shrink-0 text-muted group-hover:text-foreground transition-colors" />
              </Link>
            )}
            {pendingActions.codRemittancesPending > 0 && (
              <Link
                to="/cod-remittance"
                className="flex items-center gap-3 h-12 px-3 rounded-xl border border-border no-underline overflow-hidden transition-all hover:border-[var(--color-border-hover)]"
                style={{
                  backgroundColor: "rgba(22, 133, 148, 0.09)",
                  boxShadow: "0 1px 3px rgba(22, 133, 148, 0.1)",
                }}
              ><div className="w-6 h-6 rounded-md flex items-center justify-center shrink-0" style={{ backgroundColor: "rgba(22,133,148,0.18)", border: "1.5px solid rgba(22,133,148,0.35)" }}>
                  <Wallet size={12} className="text-[var(--color-primary)]" />
                </div>
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <span className="text-xs font-medium text-foreground leading-none truncate">COD settlements pending</span>
                  <span className="text-base font-bold tabular-nums leading-none text-[var(--color-primary)]">{pendingActions.codRemittancesPending}</span>
                  <span className="text-xs text-muted leading-none whitespace-nowrap">· {pendingActions.codRemittancesPendingSellerCount} seller{pendingActions.codRemittancesPendingSellerCount !== 1 ? "s" : ""}</span>
                </div>

                <ExternalLink size={12} className="shrink-0 text-muted group-hover:text-foreground transition-colors" />

              </Link>
            )}

            {(pendingActions.supportTicketsPending ?? 0) > 0 && (
              <Link
                to="/support-tickets?status=pending"
                className="group flex items-center gap-3 h-12 px-3 rounded-xl border border-border no-underline overflow-hidden transition-all hover:border-[var(--color-border-hover)]"
                style={{
                  backgroundColor: "rgba(59, 130, 246, 0.08)",
                  boxShadow: "0 1px 3px rgba(59, 130, 246, 0.08)",
                }}
              >
                <div
                  className="w-6 h-6 rounded-md flex items-center justify-center shrink-0"
                  style={{ backgroundColor: "rgba(59,130,246,0.15)", border: "1.5px solid rgba(59,130,246,0.35)" }}
                >
                  <HelpCircle size={12} className="text-[#3B82F6]" />
                </div>
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <span className="text-xs font-medium text-foreground leading-none truncate">Pending support tickets</span>
                  <span className="text-base font-bold tabular-nums leading-none text-[#3B82F6]">{pendingActions.supportTicketsPending}</span>
                </div>

                <ExternalLink size={12} className="shrink-0 text-muted group-hover:text-foreground transition-colors" />
              </Link>
            )}

            {/* Empty state */}
            {alerts.totalAlerts === 0 && pendingActions.kycPending + pendingActions.bankApprovalsPending + pendingActions.codRemittancesPendingSellerCount + (pendingActions.supportTicketsPending ?? 0) === 0 && (
              <div className="flex flex-col items-center justify-center py-6 text-center">
                <div className="w-10 h-10 rounded-full flex items-center justify-center mb-2" style={{ backgroundColor: "var(--color-success-bg)" }}>
                  <PackageOpen size={20} className="text-[var(--color-success)]" />
                </div>
                <Text className="text-foreground font-medium">All clear!</Text>
                <Text className="text-muted text-xs mt-1">No alerts or pending actions.</Text>
              </div>
            )}
          </div>
        </Card>
      </div>

      {/* ── 3. Order & Revenue Trend ── */}
      <Card className="!border-border" title={`Trends (${periodLabel})`}>
        {trends.length > 0 ? (
          <TrendCharts data={trends} />
        ) : (
          <div className="flex items-center justify-center h-[300px] text-muted text-sm">No data</div>
        )}
      </Card>

      {/* ── 4. Courier Performance ── */}
      <Card className="!border-border" title={`Courier Performance (${periodLabel})`}>
        {courierInsights.length > 0 ? (
          <CourierPerformanceCards data={courierInsights} />
        ) : (
          <div className="flex items-center justify-center h-[200px] text-muted text-sm">No data</div>
        )}
      </Card>

      {/* ── 4. Revenue & Margins ── */}
      <Card className="!border-border" title="Revenue & Margins">
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mb-6">
          <div className="p-3 rounded-lg bg-[var(--color-primary-bg)]">
            <Text className="text-muted text-xs">Total Revenue</Text>
            <div className="text-base sm:text-lg font-semibold text-foreground mt-0.5">{formatCurrency(revenue.totalRevenue)}</div>
          </div>
          <div className="p-3 rounded-lg bg-[var(--color-accent-bg)]">
            <Text className="text-muted text-xs">Total Cost</Text>
            <div className="text-base sm:text-lg font-semibold text-foreground mt-0.5">{formatCurrency(revenue.totalCost)}</div>
          </div>
          <div className="p-3 rounded-lg col-span-2 sm:col-span-1" style={{ backgroundColor: revenue.totalMargin >= 0 ? "var(--color-success-bg)" : "var(--color-danger-bg)" }}>
            <Text className="text-muted text-xs">Total Margin</Text>
            <div className={`text-base sm:text-lg font-semibold mt-0.5 ${revenue.totalMargin >= 0 ? "text-[var(--color-success)]" : "text-[var(--color-danger)]"}`}>
              {formatCurrency(revenue.totalMargin)}
            </div>
          </div>
        </div>

        <Tabs
          items={[
            {
              key: "table",
              label: "Breakdown",
              children: <MarginsTable data={revenue.margins} />,
            },
            {
              key: "chart",
              label: "Chart",
              children: revenue.margins.length > 0 ? (
                <RevenueCostChart data={revenue.margins} />
              ) : (
                <div className="flex items-center justify-center h-[300px] text-muted text-sm">No data</div>
              ),
            },
          ]}
        />
      </Card>

      {/* ── 5. Order Distribution + Payment Split ── */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <Card className="!border-border" title={`Order Distribution by Courier (${periodLabel})`}>
          <CourierDonut data={courierInsights} />
        </Card>
        <Card className="!border-border" title={`Payment Type Split (${periodLabel})`}>
          <PaymentSplit prepaid={paymentSplit.prepaid} cod={paymentSplit.cod} />
        </Card>
      </div>

      {/* ── 6. Seller Insights ── */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <Card
          className="!border-border"
          title={
            <div className="flex items-center gap-2">
              <Award size={16} className="text-primary" />
              <span>Top Sellers</span>
            </div>
          }
        >
          {sellers.topSellers.length > 0 ? (
            <SellerTable data={sellers.topSellers} showRevenue />
          ) : (
            <div className="flex items-center justify-center py-8 text-muted text-sm">No seller data</div>
          )}
        </Card>
        <Card
          className="!border-border"
          title={
            <div className="flex items-center gap-2">
              <AlertTriangle size={16} className="text-[var(--color-danger)]" />
              <span>High RTO Sellers</span>
            </div>
          }
        >
          {sellers.highRtoSellers.length > 0 ? (
            <SellerTable data={sellers.highRtoSellers} />
          ) : (
            <div className="flex items-center justify-center py-8 text-muted text-sm">No high RTO sellers</div>
          )}
        </Card>
      </div>

      <DashboardOperations from={dateFrom} to={dateTo} />

      {/* ── 7. Top States ── */}
      <Card className="!border-border" title={`Top States (${periodLabel})`}>
        {topStates.length > 0 ? (
          <TopStatesTable data={topStates} />
        ) : (
          <div className="flex items-center justify-center py-8 text-muted text-sm">No data</div>
        )}
      </Card>
    </div>
  );
}
