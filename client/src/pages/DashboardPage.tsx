import { useState } from "react";
import { motion } from "framer-motion";
import {
  TrendingUp,
  TrendingDown,
  Clock,
  ShieldAlert,
  Package,
  PackageCheck,
  Truck,
  PackagePlus,
  PackageOpen,
  Navigation,
  AlertTriangle,
  RotateCcw,
  PackageX,
  ExternalLink,
  Crown,
  Award,
  Sparkles,
  Flame,
  ShoppingCart,
  IndianRupee,
} from "lucide-react";
import { Select } from "antd";
import { DateRangeFilter, getPresetRange, formatDateRangeLabel, Skeleton, SkeletonText } from "@/components/common";
import { Link } from "react-router-dom";
import {
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from "recharts";
import { KycBanner } from "@/components/dashboard/KycBanner";
import { useDashboard } from "@/queries/useDashboard";
import { formatCourierDisplay, formatCurrency } from "@/lib/utils";
import type {
  CourierScore,
  ZonePerf,
  TrendPoint,
  ShipmentPipeline,
  CityData,
  PaymentBucket,
  DashboardFilters,
  ZoneProductPerformance,
  ZoneTopProduct,
} from "@/lib/dashboardApi";

// ── Shared ──
const tooltipStyle = {
  backgroundColor: "var(--color-bg-elevated, #fff)",
  border: "1px solid var(--color-border, #e5e7eb)",
  borderRadius: 8,
  color: "var(--color-text, #0f172a)",
  fontSize: 12,
};

const PIE_COLORS = ["#168594", "#73C6CC"];

function trendDelta(current: number, previous: number): { value: string; positive: boolean } {
  if (previous === 0) return { value: current > 0 ? "New" : "—", positive: current > 0 };
  const delta = ((current - previous) / previous) * 100;
  return { value: `${delta > 0 ? "+" : ""}${Math.round(delta * 10) / 10}%`, positive: delta >= 0 };
}

// ── KPI Card — compact with subtle left-accent ──
function KpiCard({
  label,
  value,
  trend,
  invertTrend = false,
  icon,
  accentColor,
  index = 0,
  hint,
}: {
  label: string;
  value: string;
  trend: { value: string; positive: boolean };
  invertTrend?: boolean;
  icon: React.ReactNode;
  accentColor: string;
  index?: number;
  hint?: string;
}) {
  const isGood = invertTrend ? !trend.positive : trend.positive;
  const color = accentColor.startsWith("#") ? accentColor.slice(0, 7) : accentColor;
  const dotGrid = `radial-gradient(circle, ${color}28 1.2px, transparent 1.2px)`;

  return (
    <motion.div
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, delay: index * 0.04 }}
      className="relative rounded-xl border border-border overflow-hidden cursor-default"
      style={{
        backgroundColor: `${color}09`,
        boxShadow: `0 2px 10px ${color}18, 0 1px 3px ${color}10`,
      }}
    >
      {/* Top accent line */}
      <div className="absolute top-0 left-0 right-0 h-[3px]" style={{ backgroundColor: color }} />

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
        {/* Top row: label + icon */}
        <div className="flex items-start justify-between gap-3">
          <span className="text-muted text-xs leading-none">{label}</span>
          <div
            className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
            style={{
              backgroundColor: `${color}18`,
              border: `1.5px solid ${color}35`,
              color,
            }}
          >
            {icon}
          </div>
        </div>

        {/* Value + trend inline */}
        <div className="flex items-baseline gap-2">
          <div className="text-xl sm:text-2xl font-bold text-foreground leading-none">
            {value}
          </div>
          {trend.value !== "—" && (
            <span
              className={`inline-flex items-center gap-0.5 text-xs font-semibold ${isGood ? "text-[var(--color-success)]" : "text-[var(--color-danger)]"
                }`}
            >
              {isGood ? <TrendingUp size={11} /> : <TrendingDown size={11} />}
              {trend.value}
            </span>
          )}
        </div>

        {/* Hint / Subtitle */}
        {hint && <p className="text-xs text-muted leading-snug mt-1 truncate">{hint}</p>}
      </div>
    </motion.div>
  );
}

// ── Section Card ──
function SectionCard({ title, children, headerRight, className = "" }: {
  title: string; children: React.ReactNode; headerRight?: React.ReactNode; className?: string;
}) {
  return (
    <div className={`bg-background-elevated rounded-xl border border-border-light p-5 ${className}`}>
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-sm font-semibold text-foreground">{title}</h3>
        {headerRight}
      </div>
      {children}
    </div>
  );
}

// ── Pipeline — stage cards (Alert & Action style) ──
function PipelineFlow({ pipeline }: { pipeline: ShipmentPipeline }) {
  const stages = [
    { key: "created", label: "New", count: pipeline.created, color: "#6B7280", icon: PackagePlus, href: "/orders?status=created" },
    { key: "processing", label: "Processing", count: pipeline.processing, color: "#3B82F6", icon: PackageOpen, href: "/orders?status=processing" },
    { key: "inTransit", label: "In Transit", count: pipeline.inTransit, color: "#0EA5E9", icon: Truck, href: "/orders?status=in_transit" },
    { key: "outForDelivery", label: "Out for Delivery", count: pipeline.outForDelivery, color: "#F59E0B", icon: Navigation, href: "/orders?status=out_for_delivery" },
    { key: "ndr", label: "NDR", count: pipeline.ndr, color: "#7B2929", icon: AlertTriangle, href: "/operations/ndr" },
    { key: "rto", label: "RTO", count: pipeline.rto, color: "#168594", icon: RotateCcw, href: "/operations/rto" },
  ];

  const total = stages.reduce((s, st) => s + st.count, 0);
  if (total === 0) return <p className="text-sm text-muted text-center py-6">No active shipments.</p>;

  return (
    <div className="space-y-2">
      {stages.map((s) => {
        const Icon = s.icon;
        return (
          <Link
            key={s.key}
            to={s.href}
            className="group flex items-center gap-3 h-12 px-3 rounded-xl border border-border no-underline overflow-hidden transition-all hover:border-[var(--color-border-hover)]"
            style={{
              backgroundColor: `${s.color}14`,
              boxShadow: `0 1px 3px ${s.color}1A`,
            }}
          >
            <div
              className="w-6 h-6 rounded-md flex items-center justify-center shrink-0"
              style={{ backgroundColor: `${s.color}26`, border: `1.5px solid ${s.color}59` }}
            >
              <Icon size={12} style={{ color: s.color }} />
            </div>
            <div className="flex items-center gap-2 min-w-0 flex-1">
              <span className="text-xs font-medium text-foreground leading-none truncate">{s.label}</span>
              <span className="text-base font-bold tabular-nums leading-none" style={{ color: s.color }}>
                {s.count.toLocaleString("en-IN")}
              </span>
            </div>

            <ExternalLink size={12} className="shrink-0 text-muted group-hover:text-foreground transition-colors" />
          </Link>
        );
      })}
    </div>
  );
}

// ── Trends ──
function TrendsChart({ data }: { data: TrendPoint[] }) {
  if (!data.length) return <p className="text-sm text-muted text-center py-8">No trend data yet.</p>;
  const formatted = data.map((d) => ({
    ...d,
    label: new Date(d.date).toLocaleDateString("en-IN", { day: "2-digit", month: "short" }),
  }));
  return (
    <ResponsiveContainer width="100%" height={280}>
      <BarChart data={formatted} barCategoryGap="20%">
        <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border-light, #e5e7eb)" vertical={false} />
        <XAxis dataKey="label" stroke="var(--color-muted, #94a3b8)" fontSize={11} tickLine={false} />
        <YAxis stroke="var(--color-muted, #94a3b8)" fontSize={11} tickLine={false} axisLine={false} allowDecimals={false} />
        <Tooltip contentStyle={tooltipStyle} />
        <Legend wrapperStyle={{ fontSize: 12 }} />
        <Bar dataKey="orders" fill="#168594" radius={[3, 3, 0, 0]} name="Orders" />
        <Bar dataKey="delivered" fill="#10B981" radius={[3, 3, 0, 0]} name="Delivered" />
        <Bar dataKey="rto" fill="#EF4444" radius={[3, 3, 0, 0]} name="RTO" />
      </BarChart>
    </ResponsiveContainer>
  );
}

// ── Courier Scorecard ──
function CourierScorecardTable({ data }: { data: CourierScore[] }) {
  if (!data.length) return <p className="text-sm text-muted text-center py-6">No courier data yet.</p>;
  return (
    <div className="overflow-x-auto -mx-5 px-5">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-border-light">
            {["Courier", "Orders", "Success", "RTO", "Avg Days", "Avg Cost"].map((h, i) => (
              <th key={h} className={`text-xs font-medium text-muted pb-2.5 ${i === 0 ? "text-left pr-3" : i === 4 ? "text-right px-2 hidden sm:table-cell" : i === 5 ? "text-right pl-2" : "text-right px-2"}`}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.map((c) => (
            <tr key={c.courier} className="border-b border-border-light/50 last:border-0">
              <td className="py-2.5 pr-3 font-medium text-foreground">{formatCourierDisplay(c.courier)}</td>
              <td className="py-2.5 px-2 text-right text-foreground">{c.totalOrders}</td>
              <td className="py-2.5 px-2 text-right"><span className="text-emerald-600 font-medium" title={`${c.delivered} of ${c.attempted} attempted`}>{c.successRate}%</span></td>
              <td className="py-2.5 px-2 text-right"><span className={c.rtoRate > 10 ? "text-red-500 font-medium" : "text-foreground"}>{c.rtoRate}%</span></td>
              <td className="py-2.5 px-2 text-right text-foreground hidden sm:table-cell">{c.avgDeliveryDays != null ? `${c.avgDeliveryDays}d` : "—"}</td>
              <td className="py-2.5 pl-2 text-right text-foreground">{formatCurrency(c.avgCost)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ── Zone Performance (with readable names) ──
function ZonePerformanceTable({ data }: { data: ZonePerf[] }) {
  if (!data.length) return <p className="text-sm text-muted text-center py-6">No zone data yet.</p>;
  return (
    <div className="overflow-x-auto -mx-5 px-5">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-border-light">
            {["Zone", "Orders", "Success", "RTO", "Avg Days", "Avg Cost"].map((h, i) => (
              <th key={h} className={`text-xs font-medium text-muted pb-2.5 ${i === 0 ? "text-left pr-3" : i === 4 ? "text-right px-2 hidden sm:table-cell" : i === 5 ? "text-right pl-2" : "text-right px-2"}`}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.map((z) => (
            <tr key={z.zone} className="border-b border-border-light/50 last:border-0">
              <td className="py-2.5 pr-3">
                <span className="font-medium text-foreground">{z.zoneName}</span>
                {z.zoneName !== z.zone && (
                  <span className="text-xs text-muted ml-1.5">({z.zone})</span>
                )}
              </td>
              <td className="py-2.5 px-2 text-right text-foreground">{z.totalOrders}</td>
              <td className="py-2.5 px-2 text-right"><span className="text-emerald-600 font-medium" title={`${z.delivered} of ${z.attempted} attempted`}>{z.successRate}%</span></td>
              <td className="py-2.5 px-2 text-right"><span className={z.rtoRate > 10 ? "text-red-500 font-medium" : "text-foreground"}>{z.rtoRate}%</span></td>
              <td className="py-2.5 px-2 text-right text-foreground hidden sm:table-cell">{z.avgDeliveryDays != null ? `${z.avgDeliveryDays}d` : "—"}</td>
              <td className="py-2.5 pl-2 text-right text-foreground">{formatCurrency(z.avgCost)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ── Zone Top 3 Products ──
function ZoneTopProductsCard({
  data = [],
}: {
  data?: ZoneProductPerformance[];
  zones?: ZonePerf[];
}) {
  // Merge products across all zones into top 3 overall
  const map = new Map<string, ZoneTopProduct>();
  data.forEach((z) => {
    (z.products || []).forEach((p) => {
      const key = (p.name || "").trim().toLowerCase();
      if (!key) return;

      const orders = Number(p.orders || 0);
      const delivered = Number(p.delivered || 0);
      const rto = Number(p.rto || 0);
      const quantity = Number(p.quantity || 0);
      const revenue = Number(p.revenue || 0);

      if (!map.has(key)) {
        map.set(key, {
          name: p.name,
          sku: p.sku || "",
          quantity,
          orders,
          revenue,
          delivered,
          rto,
          deliveryRate: orders ? Math.round((delivered / orders) * 1000) / 10 : (p.deliveryRate ?? 0),
          rtoRate: orders ? Math.round((rto / orders) * 1000) / 10 : (p.rtoRate ?? 0),
        });
      } else {
        const entry = map.get(key)!;
        entry.quantity += quantity;
        entry.orders += orders;
        entry.revenue += revenue;
        entry.delivered += delivered;
        entry.rto += rto;
        entry.deliveryRate = entry.orders
          ? Math.round((entry.delivered / entry.orders) * 1000) / 10
          : 0;
        entry.rtoRate = entry.orders
          ? Math.round((entry.rto / entry.orders) * 1000) / 10
          : 0;
      }
    });
  });

  const displayProducts = Array.from(map.values())
    .sort((a, b) => b.quantity - a.quantity || b.orders - a.orders || b.revenue - a.revenue || a.name.localeCompare(b.name))
    .slice(0, 3);

  // Max quantity for relative width bar
  const maxQty = Math.max(...displayProducts.map((p) => p.quantity), 1);

  return (
    <div className="space-y-4">
      {/* Top 3 Products Display — 1 Line Per Product */}
      {displayProducts.length > 0 ? (
        <div className="grid grid-cols-1 gap-3">
          {displayProducts.map((prod, index) => {
            const rankConfigs = [
              {
                rank: 1,
                label: "#1",
                icon: Crown,
                badgeBg: "bg-[#168594]/15 text-[#168594] dark:text-[#8aa872] border border-[#168594]/40",
                iconColor: "text-[#168594]",
                cardBorder: "border border-[#168594]/45 dark:border-[#168594]/35 hover:border-[#168594]/70 shadow-xs",
                cardBg: "from-[#168594]/[0.08] via-background-elevated to-[#168594]/[0.02]",
                accentBar: "from-[#168594] to-[#738f5b]",
                metricIconBg: "bg-[#168594]/12 text-[#168594] dark:text-[#8aa872]",
                revenueColor: "text-[#168594] dark:text-[#8aa872]",
                trendColor: "text-[#168594] dark:text-[#8aa872]",
              },
              {
                rank: 2,
                label: "#2",
                icon: Award,
                badgeBg: "bg-orange-500/15 text-orange-700 dark:text-orange-400 border border-orange-500/40",
                iconColor: "text-orange-500",
                cardBorder: "border border-orange-500/40 dark:border-orange-500/35 hover:border-orange-500/70 shadow-xs",
                cardBg: "from-orange-500/[0.07] via-background-elevated to-orange-500/[0.02]",
                accentBar: "from-orange-500 to-amber-500",
                metricIconBg: "bg-orange-500/12 text-orange-600 dark:text-orange-400",
                revenueColor: "text-orange-600 dark:text-orange-400",
                trendColor: "text-orange-600 dark:text-orange-400",
              },
              {
                rank: 3,
                label: "#3",
                icon: Flame,
                badgeBg: "bg-[#3b82f6]/15 text-[#2563eb] dark:text-[#60a5fa] border border-[#3b82f6]/40",
                iconColor: "text-[#3b82f6]",
                cardBorder: "border border-[#3b82f6]/40 dark:border-[#3b82f6]/35 hover:border-[#3b82f6]/70 shadow-xs",
                cardBg: "from-[#3b82f6]/[0.08] via-background-elevated to-[#3b82f6]/[0.02]",
                accentBar: "from-[#3b82f6] to-[#60a5fa]",
                metricIconBg: "bg-[#3b82f6]/12 text-[#2563eb] dark:text-[#60a5fa]",
                revenueColor: "text-[#2563eb] dark:text-[#60a5fa]",
                trendColor: "text-[#2563eb] dark:text-[#60a5fa]",
              },
            ];

            const rankConfig = rankConfigs[index] ?? {
              rank: index + 1,
              label: `#${index + 1}`,
              icon: Sparkles,
              badgeBg: "bg-primary/10 text-primary border border-primary/20",
              iconColor: "text-primary",
              cardBorder: "border-2 border-border-light hover:border-primary/50 shadow-xs",
              cardBg: "from-primary/[0.04] via-background-elevated to-transparent",
              accentBar: "from-primary to-primary/60",
              metricIconBg: "bg-primary/10 text-primary",
              revenueColor: "text-primary",
              trendColor: "text-primary",
            };

            const RankIcon = rankConfig.icon;
            const sharePct = Math.round((prod.quantity / maxQty) * 100);
            const deliveryRate = prod.orders ? Math.round((prod.delivered / prod.orders) * 1000) / 10 : (prod.deliveryRate ?? 0);
            const rtoRate = prod.orders ? Math.round((prod.rto / prod.orders) * 1000) / 10 : (prod.rtoRate ?? 0);

            return (
              <motion.div
                key={prod.name + index}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.3, delay: index * 0.05 }}
                className={`relative rounded-2xl ${rankConfig.cardBorder} bg-gradient-to-r ${rankConfig.cardBg} p-3.5 sm:p-4 flex flex-col xl:flex-row xl:items-center justify-between gap-3 overflow-hidden transition-all shadow-xs`}
              >
                {/* Accent line on left */}
                <div className={`absolute top-0 bottom-0 left-0 w-[4px] bg-gradient-to-b ${rankConfig.accentBar}`} />

                {/* 1. Left: Product Info & Full Title */}
                <div className="flex items-start sm:items-center gap-1.5 min-w-0 flex-1">
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-xs font-bold uppercase tracking-wider shrink-0 mt-0.5 sm:mt-0 ${rankConfig.badgeBg}`}
                  >
                    <RankIcon size={14} className={rankConfig.iconColor} />
                    {rankConfig.label}
                  </span>
                  <div className="min-w-0 flex-1">
                    <h4
                      className="text-[14px] font-bold text-foreground leading-snug break-words"
                    >
                      {prod.name}
                    </h4>
                    {prod.sku && (
                      <p className="text-xs font-mono text-muted mt-0.5">
                        SKU: {prod.sku}
                      </p>
                    )}
                  </div>
                </div>

                {/* 2. Right: Dual Card Structure (Metrics + Performance/Trend) */}
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 shrink-0">
                  {/* Left Card: RTO Rate, Orders, Revenue */}
                  <div className="bg-background-elevated/95 dark:bg-card/90 rounded-2xl border border-border/80 px-3  py-3 shadow-2xs flex items-center justify-between sm:justify-center gap-4 sm:gap-6 shrink-0">
                    {/* RTO RATE */}
                    <div className="flex flex-col items-center text-center min-w-[5px]">
                      <div className={`w-7 h-7 rounded-full ${rankConfig.metricIconBg} flex items-center justify-center mb-1.5`}>
                        <RotateCcw size={14} strokeWidth={2.2} />
                      </div>
                      <span className="text-xs uppercase font-semibold text-muted tracking-wider leading-none">RTO Rate</span>
                      <span className="text-sm sm:text-base font-bold text-foreground tabular-nums mt-1 leading-none">
                        {rtoRate}%
                      </span>
                    </div>

                    <div className=" h-9 bg-border/70 self-center" />

                    {/* ORDERS */}
                    <div className="flex flex-col items-center text-center min-w-[50px]">
                      <div className={`w-7 h-7 rounded-full ${rankConfig.metricIconBg} flex items-center justify-center mb-1.5`}>
                        <ShoppingCart size={14} strokeWidth={2.2} />
                      </div>
                      <span className="text-xs uppercase font-semibold text-muted tracking-wider leading-none">Orders</span>
                      <span className="text-sm sm:text-base font-bold text-foreground tabular-nums mt-1 leading-none">
                        {prod.orders.toLocaleString("en-IN")}
                      </span>
                    </div>

                    <div className=" h-9 bg-border/70 self-center" />

                    {/* REVENUE */}
                    <div className="flex flex-col items-center text-center ">
                      <div className={`w-7 h-7 rounded-full ${rankConfig.metricIconBg} flex items-center justify-center mb-1.5`}>
                        <IndianRupee size={14} strokeWidth={2.2} />
                      </div>
                      <span className="text-xs uppercase font-semibold text-muted tracking-wider leading-none">Revenue</span>
                      <span className={`text-sm sm:text-base font-bold tabular-nums mt-1 leading-none ${rankConfig.revenueColor}`}>
                        {formatCurrency(prod.revenue)}
                      </span>
                    </div>
                  </div>

                  {/* Right Card: Trend & Volume Share */}
                  <div className="bg-background-elevated/95 dark:bg-card/90 rounded-2xl border border-border/80 px-3.5 py-2.5 shadow-2xs flex flex-col justify-between w-full sm:w-64 lg:w-72 shrink-0 gap-2.5">
                    {/* Top Row: Trending delivery rate */}
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <div className={`flex items-center gap-1.5 font-bold ${rankConfig.trendColor}`}>
                          <span className="text-xs   text-muted">Delivery Rate</span>

                          <TrendingUp size={18} strokeWidth={2.5} />

                          <span className="text-base sm:text-lg font-bold leading-none">{deliveryRate}%</span>
                        </div>
                      </div>
                    </div>

                    {/* Bottom Row: Volume Share label, % & bar */}
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs text-muted">
                        <span>Volume share in All Zones</span>
                        <span className="font-bold text-foreground tabular-nums">{sharePct}%</span>
                      </div>
                      <div className="h-2 w-full bg-border/40 dark:bg-border/60 rounded-full overflow-hidden p-[1px]">
                        <motion.div
                          initial={{ width: 0 }}
                          animate={{ width: `${sharePct}%` }}
                          transition={{ duration: 0.6, delay: 0.1 + index * 0.05 }}
                          className={`h-full rounded-full bg-gradient-to-r ${rankConfig.accentBar}`}
                        />
                      </div>
                    </div>
                  </div>
                </div>
              </motion.div>
            );
          })}
        </div>
      ) : (
        <div className="rounded-xl border border-dashed border-border-light bg-background/50 p-8 text-center">
          <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center mx-auto mb-2 text-primary">
            <Package className="w-5 h-5" />
          </div>
          <p className="text-xs font-semibold text-foreground">No product data yet</p>
          <p className="text-xs text-muted max-w-sm mx-auto mt-0.5">
            Orders shipped with item names and SKUs will appear here ranked by sales volume and delivery rate.
          </p>
        </div>
      )}
    </div>
  );
}

// ── Payment Donut ──
function PaymentDonut({ prepaid, cod }: { prepaid: PaymentBucket; cod: PaymentBucket }) {
  const [active, setActive] = useState<string | null>(null);
  const total = prepaid.orders + cod.orders;
  if (total === 0) return <p className="text-sm text-muted text-center py-6">No orders yet.</p>;

  const pct = (n: number) => (total > 0 ? Math.round((n / total) * 1000) / 10 : 0);
  const items = [
    { name: "Prepaid", data: prepaid, color: PIE_COLORS[0] },
    { name: "COD", data: cod, color: PIE_COLORS[1] },
  ];
  // Zero-value slices are dropped so a 100% split renders as a clean ring
  const slices = items.filter((i) => i.data.orders > 0);
  const activeItem = items.find((i) => i.name === active);

  return (
    <div className="flex flex-col sm:flex-row xl:flex-col 2xl:flex-row items-center gap-5">
      <div className="relative w-[160px] h-[160px] shrink-0">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={slices}
              dataKey={(d: (typeof items)[number]) => d.data.orders}
              nameKey="name"
              cx="50%"
              cy="50%"
              innerRadius={56}
              outerRadius={76}
              paddingAngle={slices.length > 1 ? 3 : 0}
              cornerRadius={4}
              stroke="none"
              onMouseEnter={(_, idx) => setActive(slices[idx]?.name ?? null)}
              onMouseLeave={() => setActive(null)}
            >
              {slices.map((s) => (
                <Cell
                  key={s.name}
                  fill={s.color}
                  fillOpacity={active && active !== s.name ? 0.3 : 1}
                  style={{ transition: "fill-opacity 150ms", outline: "none" }}
                />
              ))}
            </Pie>
          </PieChart>
        </ResponsiveContainer>
        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none text-center">
          <span className="text-xl font-bold text-foreground leading-none">
            {(activeItem?.data.orders ?? total).toLocaleString("en-IN")}
          </span>
          <span className="text-xs text-muted mt-1">
            {activeItem ? `${activeItem.name} · ${pct(activeItem.data.orders)}%` : "Total orders"}
          </span>
        </div>
      </div>

      <div className="flex-1 w-full space-y-2">
        {items.map((item) => (
          <div
            key={item.name}
            onMouseEnter={() => setActive(item.name)}
            onMouseLeave={() => setActive(null)}
            className={`rounded-lg border px-3 py-2.5 transition-colors ${active === item.name ? "border-primary/30 bg-primary/[0.06]" : "border-border-light"
              }`}
          >
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: item.color }} />
              <span className="text-sm font-medium text-foreground flex-1">{item.name}</span>
              <span className="text-sm font-semibold text-foreground tabular-nums">{pct(item.data.orders)}%</span>
            </div>
            <div className="flex items-center justify-between mt-1 pl-[18px] text-xs text-muted">
              <span>{item.data.orders.toLocaleString("en-IN")} orders · {item.data.delivered.toLocaleString("en-IN")} delivered</span>
              <span className="tabular-nums">{formatCurrency(item.data.totalAmount)}</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ── Top Cities — ranked bars with delivery-rate badge ──
const rateColor = (rate: number) => (rate >= 80 ? "#10B981" : rate >= 60 ? "#F59E0B" : "#EF4444");

function TopCitiesChart({ data }: { data: CityData[] }) {
  if (!data.length) return <p className="text-sm text-muted text-center py-6">No data yet.</p>;
  const max = Math.max(...data.map((c) => c.orders), 1);

  return (
    <div className="space-y-1">
      <div className="flex items-center gap-3 px-2 pb-1 text-xs font-medium uppercase tracking-wide text-muted">
        <span className="w-5 text-center">#</span>
        <span className="w-24 sm:w-32">City</span>
        <span className="flex-1">Orders</span>
        <span className="w-14 text-right">Delivered</span>
      </div>
      {data.map((c, i) => {
        const color = rateColor(c.deliveryRate);
        return (
          <div key={c.city} className="flex items-center gap-3 px-2 py-1.5 rounded-lg hover:bg-primary/[0.04] transition-colors">
            <span
              className={`w-5 h-5 shrink-0 rounded-md text-xs font-bold flex items-center justify-center ${i < 3 ? "bg-primary text-white" : "bg-border-light/60 text-muted"
                }`}
            >
              {i + 1}
            </span>
            <span className="w-24 sm:w-32 shrink-0 text-xs text-foreground truncate" title={c.city}>{c.city}</span>
            <div className="flex-1 flex items-center gap-2 min-w-0">
              <div className="flex-1 h-2.5 rounded-full bg-border-light/50 overflow-hidden">
                <motion.div
                  initial={{ width: 0 }}
                  animate={{ width: `${(c.orders / max) * 100}%` }}
                  transition={{ duration: 0.6, delay: i * 0.04, ease: "easeOut" }}
                  className="h-full rounded-full"
                  style={{ background: "linear-gradient(90deg, #168594, #73C6CC)" }}
                />
              </div>
              <span className="w-10 text-right text-xs font-semibold text-foreground tabular-nums">{c.orders.toLocaleString("en-IN")}</span>
            </div>
            <span
              className="w-16 shrink-0 text-right text-[9px]  tabular-nums"
              style={{ color }}
              title="Delivery rate"
            >
              {c.deliveryRate}%
            </span>
          </div>
        );
      })}
    </div>
  );
}

// ── Content skeleton (shimmer) — mirrors KPI row, pipeline/trends and courier/zone sections ──
function DashboardContentSkeleton() {
  return (
    <div className="space-y-5" aria-busy="true" aria-label="Loading analytics">
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        {Array.from({ length: 5 }, (_, i) => (
          <div key={i} className="relative rounded-xl border border-border overflow-hidden bg-background-elevated">
            <div className="absolute top-0 left-0 right-0 h-[3px] skeleton" />
            <div className="px-4 pt-4 pb-3 space-y-2">
              <div className="flex items-start justify-between gap-3">
                <SkeletonText className="w-16" />
                <Skeleton className="w-8 h-8 rounded-lg shrink-0" />
              </div>
              <Skeleton className="h-6 w-20 rounded" />
            </div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <div className="bg-background-elevated rounded-xl border border-border-light p-5">
          <Skeleton className="h-4 w-32 rounded mb-4" />
          <div className="space-y-2">
            {Array.from({ length: 6 }, (_, i) => (
              <div
                key={i}
                className="h-12 rounded-xl border border-border px-3 flex items-center gap-3"
              >
                <Skeleton className="w-6 h-6 rounded-md shrink-0" />
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <SkeletonText className="w-20" />
                  <Skeleton className="h-4 w-8 rounded ml-auto" />
                </div>
                <Skeleton className="w-3 h-3 rounded shrink-0" />
              </div>
            ))}
          </div>
        </div>
        <div className="bg-background-elevated rounded-xl border border-border-light p-5 xl:col-span-2">
          <Skeleton className="h-4 w-28 rounded mb-4" />
          <Skeleton className="h-[280px] rounded-lg" />
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {Array.from({ length: 2 }, (_, i) => (
          <div key={i} className="bg-background-elevated rounded-xl border border-border-light p-5">
            <Skeleton className="h-4 w-36 rounded mb-4" />
            {i === 0 && <Skeleton className="h-20 rounded-xl mb-4" />}
            <div className="space-y-3">
              {Array.from({ length: 4 }, (_, j) => (
                <Skeleton key={j} className="h-8 rounded" />
              ))}
            </div>
          </div>
        ))}
      </div>

      {/* Zone top 3 products skeleton */}
      <div className="bg-background-elevated rounded-xl border border-border-light p-5">
        <Skeleton className="h-4 w-44 rounded mb-4" />
        <div className="flex gap-2 mb-4">
          <Skeleton className="h-7 w-20 rounded-lg" />
          <Skeleton className="h-7 w-24 rounded-lg" />
          <Skeleton className="h-7 w-24 rounded-lg" />
        </div>
        <div className="grid grid-cols-1 gap-3">
          {Array.from({ length: 3 }, (_, i) => (
            <Skeleton key={i} className="h-20 rounded-xl" />
          ))}
        </div>
      </div>

      {/* Payment split + Top cities */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <div className="bg-background-elevated rounded-xl border border-border-light p-5">
          <Skeleton className="h-4 w-28 rounded mb-4" />
          <div className="flex flex-col sm:flex-row xl:flex-col 2xl:flex-row items-center gap-5">
            <div className="relative w-[160px] h-[160px] shrink-0">
              <Skeleton className="absolute inset-0 !rounded-full" />
              <div className="absolute inset-[20px] rounded-full bg-background-elevated" />
            </div>
            <div className="flex-1 w-full space-y-2">
              {Array.from({ length: 2 }, (_, i) => (
                <div key={i} className="rounded-lg border border-border-light px-3 py-2.5 space-y-2">
                  <div className="flex items-center gap-2">
                    <Skeleton className="h-2.5 w-2.5 !rounded-full" />
                    <SkeletonText className="w-16" />
                    <SkeletonText className="w-10 ml-auto" />
                  </div>
                  <SkeletonText className="w-3/4 h-2.5" />
                </div>
              ))}
            </div>
          </div>
          <Skeleton className="h-[62px] rounded-lg mt-4" />
        </div>
        <div className="bg-background-elevated rounded-xl border border-border-light p-5 xl:col-span-2">
          <Skeleton className="h-4 w-36 rounded mb-4" />
          <div className="space-y-3">
            {Array.from({ length: 8 }, (_, i) => (
              <div key={i} className="flex items-center gap-3 px-2">
                <Skeleton className="w-5 h-5 rounded-md shrink-0" />
                <SkeletonText className="w-24 sm:w-32 shrink-0" />
                <div className="flex-1">
                  <div style={{ width: `${95 - i * 9}%` }}>
                    <Skeleton className="h-2.5 !rounded-full" />
                  </div>
                </div>
                <SkeletonText className="w-8 ml-auto shrink-0" />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

// ── Main Dashboard ──
export function DashboardPage() {
  const [defaultFrom, defaultTo] = getPresetRange("last7");
  const [dateFrom, setDateFrom] = useState(defaultFrom);
  const [dateTo, setDateTo] = useState(defaultTo);
  const [orderType, setOrderType] = useState<"" | "B2B" | "B2C">("");

  const filters: DashboardFilters = {
    from: dateFrom,
    to: dateTo,
    orderType: orderType || undefined,
  };

  const { data: dashboard, isLoading, isPlaceholderData, error } = useDashboard(filters);
  const periodLabel = formatDateRangeLabel(dateFrom, dateTo);

  // Header + filters stay interactive while the content area loads
  const header = (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4 }}
      className="space-y-3"
    >
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-foreground">Analytics</h2>
          <p className="text-sm text-muted mt-0.5">Shipping performance &middot; {periodLabel}</p>
        </div>

        {/* Filters row */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Order type */}
          <Select<"" | "B2B" | "B2C">
            value={orderType}
            onChange={setOrderType}
            options={[
              { value: "", label: "All Orders" },
              { value: "B2C", label: "B2C" },
              { value: "B2B", label: "B2B" },
            ]}
            className="w-[120px]"
          />

          <DateRangeFilter
            from={dateFrom}
            to={dateTo}
            onChange={(f, t) => { setDateFrom(f); setDateTo(t); }}
            className="w-full sm:w-[390px]"
          />
        </div>
      </div>
    </motion.div>
  );

  // Shimmer on first load and whenever the date range / order type changes
  if (isLoading || isPlaceholderData) {
    return (
      <div className="max-w-7xl mx-auto space-y-5">
        <KycBanner />
        {header}
        <DashboardContentSkeleton />
      </div>
    );
  }

  if (error || !dashboard) {
    return (
      <div className="max-w-7xl mx-auto">
        <div className="bg-error-bg border border-error/20 rounded-xl p-6 text-center">
          <p className="text-sm text-error">Failed to load dashboard. Please try refreshing.</p>
        </div>
      </div>
    );
  }

  const {
    kpis,
    pipeline,
    trends,
    courierScorecard,
    zonePerformance,
    paymentSplit,
    codPending,
    topCities,
    topProductsByZone = [],
  } = dashboard;


  const deliveryTrend = trendDelta(kpis.deliveryRate.current, kpis.deliveryRate.previous);
  const ndrTrend = trendDelta(kpis.ndrRate.current, kpis.ndrRate.previous);
  const ordersTrend = trendDelta(kpis.totalOrders.current, kpis.totalOrders.previous);
  const rtoTrend = trendDelta(kpis.rtoRate.current, kpis.rtoRate.previous);
  const deliveryDaysTrend = kpis.avgDeliveryDays.current != null && kpis.avgDeliveryDays.previous != null
    ? trendDelta(kpis.avgDeliveryDays.current, kpis.avgDeliveryDays.previous)
    : { value: "—", positive: true };

  const hasData = kpis.totalOrders.current > 0 || kpis.totalOrders.previous > 0;

  return (
    <div className="max-w-7xl mx-auto space-y-5">
      <KycBanner />

      {/* ── Header + Filters ── */}
      {header}

      {/* ── KPI Cards ── */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        <KpiCard label="Delivery Rate" value={`${kpis.deliveryRate.current}%`} trend={deliveryTrend}
          hint={`${kpis.delivered.current.toLocaleString()} of ${kpis.attemptedOrders.current.toLocaleString()} attempted`}
          icon={<PackageCheck className="w-4 h-4" />} accentColor="#168594" index={0} />
        <KpiCard label="NDR Rate" value={`${kpis.ndrRate.current}%`} trend={ndrTrend} invertTrend
          hint={`${kpis.ndr.current.toLocaleString()} of ${kpis.attemptedOrders.current.toLocaleString()} attempted`}
          icon={<PackageX className="w-4 h-4" />} accentColor="#3B82F6" index={1} />
        <KpiCard label="Avg Delivery Time" value={kpis.avgDeliveryDays.current != null ? `${kpis.avgDeliveryDays.current}d` : "—"}
          trend={deliveryDaysTrend} invertTrend icon={<Clock className="w-4 h-4" />} accentColor="#10B981" index={2} />
        <KpiCard label="RTO Rate" value={`${kpis.rtoRate.current}%`} trend={rtoTrend} invertTrend
          icon={<ShieldAlert className="w-4 h-4" />} accentColor="#D97706" index={3} />
        <KpiCard label={`Orders (${periodLabel})`} value={kpis.totalOrders.current.toLocaleString()} trend={ordersTrend}
          icon={<Package className="w-4 h-4" />} accentColor="#168594" index={4} />
      </div>

      {hasData ? (
        <>
          {/* ── Pipeline + Trends ── */}
          <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
            <SectionCard title="Shipment Pipeline" className="flex flex-col"
              headerRight={<span className="text-xs text-muted">{Object.values(pipeline).reduce((a, b) => a + b, 0)} active</span>}
            >
              <PipelineFlow pipeline={pipeline} />
            </SectionCard>

            <SectionCard title="Order Trends" className="xl:col-span-2"
              headerRight={<span className="text-xs text-muted">{periodLabel}</span>}
            >
              <TrendsChart data={trends} />
            </SectionCard>
          </div>


          {/* ── Top 3 Products (All Zones Merged) ── */}
          <SectionCard
            title="Top 3 Best Performing Products"
            headerRight={<span className="text-xs text-muted">{periodLabel}</span>}
          >
            <ZoneTopProductsCard data={topProductsByZone} />
          </SectionCard>

          {/* ── Courier + Zone ── */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            <SectionCard title="Courier Scorecard" headerRight={<span className="text-xs text-muted">{periodLabel}</span>}>
              <CourierScorecardTable data={courierScorecard} />
            </SectionCard>
            <SectionCard title="Zone Performance" headerRight={<span className="text-xs text-muted">{periodLabel}</span>}>
              <ZonePerformanceTable data={zonePerformance} />
            </SectionCard>
          </div>

          {/* ── Payment + Cities ── */}
          <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
            <SectionCard title="Payment Split">
              <PaymentDonut prepaid={paymentSplit.prepaid} cod={paymentSplit.cod} />
              {codPending.count > 0 && (
                <div className="mt-4 p-3 rounded-lg border border-border-light bg-background">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-xs font-medium text-muted">COD Pending</p>
                      <p className="text-lg font-bold text-foreground">{formatCurrency(codPending.amount)}</p>
                    </div>
                    <Link to="/cod-remittance" className="text-xs font-medium text-primary no-underline hover:underline">
                      {codPending.count} pending &rarr;
                    </Link>
                  </div>
                </div>
              )}
            </SectionCard>
            <SectionCard title="Top Delivery Cities" className="xl:col-span-2">
              <TopCitiesChart data={topCities} />
            </SectionCard>
          </div>
        </>
      ) : (
        <motion.div
          initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4, delay: 0.2 }}
          className="bg-background-elevated rounded-xl border border-border-light p-10 text-center"
        >
          <div className="w-14 h-14 rounded-full bg-primary/10 flex items-center justify-center mx-auto mb-4">
            <Package className="w-7 h-7 text-primary" />
          </div>
          <h3 className="text-lg font-semibold text-foreground mb-2">No shipment data yet</h3>
          <p className="text-sm text-muted max-w-md mx-auto mb-6">
            Create your first order to see delivery analytics, courier performance, zone insights, and more.
          </p>
          <Link to="/orders/create"
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-primary text-white text-sm font-medium hover:bg-primary-hover transition-colors no-underline">
            Create First Order
          </Link>
        </motion.div>
      )}
    </div>
  );
}
