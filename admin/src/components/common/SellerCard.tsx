import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import Card from "./Card";
import { Skeleton } from "./Skeleton";

interface SellerCardProps {
  title: string;
  subtitle?: ReactNode;
  /** Makes the title a link */
  href?: string;
  /** Top-right slot, e.g. an order count or a switch */
  aside?: ReactNode;
  /** Shown under the name, e.g. tags */
  meta?: ReactNode;
  /** Main content, usually <SellerCardStats> */
  children?: ReactNode;
  footer?: ReactNode;
  /** Fades the card, e.g. for an inactive seller */
  dimmed?: boolean;
  onClick?: () => void;
}

function initials(name: string) {
  return (
    name
      .trim()
      .split(/\s+/)
      .map((w) => w[0])
      .join("")
      .toUpperCase()
      .slice(0, 2) || "?"
  );
}

const TITLE_CLASS = "text-sm font-semibold text-foreground hover:text-primary transition-colors block truncate";

/** One seller as a box: avatar and name, stats, footer. Lay out several with <SellerCardGrid>. */
export default function SellerCard({ title, subtitle, href, aside, meta, children, footer, dimmed, onClick }: SellerCardProps) {
  return (
    <Card hover padding="lg" onClick={onClick} className={`flex flex-col h-full justify-between ${dimmed ? "opacity-60" : ""}`}>
      <div>
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-primary-bg flex items-center justify-center shrink-0">
            <span className="text-sm font-bold text-primary">{initials(title)}</span>
          </div>
          <div className="min-w-0 flex-1">
            {href ? (
              <Link to={href} className={TITLE_CLASS} onClick={(e) => e.stopPropagation()}>
                {title}
              </Link>
            ) : (
              <span className={TITLE_CLASS}>{title}</span>
            )}
            {subtitle && <div className="text-xs text-muted truncate mt-0.5">{subtitle}</div>}
          </div>
          {aside && <div className="shrink-0 text-right">{aside}</div>}
        </div>

        {meta && <div className="mt-3">{meta}</div>}

        {children && <div className="border-t border-border-light mt-3.5 pt-3.5">{children}</div>}
      </div>

      {footer && <div className="flex items-center justify-between gap-2 mt-auto pt-3  border-border-light">{footer}</div>}
    </Card>
  );
}

interface Stat {
  label: string;
  value: ReactNode;
  /** Overrides the value colour */
  valueClass?: string;
  muted?: boolean;
}

/** A row of stat boxes (defaults to 3 columns, or 2 if 2 stats provided). */
export function SellerCardStats({ stats, columns }: { stats: Stat[]; columns?: number }) {
  const colClass = columns === 2 || stats.length === 2 ? "grid-cols-2" : "grid-cols-3";
  return (
    <div className={`grid ${colClass} gap-2`}>
      {stats.map((s) => (
        <div key={s.label} className="rounded-xl bg-primary-bg border border-border-light px-2 py-2 text-center min-w-0">
          <div className="text-xs text-muted uppercase tracking-wide mb-0.5">{s.label}</div>
          <div className={`text-xs font-bold tabular-nums truncate ${s.valueClass ?? (s.muted ? "text-muted" : "text-foreground")}`}>
            {s.value}
          </div>
        </div>
      ))}
    </div>
  );
}

interface SellerCardGridProps {
  loading?: boolean;
  skeletonCount?: number;
  isEmpty?: boolean;
  empty?: ReactNode;
  children?: ReactNode;
}

/** Responsive 1 / 2 / 3 column grid of SellerCards, with placeholder cards while loading. */
export function SellerCardGrid({ loading, skeletonCount = 6, isEmpty, empty = "Nothing to show", children }: SellerCardGridProps) {
  if (!loading && isEmpty) {
    return <div className="text-center py-20 text-muted text-sm">{empty}</div>;
  }
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4" aria-busy={loading || undefined}>
      {loading ? Array.from({ length: skeletonCount }, (_, i) => <SellerCardSkeleton key={i} />) : children}
    </div>
  );
}

function SellerCardSkeleton() {
  return (
    <Card padding="lg">
      <div className="flex items-center gap-3">
        <Skeleton className="w-10 h-10 rounded-xl" />
        <div className="space-y-1.5 flex-1">
          <Skeleton className="h-3.5 w-32 rounded" />
          <Skeleton className="h-3 w-20 rounded" />
        </div>
      </div>
      <div className="grid grid-cols-3 gap-2 mt-4">
        <Skeleton className="h-14 rounded-xl" />
        <Skeleton className="h-14 rounded-xl" />
        <Skeleton className="h-14 rounded-xl" />
      </div>
    </Card>
  );
}
