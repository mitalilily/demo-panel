import { useMemo } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { DatePicker } from "antd";
import dayjs, { type Dayjs } from "dayjs";
import { Bar, BarChart, Cell, LabelList, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { AlertTriangle, BarChart3, CheckCircle2, ChevronLeft, ExternalLink, Package, TrendingUp, Trophy, XCircle } from "lucide-react";
import Card from "@/components/common/Card";
import { Skeleton } from "@/components/common/Skeleton";
import { formatCurrency } from "@/lib/utils";
import { useSellerPerformanceReport, useSellerTopProducts } from "../queries";
import { BLUE, Growth, percent, PURPLE, RISK, RiskTag, sellerName, StatCard, useSmartBack } from "../shared";

const { RangePicker } = DatePicker;
const ALL_TIME_START = dayjs("2000-01-01");

/** Pulls the app's live theme colors (light/dark aware) for use inside SVG charts, which can't take Tailwind classes. */
const cssVar = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || undefined;

/** Same tooltip box used by every chart on the Dashboard page, so hovering here behaves and looks identical. */
const tooltipStyle: React.CSSProperties = {
  backgroundColor: "var(--color-bg-elevated, #fff)",
  border: "1px solid var(--color-border, #e5e7eb)",
  borderRadius: 8,
  color: "var(--color-text, #0f172a)",
  fontSize: 12,
  boxShadow: "0 4px 12px rgba(0,0,0,0.15)",
};
const axisStroke = "var(--color-text-secondary, #94a3b8)";

function ChartCard({ title, extra, children }: { title: string; extra?: React.ReactNode; children: React.ReactNode }) {
  return (
    <Card padding="md">
      <div className="flex items-center justify-between gap-3 mb-3">
        <h3 className="text-sm font-semibold text-foreground">{title}</h3>
        {extra}
      </div>
      {children}
    </Card>
  );
}

// ── Delivery outcome donut — of ATTEMPTED orders only ──
// Deliberately the same base as the Delivery/NDR/RTO Rate cards above, so a
// slice's printed % here always matches the card's % exactly — never a
// different-looking number for the same underlying count. "Not yet attempted"
// orders (still booked/in transit, no attempt yet) are shown separately below
// as a progress bar instead of being folded into this chart's percentages.

function StatusDonut({ delivered, ndr, rto, attempted, deliveryRate, ndrRate, rtoRate }: {
  delivered: number; ndr: number; rto: number; attempted: number;
  /** The exact same rate values the cards above show — reused rather than re-derived, so the
   * printed % here can never land on a different number than the card for the same count
   * (whole-number vs. 1-decimal rounding of the same ratio can otherwise differ by a sliver). */
  deliveryRate: number | null; ndrRate: number | null; rtoRate: number | null;
}) {
  const success = cssVar("--color-success") ?? "#16A34A";
  const danger = cssVar("--color-danger") ?? "#DC2626";
  // A first attempt still in progress (status out_for_delivery, no prior failed
  // attempt yet) is part of "attempted" but hasn't resolved to delivered/NDR/RTO.
  // Without this slice, delivered+ndr+rto would silently undercount attempted.
  const outForDelivery = Math.max(attempted - delivered - ndr - rto, 0);
  const outForDeliveryPct = attempted > 0 ? Math.round((outForDelivery / attempted) * 1000) / 10 : null;
  const data = [
    { name: "Delivered", value: delivered, color: success, pct: deliveryRate },
    { name: "NDR (open)", value: ndr, color: "#D97706", pct: ndrRate },
    { name: "RTO", value: rto, color: danger, pct: rtoRate },
    { name: "Out for delivery", value: outForDelivery, color: PURPLE, pct: outForDeliveryPct },
  ].filter((d) => d.value > 0);

  if (attempted === 0) {
    return <div className="flex items-center justify-center h-[180px] text-sm text-muted text-center px-4">No attempted deliveries yet in this period</div>;
  }

  return (
    <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,180px)_1fr] gap-4 items-center">
      <div className="relative h-[180px]">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie data={data} dataKey="value" nameKey="name" innerRadius="62%" outerRadius="92%" startAngle={90} endAngle={-270} cornerRadius={4} stroke="var(--color-bg-elevated)" strokeWidth={2} isAnimationActive={false}>
              {data.map((d) => <Cell key={d.name} fill={d.color} />)}
            </Pie>
            <Tooltip
              contentStyle={tooltipStyle}
              formatter={(value, name, item) => {
                const pct = (item?.payload as { pct?: number | null } | undefined)?.pct;
                return [`${Number(value).toLocaleString("en-IN")}${pct != null ? ` (${pct}%)` : ""}`, String(name)];
              }}
            />
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className="text-xl font-bold tabular-nums text-foreground">{attempted.toLocaleString("en-IN")}</span>
          <span className="text-xs text-muted">attempted</span>
        </div>
      </div>
      <ul className="space-y-2">
        {data.map((d) => (
          <li key={d.name} className="flex items-center justify-between gap-3 text-sm">
            <span className="flex items-center gap-2 min-w-0 text-foreground">
              <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ backgroundColor: d.color }} />
              <span className="truncate">{d.name}</span>
            </span>
            <span className="tabular-nums font-medium shrink-0 text-muted">
              {d.value.toLocaleString("en-IN")} · {percent(d.pct)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ── How much of the period's shipments have even been attempted yet ──

function AttemptedProgress({ attempted, shipments }: { attempted: number; shipments: number }) {
  const notAttempted = Math.max(shipments - attempted, 0);
  const sharePct = shipments > 0 ? Math.round((attempted / shipments) * 100) : 0;
  return (
    <div>
      <div className="flex items-center justify-between text-xs mb-1.5">
        <span className="text-muted">Attempted so far</span>
        <span className="font-medium tabular-nums text-foreground">
          {attempted.toLocaleString("en-IN")} of {shipments.toLocaleString("en-IN")} ({sharePct}%)
        </span>
      </div>
      <div className="h-2 rounded-full overflow-hidden bg-surface-muted">
        <div className="h-full rounded-full" style={{ width: `${sharePct}%`, backgroundColor: BLUE }} />
      </div>
      {notAttempted > 0 && (
        <p className="text-xs text-muted mt-1.5">
          {notAttempted.toLocaleString("en-IN")} shipment{notAttempted === 1 ? "" : "s"} still booked / in transit, not yet reached the customer's door.
        </p>
      )}
    </div>
  );
}

// ── Current vs previous period: real delivery-outcome breakdown, not just a raw count ──
// Each bar is stacked by what actually happened to those shipments (delivered / NDR / RTO /
// still in progress), so this chart tells finance whether quality moved, not only volume —
// the plain axis numbers (0, 9,000, 18,000…) added nothing once bars already show real counts,
// so there's no numeric axis at all now; each bar prints its own real total at its end instead.

interface PeriodBreakdown { shipments: number; attempted: number; delivered: number; ndr: number; rto: number; deliveryRate: number | null }

function PeriodComparisonBar({ previous, current }: { previous: PeriodBreakdown; current: PeriodBreakdown }) {
  const success = cssVar("--color-success") ?? "#16A34A";
  const danger = cssVar("--color-danger") ?? "#DC2626";
  const text = cssVar("--color-text") ?? "#0f172a";
  const muted = axisStroke;

  const toRow = (name: string, p: PeriodBreakdown) => ({
    name,
    total: p.shipments,
    deliveryRate: p.deliveryRate,
    Delivered: p.delivered,
    "NDR (open)": p.ndr,
    RTO: p.rto,
    "In progress": Math.max(p.shipments - p.delivered - p.ndr - p.rto, 0),
  });
  const data = [toRow("Previous period", previous), toRow("This period", current)];
  const rateChange =
    previous.deliveryRate !== null && current.deliveryRate !== null
      ? Math.round((current.deliveryRate - previous.deliveryRate) * 10) / 10
      : null;
  const segments: { key: "Delivered" | "NDR (open)" | "RTO" | "In progress"; color: string }[] = [
    { key: "Delivered", color: success },
    { key: "NDR (open)", color: "#D97706" },
    { key: "RTO", color: danger },
    { key: "In progress", color: BLUE },
  ];

  return (
    <div>
      <div className="h-[140px]">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} layout="vertical" margin={{ left: 8, right: 44, top: 4, bottom: 4 }}>
            <XAxis type="number" hide />
            <YAxis type="category" dataKey="name" width={100} tick={{ fill: muted, fontSize: 12 }} axisLine={false} tickLine={false} />
            <Tooltip
              contentStyle={tooltipStyle}
              formatter={(value, name) => [`${Number(value).toLocaleString("en-IN")} shipments`, String(name)]}
            />
            {segments.map((s, i) => (
              <Bar key={s.key} dataKey={s.key} stackId="period" fill={s.color} isAnimationActive={false} barSize={28} radius={i === segments.length - 1 ? [0, 6, 6, 0] : undefined}>
                {i === segments.length - 1 && (
                  <LabelList
                    dataKey={s.key}
                    content={(props: { x?: number | string; y?: number | string; width?: number | string; height?: number | string; index?: number }) => {
                      const { x = 0, y = 0, width = 0, height = 0, index = 0 } = props;
                      const total = data[index]?.total ?? 0;
                      return (
                        <text x={Number(x) + Number(width) + 8} y={Number(y) + Number(height) / 2} dy={4} fontSize={12} fontWeight={600} fill={text}>
                          {total.toLocaleString("en-IN")}
                        </text>
                      );
                    }}
                  />
                )}
              </Bar>
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>

      {/* ── Legend + delivery rate trend ── */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-1">
        {segments.map((s) => (
          <span key={s.key} className="inline-flex items-center gap-1.5 text-xs text-muted">
            <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ backgroundColor: s.color }} />
            {s.key}
          </span>
        ))}
      </div>
      {/* Delivery rate is quality, not volume — so it can fall while shipments grow. The change is
          shown in percentage points (a plain subtraction of the two rates), with the counts behind each. */}
      <div className="grid grid-cols-2 gap-3 mt-3 pt-3 border-t border-border-light">
        <div>
          <div className="text-xs text-muted">Previous delivery rate</div>
          <div className="text-sm font-semibold tabular-nums text-foreground">{percent(previous.deliveryRate)}</div>
          <div className="text-xs text-muted tabular-nums">{previous.delivered.toLocaleString("en-IN")} of {previous.attempted.toLocaleString("en-IN")} attempted</div>
        </div>
        <div>
          <div className="text-xs text-muted">This period's delivery rate</div>
          <div className="flex items-baseline gap-1.5">
            <span className="text-sm font-semibold tabular-nums text-foreground">{percent(current.deliveryRate)}</span>
            {rateChange !== null && rateChange !== 0 && (
              <span className={`text-xs font-medium tabular-nums ${rateChange > 0 ? "text-success" : "text-danger"}`}>
                {rateChange > 0 ? "▲" : "▼"} {Math.abs(rateChange)} pts
              </span>
            )}
          </div>
          <div className="text-xs text-muted tabular-nums">{current.delivered.toLocaleString("en-IN")} of {current.attempted.toLocaleString("en-IN")} attempted</div>
        </div>
      </div>
      <p className="text-xs text-muted mt-2">
        Growth % = change in number of shipments ({previous.shipments.toLocaleString("en-IN")} → {current.shipments.toLocaleString("en-IN")}). Delivery rate = delivered ÷ attempted — a separate measure of quality.
      </p>
    </div>
  );
}

// ── Risk factor checklist (mirrors riskLevel() in server/src/services/sellerPerformance.ts exactly) ──

function RiskFactors({ walletBalance, pendingCod, advanceOutstanding, ndrRate, rtoRate }: {
  walletBalance: number; pendingCod: number; advanceOutstanding: number; ndrRate: number | null; rtoRate: number | null;
}) {
  const negative = walletBalance < 0 ? -walletBalance : 0;
  const factors = [
    { label: "Wallet balance is negative", hit: negative > 0, detail: negative > 0 ? `Shortfall ${formatCurrency(negative)}` : "Wallet is not negative" },
    { label: "Negative wallet exceeds pending COD", hit: negative > 0 && negative > pendingCod, detail: `Shortfall ${formatCurrency(negative)} vs pending COD ${formatCurrency(pendingCod)}` },
    { label: "Advance outstanding exceeds pending COD", hit: advanceOutstanding > 0 && advanceOutstanding > pendingCod, detail: `Advance ${formatCurrency(advanceOutstanding)} vs pending COD ${formatCurrency(pendingCod)}` },
    { label: "NDR rate is 20% or higher", hit: ndrRate !== null && ndrRate >= 20, detail: ndrRate === null ? "No attempted deliveries this period" : `NDR rate ${ndrRate}% of attempted deliveries` },
    { label: "RTO rate is 25% or higher", hit: rtoRate !== null && rtoRate >= 25, detail: rtoRate === null ? "No attempted deliveries this period" : `RTO rate ${rtoRate}% of attempted${rtoRate >= 40 ? " (≥ 40%, counts double)" : ""}` },
  ];
  return (
    <ul className="space-y-2.5">
      {factors.map((f) => (
        <li key={f.label} className="flex items-start gap-2.5">
          {f.hit ? <AlertTriangle size={15} className="text-amber-500 shrink-0 mt-0.5" /> : <CheckCircle2 size={15} className="text-success shrink-0 mt-0.5" />}
          <div className="min-w-0">
            <div className="text-sm text-foreground">{f.label}</div>
            <div className="text-xs text-muted mt-0.5">{f.detail}</div>
          </div>
        </li>
      ))}
    </ul>
  );
}

// ── Top-selling products — 3 cards, ranked by units sold, polling every 20s so a change in
// rank shows up on its own without the user needing to refresh the page. ──

const RANK_STYLE = [
  { badge: "bg-amber-500/15 text-amber-600", ring: "border-amber-500/30" },
  { badge: "bg-slate-400/15 text-slate-500", ring: "border-slate-400/30" },
  { badge: "bg-orange-600/15 text-orange-600", ring: "border-orange-600/25" },
];

// Tolerates a missing count (e.g. an older API build without ndr/inProgress) instead of crashing the page.
const fmt = (n: number | null | undefined) => (n ?? 0).toLocaleString("en-IN");

function TopProductsSection({ userId, period }: { userId: string; period: { from: string; to: string } }) {
  const { data, isLoading, isPlaceholderData } = useSellerTopProducts(userId, period);
  const loading = isLoading || isPlaceholderData;
  const products = data?.products ?? [];

  return (
    <div>
      <div className="flex items-center gap-2 mb-2">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-muted">Top Selling Products</h2>
        <span className="inline-flex items-center gap-1 text-xs text-muted">
          <span className="w-1.5 h-1.5 rounded-full bg-success animate-pulse" /> live
        </span>
      </div>

      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-32 rounded-xl" />)}
        </div>
      ) : products.length === 0 ? (
        <Card padding="lg" className="text-center">
          <Package size={22} className="mx-auto mb-2 text-muted" />
          <p className="text-sm text-foreground">No products sold in this period yet.</p>
        </Card>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {products.map((p, i) => {
            const style = RANK_STYLE[i] ?? RANK_STYLE[2];
            const rtoFlag = p.rtoRate !== null && p.rtoRate >= 25;
            const delivered = p.delivered ?? 0;
            const rto = p.rto ?? 0;
            const ndr = p.ndr ?? 0;
            const outcome = [
              { label: "Delivered", count: delivered, color: "bg-success" },
              { label: "Returned (RTO)", count: rto, color: "bg-danger" },
              { label: "Delivery failed, retrying (NDR)", count: ndr, color: "bg-amber-500" },
              // Everything else: booked, in transit, or out for delivery right now
              { label: "On the way", count: Math.max(p.orders - delivered - rto - ndr, 0), color: "bg-sky-500" },
            ];
            return (
              <Card key={p.name} padding="md" className={`border-2 ${style.ring}`}>
                <div className="flex items-start justify-between gap-2 mb-2">
                  <span className={`inline-flex items-center justify-center w-7 h-7 rounded-full text-xs font-bold shrink-0 ${style.badge}`}>
                    {i === 0 ? <Trophy size={13} /> : `#${i + 1}`}
                  </span>
                  {i === 0 && (
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-success">
                      <TrendingUp size={11} /> Best seller
                    </span>
                  )}
                </div>
                <p className="text-sm font-semibold text-foreground leading-snug line-clamp-2 min-h-[2.5em]" title={p.name}>
                  {p.name}
                </p>
                {/* Units sold — the order count is only added when it differs (some order had 2+
                    units), so the card never shows two identical numbers side by side. */}
                <div className="mt-3 flex items-baseline gap-1.5">
                  <span className="text-2xl font-bold tabular-nums text-foreground leading-none">{fmt(p.quantity)}</span>
                  <span className="text-xs text-muted">{p.quantity === 1 ? "unit sold" : "units sold"}</span>
                  {p.quantity !== p.orders && <span className="text-xs text-muted">· in {fmt(p.orders)} orders</span>}
                </div>

                {/* Where those orders are now. The four groups don't overlap and add up to all of the
                    product's orders, so every number on the card can be checked against the others. */}
                <div className="mt-3 pt-3 border-t border-border-light">
                  <div className="flex h-2 rounded-full overflow-hidden bg-surface-muted mb-2.5">
                    {outcome.map((o) => o.count > 0 && (
                      <div key={o.label} className={o.color} style={{ width: `${(o.count / Math.max(p.orders, 1)) * 100}%` }} />
                    ))}
                  </div>
                  <ul className="space-y-1">
                    {outcome.map((o) => (
                      <li key={o.label} className="flex items-center justify-between gap-2 text-xs">
                        <span className="flex items-center gap-1.5 text-muted">
                          <span className={`w-2 h-2 rounded-full shrink-0 ${o.color}`} /> {o.label}
                        </span>
                        <span className="font-semibold tabular-nums text-foreground">{fmt(o.count)}</span>
                      </li>
                    ))}
                  </ul>
                  {p.rtoRate !== null && (
                    <div className={`mt-2.5 text-xs font-medium flex items-start gap-1 ${rtoFlag ? "text-danger" : "text-foreground"}`}>
                      {rtoFlag && <AlertTriangle size={12} className="text-amber-500 shrink-0 mt-0.5" />}
                      <span>
                        {p.rtoRate}% returned{" "}
                        <span className="font-normal text-muted">({fmt(p.rto)} of {fmt(p.attempted)} orders that reached the customer)</span>
                      </span>
                    </div>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}
      <p className="text-xs text-muted mt-2">
        Top 3 products by units sold in the selected period (cancelled orders not counted). Updates automatically.
      </p>
    </div>
  );
}

// ── Page ──

export default function SellerPerformanceDetailPage() {
  const { userId = "" } = useParams<{ userId: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const today = dayjs();

  const fromParam = searchParams.get("from");
  const toParam = searchParams.get("to");
  const dateRange: [Dayjs, Dayjs] = [
    fromParam && dayjs(fromParam).isValid() ? dayjs(fromParam) : today.startOf("month"),
    toParam && dayjs(toParam).isValid() ? dayjs(toParam) : today,
  ];
  const period = { from: dateRange[0].format("YYYY-MM-DD"), to: dateRange[1].format("YYYY-MM-DD") };
  const periodLabel = `${dateRange[0].format("DD MMM YYYY")} – ${dateRange[1].format("DD MMM YYYY")}`;
  // Falls back to the list filtered to this same date range — used only when there's no
  // history to go back to (a direct link, a bookmark, a refresh on this page).
  const goBack = useSmartBack(`/seller-performance?from=${period.from}&to=${period.to}`);

  const { data, isLoading } = useSellerPerformanceReport(period);
  const row = useMemo(() => data?.sellers.find((s) => s.userId === userId), [data, userId]);

  const setPeriod = (vals: (Dayjs | null)[] | null) => {
    const [from, to] = vals && vals[0] && vals[1] ? [vals[0], vals[1]] : [ALL_TIME_START, today];
    setSearchParams({ from: from.format("YYYY-MM-DD"), to: to.format("YYYY-MM-DD") });
  };

  return (
    <div className="space-y-5">
      <button onClick={goBack} className="inline-flex items-center gap-1 text-xs text-muted hover:text-foreground transition-colors bg-transparent border-none cursor-pointer p-0">
        <ChevronLeft size={13} /> Back to Seller Performance
      </button>

      {/* ── Header (its own card, like PageHeader) ── */}
      <div className="bg-background-elevated border border-border-light rounded-xl px-3 py-3 sm:px-5 sm:py-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-primary-bg flex items-center justify-center shrink-0">
              <BarChart3 size={18} className="text-primary" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-lg font-semibold leading-tight truncate text-foreground">
                  {isLoading ? "Loading…" : row ? sellerName(row) : "Seller not found"}
                </h1>
                {row && <RiskTag risk={row.risk} size="md" />}
              </div>
              <p className="text-xs text-muted mt-0.5">
                {[row?.merchantId, periodLabel].filter(Boolean).join(" · ")}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            {userId && (
              <Link to={`/users-management/${userId}`} className="inline-flex items-center gap-1 text-xs text-primary">
                Seller profile <ExternalLink size={12} />
              </Link>
            )}
            <RangePicker
              value={dateRange}
              onChange={setPeriod}
              disabledDate={(d) => d.isAfter(today, "day")}
              allowClear
              format="DD MMM YYYY"
              presets={[
                { label: "This month", value: [today.startOf("month"), today] },
                { label: "Last month", value: [today.subtract(1, "month").startOf("month"), today.subtract(1, "month").endOf("month")] },
                { label: "Last 30 days", value: [today.subtract(29, "day"), today] },
                { label: "Last 90 days", value: [today.subtract(89, "day"), today] },
                { label: "All time", value: [ALL_TIME_START, today] },
              ]}
            />
          </div>
        </div>
      </div>

      {isLoading ? (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-24 rounded-xl" />)}
        </div>
      ) : !row ? (
        <Card padding="lg" className="text-center">
          <XCircle size={24} className="mx-auto mb-2 text-muted" />
          <p className="text-sm text-foreground">No data for this seller in {periodLabel}.</p>
          <p className="text-xs text-muted mt-1">They may not have shipped, or owed us nothing, in this period. Try a wider date range.</p>
        </Card>
      ) : (
        <div className="space-y-5">
          {/* ── Operations ── */}
          <div>
              <h2 className="text-xs font-semibold uppercase tracking-wider text-muted mb-2">Operations</h2>
              <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
                <StatCard label="Total Shipments" value={row.shipments.toLocaleString("en-IN")} sub={`${row.attempted.toLocaleString("en-IN")} attempted`} color={BLUE} />
                <StatCard label="Growth" value={<Growth value={row.growth} size="md" />} sub={`${row.previousShipments.toLocaleString("en-IN")} shipments in previous period`} />
                <StatCard
                  label="Delivery Rate"
                  value={percent(row.deliveryRate)}
                  sub={`${row.delivered.toLocaleString("en-IN")} of ${row.attempted.toLocaleString("en-IN")} attempted`}
                />
                <StatCard
                  label="NDR Rate"
                  value={percent(row.ndrRate)}
                  sub={`${row.ndr.toLocaleString("en-IN")} open NDR`}
                  color="#D97706"
                />
                <StatCard
                  label="RTO Rate"
                  value={percent(row.rtoRate)}
                  sub={`${row.rto.toLocaleString("en-IN")} of ${row.attempted.toLocaleString("en-IN")} attempted`}
                  color="#0891B2"
                />
              </div>
            </div>

            {/* ── Financial health ── */}
            <div>
              <h2 className="text-xs font-semibold uppercase tracking-wider text-muted mb-2">Financial Health</h2>
              <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
                <StatCard
                  label="Wallet"
                  value={formatCurrency(row.walletBalance)}
                  valueClass={row.walletBalance < 0 ? "text-danger" : undefined}
                  sub={row.walletBalance < 0 ? "Negative balance" : "Current balance"}
                  color={row.walletBalance < 0 ? "#DC2626" : undefined}
                />
                <StatCard label="Pending COD" value={formatCurrency(row.pendingCod)} sub="Awaiting settlement" color="#D97706" />
                <StatCard label="Advance Outstanding" value={formatCurrency(row.advanceOutstanding)} sub="Bank advances not recovered" color="#0891B2" />
              </div>
            </div>

            {/* ── Charts ── */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              <ChartCard title="Delivery outcome (of attempted)">
                <StatusDonut
                  delivered={row.delivered} ndr={row.ndr} rto={row.rto} attempted={row.attempted}
                  deliveryRate={row.deliveryRate} ndrRate={row.ndrRate} rtoRate={row.rtoRate}
                />
                <div className="mt-3 pt-3 border-t border-border-light">
                  <AttemptedProgress attempted={row.attempted} shipments={row.shipments} />
                </div>
              </ChartCard>
              <ChartCard
                title="Shipments vs previous period"
                extra={<span className="inline-flex items-center gap-1"><Growth value={row.growth} /><span className="text-xs text-muted">shipments</span></span>}
              >
                <PeriodComparisonBar
                  previous={{ shipments: row.previousShipments, attempted: row.previousAttempted, delivered: row.previousDelivered, ndr: row.previousNdr, rto: row.previousRto, deliveryRate: row.previousDeliveryRate }}
                  current={{ shipments: row.shipments, attempted: row.attempted, delivered: row.delivered, ndr: row.ndr, rto: row.rto, deliveryRate: row.deliveryRate }}
                />
              </ChartCard>
            </div>

            {/* ── Top selling products ── */}
            <TopProductsSection userId={row.userId} period={period} />

            {/* ── Risk breakdown ── */}
            <div>
              <h2 className="text-xs font-semibold uppercase tracking-wider text-muted mb-2">Why this seller is "{RISK[row.risk].label}" risk</h2>
              <Card padding="md">
                <RiskFactors walletBalance={row.walletBalance} pendingCod={row.pendingCod} advanceOutstanding={row.advanceOutstanding} ndrRate={row.ndrRate} rtoRate={row.rtoRate} />
              </Card>
            </div>
          </div>
        )}
    </div>
  );
}
