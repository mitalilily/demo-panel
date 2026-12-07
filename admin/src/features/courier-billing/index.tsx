import { useMemo, useState } from "react";
import { Alert } from "antd";
import {
  AlertTriangle,
  BarChart3,
  ChevronLeft,
  FileWarning,
  Receipt,
  Scale,
  ScrollText,
  Tags,
  TrendingUp,
  Wallet,
} from "lucide-react";
import { Link } from "react-router-dom";
import PageHeader from "@/components/common/PageHeader";
import { formatCurrency, formatCourierDisplay } from "@/lib/utils";
import { useCan } from "@/contexts/AuthContext";
import { PERMISSIONS } from "@/features/admin-staff/permissions";
import { useCouriers } from "@/features/couriers/queries";
import { StatCard } from "@/features/seller-performance/shared";
import { useCourierBillingStats } from "./queries";
import InvoicesTab from "./components/tabs/InvoicesTab";
import AwbReconciliationTab from "./components/tabs/AwbReconciliationTab";
import PaymentRegisterTab from "./components/tabs/PaymentRegisterTab";
import CreditNotesTab from "./components/tabs/CreditNotesTab";
import DisputesTab from "./components/tabs/DisputesTab";
import CourierPnlTab from "./components/tabs/CourierPnlTab";
import ReportsTab from "./components/tabs/ReportsTab";

type SectionKey = "invoices" | "reconciliation" | "payments" | "credit-notes" | "disputes" | "pnl" | "reports";

export default function CourierBillingPage() {
  const canManage = useCan(PERMISSIONS.COURIER_BILLING_MANAGE);
  const [activeSection, setActiveSection] = useState<SectionKey>("invoices");

  const { data: couriersData } = useCouriers({ limit: 200 });
  const { data: statsData, isLoading: statsLoading } = useCourierBillingStats();

  const courierOptions = useMemo(() => {
    const seen = new Map<string, string>();
    for (const c of couriersData?.couriers ?? []) {
      const family = c.serviceProvider.split("_")[0];
      if (!seen.has(family)) seen.set(family, formatCourierDisplay(family));
    }
    return [...seen.entries()].map(([value, label]) => ({ value, label }));
  }, [couriersData]);

  if (!canManage) {
    return (
      <div className="space-y-4">
        <Link to="/finance" className="inline-flex items-center gap-1 text-xs text-muted hover:text-foreground transition-colors no-underline">
          <ChevronLeft size={13} />
          Finance
        </Link>
        <PageHeader icon={Receipt} title="Courier Billing" subtitle="Record, reconcile and pay courier partner invoices" />
        <Alert type="warning" showIcon message="You don't have permission to access Courier Billing." />
      </div>
    );
  }

  const stats = statsData?.stats;

  // One single nav — every "Billing Section" / "Reconciliation Tool" from the spec is either a
  // button here (switches the panel below) or a link to the real existing page for that job.
  const sections: { key: SectionKey; label: string; icon: typeof Receipt }[] = [
    { key: "invoices", label: "Courier Invoices", icon: Receipt },
    { key: "reconciliation", label: "AWB Reconciliation", icon: Scale },
    { key: "payments", label: "Payment Register", icon: Wallet },
    { key: "credit-notes", label: "Credit Notes", icon: ScrollText },
    { key: "disputes", label: "Dispute Tracker & Approvals", icon: FileWarning },
    { key: "pnl", label: "Courier-wise P&L", icon: TrendingUp },
    { key: "reports", label: "Billing Reports", icon: BarChart3 },
  ];
  const externalLinks = [
    { label: "Base Rate Master", icon: Tags, to: "/courier-costs" },
    { label: "Weight Disputes", icon: AlertTriangle, to: "/weight-reconciliation" },
  ];

  const panel = {
    invoices: <InvoicesTab courierOptions={courierOptions} />,
    reconciliation: <AwbReconciliationTab courierOptions={courierOptions} />,
    payments: <PaymentRegisterTab courierOptions={courierOptions} />,
    "credit-notes": <CreditNotesTab courierOptions={courierOptions} />,
    disputes: <DisputesTab />,
    pnl: <CourierPnlTab />,
    reports: <ReportsTab />,
  }[activeSection];

  return (
    <div className="space-y-5">
      <Link to="/finance" className="inline-flex items-center gap-1 text-xs text-muted hover:text-foreground transition-colors no-underline">
        <ChevronLeft size={13} />
        Finance
      </Link>
      <PageHeader
        card={false}
        icon={Receipt}
        title="Courier Billing"
        subtitle="Record courier partner invoices, reconcile every AWB, and track approval through to payment — all from this page"
      />

      {/* ── Summary cards (Total Courier Bills / Bills Paid / Outstanding / Billing Disputes) ── */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard
          label="Total Courier Bills"
          value={formatCurrency(stats?.totalBilled ?? 0)}
          sub={`${stats?.invoiceCount ?? 0} invoice${stats?.invoiceCount === 1 ? "" : "s"}`}
          color="#168594"
          loading={statsLoading}
        />
        <StatCard label="Bills Paid" value={formatCurrency(stats?.totalPaid ?? 0)} sub="Payments recorded" color="#3B82F6" loading={statsLoading} />
        <StatCard label="Outstanding" value={formatCurrency(stats?.outstanding ?? 0)} sub="Billed − credited − paid" color="#10B981" loading={statsLoading} />
        <StatCard
          label="Billing Disputes"
          value={formatCurrency(stats?.disputedAmount ?? 0)}
          sub={`${stats?.disputedCount ?? 0} invoice${stats?.disputedCount === 1 ? "" : "s"} disputed`}
          color="#D97706"
          loading={statsLoading}
        />
      </div>

      {/* ── Reconciliation dashboard cards (Expected Billing / Billing Difference / AWB alerts) ── */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard
          label="Expected Billing"
          value={formatCurrency(stats?.totalExpected ?? 0)}
          sub="Computed live from our orders"
          color="#0891B2"
          loading={statsLoading}
        />
        <StatCard
          label="Billing Difference"
          value={formatCurrency(stats?.billingDifference ?? 0)}
          sub={(stats?.billingDifference ?? 0) > 0 ? "Couriers billed more than expected" : "Within / under expected"}
          color="#DC2626"
          loading={statsLoading}
        />
        <StatCard
          label="AWB Rate / Weight Mismatches"
          value={String(stats?.rateMismatchLines ?? 0)}
          sub="Across uploaded shipment files"
          color="#D97706"
          loading={statsLoading}
        />
        <StatCard
          label="Unmatched / Duplicate AWBs"
          value={String((stats?.unmatchedLines ?? 0) + (stats?.duplicateLines ?? 0))}
          sub={`${stats?.unmatchedLines ?? 0} unmatched · ${stats?.duplicateLines ?? 0} duplicate`}
          color="#0891B2"
          loading={statsLoading}
        />
      </div>

      {/* ── Single navigation: these buttons ARE the section switcher, nothing duplicates them below ── */}
      <div>
        <div className="flex items-center gap-2 mb-2.5">
          <span className="w-1.5 h-1.5 rounded-full bg-[#c28e4e] shrink-0" />
          <span className="text-xs font-bold uppercase tracking-wider text-foreground">
            Billing Sections
          </span>
          <div className="flex-1 h-px bg-[#eadbc4]/90 dark:bg-[#38462b]" />
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
          {sections.map((s) => {
            const Icon = s.icon;
            const isActive = activeSection === s.key;
            return (
              <button
                key={s.key}
                type="button"
                className="w-full text-left p-0 border-none bg-transparent cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 focus-visible:ring-offset-1 rounded-xl"
                onClick={() => setActiveSection(s.key)}
              >
                <div
                  className={`group flex items-center gap-2.5 rounded-xl border px-3 py-2 text-xs sm:text-[13px] transition-all duration-150 ${
                    isActive
                      ? "border-primary bg-primary/[0.08] dark:bg-primary/[0.18] text-primary font-semibold shadow-xs ring-1 ring-primary/30 dark:ring-primary/40"
                      : "border-[#eadbc4]/90 dark:border-[#38462b] bg-[#fffdf9] dark:bg-background-elevated text-foreground font-medium hover:border-primary/40 dark:hover:border-primary/50 hover:bg-white dark:hover:bg-[#214452] shadow-[0_1px_2px_rgba(22,133,148,0.03)] dark:shadow-none hover:-translate-y-[1px] hover:shadow-[0_2px_6px_rgba(22,133,148,0.06)] dark:hover:shadow-[0_2px_6px_rgba(0,0,0,0.3)]"
                  }`}
                >
                  <div
                    className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 transition-colors ${
                      isActive
                        ? "bg-primary/15 dark:bg-primary/25 text-primary"
                        : "bg-[#efe7da] text-[#6e583d] dark:bg-[#2c3b20] dark:text-[#a8cf8d] group-hover:bg-primary/10 dark:group-hover:bg-primary/20 group-hover:text-primary"
                    }`}
                  >
                    <Icon size={13} strokeWidth={isActive ? 2.4 : 2} />
                  </div>
                  <span className="truncate">{s.label}</span>
                </div>
              </button>
            );
          })}
          {externalLinks.map((l) => {
            const Icon = l.icon;
            return (
              <Link
                key={l.label}
                to={l.to}
                className="no-underline focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 focus-visible:ring-offset-1 rounded-xl block"
              >
                <div className="group flex items-center gap-2.5 rounded-xl border border-[#eadbc4]/90 dark:border-[#38462b] bg-[#fffdf9] dark:bg-background-elevated px-3 py-2 text-xs sm:text-[13px] font-medium text-foreground hover:border-primary/40 dark:hover:border-primary/50 hover:bg-white dark:hover:bg-[#214452] shadow-[0_1px_2px_rgba(22,133,148,0.03)] dark:shadow-none hover:-translate-y-[1px] hover:shadow-[0_2px_6px_rgba(22,133,148,0.06)] dark:hover:shadow-[0_2px_6px_rgba(0,0,0,0.3)] transition-all">
                  <div className="w-6 h-6 rounded-lg bg-[#efe7da] text-[#6e583d] dark:bg-[#2c3b20] dark:text-[#a8cf8d] flex items-center justify-center shrink-0 group-hover:bg-primary/10 dark:group-hover:bg-primary/20 group-hover:text-primary transition-colors">
                    <Icon size={13} strokeWidth={2} />
                  </div>
                  <span className="truncate">{l.label}</span>
                </div>
              </Link>
            );
          })}
        </div>
      </div>

      <div className="rounded-2xl border border-[#eadbc4]/90 dark:border-[#38462b] bg-[#fffdf9]/50 dark:bg-background-elevated p-4">
        <h3 className="text-sm font-semibold text-foreground mb-3">{sections.find((s) => s.key === activeSection)?.label}</h3>
        {panel}
      </div>
    </div>
  );
}
