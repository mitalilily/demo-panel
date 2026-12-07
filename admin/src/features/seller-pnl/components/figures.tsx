import { Tooltip } from "antd";
import { formatCurrency } from "@/lib/utils";
import type { PnlFigures, Split } from "../types";

const plural = (n: number) => `${n} order${n === 1 ? "" : "s"}`;
const kg = (grams: number) => `${Math.round((grams / 1000) * 10) / 10} kg`;

/** Why orders have no courier cost, one reason per line. */
export function notCostedReasons(f: PnlFigures): string[] {
  const n = f.notCosted;
  const lines: string[] = [];
  if (n.overWeight) {
    lines.push(`${plural(n.overWeight)} heavier than largest slab (heaviest ${kg(n.heaviestGrams)}): add a bigger slab in Courier Rate Card`);
  }
  if (n.noCourierRate) {
    const names = n.couriersWithoutRates.join(", ");
    lines.push(`${plural(n.noCourierRate)} on couriers with no cost configured${names ? ` (${names})` : ""}: go to Courier Rate Card`);
  }
  if (n.noRtoRate) lines.push(`${plural(n.noRtoRate)} billed RTO but no RTO slab covers the weight: add a larger RTO slab`);
  if (n.noCodRate) lines.push(`${plural(n.noCodRate)} charged COD but no COD fee configured: set COD fee in Courier Rate Card`);
  return lines;
}

function ReasonsTooltip({ f, children }: { f: PnlFigures; children: React.ReactNode }) {
  const lines = notCostedReasons(f);
  return (
    <Tooltip
      title={
        <div className="space-y-1">
          <div>Not in cost / margin:</div>
          {lines.map((l) => (
            <div key={l}>• {l}</div>
          ))}
        </div>
      }
    >
      {children}
    </Tooltip>
  );
}

const marginColor = (v: number) => (v < 0 ? "text-red-500" : "text-green-600");

/** "Fwd ₹59 · COD ₹30 · RTO ₹0", leaving out parts that are zero. */
export function SplitLine({ split }: { split: Split }) {
  const parts = [
    ["Fwd", split.forward],
    ["COD", split.cod],
    ["RTO", split.rto],
  ] as const;
  const shown = parts.filter(([, v]) => v !== 0);
  if (shown.length <= 1) return null;
  return (
    <div className="text-xs text-muted whitespace-nowrap">
      {shown.map(([label, v]) => `${label} ${formatCurrency(v)}`).join(" · ")}
    </div>
  );
}

export function PaidCell({ f }: { f: PnlFigures }) {
  return (
    <div className="tabular-nums">
      <div className="text-sm font-medium">{formatCurrency(f.sellerPaid.total)}</div>
      <SplitLine split={f.sellerPaid} />
    </div>
  );
}

/** Courier cost, or "—" with the reason when no order has its rates. */
export function CostCell({ f }: { f: PnlFigures }) {
  if (f.courierCost === null) {
    return f.orders > 0 ? (
      <ReasonsTooltip f={f}>
        <span className="text-sm text-amber-600 cursor-help whitespace-nowrap">not set ⓘ</span>
      </ReasonsTooltip>
    ) : (
      <span className="text-sm text-muted">—</span>
    );
  }
  return (
    <div className="tabular-nums">
      <div className="text-sm">{formatCurrency(f.courierCost.total)}</div>
      <SplitLine split={f.courierCost} />
      <PartialNote f={f} />
    </div>
  );
}

/** Margin coloured by sign, with margin % underneath. */
export function MarginCell({ f, strong }: { f: PnlFigures; strong?: boolean }) {
  if (f.margin === null) return <span className="text-sm text-muted">—</span>;
  return (
    <div className="tabular-nums">
      <div className={`text-sm ${strong ? "font-semibold" : ""} ${marginColor(f.margin.total)}`}>
        {formatCurrency(f.margin.total)}
      </div>
      {f.marginPercent !== null && <div className="text-xs text-muted">{f.marginPercent}%</div>}
    </div>
  );
}

/** "on 8 of 10 orders" when some orders have no cost rate. */
export function PartialNote({ f }: { f: PnlFigures }) {
  if (f.costedOrders === 0 || f.costedOrders === f.orders) return null;
  return (
    <ReasonsTooltip f={f}>
      <div className="text-xs text-amber-600 cursor-help whitespace-nowrap">
        on {f.costedOrders} of {f.orders} orders ⓘ
      </div>
    </ReasonsTooltip>
  );
}

/** Forward / COD / RTO / Total rows × Seller paid / Courier cost / Margin columns. */
export function BreakdownTable({ f }: { f: PnlFigures }) {
  const rows = [
    { key: "forward", label: `Forward (${f.orders} orders)` },
    { key: "cod", label: `COD (${f.codOrders} orders)` },
    { key: "rto", label: `RTO (${f.returnedOrders} returned)` },
    { key: "total", label: "Total" },
  ] as const;
  const dash = <span className="text-muted">—</span>;

  return (
    <div className="rounded-xl border border-border-light overflow-hidden">
      <table className="w-full text-sm">
        <thead className="bg-background text-xs text-muted">
          <tr>
            <th className="text-left font-medium px-3 py-2">Charge</th>
            <th className="text-right font-medium px-3 py-2">Seller paid</th>
            <th className="text-right font-medium px-3 py-2">Courier cost</th>
            <th className="text-right font-medium px-3 py-2">Margin</th>
          </tr>
        </thead>
        <tbody className="tabular-nums">
          {rows.map(({ key, label }) => {
            const total = key === "total";
            return (
              <tr key={key} className={`border-t border-border-light ${total ? "font-semibold" : ""}`}>
                <td className="px-3 py-2 text-foreground">{label}</td>
                <td className="px-3 py-2 text-right">{formatCurrency(f.sellerPaid[key])}</td>
                <td className="px-3 py-2 text-right">{f.courierCost ? formatCurrency(f.courierCost[key]) : dash}</td>
                <td className={`px-3 py-2 text-right ${f.margin ? marginColor(f.margin[key]) : ""}`}>
                  {f.margin ? formatCurrency(f.margin[key]) : dash}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
