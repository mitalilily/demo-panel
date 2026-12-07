import { Link } from "react-router-dom";
import {
  Banknote,
  ChevronLeft,
  IndianRupee,
  LayoutDashboard,
  MinusCircle,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import PageHeader from "@/components/common/PageHeader";
import { useCodRemittanceStats } from "@/features/cod-remittance/queries";
import { formatCurrency } from "@/lib/utils";

function StatCard({
  label,
  value,
  icon: Icon,
  color,
  loading,
  sub,
}: {
  label: string;
  value: string;
  icon: LucideIcon;
  color: string;
  loading?: boolean;
  sub?: string;
}) {
  const dotGrid = `radial-gradient(circle, ${color}28 1.2px, transparent 1.2px)`;
  return (
    <div
      className="group relative rounded-xl border border-border overflow-hidden transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md"
      style={{ backgroundColor: `${color}09`, boxShadow: `0 2px 10px ${color}18, 0 1px 3px ${color}10` }}
    >
      {/* Top accent line */}
      <div className="absolute top-0 left-0 right-0 h-[3px]" style={{ backgroundColor: color }} />

      {/* Left dot-grid fade */}
      <div
        className="absolute left-0 top-0 bottom-0 w-20 pointer-events-none"
        style={{
          backgroundImage: dotGrid,
          backgroundSize: "10px 10px",
          WebkitMaskImage: "linear-gradient(to right, rgba(0,0,0,0.7) 0%, transparent 100%)",
          maskImage: "linear-gradient(to right, rgba(0,0,0,0.7) 0%, transparent 100%)",
        }}
      />

      {/* Right dot-grid fade */}
      <div
        className="absolute right-0 top-0 bottom-0 w-20 pointer-events-none"
        style={{
          backgroundImage: dotGrid,
          backgroundSize: "10px 10px",
          WebkitMaskImage: "linear-gradient(to left, rgba(0,0,0,0.7) 0%, transparent 100%)",
          maskImage: "linear-gradient(to left, rgba(0,0,0,0.7) 0%, transparent 100%)",
        }}
      />

      {/* Content */}
      <div className="relative px-4 pt-4 pb-3">
        <div className="flex items-start justify-between gap-3">
          <p className="text-xs text-muted leading-none">{label}</p>
          <div
            className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 transition-transform duration-200 group-hover:scale-105"
            style={{ backgroundColor: `${color}18`, border: `1.5px solid ${color}35` }}
          >
            <Icon size={16} style={{ color }} />
          </div>
        </div>
        {loading ? (
          <div className="h-6 w-24 mt-2 rounded skeleton" />
        ) : (
          <div className="text-xl sm:text-2xl font-bold text-foreground leading-none mt-2">{value}</div>
        )}
        {sub && (
          <p className="text-xs text-muted leading-snug mt-1.5 truncate" title={sub}>
            {sub}
          </p>
        )}
      </div>
    </div>
  );
}

export default function CodOverviewPage() {
  const { data: stats, isLoading } = useCodRemittanceStats();
  const codSettled = stats ? (stats.totalCredited ?? 0) + (stats.totalBankSettled ?? 0) : 0;

  return (
    <div className="space-y-6">
      <Link to="/seller-cod" className="inline-flex items-center gap-1 text-xs text-muted hover:text-foreground transition-colors no-underline">
        <ChevronLeft size={13} />
        Seller COD
      </Link>

      <PageHeader
        card={false}
        icon={LayoutDashboard}
        title="COD Overview"
        subtitle="Platform-wide COD collection and settlement summary"
      />

      <div className="grid grid-cols-2 xl:grid-cols-3 gap-3">
        <StatCard
          label="Seller COD Payable"
          value={stats ? formatCurrency(stats.totalPending) : "—"}
          icon={IndianRupee}
          color="#168594"
          loading={isLoading}
        />
        <StatCard
          label="COD Settled (Wallet)"
          value={stats ? formatCurrency(stats.totalCredited) : "—"}
          icon={Wallet}
          color="#10B981"
          loading={isLoading}
        />
        <StatCard
          label="Settled via Bank"
          value={stats ? formatCurrency(stats.totalBankSettled ?? 0) : "—"}
          icon={Banknote}
          color="#3B82F6"
          loading={isLoading}
        />
        <StatCard
          label="Total COD Settled"
          value={stats ? formatCurrency(codSettled) : "—"}
          icon={Wallet}
          color="#8B5CF6"
          loading={isLoading}
        />
        <StatCard
          label="Today Credited"
          value={stats ? formatCurrency(stats.todayCredited) : "—"}
          icon={IndianRupee}
          color="#F59E0B"
          loading={isLoading}
        />
        <StatCard
          label="Approved Deductions"
          value="—"
          icon={MinusCircle}
          color="#EF4444"
          loading={false}
        />
      </div>

      <div className="rounded-xl border border-border bg-background-elevated p-4">
        <p className="text-xs text-muted">
          Courier COD Pending and Unmatched Bank Credits will be available once courier receipt tracking is enabled.
        </p>
      </div>
    </div>
  );
}
