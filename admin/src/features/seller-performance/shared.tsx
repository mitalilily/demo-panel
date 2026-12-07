import type { ComponentType, ReactNode } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  TrendingDown,
  TrendingUp,
  Users,
  Package,
  CheckCircle2,
  AlertTriangle,
  RotateCcw,
  Wallet,
  Landmark,
  Coins,
  type LucideIcon,
} from "lucide-react";
import type { RiskLevel, SellerPerformanceRow } from "./queries";

/**
 * Standard palette aligned with the app's light/dark design system.
 */
export const PRIMARY = "#168594";
export const BLUE = "#3B82F6";
export const PURPLE = "#8B5CF6";
export const TEAL = "#0891B2";
export const GREEN = "#10B981";
export const AMBER = "#D97706";
export const RED = "#DC2626";

export const RISK: Record<RiskLevel, { label: string; color: string; bg: string }> = {
  low: { label: "Low", color: "text-success", bg: "bg-success-bg" },
  moderate: { label: "Moderate", color: "text-amber-600", bg: "bg-amber-500/10" },
  high: { label: "High", color: "text-danger", bg: "bg-danger-bg" },
};
export const RISK_BAR_GROUPS: { key: RiskLevel; label: string; color: string; levels: RiskLevel[] }[] = [
  { key: "low", label: "Low", color: "#16A34A", levels: ["low"] },
  { key: "moderate", label: "Moderate", color: "#D97706", levels: ["moderate"] },
  { key: "high", label: "High", color: "#DC2626", levels: ["high"] },
];

export const sellerName = (r: Pick<SellerPerformanceRow, "businessName" | "name" | "email">) => r.businessName || r.name || r.email || "—";
export const percent = (v: number | null) => (v === null ? "—" : `${v}%`);

/**
 * Goes back one step in history when the user actually navigated here from
 * inside the app (so the previous page — with its own filters — is restored
 * exactly as it was), and falls back to a fixed URL when there's no history
 * to pop.
 */
export function useSmartBack(fallbackTo: string) {
  const navigate = useNavigate();
  const location = useLocation();
  return () => {
    if (location.key && location.key !== "default") navigate(-1);
    else navigate(fallbackTo);
  };
}

// ── Smart Icon Resolver for Stat Cards ──
type StatIconType = LucideIcon | ComponentType<{ size?: number | string; className?: string; strokeWidth?: number; style?: React.CSSProperties }>;

function getStatIcon(label: string, customIcon?: StatIconType): StatIconType {
  if (customIcon) return customIcon;
  const l = label.toLowerCase();
  if (l.includes("seller")) return Users;
  if (l.includes("shipment")) return Package;
  if (l.includes("delivery")) return CheckCircle2;
  if (l.includes("ndr")) return AlertTriangle;
  if (l.includes("rto")) return RotateCcw;
  if (l.includes("wallet")) return Wallet;
  if (l.includes("advance")) return Landmark;
  if (l.includes("cod")) return Coins;
  if (l.includes("growth")) return TrendingUp;
  return Package;
}

// ── KPI Card (Styled like Admin Dashboard StatCard) ──

export function StatCard({
  label,
  value,
  sub,
  subtitle,
  trend,
  color = PRIMARY,
  valueClass,
  loading,
  icon,
  Icon: CustomIcon,
  badge,
}: {
  label: string;
  value: ReactNode;
  sub?: string;
  subtitle?: string;
  trend?: { value: string; positive: boolean };
  color?: string;
  valueClass?: string;
  loading?: boolean;
  icon?: StatIconType;
  Icon?: StatIconType;
  badge?: ReactNode;
}) {
  const CardIcon = getStatIcon(label, CustomIcon || icon);
  const dotGrid = `radial-gradient(circle, ${color}28 1.2px, transparent 1.2px)`;
  const subText = subtitle || sub;

  return (
    <div
      className="relative rounded-xl border border-border overflow-hidden"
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
        {/* Top row: label + icon */}
        <div className="flex items-start justify-between gap-3">
          <p className="text-muted text-xs leading-none">{label}</p>
          <div
            className="w-8 h-6 rounded-lg flex items-center justify-center shrink-0"
            style={{
              backgroundColor: `${color}18`,
              border: `1.5px solid ${color}35`,
            }}
          >
            <CardIcon size={16} style={{ color }} />
          </div>
        </div>

        {/* Value + trend inline */}
        {loading ? (
          <div className="h-6 w-24 rounded skeleton " />
        ) : (
          <div className="flex items-baseline gap-2 ">
            <div className={`text-xl sm:text-2xl font-bold leading-none tabular-nums ${valueClass ?? "text-foreground"}`}>
              {value}
            </div>
            {trend && trend.value !== "—" && (
              <span
                className={`inline-flex items-center gap-0.5 text-xs font-semibold ${
                  trend.positive ? "text-[var(--color-success)]" : "text-[var(--color-danger)]"
                }`}
              >
                {trend.positive ? <TrendingUp size={11} /> : <TrendingDown size={11} />}
                {trend.value}
              </span>
            )}
            {badge && <div className="shrink-0">{badge}</div>}
          </div>
        )}

        {/* Subtitle (full text, wraps if needed) */}
        {subText && (
          <p className="text-xs text-muted leading-snug mt-1">{subText}</p>
        )}
      </div>
    </div>
  );
}

// ── Seller financial risk bar ──

export function RiskBar({ counts, loading }: { counts?: Record<RiskLevel, number>; loading?: boolean }) {
  const total = counts ? Object.values(counts).reduce((a, b) => a + b, 0) : 0;
  const groups = RISK_BAR_GROUPS.map((g) => ({ ...g, count: g.levels.reduce((n, l) => n + (counts?.[l] ?? 0), 0) })).filter((g) => g.count > 0);

  return (
    <div className="rounded-xl border border-border-light bg-background-elevated px-4 py-4">
      <h2 className="text-sm font-semibold text-foreground mb-3">Seller Financial Risk</h2>
      {loading ? (
        <div className="h-3 w-full rounded-full skeleton" />
      ) : total === 0 ? (
        <p className="text-xs text-muted">No sellers in this period</p>
      ) : (
        <>
          <div className="flex gap-1.5">
            {groups.map((g) => (
              <div key={g.key} className="h-3 rounded-full" style={{ flexGrow: g.count, flexBasis: 0, minWidth: 8, backgroundColor: g.color }} title={`${g.label}: ${g.count}`} />
            ))}
          </div>
          <div className="flex flex-wrap justify-between gap-x-4 gap-y-1 mt-2.5">
            {groups.map((g) => (
              <span key={g.key} className="text-xs font-medium" style={{ color: g.color }}>
                {Math.round((g.count / total) * 100)}% {g.label} · {g.count} seller{g.count === 1 ? "" : "s"}
              </span>
            ))}
          </div>
        </>
      )}
      <p className="text-xs text-muted mt-3">
        Risk points: negative wallet, negative wallet above pending COD, advance outstanding above pending COD, NDR rate ≥ 20%, RTO rate ≥ 25% (2 points at ≥ 40%). Rates are of attempted deliveries.
      </p>
    </div>
  );
}

export function RiskTag({ risk, size = "sm" }: { risk: RiskLevel; size?: "sm" | "md" }) {
  const { label, color, bg } = RISK[risk];
  const cls = size === "md" ? "text-xs px-2.5 py-1" : "text-xs px-2 py-0.5";
  return <span className={`inline-block rounded-full font-medium ${cls} ${color} ${bg}`}>{label}</span>;
}

export function Growth({ value, size = "sm" }: { value: number | null; size?: "sm" | "md" }) {
  if (value === null) return <span className="text-sm text-muted">—</span>;
  const up = value >= 0;
  const Icon = up ? TrendingUp : TrendingDown;
  return (
    <span className={`inline-flex items-center gap-1 font-medium ${size === "md" ? "text-base" : "text-sm"} ${up ? "text-success" : "text-danger"}`}>
      <Icon size={size === "md" ? 14 : 12} /> {up ? "+" : ""}{value}%
    </span>
  );
}
