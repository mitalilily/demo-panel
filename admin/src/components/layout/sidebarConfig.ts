import {
  AlertTriangle,
  Bell,
  BookOpen,
  Calculator,
  ClipboardList,
  Coins,
  CreditCard,
  Gift,
  HelpCircle,
  LayoutDashboard,
  MapPin,
  PackageOpen,
  PenSquare,
  PenTool,
  Receipt,
  Search,
  ShieldCheck,
  Scale,
  Star,
  Truck,
  Undo2,
  UserCircle2,
  UserCog,
  Users,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import { PERMISSIONS } from "@/features/admin-staff/permissions";

export interface NavItem {
  label: string;
  path: string;
  icon: LucideIcon;
  /** When set, only users with this role see the entry. Default: visible to all admins. */
  requiresRole?: "superadmin";
  /** When set, only users with this permission see the entry (superadmins always do). */
  requiresPermission?: string;
}

export interface NavGroup {
  label: string;
  icon: LucideIcon;
  items: NavItem[];
  /** When set, only users with this role see the group. */
  requiresRole?: "superadmin";
}

export type SidebarEntry = NavItem | NavGroup;

function isGroup(entry: SidebarEntry): entry is NavGroup {
  return "items" in entry;
}

export { isGroup };

/**
 * Sidebar groups, organized by user task instead of internal data model.
 *
 * Sequence runs from "most-frequent daily work" to "rare admin / setup":
 *   1. Dashboard          — first thing they see
 *   2. Order Management   — day-to-day order work (Orders, NDR, RTO, Tracking)
 *   3. Sellers            — managing seller accounts (Sellers, Plans*, Team Members*)
 *   4. Support            — tickets (sits with seller-facing daily work)
 *   5. Finance            — money flows (Invoices, COD Remittance, Wallet)
 *   6. Insights           — Reports, Activity Log*
 *   7. Tools              — utilities (Rate Calculator)
 *   8. Configuration*     — platform setup (couriers, pricing, plans, serviceability)
 *   9. Marketing*         — Blogs
 *   10. Settings          — Account / Notifications
 *
 * Items marked * are superadmin-only.
 */
export const sidebarConfig: SidebarEntry[] = [
  { label: "Dashboard", path: "/", icon: LayoutDashboard },
  { label: "Billing", path: "/billing", icon: Receipt },
  {
    label: "Operational Reports",
    icon: BookOpen,
    items: [
      {
        label: "User Wise Report",
        path: "/reports?report=user_wise",
        icon: Users,
        requiresPermission: PERMISSIONS.REPORT_PREVIEW,
      },
      {
        label: "Shipping Summary",
        path: "/reports?report=shipping_summary",
        icon: Truck,
        requiresPermission: PERMISSIONS.REPORT_PREVIEW,
      },
      {
        label: "Recharge History",
        path: "/reports?report=recharge_history",
        icon: CreditCard,
        requiresPermission: PERMISSIONS.WALLET_VIEW_TRANSACTIONS,
      },
      {
        label: "Shipping Charges",
        path: "/reports?report=shipping_charges",
        icon: Receipt,
        requiresPermission: PERMISSIONS.DASHBOARD_VIEW_FINANCIALS,
      },
      {
        label: "Billing Invoice Report",
        path: "/reports?report=billing_invoices",
        icon: Receipt,
        requiresPermission: PERMISSIONS.INVOICE_VIEW,
      },
    ],
  },

  {
    label: "Order Management",
    icon: PackageOpen,
    items: [
      { label: "Orders", path: "/orders", icon: PackageOpen },
      {
        label: "Create Shipment",
        path: "/orders/create",
        icon: PackageOpen,
        requiresPermission: PERMISSIONS.ORDER_BOOK,
      },
      {
        label: "Bulk Booking",
        path: "/orders/bulk-create",
        icon: ClipboardList,
        requiresPermission: PERMISSIONS.ORDER_BOOK,
      },
      { label: "Recipients", path: "/recipients", icon: Users },
      { label: "Warehouses", path: "/warehouses", icon: MapPin },
      { label: "Pickup Requests", path: "/pickup-requests", icon: Truck },
      {
        label: "Weight Freezes",
        path: "/weight-freezes",
        icon: Scale,
        requiresPermission: PERMISSIONS.WEIGHT_DISCREPANCY_MANAGE,
      },
      {
        label: "International",
        path: "/international",
        icon: Truck,
        requiresPermission: PERMISSIONS.INTERNATIONAL_MANAGE,
      },
      {
        label: "Failed Deliveries (NDR)",
        path: "/ops/ndr",
        icon: AlertTriangle,
      },
      { label: "Returns (RTO)", path: "/ops/rto", icon: Undo2 },
      { label: "Order Tracking", path: "/order-tracking", icon: Search },
    ],
  },

  {
    label: "Sellers",
    icon: Users,
    items: [
      { label: "Sellers", path: "/users-management", icon: Users },
      {
        label: "Plans",
        path: "/plans",
        icon: Star,
        requiresRole: "superadmin",
      },
      {
        label: "Team Members",
        path: "/team-members",
        icon: UserCog,
        requiresRole: "superadmin",
      },
      {
        label: "Staff Roles",
        path: "/staff-roles",
        icon: ShieldCheck,
        requiresRole: "superadmin",
      },
    ],
  },

  {
    label: "Referrals",
    path: "/referrals",
    icon: Gift,
    requiresRole: "superadmin",
  },

  { label: "Support", path: "/support-tickets", icon: HelpCircle },
  {
    label: "Recharge Requests",
    path: "/recharge-requests",
    icon: CreditCard,
    requiresPermission: PERMISSIONS.WALLET_VIEW,
  },
  {
    label: "Contact Enquiries",
    path: "/contact-enquiries",
    icon: BookOpen,
    requiresRole: "superadmin",
  },
  {
    label: "Courier Brands",
    path: "/courier-brands",
    icon: Truck,
    requiresRole: "superadmin",
  },
  {
    label: "Operational Settings",
    path: "/operational-settings",
    icon: Wrench,
    requiresRole: "superadmin",
  },
  {
    label: "Webhook Delivery",
    path: "/webhooks",
    icon: Wrench,
    requiresPermission: PERMISSIONS.WEBHOOK_MANAGE,
  },

  {
    label: "Finance",
    icon: Receipt,
    items: [
      {
        label: "Finance Dashboard",
        path: "/finance",
        icon: LayoutDashboard,
        requiresRole: "superadmin",
      },
      { label: "Invoices", path: "/billing-invoices", icon: Receipt },
      { label: "COD Remittance", path: "/cod-remittance", icon: Coins },
      { label: "Prepaid Credit", path: "/credit-billing", icon: CreditCard },
      { label: "Wallet", path: "/wallet", icon: Coins },
    ],
  },

  {
    label: "Reconciliation",
    icon: Scale,
    items: [
      {
        label: "Weight Discrepancies",
        path: "/weight-reconciliation",
        icon: Scale,
      },
      {
        label: "Courier A/R",
        path: "/courier-ar",
        icon: Receipt,
        requiresPermission: PERMISSIONS.COURIER_AR_MANAGE,
      },
    ],
  },

  {
    label: "Insights",
    icon: ClipboardList,
    items: [
      { label: "Reports", path: "/reports", icon: ClipboardList },
      {
        label: "Activity Log",
        path: "/activity-log",
        icon: ShieldCheck,
        requiresRole: "superadmin",
      },
    ],
  },

  {
    label: "Tools",
    icon: Calculator,
    items: [
      { label: "Rate Calculator", path: "/rate-calculator", icon: Calculator },
    ],
  },

  {
    label: "Configuration",
    icon: Wrench,
    requiresRole: "superadmin",
    items: [
      { label: "Couriers", path: "/couriers", icon: Truck },
      { label: "Service Providers", path: "/service-providers", icon: Wrench },
      { label: "Serviceability", path: "/serviceability", icon: MapPin },
      // { label: "Manual Serviceability", path: "/manual-serviceability", icon: Route },
      { label: "B2C Pricing", path: "/pricing/b2c", icon: CreditCard },
      { label: "B2B Pricing", path: "/pricing/b2b", icon: CreditCard },
    ],
  },

  {
    label: "Marketing",
    icon: PenTool,
    requiresRole: "superadmin",
    items: [
      { label: "All Blogs", path: "/blogs", icon: BookOpen },
      { label: "Create Blog", path: "/create-blog", icon: PenSquare },
    ],
  },

  {
    label: "Settings",
    icon: UserCircle2,
    items: [
      { label: "My Account", path: "/account", icon: UserCircle2 },
      { label: "Notifications", path: "/notifications", icon: Bell },
      {
        label: "Notification Settings",
        path: "/notifications/settings",
        icon: Wrench,
      },
    ],
  },
];

const referenceOrder = [
  { label: "Dashboard", paths: ["/"] },
  {
    label: "Shipment Booking",
    paths: [
      "/orders",
      "/orders/create",
      "/orders/bulk-create",
      "/ops/ndr",
      "/ops/rto",
      "/weight-reconciliation",
      "/weight-freezes",
    ],
    icon: PackageOpen,
  },
  {
    label: "Rate Card",
    paths: [
      "/couriers",
      "/service-providers",
      "/courier-brands",
      "/serviceability",
      "/pricing/b2c",
      "/pricing/b2b",
    ],
    icon: Truck,
  },
  {
    label: "Billing & Remittance",
    paths: [
      "/billing",
      "/billing-invoices",
      "/cod-remittance",
      "/credit-billing",
      "/wallet",
      "/courier-billing",
    ],
    icon: Receipt,
  },
  { label: "Recipient / Customer", paths: ["/recipients"] },
  {
    label: "Seller Onboarding",
    paths: ["/users-management", "/plans", "/referrals"],
    icon: Users,
  },
  {
    label: "Staff Management",
    paths: ["/staff-roles", "/team-members"],
    icon: UserCog,
  },
  { label: "Warehouse", paths: ["/warehouses"] },
  { label: "Pickup Request", paths: ["/pickup-requests"] },
  { label: "Contact Form Details", paths: ["/contact-enquiries"] },
  { label: "Ticket Request", paths: ["/support-tickets"] },
  { label: "Recharge Requests", paths: ["/recharge-requests"] },
  {
    label: "Report",
    paths: [
      "/reports",
      "/reports?report=user_wise",
      "/reports?report=shipping_summary",
      "/reports?report=recharge_history",
      "/reports?report=shipping_charges",
      "/reports?report=billing_invoices",
    ],
    icon: ClipboardList,
  },
  {
    label: "Setting",
    paths: [
      "/operational-settings",
      "/international",
      "/activity-log",
      "/webhooks",
      "/account",
      "/notifications",
      "/notifications/settings",
    ],
    icon: Wrench,
  },
];
function referenceNavigation(): SidebarEntry[] {
  const all = sidebarConfig.flatMap((entry) =>
    isGroup(entry) ? entry.items : [entry],
  );
  const used = new Set(referenceOrder.flatMap((entry) => entry.paths));
  const entries: SidebarEntry[] = referenceOrder.flatMap<SidebarEntry>((group) => {
    const items = group.paths
      .map((path) => all.find((item) => item.path === path))
      .filter((item): item is NavItem => !!item);
    if (!items.length) return [];
    return group.icon
      ? [{ label: group.label, icon: group.icon, items }]
      : [{ ...items[0], label: group.label }];
  });
  const remaining = all.filter((item) => !used.has(item.path));
  if (remaining.length)
    entries.push({
      label: "More Tools & Finance",
      icon: Calculator,
      items: remaining,
    });
  return entries;
}

/**
 * Filters the sidebar config for the current viewer's role. Pass `true` for
 * superadmin to see everything; otherwise restricted entries are hidden.
 */
export function visibleSidebarConfig(
  isSuperadmin: boolean,
  can: (permission: string) => boolean,
): SidebarEntry[] {
  const allowed = (entry: {
    requiresRole?: "superadmin";
    requiresPermission?: string;
  }) =>
    (!entry.requiresRole ||
      (entry.requiresRole === "superadmin" && isSuperadmin)) &&
    (!entry.requiresPermission || can(entry.requiresPermission));

  return (
    referenceNavigation()
      .filter(allowed)
      .map((entry) =>
        isGroup(entry)
          ? { ...entry, items: entry.items.filter(allowed) }
          : entry,
      )
      // A group whose items are all hidden disappears too
      .filter((entry) => !isGroup(entry) || entry.items.length > 0)
  );
}

/** Find the label of the currently active nav item */
export function getActiveLabel(pathname: string): string {
  for (const entry of sidebarConfig) {
    if (isGroup(entry)) {
      for (const item of entry.items) {
        if (pathname === item.path) return item.label;
      }
    } else {
      if (entry.path === "/" && pathname === "/") return entry.label;
      if (entry.path !== "/" && pathname.startsWith(entry.path))
        return entry.label;
    }
  }
  return "Dashboard";
}
