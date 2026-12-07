import { Link } from "react-router-dom";
import {
  BadgeCheck,
  Banknote,
  BarChart3,
  BookOpen,
  Building2,
  ChevronRight,
  FileText,
  HandCoins,
  Landmark,
  LayoutGrid,
  Percent,
  PieChart,
  Receipt,
  Scale,
  Settings,
  ShieldCheck,
  ShoppingCart,
  TrendingUp,
  Users,
  type LucideIcon,
} from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { PERMISSIONS } from "@/features/admin-staff/permissions";

interface Tile {
  title: string;
  subtitle: string;
  icon: LucideIcon;
  path?: string;
  requiresRole?: "superadmin";
  requiresPermission?: string;
}

interface Section {
  label: string;
  tiles: Tile[];
}

/* ─── Data ─── */

const SECTIONS: Section[] = [
  {
    label: "Seller Finance",
    tiles: [
      { title: "Seller COD", subtitle: "Collections & settlements", icon: Banknote, path: "/seller-cod" },
      { title: "Seller Invoices", subtitle: "Billing & GST", icon: FileText, path: "/billing-invoices" },
      { title: "Wallet Passbook", subtitle: "Balance & transactions", icon: BookOpen, path: "/wallet" },
      {
        title: "Seller-wise P&L",
        subtitle: "Revenue & profitability",
        icon: TrendingUp,
        path: "/seller-pnl",
        requiresRole: "superadmin",
      },
      { title: "Seller Advances", subtitle: "Advance recovery", icon: HandCoins, path: "/seller-cod/advances" },
      {
        title: "Seller Performance",
        subtitle: "Sales & growth",
        icon: BarChart3,
        path: "/seller-performance",
        requiresRole: "superadmin",
      },
    ],
  },
  {
    label: "Courier Finance",
    tiles: [
      {
        title: "Courier Billing",
        subtitle: "Courier partner invoices",
        icon: Receipt,
        path: "/courier-billing",
        requiresPermission: PERMISSIONS.COURIER_BILLING_MANAGE,
      },
      {
        title: "Courier A/R",
        subtitle: "Remittance statements & matching",
        icon: FileText,
        path: "/courier-ar",
        requiresPermission: PERMISSIONS.COURIER_AR_MANAGE,
      },
      {
        title: "Base Rate Master",
        subtitle: "Rates, FSC & GPs",
        icon: Percent,
        path: "/courier-costs",
        requiresRole: "superadmin",
      },
      { title: "Courier Reconciliation", subtitle: "AWB cost matching", icon: Scale },
      { title: "Rate Approvals", subtitle: "Margin authorization", icon: BadgeCheck },
    ],
  },
  {
    label: "Company Finance",
    tiles: [
      {
        title: "Office Expenses",
        subtitle: "Company expenditure",
        icon: Building2,
        path: "/expenses",
        requiresPermission: PERMISSIONS.EXPENSE_VIEW,
      },
      { title: "Salary & Payroll", subtitle: "Employee payments", icon: Users },
      { title: "Bank & Cash", subtitle: "Bank reconciliation", icon: Landmark },
      {
        title: "Sales & Purchases",
        subtitle: "Accounting records",
        icon: ShoppingCart,
        path: "/sales-purchases",
        requiresPermission: PERMISSIONS.SALES_PURCHASE_VIEW,
      },
      { title: "GST & TDS", subtitle: "Tax compliance", icon: FileText },
      { title: "Financial Reports", subtitle: "P&L and balance sheet", icon: PieChart },
    ],
  },
  {
    label: "Administration",
    tiles: [
      {
        title: "Roles & Permissions",
        subtitle: "Access control",
        icon: ShieldCheck,
        path: "/team-members",
        requiresRole: "superadmin",
      },
      { title: "Finance Settings", subtitle: "Configuration", icon: Settings },
    ],
  },
];

/* ─── Page ─── */

export default function FinanceDashboardPage() {
  const { isSuperadmin, can } = useAuth();
  const allowed = (t: Tile) =>
    (!t.requiresRole || isSuperadmin) && (!t.requiresPermission || can(t.requiresPermission));

  return (
    <div className="space-y-6">
      {/* Finance Title Card */}
      <div
        className="group flex items-center gap-3.5 rounded-xl border border-[#eadbc4]/90 dark:border-[#38462b] bg-[#fffdf9b0] dark:bg-background-elevated px-4 py-2.5 sm:px-5  shadow-[0_1px_3px_0_rgba(22,133,148,0.05)] transition-all duration-200"
      >
        {/* Icon Badge */}
        <div
          className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 bg-[#d8e2cb] text-[#3c4e2e] dark:bg-[#2c3b20] dark:text-[#a8cf8d] transition-transform duration-200 group-hover:scale-105"
        >
          <LayoutGrid size={19} strokeWidth={2} />
        </div>

        {/* Text */}
        <div className="min-w-0 flex-1">
          <h1 className="text-base sm:text-lg font-bold text-foreground leading-snug truncate">
            Finance
          </h1>
          <p className="text-xs sm:text-sm text-muted mt-0.5 leading-snug">
            Seller, courier and company finance in one place
          </p>
        </div>
      </div>

      <div className="space-y-6">
        {SECTIONS.map((section) => {
          const tiles = section.tiles.filter(allowed);
          if (tiles.length === 0) return null;

          return (
            <section key={section.label}>
              {/* Section label with dot bullet and divider */}
              <div className="flex items-center gap-2 mb-3">
                <span className="w-1.5 h-1.5 rounded-full bg-[#c28e4e] shrink-0" />
                <span className="text-xs font-bold uppercase tracking-wider text-foreground">
                  {section.label}
                </span>
                <div className="flex-1 h-px bg-[#eadbc4]/90 dark:bg-border-light" />
              </div>

              {/* Cards grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {tiles.map((tile, index) => (
                  <FinanceTile key={tile.title} tile={tile} index={index} />
                ))}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}

function FinanceTile({ tile, index }: { tile: Tile; index: number }) {
  const { icon: Icon, title, subtitle, path } = tile;
  const isTan = index % 2 === 1;

  const inner = (
    <div
      className={`group flex items-center justify-between gap-3.5 rounded-xl border border-[#eadbc4]/90 dark:border-[#38462b] bg-[#fffdf9b0] dark:bg-background-elevated px-4 py-2.5 transition-all duration-200 shadow-[0_1px_3px_0_rgba(22,133,148,0.05)] ${path
          ? "cursor-pointer hover:-translate-y-0.5 hover:shadow-md hover:border-primary/40"
          : "cursor-not-allowed"
        }`}
    >
      {/* Icon badge */}
      <div
        className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 transition-transform duration-200 ${path ? "group-hover:scale-105" : ""
          } ${isTan
            ? "bg-[#ead8bc] text-[#57201a] dark:bg-[#3d2e1c] dark:text-[#dfad73]"
            : "bg-[#d8e2cb] text-[#1e3011] dark:bg-[#2c3b20] dark:text-[#a8cf8d]"
          }`}
      >
        <Icon size={17} strokeWidth={2} />
      </div>

      {/* Text */}
      <div className="min-w-0 flex-1">
        <div className="text-sm font-bold text-foreground leading-snug truncate">
          {title}
        </div>
        <div className="text-xs text-muted truncate mt-0.5 leading-snug">
          {subtitle}
        </div>
      </div>

      {/* Right chevron circle — only for live pages */}
      {path && (
        <div className="w-6 h-6 rounded-full flex items-center justify-center shrink-0 bg-[#efe1c5] text-[#876346] dark:bg-[#342a1e] dark:text-[#c4a984] transition-transform duration-200 group-hover:translate-x-0.5">
          <ChevronRight size={13} strokeWidth={2.4} />
        </div>
      )}
    </div>
  );

  if (path) {
    return (
      <Link
        to={path}
        state={{ from: "finance" }}
        className="block no-underline rounded-2xl focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 focus-visible:ring-offset-1"
      >
        {inner}
      </Link>
    );
  }

  return (
    <div className="opacity-50 cursor-not-allowed select-none" aria-disabled="true">
      {inner}
    </div>
  );
}
