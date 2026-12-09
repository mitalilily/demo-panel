import { useState, useEffect, useCallback, type ReactNode } from "react";
import { SlidersHorizontal, X } from "lucide-react";
import { createPortal } from "react-dom";
import { Tooltip } from "antd";
import MobileBottomSheet from "../../../../shared/FilterDrawer";
import LabeledFilter from "../../../../shared/LabeledFilter";

export interface FilterItem {
  /** Unique key for the filter */
  key: string;
  /** Label shown above the input */
  label: string;
  /** The filter input element (Select, InputNumber, etc.) */
  render: ReactNode;
  /** Fixed width for this filter item on desktop (e.g. "160px"). Defaults to "180px". */
  width?: string;
  /** Desktop only: push this item (and everything after it) to the right end of the row. */
  alignEnd?: boolean;
  /** Desktop only: stretch to fill leftover row space (`width` becomes the minimum). */
  grow?: boolean;
}

interface CollapsibleFiltersProps {
  /** Filters always visible on desktop */
  primary: FilterItem[];
  /** Filters hidden behind "More filters" toggle on desktop */
  secondary?: FilterItem[];
  /** Content rendered at the far right (e.g. action buttons, result count) */
  extra?: ReactNode;
  /** Number of currently active filters — shown as badge on mobile filter icon */
  activeCount?: number;
  /** Called when user taps "Show results" in the mobile bottom sheet — use to commit draft filters */
  onApply?: () => void;
  /** Called when user taps "Clear all" in the mobile bottom sheet */
  onClearAll?: () => void;
}

export default function CollapsibleFilters({
  primary,
  secondary = [],
  extra,
  activeCount = 0,
  onApply,
  onClearAll,
}: CollapsibleFiltersProps) {
  const [expanded, setExpanded] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  // Close on Escape
  useEffect(() => {
    if (!mobileOpen) return;
    function handleKey(e: KeyboardEvent) {
      if (e.key === "Escape") setMobileOpen(false);
    }
    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  }, [mobileOpen]);

  const closeMobile = useCallback(() => setMobileOpen(false), []);

  const allFilters = [...primary, ...secondary];
  const renderFilter = (f: FilterItem) => (
    <div
      key={f.key}
      className="workspace-filter-field"
      style={{ flex: f.grow ? `1 1 ${f.width ?? "180px"}` : `0 1 ${f.width ?? "180px"}`, minWidth: "140px" }}
    >
      <LabeledFilter label={f.label}>{f.render}</LabeledFilter>
    </div>
  );

  return (
    <div className="workspace-filters w-full">
      {/* ── Mobile layout (< lg) ── */}
      <div className="lg:hidden">
        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            aria-label="Open filters"
            aria-expanded={mobileOpen}
            onClick={() => setMobileOpen(true)}
            className={`
              relative flex items-center justify-center w-9 h-9 rounded-lg border transition-colors shrink-0
              ${mobileOpen
                ? "bg-primary/10 border-primary/30 text-primary"
                : "bg-background-elevated border-border-light text-muted hover:text-foreground hover:border-border"}
            `}
          >
            <SlidersHorizontal size={16} />
            {activeCount > 0 && (
              <span className="absolute -top-1.5 -right-1.5 flex items-center justify-center w-4 h-4 rounded-full bg-primary text-xs font-bold text-white">
                {activeCount}
              </span>
            )}
          </button>
          {extra && <div className="flex items-center gap-2 ml-auto min-w-0">{extra}</div>}
        </div>

        {/* Bottom sheet (portal) */}
        {mobileOpen &&
          createPortal(
            <MobileBottomSheet
              filters={allFilters}
              activeCount={activeCount}
              onClose={closeMobile}
              onApply={onApply}
              onClearAll={onClearAll}
            />,
            document.body,
          )}
      </div>

      {/* ── Desktop layout (lg+) ── */}
      <div className="hidden lg:block space-y-3">
        {/* All primary filters + action buttons wrap naturally on one line */}
        <div className="workspace-filter-row">
          {primary.map(renderFilter)}
          {/* More / Clear buttons — pinned to the end of the row */}
          {(secondary.length > 0 || (activeCount > 0 && onClearAll)) && (
            <div className="workspace-filter-actions">
              {secondary.length > 0 && (
                <Tooltip title={expanded ? "Less filters" : "More filters"}>
                  <button
                    type="button"
                    aria-label={expanded ? "Less filters" : "More filters"}
                    aria-expanded={expanded}
                    onClick={() => setExpanded((prev) => !prev)}
                    className={`inline-flex shrink-0 items-center justify-center w-8 h-8 rounded-lg border transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${
                      expanded
                        ? "bg-primary/10 border-primary/40 text-primary"
                        : "bg-background-elevated border-border-light text-muted hover:text-foreground hover:bg-surface-muted hover:border-primary/40"
                    }`}
                  >
                    <SlidersHorizontal size={16} />
                  </button>
                </Tooltip>
              )}
              {activeCount > 0 && onClearAll && (
                <button
                  onClick={onClearAll}
                  className="flex items-center gap-1 text-xs font-medium text-rose-500 hover:text-rose-600 transition-colors h-[32px] whitespace-nowrap"
                >
                  <X size={12} />
                  Clear all
                </button>
              )}
            </div>
          )}
          {extra && <div className="workspace-filter-actions">{extra}</div>}
        </div>

        {expanded && secondary.length > 0 && (
          <div className="workspace-filter-row">
            {secondary.map((f) => (
              <div key={f.key} className="workspace-filter-field" style={{ width: f.width ?? "180px" }}>
                <LabeledFilter label={f.label}>{f.render}</LabeledFilter>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
