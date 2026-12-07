import { Link } from "react-router-dom";
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Clock,
  FileBarChart2,
  GitMerge,
  History,
  IndianRupee,
  Package,
  Truck,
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

function SectionTile({ icon: Icon, label, path, color = "#168594" }: { icon: LucideIcon; label: string; path?: string; color?: string }) {
  const body = (
    <div
      className="flex items-center gap-3 px-3 py-2.5 rounded-lg border border-border transition-all"
      style={path ? { backgroundColor: `${color}08` } : undefined}
    >
      <div
        className="w-7 h-7 rounded-md flex items-center justify-center shrink-0"
        style={{ backgroundColor: `${color}18`, border: `1px solid ${color}30` }}
      >
        <Icon size={14} style={{ color }} />
      </div>
      <span className="text-sm font-medium text-foreground flex-1 truncate">{label}</span>
      {path ? (
        <ChevronRight size={14} className="text-muted shrink-0" />
      ) : (
        <span className="shrink-0 rounded-full bg-surface-muted px-1.5 py-0.5 text-[9px] font-medium text-muted">Soon</span>
      )}
    </div>
  );
  return path ? (
    <Link to={path} className="block no-underline hover:opacity-80 transition-opacity">
      {body}
    </Link>
  ) : (
    <div className="opacity-50 cursor-not-allowed" aria-disabled="true">{body}</div>
  );
}

const COLOR = "#8B5CF6";

const RECEIPT_SECTIONS = [
  { icon: FileBarChart2, label: "Courier Invoice Upload", path: "/seller-cod/courier-invoice" },
  { icon: GitMerge, label: "Bank Matching" },
  { icon: Package, label: "Courier Account Ledger", path: "/seller-cod/courier-ledger" },
  { icon: Clock, label: "Pending Remittances", path: "/cod-remittance?status=pending" },
  { icon: AlertCircle, label: "Receipt Exceptions" },
  { icon: History, label: "Receipt History" },
];

export default function CourierCodReceiptsPage() {
  const { data: stats, isLoading } = useCodRemittanceStats();
  const codSettled = stats ? (stats.totalCredited ?? 0) + (stats.totalBankSettled ?? 0) : 0;

  return (
    <div className="space-y-6">
      <Link to="/seller-cod" className="inline-flex items-center gap-1 text-xs text-muted hover:text-foreground transition-colors no-underline">
        <ChevronLeft size={13} />
        Seller COD
      </Link>

      <PageHeader
        icon={Truck}
        card={false}
        title="Courier COD Receipts"
        subtitle="Track COD collected by courier partners and bank remittances"
      />

      <div className="grid grid-cols-2 gap-3">
        <StatCard
          label="COD Settled to Sellers"
          value={stats ? formatCurrency(codSettled) : "—"}
          icon={Wallet}
          color={COLOR}
          loading={isLoading}
        />
        <StatCard
          label="Credited to Wallets"
          value={stats ? formatCurrency(stats.totalCredited) : "—"}
          icon={IndianRupee}
          color="#10B981"
          loading={isLoading}
        />
        <StatCard
          label="COD Pending (Sellers)"
          value={stats ? formatCurrency(stats.totalPending) : "—"}
          icon={Clock}
          color="#F59E0B"
          loading={isLoading}
        />
        <StatCard
          label="Settled via Bank"
          value={stats ? formatCurrency(stats.totalBankSettled ?? 0) : "—"}
          icon={Truck}
          color="#3B82F6"
          loading={isLoading}
        />
      </div>

      <div>
        <h2 className="text-xs font-semibold text-muted uppercase tracking-wider mb-3">Receipt Management</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {RECEIPT_SECTIONS.map((s) => (
            <SectionTile key={s.label} icon={s.icon} label={s.label} path={s.path} color={COLOR} />
          ))}
        </div>
      </div>
    </div>
  );
}
