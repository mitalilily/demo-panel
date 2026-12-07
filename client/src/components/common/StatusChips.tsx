export interface StatusChipItem {
  value: string;
  label: string;
  count: number;
  /** Red styling for negative outcomes (e.g. cancelled, failed). */
  negative?: boolean;
}

interface StatusChipsProps {
  items: StatusChipItem[];
  active: string;
  onChange: (value: string) => void;
  ariaLabel: string;
  /** Noun used in the hover tooltip, e.g. "orders" → "Delivered: 2,214 orders". */
  countNoun?: string;
}

export function formatBadgeCount(count: number): string {
  if (count < 1000) return String(count);
  if (count < 100_000) return `${(Math.floor(count / 100) / 10).toString()}k`;
  return "99k+";
}

/** Single-row pill filters with a notification-style count badge on each chip. */
export function StatusChips({ items, active, onChange, ariaLabel, countNoun = "orders" }: StatusChipsProps) {
  return (
    <div className="min-w-0" role="tablist" aria-label={ariaLabel}>
      {/* Top/right padding leaves room for the corner badges inside the scroll container */}
      <div className="flex flex-nowrap gap-4 overflow-x-auto scrollbar-hidden pt-3 pr-3.5 pb-1">
        {items.map((item) => {
          const isActive = active === item.value;
          const chipClass = isActive
            ? item.negative
              ? "bg-red-500 border-red-500 text-white shadow-sm"
              : "bg-primary border-primary text-white shadow-sm"
            : item.negative
              ? "bg-background-elevated border-border-light text-red-500 hover:bg-red-50 hover:border-red-200 dark:hover:bg-red-500/10 dark:hover:border-red-500/30"
              : "bg-background-elevated border-border-light text-foreground hover:bg-surface-muted hover:border-primary/40";
          // Badge pairs keep strong text contrast in both light and dark mode
          const badgeClass = item.negative
            ? "bg-red-500 text-white"
            : isActive
              ? "bg-foreground text-background"
              : "bg-primary text-background";
          return (
            <button
              key={item.value || "all"}
              type="button"
              role="tab"
              aria-selected={isActive}
              title={`${item.label}: ${item.count.toLocaleString()} ${countNoun}`}
              onClick={() => onChange(item.value)}
              className={`relative shrink-0 inline-flex items-center h-9 px-4 rounded-full border text-xs font-semibold whitespace-nowrap transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${chipClass}`}
            >
              {item.label}
              {item.count > 0 && (
                <span
                  className={`absolute -top-2.5 -right-2.5 min-w-5 h-5 px-1.5 rounded-full ring-2 ring-background text-xs font-bold leading-none tabular-nums flex items-center justify-center shadow-sm ${badgeClass}`}
                >
                  {formatBadgeCount(item.count)}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
