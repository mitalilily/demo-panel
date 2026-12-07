import { useState } from "react";
import { Link } from "react-router-dom";
import { DatePicker } from "antd";
import type { RangePickerProps } from "antd/es/date-picker";
import dayjs from "dayjs";
import {
  Banknote,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  FileBarChart2,
  HandCoins,
  IndianRupee,
  LayoutDashboard,
  RefreshCw,
  Scale,
  Truck,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import PageHeader from "@/components/common/PageHeader";
import { useCodRemittanceStats } from "@/features/cod-remittance/queries";
import { useCourierArStats } from "@/features/courier-ar/queries";
import { formatCurrency } from "@/lib/utils";

const { RangePicker } = DatePicker;

// ── Stat card (same visual language as Admin Dashboard & Seller Performance) ──
function CodStatCard({
  label,
  value,
  icon: Icon,
  color,
  loading,
  tooltip,
  sub,
}: {
  label: string;
  value: string;
  icon: LucideIcon;
  color: string;
  loading?: boolean;
  tooltip?: string;
  sub?: string;
}) {
  const dotGrid = `radial-gradient(circle, ${color}28 1.2px, transparent 1.2px)`;
  return (
    <div
      className="group relative rounded-xl border border-border overflow-hidden transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md"
      style={{ backgroundColor: `${color}09`, boxShadow: `0 2px 10px ${color}18, 0 1px 3px ${color}10` }}
      title={tooltip}
    >
      {/* Top accent line */}
      <div className="absolute top-0 left-0 right-0 h-[2px]" style={{ backgroundColor: color }} />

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
            className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0 transition-transform duration-200 group-hover:scale-105"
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

// ── Section tile (navigation grid) ──
function SectionTile({
  icon: Icon,
  label,
  path,
  index,
}: {
  icon: LucideIcon;
  label: string;
  path?: string;
  index: number;
}) {
  const isTan = (Math.floor(index / 2) + (index % 2)) % 2 === 1;

  const body = (
    <div
      className={`group flex items-center justify-between gap-3.5 rounded-xl border border-[#eadbc4]/90 dark:border-[#38462b] bg-[#fffdf9b0] dark:bg-background-elevated px-4 py-2.5 transition-all duration-100 shadow-[0_1px_3px_0_rgba(22,133,148,0.05)] ${
        path
          ? "cursor-pointer hover:-translate-y-0.5 hover:shadow-md hover:border-primary/40"
          : "cursor-not-allowed"
      }`}

    >
      <div
        className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 transition-transform duration-200 ${
          path ? "group-hover:scale-105" : ""
        } ${
          isTan
            ? "bg-[#ead8bc] text-[#57201a] dark:bg-[#3d2e1c] dark:text-[#dfad73]"
            : "bg-[#d8e2cb] text-[#1e3011] dark:bg-[#2c3b20] dark:text-[#a8cf8d]"
        }`}

      >
        <Icon size={13} strokeWidth={2} />
      </div>
      {/* Text */}
      <div className="min-w-0 flex-1">
        <span className="text-sm font-bold text-foreground leading-snug truncate block">
          {label}
        </span>
      </div>
      {path ? (
        <div className="w-6 h-6 rounded-full flex items-center justify-center shrink-0 bg-[#efe1c5] text-[#876346] dark:bg-[#342a1e] dark:text-[#c4a984] transition-transform duration-200 group-hover:translate-x-0.5">
          <ChevronRight size={13} strokeWidth={2.4} />
        </div>
      ) : (
        <span className="shrink-0 rounded-full bg-[#efe1c5]/60 dark:bg-[#342a1e] px-2 py-0.5 text-xs font-medium text-muted">Soon</span>
      )}
    </div>
  );
  return path ? (
    <Link
      to={path}
      state={{ from: "seller-cod" }}
      className="block no-underline rounded-2xl focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 focus-visible:ring-offset-1"
    >
      {body}
    </Link>
  ) : (
    <div className="opacity-50 cursor-not-allowed select-none" aria-disabled="true">
      {body}
    </div>
  );
}

const SECTIONS = [
  { icon: LayoutDashboard, label: "COD Overview", path: "/seller-cod/overview" },
  { icon: BookOpen, label: "Seller COD Ledger", path: "/seller-cod/ledger" },
  { icon: Truck, label: "Courier COD Receipts", path: "/seller-cod/courier-receipts" },
  { icon: Wallet, label: "COD Settlement", path: "/cod-remittance" },
  { icon: HandCoins, label: "Seller Advances", path: "/seller-cod/advances" },
  { icon: RefreshCw, label: "Wallet Recovery" },
  { icon: Scale, label: "COD Reconciliation" },
  { icon: FileBarChart2, label: "COD Reports" },
];



export default function SellerCodPage() {
  const [dateRange, setDateRange] = useState<{ dateFrom?: string; dateTo?: string }>({});

  const { data: stats, isLoading } = useCodRemittanceStats();
  const { data: arData, isLoading: arLoading } = useCourierArStats(
    dateRange.dateFrom || dateRange.dateTo ? dateRange : undefined,
  );

  function handleDateChange(dates: Parameters<NonNullable<RangePickerProps["onChange"]>>[0]) {
    if (!dates || !dates[0] || !dates[1]) {
      setDateRange({});
    } else {
      setDateRange({
        dateFrom: dates[0].startOf("day").toISOString(),
        dateTo: dates[1].endOf("day").toISOString(),
      });
    }
  }

  const codSettled = stats ? (stats.totalCredited ?? 0) + (stats.totalBankSettled ?? 0) : 0;

  return (
    <div className="space-y-6">
      <Link to="/finance" className="inline-flex items-center gap-1 text-xs text-muted hover:text-foreground transition-colors no-underline">
          <ChevronLeft size={13} />
          Finance
        </Link>

        {/* ── Title and Courier Date Range Filter (Like Admin Dashboard) ── */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <PageHeader
            card={false}
            icon={Banknote}
            title="Seller COD"
            subtitle="Track COD collections, remittances and settlements"
          />

          <div className="flex items-center gap-2 flex-wrap self-start sm:self-auto">
            <RangePicker
              onChange={handleDateChange}
              disabledDate={(d) => d.isAfter(dayjs())}
              allowClear
              presets={[
                { label: "Last 30 days", value: [dayjs().subtract(30, "day"), dayjs()] },
                { label: "Last 90 days", value: [dayjs().subtract(90, "day"), dayjs()] },
                { label: "Last 6 months", value: [dayjs().subtract(6, "month"), dayjs()] },
                { label: "This year", value: [dayjs().startOf("year"), dayjs()] },
              ]}
            />
            {(dateRange.dateFrom || dateRange.dateTo) && (
              <span className="inline-flex items-center rounded-full bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary">
                Filtered
              </span>
            )}
          </div>
        </div>


      {/* ── Summary stats ── */}
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
        <CodStatCard
          label="Courier COD Pending"
          value={arData ? formatCurrency(arData.stats.courierCodPending) : "—"}
          icon={Truck}
          color="#168594"
          loading={arLoading}
          tooltip="Money couriers collected from customers but not yet transferred to DEMO_PANEL"
        />
        <CodStatCard
          label="COD Received"
          value={arData ? formatCurrency(arData.stats.codReceived) : "—"}
          icon={Banknote}
          color="#3B82F6"
          loading={arLoading}
          tooltip="Total money received by DEMO_PANEL from courier partners, matched with bank credits"
        />
        <CodStatCard
          label="Seller COD Payable"
          value={stats ? formatCurrency(stats.totalPending) : "—"}
          icon={IndianRupee}
          color="#10B981"
          loading={isLoading}
        />
        <CodStatCard
          label="COD Settled"
          value={stats ? formatCurrency(codSettled) : "—"}
          icon={Wallet}
          color="#F59E0B"
          loading={isLoading}
        />
      </div>

      {/* ── Section navigation ── */}
      <div>
        <div className="flex items-center gap-2 mb-3">
          <span className="w-1.5 h-1.5 rounded-full bg-[#c28e4e] shrink-0" />
          <span className="text-xs font-bold uppercase tracking-wider text-foreground">
            Seller COD Sections
          </span>
          <div className="flex-1 h-px bg-[#eadbc4]/90 dark:bg-border-light" />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {SECTIONS.map((s, index) => (
            <SectionTile key={s.label} icon={s.icon} label={s.label} path={s.path} index={index} />
          ))}
        </div>
      </div>
    </div>
  );
}
