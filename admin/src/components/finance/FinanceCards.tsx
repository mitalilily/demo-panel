import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { ChevronRight, type LucideIcon } from "lucide-react";

/** KPI card, same style as `StatCard` in features/seller-performance/shared.tsx. */
export function StatCard({
  label,
  value,
  sub,
  icon: Icon,
  color,
  loading,
  onClick,
}: {
  label: string;
  value: string;
  sub?: string;
  icon: LucideIcon;
  color: string;
  loading?: boolean;
  onClick?: () => void;
}) {
  const dotGrid = `radial-gradient(circle, ${color}28 1.2px, transparent 1.2px)`;
  const fade = (dir: "right" | "left") => ({
    backgroundImage: dotGrid,
    backgroundSize: "10px 10px",
    WebkitMaskImage: `linear-gradient(to ${dir}, rgba(0,0,0,0.7) 0%, transparent 100%)`,
    maskImage: `linear-gradient(to ${dir}, rgba(0,0,0,0.7) 0%, transparent 100%)`,
  });

  return (
    <div
      onClick={onClick}
      className={`relative rounded-xl border border-border overflow-hidden transition-all duration-200 ${onClick ? "cursor-pointer hover:-translate-y-0.5 hover:shadow-md" : ""}`}
      style={{ backgroundColor: `${color}09`, boxShadow: `0 2px 10px ${color}18, 0 1px 3px ${color}10` }}
    >
      <div className="absolute top-0 left-0 right-0 h-[2px]" style={{ backgroundColor: color }} />
      <div className="absolute left-0 top-0 bottom-0 w-20 pointer-events-none" style={fade("right")} />
      <div className="absolute right-0 top-0 bottom-0 w-20 pointer-events-none" style={fade("left")} />

      <div className="relative px-4 pt-4 pb-3">
        <div className="flex items-start justify-between gap-3">
          <p className="text-muted text-xs leading-none">{label}</p>
          <div
            className="w-8 h-6 rounded-lg flex items-center justify-center shrink-0"
            style={{ backgroundColor: `${color}18`, border: `1.5px solid ${color}35` }}
          >
            <Icon size={16} style={{ color }} />
          </div>
        </div>
        {loading ? (
          <div className="h-6 w-24 rounded skeleton" />
        ) : (
          <div className="text-xl sm:text-2xl font-bold leading-none tabular-nums text-foreground">{value}</div>
        )}
        {sub && <p className="text-xs text-muted leading-snug mt-1">{sub}</p>}
      </div>
    </div>
  );
}

/** Section heading with the tan dot and divider used on the Finance page. */
export function SectionLabel({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className="flex items-center gap-2 mb-3">
      <span className="w-1.5 h-1.5 rounded-full bg-[#c28e4e] shrink-0" />
      <span className="text-xs font-bold uppercase tracking-wider text-foreground">{children}</span>
      <div className="flex-1 h-px bg-[#eadbc4]/90 dark:bg-border-light" />
      {right}
    </div>
  );
}

/** Cream panel used for the Finance page cards. */
export const PANEL =
  "rounded-xl border border-[#eadbc4]/90 dark:border-[#38462b] bg-[#fffdf9b0] dark:bg-background-elevated shadow-[0_1px_3px_0_rgba(22,133,148,0.05)]";

/** Page title card, same as the Finance page header. */
export function TitleCard({ icon: Icon, title, subtitle, right }: { icon: LucideIcon; title: string; subtitle: string; right?: ReactNode }) {
  return (
    <div className={`${PANEL} group flex flex-col sm:flex-row sm:items-center gap-3 px-4 py-2.5 sm:px-5`}>
      <div className="flex items-center gap-3.5 min-w-0 flex-1">
        <div className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 bg-[#d8e2cb] text-[#3c4e2e] dark:bg-[#2c3b20] dark:text-[#a8cf8d] transition-transform duration-200 group-hover:scale-105">
          <Icon size={19} strokeWidth={2} />
        </div>
        <div className="min-w-0 flex-1">
          <h1 className="text-base sm:text-lg font-bold text-foreground leading-snug truncate">{title}</h1>
          <p className="text-xs sm:text-sm text-muted mt-0.5 leading-snug">{subtitle}</p>
        </div>
      </div>
      {right && <div className="flex flex-wrap items-center gap-2 shrink-0">{right}</div>}
    </div>
  );
}

/** A Finance Control Center link, same look as the Finance page tiles; `soon` renders it disabled. */
export function ControlTile({
  icon: Icon,
  label,
  subtitle,
  path,
  badge,
  index,
  soon = false,
}: {
  icon: LucideIcon;
  label: string;
  subtitle: string;
  path?: string;
  badge?: number;
  /** Alternates the icon colour like the Finance page */
  index: number;
  soon?: boolean;
}) {
  const live = !soon && !!path;
  const isTan = index % 2 === 1;

  const inner = (
    <div
      className={`${PANEL} group flex items-center justify-between gap-3.5 px-4 py-2.5 transition-all duration-200 ${
        live ? "cursor-pointer hover:-translate-y-0.5 hover:shadow-md hover:border-primary/40" : "cursor-not-allowed"
      }`}
    >
      <div
        className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 transition-transform duration-200 ${live ? "group-hover:scale-105" : ""} ${
          isTan
            ? "bg-[#ead8bc] text-[#57201a] dark:bg-[#3d2e1c] dark:text-[#dfad73]"
            : "bg-[#d8e2cb] text-[#1e3011] dark:bg-[#2c3b20] dark:text-[#a8cf8d]"
        }`}
      >
        <Icon size={17} strokeWidth={2} />
      </div>
      <div className="min-w-0 flex-1">
        <div className="text-sm font-bold text-foreground leading-snug truncate">{label}</div>
        <div className="text-xs text-muted truncate mt-0.5 leading-snug">{subtitle}</div>
      </div>
      {!!badge && live && (
        <span className="min-w-5 h-5 px-1.5 rounded-full bg-[#D97706] text-white text-xs font-bold flex items-center justify-center shrink-0">
          {badge}
        </span>
      )}
      {live ? (
        <div className="w-6 h-6 rounded-full flex items-center justify-center shrink-0 bg-[#efe1c5] text-[#876346] dark:bg-[#342a1e] dark:text-[#c4a984] transition-transform duration-200 group-hover:translate-x-0.5">
          <ChevronRight size={13} strokeWidth={2.4} />
        </div>
      ) : (
        <span className="rounded-full px-2 py-0.5 text-[9px] font-medium tracking-wide shrink-0 bg-[#efe1c5] text-[#876346] dark:bg-[#342a1e] dark:text-[#c4a984]">
          Soon
        </span>
      )}
    </div>
  );

  if (live) {
    return (
      <Link
        to={path!}
        className="block no-underline rounded-2xl focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 focus-visible:ring-offset-1"
      >
        {inner}
      </Link>
    );
  }
  return (
    <div className="opacity-50 select-none" aria-disabled="true">
      {inner}
    </div>
  );
}
