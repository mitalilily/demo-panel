import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Alert } from "antd";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  ChevronLeft,
  Download,
  FileMinus2,
  FilePlus2,
  FileSpreadsheet,
  Landmark,
  Percent,
  ReceiptText,
  Scale,
  ShoppingCart,
  Truck,
  type LucideIcon,
} from "lucide-react";
import { DateRangeFilter } from "@/components/common/DateRangeFilter";
import { ControlTile, PANEL, SectionLabel, StatCard, TitleCard } from "@/components/finance/FinanceCards";
import { useCan, useIsSuperadmin } from "@/contexts/AuthContext";
import { PERMISSIONS } from "@/features/admin-staff/permissions";
import { formatCurrency } from "@/lib/utils";
import { useSalesPurchaseOverview } from "./queries";
import { compactInr, fyToDate, periodLabel } from "./shared";
import InvoiceCalculator from "./components/InvoiceCalculator";

const GREEN = "#168594";
const TAN = "#C28E4E";
const BLUE = "#3B82F6";
const AMBER = "#D97706";

interface TileDef {
  icon: LucideIcon;
  label: string;
  subtitle: string;
  path?: string;
  soon?: boolean;
}

const TILES: TileDef[] = [
  { icon: ArrowUpFromLine, label: "Sales Register", subtitle: "Seller freight invoices", path: "/sales-purchases/sales" },
  { icon: ShoppingCart, label: "Purchase Register", subtitle: "Courier and vendor bills", path: "/sales-purchases/purchases" },
  { icon: FileMinus2, label: "Credit Notes", subtitle: "Courier credit notes with their files", path: "/sales-purchases/credit-notes" },
  { icon: FilePlus2, label: "Debit Notes", subtitle: "Courier debit notes with their files", path: "/sales-purchases/debit-notes" },
  { icon: Percent, label: "GST Reports", subtitle: "Output vs input, month-wise", path: "/sales-purchases/gst" },
  { icon: Download, label: "CA Export", subtitle: "Registers and GST summary in Excel", path: "/sales-purchases/export" },
];

export default function SalesPurchasesPage() {
  const navigate = useNavigate();
  const canView = useCan(PERMISSIONS.SALES_PURCHASE_VIEW);
  const canCourierBilling = useCan(PERMISSIONS.COURIER_BILLING_MANAGE);
  const isSuperadmin = useIsSuperadmin();
  const [[dateFrom, dateTo], setRange] = useState<[string, string]>(fyToDate);
  const range = { dateFrom: dateFrom || undefined, dateTo: dateTo || undefined };
  const { data, isLoading } = useSalesPurchaseOverview(range);
  const s = data?.stats;

  if (!canView) return <Alert type="warning" showIcon message="You don't have permission to view sales & purchases." />;

  const withRange = (path: string) => {
    const q = new URLSearchParams();
    if (dateFrom) q.set("dateFrom", dateFrom);
    if (dateTo) q.set("dateTo", dateTo);
    return `${path}?${q.toString()}`;
  };
  const trend = (data?.trend ?? []).map((t) => ({ ...t, label: periodLabel(t.period) }));
  const net = s?.netGst ?? 0;

  return (
    <div className="space-y-6">
      <button
        onClick={() => navigate("/finance")}
        className="inline-flex items-center gap-1 text-xs text-muted hover:text-foreground transition-colors bg-transparent border-none cursor-pointer p-0"
      >
        <ChevronLeft size={13} /> Finance
      </button>

      <TitleCard
        icon={ReceiptText}
        title="Sales & Purchases"
        subtitle="SearchCraft Finance · what we bill sellers and what couriers and vendors bill us"
        right={
          <DateRangeFilter
            allowAllTime
            from={dateFrom}
            to={dateTo}
            onChange={(from, to) => setRange([from, to])}
            className="w-full sm:w-[380px]"
          />
        }
      />

      {(data?.alerts.couriersWithoutGstin ?? 0) > 0 && (
        <Alert
          type="warning"
          showIcon
          message={`${data!.alerts.couriersWithoutGstin} courier${data!.alerts.couriersWithoutGstin === 1 ? " has" : "s have"} no GSTIN saved`}
          description="Your CA needs the courier's GSTIN on every purchase bill. A superadmin can add them from Couriers → GST details."
          action={
            isSuperadmin ? (
              <a onClick={() => navigate("/couriers?gst=1")} className="text-xs font-medium whitespace-nowrap">
                Add GSTINs
              </a>
            ) : undefined
          }
        />
      )}

      <section>
        <SectionLabel>Sales vs purchases</SectionLabel>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <StatCard
            label="Taxable Sales"
            value={formatCurrency(s?.taxableSales ?? 0)}
            sub={`${s?.salesInvoices ?? 0} seller invoices`}
            icon={ArrowUpFromLine}
            color={GREEN}
            loading={isLoading}
            onClick={() => navigate(withRange("/sales-purchases/sales"))}
          />
          <StatCard
            label="Taxable Purchases"
            value={formatCurrency(s?.taxablePurchases ?? 0)}
            sub={`${s?.purchaseBills ?? 0} courier and vendor bills`}
            icon={ShoppingCart}
            color={TAN}
            loading={isLoading}
            onClick={() => navigate(withRange("/sales-purchases/purchases"))}
          />
          <StatCard
            label="Output GST"
            value={formatCurrency(s?.outputGst ?? 0)}
            sub="GST charged to sellers"
            icon={ArrowUpFromLine}
            color={BLUE}
            loading={isLoading}
          />
          <StatCard
            label="Input GST"
            value={formatCurrency(s?.inputGst ?? 0)}
            sub={`Eligible ITC ${formatCurrency(s?.eligibleItc ?? 0)}`}
            icon={ArrowDownToLine}
            color={AMBER}
            loading={isLoading}
          />
        </div>

        <div className={`${PANEL} mt-3.5 px-5 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2`}>
          <div>
            <div className="text-xs text-muted">Indicative GST difference (output − eligible input)</div>
            <div className={`text-2xl sm:text-3xl font-bold tabular-nums ${net >= 0 ? "text-[#168594] dark:text-[#a8cf8d]" : "text-[#C28E4E]"}`}>
              {isLoading ? "…" : formatCurrency(Math.abs(net))}
              <span className="text-sm font-medium text-muted ml-2">{net >= 0 ? "payable" : "credit carried forward"}</span>
            </div>
            <div className="text-xs text-muted mt-0.5">Before adjustments, eligibility checks and other tax liabilities your CA applies.</div>
          </div>
          <Scale size={36} className="text-[#C28E4E] opacity-60 shrink-0 hidden sm:block" />
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 mt-3.5">
          {[
            { label: "Nil-rated sales (no GST charged)", value: s?.nilRatedSales },
            { label: "Unpaid purchase bills", value: s?.unpaidPurchases, sub: `${s?.unpaidPurchaseBills ?? 0} bills` },
            { label: "Eligible input tax credit", value: s?.eligibleItc },
            { label: "Courier credit notes", value: s?.creditNotes, sub: `${s?.creditNoteCount ?? 0} notes` },
            { label: "Courier debit notes", value: s?.debitNotes, sub: `${s?.debitNoteCount ?? 0} notes` },
          ].map((m) => (
            <div key={m.label} className={`${PANEL} px-4 py-3`}>
              <div className="text-xs text-muted">{m.label}</div>
              <div className="text-base font-bold tabular-nums text-foreground">{formatCurrency(m.value ?? 0)}</div>
              {m.sub && <div className="text-xs text-muted">{m.sub}</div>}
            </div>
          ))}
        </div>
      </section>

      <section>
        <SectionLabel>Finance Control Center</SectionLabel>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {TILES.map((t, i) => (
            <ControlTile key={t.label} index={i} {...t} path={t.path && withRange(t.path)} />
          ))}
          {isSuperadmin && (
            <ControlTile index={TILES.length} icon={Truck} label="Courier GST details" subtitle="Legal names and GSTINs" path="/couriers?gst=1" />
          )}
          {canCourierBilling && (
            <ControlTile index={TILES.length + 1} icon={Landmark} label="Courier Billing" subtitle="Upload and reconcile courier bills" path="/courier-billing" />
          )}
          <ControlTile index={TILES.length + 2} icon={FileSpreadsheet} label="Invoices" subtitle="Seller invoice PDFs" path="/billing-invoices" />
        </div>
      </section>

      <section>
        <SectionLabel>Trend & calculator</SectionLabel>
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
          <div className={`xl:col-span-2 ${PANEL} p-4`}>
            <h3 className="text-sm font-bold text-foreground mb-3">Monthly taxable sales vs purchases</h3>
            <div className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={trend} margin={{ left: 0, right: 8, top: 4, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border-light)" vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: "var(--color-text-muted)" }} axisLine={false} tickLine={false} />
                  <YAxis tickFormatter={compactInr} tick={{ fontSize: 11, fill: "var(--color-text-muted)" }} axisLine={false} tickLine={false} width={56} />
                  <Tooltip
                    formatter={(v) => formatCurrency(Number(v ?? 0))}
                    contentStyle={{ background: "var(--color-bg-elevated)", border: "1px solid var(--color-border-light)", borderRadius: 8, fontSize: 12 }}
                  />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar dataKey="sales" name="Sales" fill={GREEN} radius={[4, 4, 0, 0]} />
                  <Bar dataKey="purchases" name="Purchases" fill={TAN} radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
          <InvoiceCalculator />
        </div>
      </section>
    </div>
  );
}
