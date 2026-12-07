import { useState } from "react";
import { Link } from "react-router-dom";
import { PieChart, Pie, Cell, Tooltip, ResponsiveContainer } from "recharts";

export interface DonutDetail {
  label: string;
  value: string;
}

export interface DonutItem {
  key: string;
  label: string;
  count: number;
  color: string;
  /** Optional drill-down route for the legend row. */
  link?: string;
  /** Extra facts shown under the legend row and in the tooltip. */
  details?: DonutDetail[];
}

interface DonutBreakdownProps {
  /** Ring order = legend order; callers pass a fixed (validated) order, never one sorted by value. */
  items: DonutItem[];
  centerLabel: string;
  countNoun: string;
  emptyText?: string;
}

const formatShare = (share: number) => (share > 0 && share < 0.1 ? "<0.1%" : `${share.toFixed(1)}%`);

function DonutTooltip({
  active,
  payload,
  total,
  countNoun,
}: {
  active?: boolean;
  payload?: Array<{ payload: DonutItem }>;
  total: number;
  countNoun: string;
}) {
  if (!active || !payload?.length) return null;
  const d = payload[0].payload;
  return (
    <div
      className="rounded-lg px-3 py-2 text-xs shadow-lg"
      style={{ background: "var(--color-bg-elevated)", border: "1px solid var(--color-border)", color: "var(--color-text)" }}
    >
      <div className="flex items-center gap-2 font-semibold">
        <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ background: d.color }} />
        {d.label}
      </div>
      <div className="mt-1 tabular-nums">
        {d.count.toLocaleString()} {countNoun} · <span className="text-muted">{formatShare((d.count / total) * 100)}</span>
      </div>
      {d.details && d.details.length > 0 && (
        <div className="mt-1.5 pt-1.5 border-t border-border space-y-0.5">
          {d.details.map((detail) => (
            <div key={detail.label} className="flex justify-between gap-4 text-muted">
              <span>{detail.label}</span>
              <span className="tabular-nums">{detail.value}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** Donut with a centre total and a detailed, linked legend (count, share bar, per-item details). */
export function DonutBreakdown({ items, centerLabel, countNoun, emptyText = "No data for this period" }: DonutBreakdownProps) {
  const [hovered, setHovered] = useState<string | null>(null);
  const total = items.reduce((acc, i) => acc + i.count, 0);

  if (total === 0) {
    return <div className="flex items-center justify-center py-10 text-muted text-sm">{emptyText}</div>;
  }

  const ringData = items.filter((i) => i.count > 0);
  const focused = hovered ? items.find((i) => i.key === hovered) : null;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[minmax(200px,260px)_1fr] gap-6 items-center">
      <div
        className="relative h-[240px]"
        role="img"
        aria-label={`${centerLabel}: ${ringData.map((i) => `${i.label} ${i.count}`).join(", ")}`}
      >
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={ringData}
              dataKey="count"
              nameKey="label"
              innerRadius="64%"
              outerRadius="94%"
              startAngle={90}
              endAngle={-270}
              minAngle={2}
              cornerRadius={4}
              stroke="var(--color-bg-elevated)"
              strokeWidth={2}
              isAnimationActive={false}
              onMouseEnter={(_, index) => setHovered(ringData[index]?.key ?? null)}
              onMouseLeave={() => setHovered(null)}
            >
              {ringData.map((i) => (
                <Cell
                  key={i.key}
                  fill={i.color}
                  opacity={hovered && hovered !== i.key ? 0.35 : 1}
                  style={{ transition: "opacity 150ms", cursor: "pointer", outline: "none" }}
                />
              ))}
            </Pie>
            <Tooltip content={<DonutTooltip total={total} countNoun={countNoun} />} />
          </PieChart>
        </ResponsiveContainer>

        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
          {focused ? (
            <>
              <span className="text-2xl font-bold text-foreground tabular-nums">{formatShare((focused.count / total) * 100)}</span>
              <span className="text-xs text-muted mt-0.5 max-w-[120px] truncate">{focused.label}</span>
            </>
          ) : (
            <>
              <span className="text-2xl font-bold text-foreground tabular-nums">{total.toLocaleString()}</span>
              <span className="text-xs text-muted mt-0.5">{centerLabel}</span>
            </>
          )}
        </div>
      </div>

      <ul className="space-y-1">
        {items.map((i) => {
          const share = (i.count / total) * 100;
          const row = (
            <>
              <div className="flex items-center gap-2.5">
                <span className="w-3 h-3 rounded-sm shrink-0" style={{ background: i.color }} />
                <span className="text-sm font-medium text-foreground flex-1 min-w-0 truncate">{i.label}</span>
                <span className="text-sm font-semibold text-foreground tabular-nums">{i.count.toLocaleString()}</span>
                <span className="text-xs text-muted tabular-nums w-12 text-right">{formatShare(share)}</span>
              </div>
              <div
                className="ml-[22px] mt-1.5 h-1 rounded-full overflow-hidden"
                style={{ background: "color-mix(in srgb, var(--color-border) 40%, transparent)" }}
              >
                <div className="h-full rounded-full" style={{ width: `${share}%`, background: i.color }} />
              </div>
              {i.details && i.details.length > 0 && (
                <div className="ml-[22px] mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted">
                  {i.details.map((d) => (
                    <span key={d.label} className="tabular-nums">
                      {d.label} {d.value}
                    </span>
                  ))}
                </div>
              )}
            </>
          );
          const rowClass = `block rounded-lg px-3 py-2 no-underline transition-colors ${
            hovered === i.key ? "bg-surface-muted" : "hover:bg-surface-muted"
          } ${i.count === 0 ? "opacity-50" : ""}`;
          const hoverProps = {
            onMouseEnter: () => setHovered(i.count ? i.key : null),
            onMouseLeave: () => setHovered(null),
          };
          return (
            <li key={i.key}>
              {i.link ? (
                <Link to={i.link} className={rowClass} {...hoverProps}>
                  {row}
                </Link>
              ) : (
                <div className={rowClass} {...hoverProps}>
                  {row}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
