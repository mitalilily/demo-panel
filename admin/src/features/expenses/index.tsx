import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Alert, Button } from "antd";
import dayjs from "dayjs";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import {
  AlertTriangle,
  BarChart3,
  Building2,
  ChevronLeft,
  CirclePlus,
  ClipboardList,
  FileCheck2,
  FileWarning,
  History,
  Hourglass,
  Landmark,
  Laptop,
  PiggyBank,
  Plus,
  ReceiptIndianRupee,
  Settings2,
  ShieldCheck,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { DateRangeFilter } from "@/components/common/DateRangeFilter";
import { useCan } from "@/contexts/AuthContext";
import { PERMISSIONS } from "@/features/admin-staff/permissions";
import { formatCurrency } from "@/lib/utils";
import { useExpenseOverview } from "./queries";
import { compactInr as compact, fyToDate } from "./period";
import { ControlTile, PANEL, SectionLabel, StatCard, TitleCard } from "@/components/finance/FinanceCards";

// Same palette as features/seller-performance/shared.tsx
const PRIMARY = "#168594";
const AMBER = "#D97706";
const BLUE = "#3B82F6";
const PURPLE = "#8B5CF6";
const RED = "#DC2626";
const TEAL = "#0891B2";

// Trend chart uses the Finance page green/tan theme
const CHART = { operating: "#168594", capital: "#C28E4E", other: "#9DB37F" };

interface TileDef {
  icon: LucideIcon;
  label: string;
  subtitle: string;
  path?: string;
  badge?: number;
  soon?: boolean;
}

export default function ExpensesOverviewPage() {
  const navigate = useNavigate();
  const canView = useCan(PERMISSIONS.EXPENSE_VIEW);
  const canManage = useCan(PERMISSIONS.EXPENSE_MANAGE);
  const [[dateFrom, dateTo], setRange] = useState<[string, string]>(fyToDate);

  const { data, isLoading } = useExpenseOverview({ dateFrom: dateFrom || undefined, dateTo: dateTo || undefined });
  /** Register link that carries the selected date range */
  const register = (query = "") => {
    const q = new URLSearchParams(query);
    if (dateFrom) q.set("dateFrom", dateFrom);
    if (dateTo) q.set("dateTo", dateTo);
    return `/expenses/register?${q.toString()}`;
  };
  const s = data?.stats;
  const alerts = data?.alerts;

  if (!canView) return <Alert type="warning" showIcon message="You don't have permission to view expenses." />;

  const trend = (data?.trend ?? []).map((r) => ({ ...r, label: dayjs(`${r.period}-01`).format("MMM YY") }));
  const maxCategory = Math.max(1, ...(data?.byCategory ?? []).map((c) => c.total));
  const alertRows = [
    { count: alerts?.missingBill ?? 0, text: "recorded bills have no bill / receipt attached", tone: "text-[#DC2626]", path: "/expenses/exceptions" },
    { count: s?.pendingApprovals ?? 0, text: "expenses waiting for approval", tone: "text-[#D97706]", path: "/expenses/register?status=pending_approval" },
    { count: alerts?.rejected ?? 0, text: "rejected expenses need correction", tone: "text-[#DC2626]", path: "/expenses/register?status=rejected" },
    { count: alerts?.drafts ?? 0, text: "drafts not yet submitted", tone: "text-muted", path: "/expenses/register?status=draft" },
    { count: alerts?.unreconciledPayments ?? 0, text: "payments not reconciled with bank / cash", tone: "text-[#3B82F6]", path: "/expenses/exceptions" },
  ].filter((a) => a.count > 0);

  const tiles: TileDef[] = [
    { icon: ClipboardList, label: "Expense Register", subtitle: "All expense records", path: "/expenses/register" },
    canManage
      ? { icon: CirclePlus, label: "Add Expense", subtitle: "Create a new expense entry", path: "/expenses/new" }
      : { icon: CirclePlus, label: "Add Expense", subtitle: "Needs the Manage expenses permission", soon: true },
    {
      icon: ShieldCheck,
      label: "Approvals",
      subtitle: "Approve or reject submitted expenses",
      path: "/expenses/register?status=pending_approval",
      badge: s?.pendingApprovals,
    },
    { icon: Landmark, label: "Payments", subtitle: "Unpaid and partially paid bills", path: "/expenses/register?status=posted&paymentStatus=partial" },
    { icon: FileCheck2, label: "GST & Bills", subtitle: "Input GST, ITC and vendor bill checks", path: "/expenses/gst" },
    { icon: BarChart3, label: "Reports", subtitle: "Monthly, vendor and category-wise", path: "/expenses/reports" },
    { icon: FileWarning, label: "Exceptions", subtitle: "Missing bills, duplicates, mismatches", path: "/expenses/exceptions" },
    { icon: History, label: "Audit History", subtitle: "Every approval, edit and reversal", path: "/expenses/audit" },
    { icon: Settings2, label: "Categories & Cost Centers", subtitle: "Expense heads and offices", path: "/expenses/settings" },
  ];

  return (
    <div className="space-y-6">
      <button
        onClick={() => navigate("/finance")}
        className="inline-flex items-center gap-1 text-xs text-muted hover:text-foreground transition-colors bg-transparent border-none cursor-pointer p-0"
      >
        <ChevronLeft size={13} /> Finance
      </button>

      <TitleCard
        icon={Building2}
        title="Office Expenses"
        subtitle="Finance / Expenses & Payroll · company bills, approvals and payments"
        right={
          <>
            <DateRangeFilter
              allowAllTime
              from={dateFrom}
              to={dateTo}
              onChange={(from, to) => setRange([from, to])}
              className="w-full sm:w-[380px]"
            />
            {canManage && (
              <Button type="primary" icon={<Plus size={14} />} onClick={() => navigate("/expenses/new")}>
                Add expense
              </Button>
            )}
          </>
        }
      />

      {/* ── Stats ── */}
      <section>
        <SectionLabel>Expense summary</SectionLabel>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
          <StatCard
            label="Total Bills Recorded"
            value={formatCurrency(s?.totalBills ?? 0)}
            sub={`${s?.billCount ?? 0} bills submitted or posted in range`}
            icon={ReceiptIndianRupee}
            color={PRIMARY}
            loading={isLoading}
            onClick={() => navigate(register())}
          />
          <StatCard
            label="Operating Expenses"
            value={formatCurrency(s?.operatingExpenses ?? 0)}
            sub="Posted P&L expenses, net of eligible ITC"
            icon={Wallet}
            color={AMBER}
            loading={isLoading}
            onClick={() => navigate(register("status=posted&accountingType=operating_expense"))}
          />
          <StatCard
            label="Capital Purchases"
            value={formatCurrency(s?.capitalPurchases ?? 0)}
            sub="Posted fixed-asset additions"
            icon={Laptop}
            color={BLUE}
            loading={isLoading}
            onClick={() => navigate(register("status=posted&accountingType=fixed_asset"))}
          />
          <StatCard
            label="Other Asset / Prepaid"
            value={formatCurrency(s?.otherAssets ?? 0)}
            sub="Deposits, prepaid and vendor advances"
            icon={PiggyBank}
            color={PURPLE}
            loading={isLoading}
          />
          <StatCard
            label="Unpaid Vendor Bills"
            value={formatCurrency(s?.unpaidVendorBills ?? 0)}
            sub={`${s?.unpaidBillCount ?? 0} posted bills outstanding, as of today`}
            icon={Landmark}
            color={RED}
            loading={isLoading}
            onClick={() => navigate("/expenses/register?status=posted&paymentStatus=unpaid")}
          />
          <StatCard
            label="Pending Approvals"
            value={String(s?.pendingApprovals ?? 0)}
            sub="Waiting for approver, as of today"
            icon={Hourglass}
            color={TEAL}
            loading={isLoading}
            onClick={() => navigate("/expenses/register?status=pending_approval")}
          />
        </div>
      </section>

      {/* ── Tax & cash ── */}
      <section>
        <SectionLabel>Tax & cash</SectionLabel>
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          {[
            { label: "Input GST recorded", value: s?.inputGst },
            { label: "Eligible ITC", value: s?.eligibleItc },
            { label: "TDS deducted", value: s?.tdsDeducted },
            { label: "Cash paid", value: s?.cashPaid },
            { label: "Bank paid", value: s?.bankPaid },
          ].map((m) => (
            <div key={m.label} className={`${PANEL} px-4 py-3`}>
              <div className="text-xs text-muted">{m.label}</div>
              <div className="text-base font-bold tabular-nums text-foreground">{formatCurrency(m.value ?? 0)}</div>
            </div>
          ))}
        </div>
      </section>

      {/* ── Finance Control Center ── */}
      <section>
        <SectionLabel>Finance Control Center</SectionLabel>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {tiles.map((t, i) => (
            <ControlTile key={t.label} index={i} {...t} />
          ))}
        </div>
      </section>

      {/* ── Charts & alerts ── */}
      <section>
        <SectionLabel>Trends & alerts</SectionLabel>
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
          <div className={`xl:col-span-2 ${PANEL} p-4`}>
            <h3 className="text-sm font-bold text-foreground mb-3">Monthly expense trend (posted)</h3>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={trend} margin={{ left: 0, right: 8, top: 4, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border-light)" vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: "var(--color-text-muted)" }} axisLine={false} tickLine={false} />
                  <YAxis tickFormatter={compact} tick={{ fontSize: 11, fill: "var(--color-text-muted)" }} axisLine={false} tickLine={false} width={56} />
                  <Tooltip
                    formatter={(v) => formatCurrency(Number(v ?? 0))}
                    contentStyle={{ background: "var(--color-bg-elevated)", border: "1px solid var(--color-border-light)", borderRadius: 8, fontSize: 12 }}
                  />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar dataKey="operating" name="Operating" stackId="a" fill={CHART.operating} />
                  <Bar dataKey="capital" name="Capital" stackId="a" fill={CHART.capital} />
                  <Bar dataKey="other" name="Other asset" stackId="a" fill={CHART.other} radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="space-y-4">
            <div className={`${PANEL} p-4`}>
              <h3 className="text-sm font-bold text-foreground mb-3">Top operating categories</h3>
              {(data?.byCategory ?? []).length === 0 ? (
                <p className="text-xs text-muted py-4 text-center">No posted operating expenses in this range.</p>
              ) : (
                <div className="space-y-2.5">
                  {data!.byCategory.map((c) => (
                    <div key={c.name}>
                      <div className="flex justify-between text-xs mb-1">
                        <span className="text-foreground truncate">{c.name}</span>
                        <span className="tabular-nums text-muted">{formatCurrency(c.total)}</span>
                      </div>
                      <div className="h-1.5 rounded-full bg-[#efe1c5] dark:bg-[#342a1e] overflow-hidden">
                        <div className="h-full rounded-full" style={{ width: `${(c.total / maxCategory) * 100}%`, backgroundColor: PRIMARY }} />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className={`${PANEL} p-4`}>
              <h3 className="text-sm font-bold text-foreground mb-3 flex items-center gap-1.5">
                <AlertTriangle size={14} style={{ color: AMBER }} /> Alerts
              </h3>
              {alertRows.length === 0 ? (
                <p className="text-xs text-muted">Nothing needs attention.</p>
              ) : (
                <ul className="space-y-2">
                  {alertRows.map((a) => (
                    <li
                      key={a.text}
                      onClick={() => a.path && navigate(a.path)}
                      className={`text-xs flex gap-2 ${a.path ? "cursor-pointer hover:underline" : ""}`}
                    >
                      <span className={`font-bold tabular-nums ${a.tone}`}>{a.count}</span>
                      <span className="text-foreground">{a.text}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
