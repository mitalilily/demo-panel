import {
  AlertTriangle,
  Banknote,
  BookCheck,
  ClipboardList,
  CreditCard,
  FileText,
  History,
  IndianRupee,
  KeyRound,
  LayoutDashboard,
  LifeBuoy,
  Package,
  ReceiptIndianRupee,
  ShieldCheck,
  Star,
  Truck,
  UserCog,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { getPermissionDef } from "@/features/admin-staff/permissions";

/**
 * Visual category for an action. Drives the icon, ring color, and the
 * "Category" filter pill on the page.
 *
 * The category is resolved from the `action` string prefix (e.g. `wallet.adjust`
 * → `wallet`). Anything we don't recognise falls back to "system".
 */
export type ActionCategory =
  | "orders"
  | "wallet"
  | "kyc"
  | "bank"
  | "cod"
  | "invoice"
  | "support"
  | "seller"
  | "pricing"
  | "report"
  | "dashboard"
  | "expense"
  | "staff"
  | "presets"
  | "system";

export interface CategoryDef {
  key: ActionCategory;
  label: string;
  icon: LucideIcon;
  /** Tailwind text color for the icon */
  iconColor: string;
  /** Tailwind background for the icon ring */
  bgClass: string;
  /** Server-side action prefix used for filtering ("wallet." → all wallet.* actions) */
  prefix: string;
}

export const CATEGORY_DEFS: Record<ActionCategory, CategoryDef> = {
  orders: {
    key: "orders",
    label: "Orders",
    icon: Package,
    iconColor: "text-sky-600 dark:text-sky-400",
    bgClass: "bg-sky-500/10",
    prefix: "order.",
  },
  wallet: {
    key: "wallet",
    label: "Wallet",
    icon: Wallet,
    iconColor: "text-emerald-600 dark:text-emerald-400",
    bgClass: "bg-emerald-500/10",
    prefix: "wallet.",
  },
  kyc: {
    key: "kyc",
    label: "KYC",
    icon: BookCheck,
    iconColor: "text-violet-600 dark:text-violet-400",
    bgClass: "bg-violet-500/10",
    prefix: "kyc.",
  },
  bank: {
    key: "bank",
    label: "Bank Accounts",
    icon: Banknote,
    iconColor: "text-amber-600 dark:text-amber-400",
    bgClass: "bg-amber-500/10",
    prefix: "bankaccount.",
  },
  cod: {
    key: "cod",
    label: "COD Remittance",
    icon: CreditCard,
    iconColor: "text-teal-600 dark:text-teal-400",
    bgClass: "bg-teal-500/10",
    prefix: "codremittance.",
  },
  invoice: {
    key: "invoice",
    label: "Invoices",
    icon: FileText,
    iconColor: "text-indigo-600 dark:text-indigo-400",
    bgClass: "bg-indigo-500/10",
    prefix: "invoice.",
  },
  support: {
    key: "support",
    label: "Support",
    icon: LifeBuoy,
    iconColor: "text-rose-600 dark:text-rose-400",
    bgClass: "bg-rose-500/10",
    prefix: "supportticket.",
  },
  seller: {
    key: "seller",
    label: "Sellers",
    icon: Users,
    iconColor: "text-fuchsia-600 dark:text-fuchsia-400",
    bgClass: "bg-fuchsia-500/10",
    prefix: "seller.",
  },
  pricing: {
    key: "pricing",
    label: "Custom Pricing",
    icon: IndianRupee,
    iconColor: "text-lime-600 dark:text-lime-400",
    bgClass: "bg-lime-500/10",
    prefix: "sellerpricing.",
  },
  report: {
    key: "report",
    label: "Reports",
    icon: ClipboardList,
    iconColor: "text-cyan-600 dark:text-cyan-400",
    bgClass: "bg-cyan-500/10",
    prefix: "report.",
  },
  dashboard: {
    key: "dashboard",
    label: "Dashboard",
    icon: LayoutDashboard,
    iconColor: "text-orange-600 dark:text-orange-400",
    bgClass: "bg-orange-500/10",
    prefix: "dashboard.",
  },
  expense: {
    key: "expense",
    label: "Expenses",
    icon: ReceiptIndianRupee,
    iconColor: "text-red-600 dark:text-red-400",
    bgClass: "bg-red-500/10",
    prefix: "expense.",
  },
  staff: {
    key: "staff",
    label: "Team Members",
    icon: UserCog,
    iconColor: "text-blue-600 dark:text-blue-400",
    bgClass: "bg-blue-500/10",
    prefix: "staff.",
  },
  presets: {
    key: "presets",
    label: "Role Presets",
    icon: Star,
    iconColor: "text-yellow-600 dark:text-yellow-400",
    bgClass: "bg-yellow-500/10",
    prefix: "presets.",
  },
  system: {
    key: "system",
    label: "System",
    icon: History,
    iconColor: "text-foreground",
    bgClass: "bg-primary/10",
    prefix: "",
  },
};

/** Order shown in the category filter dropdown. */
export const CATEGORY_ORDER: ActionCategory[] = [
  "orders",
  "seller",
  "pricing",
  "wallet",
  "invoice",
  "cod",
  "kyc",
  "bank",
  "support",
  "staff",
  "presets",
  "report",
  "dashboard",
  "expense",
];

export function categoryFor(action: string): CategoryDef {
  for (const key of CATEGORY_ORDER) {
    const def = CATEGORY_DEFS[key];
    if (def.prefix && action.startsWith(def.prefix)) return def;
  }
  return CATEGORY_DEFS.system;
}

/* ── Verb formatting ─────────────────────────────────────────────────── */

const STAFF_ACTION_LABELS: Record<string, string> = {
  "staff.create": "created a team member",
  "staff.update": "updated profile of",
  "staff.assign-sellers": "changed seller assignments for",
  "staff.set-permissions": "updated permissions for",
  "staff.reset-password": "reset the password for",
  "presets.create": "created role preset",
  "presets.update": "updated role preset",
  "presets.delete": "deleted role preset",
  "expense.create": "added expense",
  "expense.update": "edited expense",
  "expense.delete": "deleted expense",
  "expense.category_create": "added expense category",
  "expense.category_update": "edited expense category",
  "expense.category_delete": "deleted expense category",
  "seller.manage_couriers": "changed courier access for",
  "courier.toggle": "switched a courier on/off for all sellers",
};

/**
 * Convert an action key like `kyc.approve` into a past-tense verb phrase
 * for display: "approved KYC". Falls back to the raw key when unknown.
 */
export function actionVerb(action: string): string {
  if (STAFF_ACTION_LABELS[action]) return STAFF_ACTION_LABELS[action];
  const def = getPermissionDef(action);
  if (!def) return action;
  return def.label
    .replace(/^Approve/i, "approved")
    .replace(/^Reject/i, "rejected")
    .replace(/^Update/i, "updated")
    .replace(/^Cancel/i, "cancelled")
    .replace(/^Generate/i, "generated")
    .replace(/^Void/i, "voided")
    .replace(/^Reply/i, "replied to")
    .replace(/^Activate/i, "toggled active state of")
    .replace(/^Add or deduct/i, "adjusted")
    .replace(/^Add/i, "added")
    .replace(/^Edit/i, "edited")
    .replace(/^Delete/i, "deleted")
    .replace(/^Enable \/ disable/i, "enabled / disabled")
    .replace(/^Credit/i, "credited")
    .replace(/^Confirm/i, "confirmed")
    .replace(/^Change/i, "changed")
    .replace(/^Reset/i, "reset")
    .replace(/^Manage/i, "managed")
    .replace(/^Download/i, "downloaded")
    .replace(/^Export/i, "exported")
    .replace(/^View/i, "viewed")
    .replace(/^Handle/i, "handled")
    .toLowerCase();
}

/** Whether the given action is flagged as sensitive in the permission catalogue. */
export function isSensitive(action: string): boolean {
  return getPermissionDef(action)?.sensitive ?? false;
}

/* ── Date grouping ───────────────────────────────────────────────────── */

/** Bucket label for a timeline divider: "Today", "Yesterday", or "12 Mar 2026". */
export function dateBucketLabel(iso: string): string {
  const d = new Date(iso);
  const now = new Date();
  const sameDay = (a: Date, b: Date) =>
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate();

  if (sameDay(d, now)) return "Today";

  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (sameDay(d, yesterday)) return "Yesterday";

  return d.toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: now.getFullYear() === d.getFullYear() ? undefined : "numeric",
  });
}

export { ShieldCheck, AlertTriangle, KeyRound, Truck };
