import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

export interface PageHeaderStat {
  /** Lucide icon displayed beside the value */
  icon: LucideIcon;
  /** Tailwind color class for the icon, e.g. "text-emerald-500" */
  iconColor: string;
  /** Numeric value — displayed immediately, without animation */
  value: number;
  /** Label shown after the number, e.g. "total", "active" */
  label: string;
}

export interface PageHeaderProps {
  /** Lucide icon rendered inside the badge */
  icon: LucideIcon;
  /** Page title */
  title: string;
  /** Subtitle / description below the title */
  subtitle: string;
  /** Inline stat pills to the right of the title row */
  stats?: PageHeaderStat[];
  /** Wrap in an elevated card. @default true */
  card?: boolean;
  /**
   * Size variant.
   * - `"compact"`: 36px badge, text-base title, text-xs subtitle
   * - `"default"`: 40px badge, text-lg title, text-sm subtitle
   * @default "compact"
   */
  size?: "compact" | "default";
  /** Content rendered to the right of the title row (e.g. a primary action button) */
  titleExtra?: ReactNode;
  /** Filter row content below a thin divider */
  filters?: ReactNode;
  /** Right-aligned content in the filter row (result count, action buttons) */
  filtersExtra?: ReactNode;
}


export default function PageHeader({
  icon: Icon, title, subtitle, stats, card = true, size = "compact",
  titleExtra, filters, filtersExtra,
}: PageHeaderProps) {
  const compact = size === "compact";
  const content = <>
    <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex min-w-0 items-center gap-3">
        <Icon size={compact ? 20 : 24} className="shrink-0 text-primary" aria-hidden="true" />
        <div className="min-w-0">
          <h2 className={`${compact ? "text-base" : "text-lg"} font-semibold text-foreground leading-tight break-words`}>{title}</h2>
          <p className={`${compact ? "text-xs" : "text-sm"} text-muted mt-1`}>{subtitle}</p>
        </div>
      </div>
      {titleExtra && <div className="workspace-page-actions shrink-0">{titleExtra}</div>}
    </div>
    {!!stats?.length && <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2">
      {stats.map(stat => <div key={stat.label} className="flex items-center gap-1.5 whitespace-nowrap">
        <stat.icon size={14} className="text-muted" aria-hidden="true" />
        <span className="text-sm font-medium text-foreground tabular-nums">{stat.value.toLocaleString("en-IN")}</span>
        <span className="text-xs text-muted">{stat.label}</span>
      </div>)}
    </div>}
    {(filters || filtersExtra) && <div className="mt-4 border-t border-border-light pt-4 flex flex-col gap-3 sm:flex-row sm:items-end">
      <div className="flex-1 min-w-0">{filters}</div>
      {filtersExtra && <div className="workspace-page-actions flex flex-wrap items-center gap-2 sm:ml-auto">{filtersExtra}</div>}
    </div>}
  </>;
  return <div className={card ? "bg-background-elevated border border-border-light rounded-xl p-4 sm:p-5" : undefined}>{content}</div>;
}
