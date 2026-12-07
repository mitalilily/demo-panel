import { Tooltip } from "antd";
import { CreditCard, Banknote } from "lucide-react";
import { useTheme } from "@/contexts/ThemeContext";
import { formatCurrency } from "@/lib/utils";
import type { PaymentBucket } from "../types";

// Slots 1–2 of the validated categorical palette — distinct for all colour-vision types in both modes
const COLORS = {
  prepaid: { light: "#2a78d6", dark: "#3987e5" },
  cod: { light: "#168594", dark: "#168594" },
};

const share = (part: number, whole: number) => (whole ? (part / whole) * 100 : 0);
const formatShare = (value: number) => (value > 0 && value < 0.1 ? "<0.1%" : `${value.toFixed(1)}%`);

interface Segment {
  key: "prepaid" | "cod";
  label: string;
  icon: typeof CreditCard;
  bucket: PaymentBucket;
  color: string;
}

/**
 * 100% split bar + detail tiles. A bar keeps lopsided splits (e.g. 99.9% COD) readable,
 * where a donut would render the minority as an invisible sliver.
 */
export function PaymentSplit({ prepaid, cod }: { prepaid: PaymentBucket; cod: PaymentBucket }) {
  const { mode } = useTheme();
  const totalOrders = prepaid.orders + cod.orders;

  if (totalOrders === 0) {
    return <div className="flex items-center justify-center py-10 text-muted text-sm">No orders in this period</div>;
  }

  const segments: Segment[] = [
    { key: "cod", label: "COD", icon: Banknote, bucket: cod, color: COLORS.cod[mode === "dark" ? "dark" : "light"] },
    { key: "prepaid", label: "Prepaid", icon: CreditCard, bucket: prepaid, color: COLORS.prepaid[mode === "dark" ? "dark" : "light"] },
  ];

  return (
    <div className="space-y-5">
      {/* Headline + split bar */}
      <div>
        <div className="flex items-end justify-between gap-3 mb-2">
          <div>
            <p className="text-2xl font-bold text-foreground tabular-nums leading-none">{totalOrders.toLocaleString()}</p>
            <p className="text-xs text-muted mt-1">Total orders</p>
          </div>
          <div className="flex items-center gap-4 text-xs">
            {segments.map((s) => (
              <span key={s.key} className="inline-flex items-center gap-1.5 text-muted">
                <span className="w-2.5 h-2.5 rounded-sm" style={{ background: s.color }} />
                {s.label} <span className="font-semibold text-foreground tabular-nums">{formatShare(share(s.bucket.orders, totalOrders))}</span>
              </span>
            ))}
          </div>
        </div>
        <div className="flex h-3 w-full gap-[2px] rounded-full overflow-hidden" role="img" aria-label={segments.map((s) => `${s.label} ${formatShare(share(s.bucket.orders, totalOrders))}`).join(", ")}>
          {segments
            .filter((s) => s.bucket.orders > 0)
            .map((s) => (
              <Tooltip key={s.key} title={`${s.label}: ${s.bucket.orders.toLocaleString()} orders (${formatShare(share(s.bucket.orders, totalOrders))})`}>
                <div
                  className="h-full first:rounded-l-full last:rounded-r-full"
                  // Floor at 4px so a tiny share stays visible and hoverable
                  style={{ width: `${share(s.bucket.orders, totalOrders)}%`, minWidth: 4, background: s.color }}
                />
              </Tooltip>
            ))}
        </div>
      </div>

      {/* Detail tiles */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {segments.map((s) => {
          const Icon = s.icon;
          const { orders, delivered, revenue, codAmount } = s.bucket;
          const rows: { label: string; value: string }[] = [
            { label: "Shipping revenue", value: formatCurrency(revenue) },
            { label: "Avg revenue / order", value: orders ? formatCurrency(revenue / orders) : "—" },
            { label: "Delivered", value: orders ? `${formatShare(share(delivered, orders))} (${delivered.toLocaleString()})` : "—" },
          ];
          if (s.key === "cod") rows.push({ label: "COD value", value: formatCurrency(codAmount) });
          return (
            <div
              key={s.key}
              className="rounded-xl border border-border p-4"
              style={{ background: "color-mix(in srgb, var(--color-surface-muted) 40%, transparent)" }}
            >
              <div className="flex items-center gap-2.5 mb-3">
                <span
                  className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
                  style={{ background: `color-mix(in srgb, ${s.color} 15%, transparent)`, color: s.color }}
                >
                  <Icon size={16} />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-foreground">{s.label}</p>
                  <p className="text-xs text-muted tabular-nums">
                    {orders.toLocaleString()} orders · {formatShare(share(orders, totalOrders))}
                  </p>
                </div>
              </div>
              <dl className="space-y-1.5">
                {rows.map((r) => (
                  <div key={r.label} className="flex items-center justify-between gap-3 text-xs">
                    <dt className="text-muted">{r.label}</dt>
                    <dd className="font-semibold text-foreground tabular-nums">{r.value}</dd>
                  </div>
                ))}
              </dl>
            </div>
          );
        })}
      </div>
    </div>
  );
}
