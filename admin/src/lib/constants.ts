/* ─── Regex Patterns ─── */

/** GST on shipping charges is fixed at 18%; mirrors GST_PERCENT in server/src/config/constants.ts. */
export const GST_PERCENT = 18;

export const regex = {
  /** 15-character Indian GSTIN format: 22AAAAA0000A1Z5 */
  gstin: /^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/,
  /** 6-digit Indian pincode */
  pincode: /^\d{6}$/,
  /** 10-digit Indian phone number */
  phone: /^\d{10}$/,
  /** Digits only (zero or more) */
  digitsOnly: /^\d*$/,
} as const;

/* ─── Service Provider Colors ─── */

export interface ServiceProviderVariant {
  label: string;
  /** Ant Design preset Tag color */
  color: string;
  /** Tailwind classes for custom badge styling */
  badgeClass: string;
}

/**
 * Color mapping for each service provider slug.
 * Used consistently across all admin tables/badges.
 */
export const SERVICE_PROVIDER_VARIANTS: Record<string, ServiceProviderVariant> = {
  amazon: {
    label: "Amazon Shipping 500g",
    color: "orange",
    badgeClass: "bg-orange-500/[0.08] text-orange-600 border border-orange-500/15",
  },
  fship: {
    label: "F_BD 500g",
    color: "cyan",
    badgeClass: "bg-teal-500/[0.08] text-teal-700 border border-teal-500/15",
  },
  delhivery: {
    label: "Delhivery 500g",
    color: "red",
    badgeClass: "bg-red-500/[0.08] text-red-600 border border-red-500/15",
  },
  xpressbees: {
    label: "Xpressbees 500g",
    color: "gold",
    badgeClass: "bg-amber-500/[0.08] text-amber-600 border border-amber-500/15",
  },
  ekart: {
    label: "Ekart 500g",
    color: "blue",
    badgeClass: "bg-blue-500/[0.08] text-blue-600 border border-blue-500/15",
  },
  ekart_1kg: {
    label: "Ekart 1kg",
    color: "blue",
    badgeClass: "bg-blue-500/[0.08] text-blue-600 border border-blue-500/15",
  },
  ekart_surface: {
    label: "Ekart Zonewise",
    color: "blue",
    badgeClass: "bg-blue-500/[0.08] text-blue-600 border border-blue-500/15",
  },
  ekart_express: {
    label: "Ekart Express/Air",
    color: "blue",
    badgeClass: "bg-blue-500/[0.08] text-blue-600 border border-blue-500/15",
  },
  delhivery_1kg: {
    label: "Delhivery 1kg",
    color: "red",
    badgeClass: "bg-red-500/[0.08] text-red-600 border border-red-500/15",
  },
  delhivery_surface: {
    label: "Delhivery Zonewise",
    color: "red",
    badgeClass: "bg-red-500/[0.08] text-red-600 border border-red-500/15",
  },
  delhivery_express: {
    label: "Delhivery Express/Air",
    color: "red",
    badgeClass: "bg-red-500/[0.08] text-red-600 border border-red-500/15",
  },
  shadowfax: {
    label: "Shadowfax 500g",
    color: "green",
    badgeClass: "bg-emerald-500/[0.08] text-emerald-600 border border-emerald-500/15",
  },
  shadowfax_1kg: {
    label: "Shadowfax 1kg",
    color: "green",
    badgeClass: "bg-emerald-500/[0.08] text-emerald-600 border border-emerald-500/15",
  },
  shadowfax_surface: {
    label: "Shadowfax Zonewise",
    color: "green",
    badgeClass: "bg-emerald-500/[0.08] text-emerald-600 border border-emerald-500/15",
  },
  shadowfax_express: {
    label: "Shadowfax Express/Air",
    color: "green",
    badgeClass: "bg-emerald-500/[0.08] text-emerald-600 border border-emerald-500/15",
  },
  amazon_1kg: {
    label: "Amazon Shipping 1kg",
    color: "orange",
    badgeClass: "bg-orange-500/[0.08] text-orange-600 border border-orange-500/15",
  },
  amazon_surface: {
    label: "Amazon Shipping Zonewise",
    color: "orange",
    badgeClass: "bg-orange-500/[0.08] text-orange-600 border border-orange-500/15",
  },
  amazon_express: {
    label: "Amazon Shipping Express/Air",
    color: "orange",
    badgeClass: "bg-orange-500/[0.08] text-orange-600 border border-orange-500/15",
  },
  fship_1kg: {
    label: "F_BD 1kg",
    color: "cyan",
    badgeClass: "bg-teal-500/[0.08] text-teal-700 border border-teal-500/15",
  },
  fship_surface: {
    label: "F_BD Zonewise",
    color: "cyan",
    badgeClass: "bg-teal-500/[0.08] text-teal-700 border border-teal-500/15",
  },
  fship_express: {
    label: "F_BD Express/Air",
    color: "cyan",
    badgeClass: "bg-teal-500/[0.08] text-teal-700 border border-teal-500/15",
  },
  xpressbees_1kg: {
    label: "Xpressbees 1kg",
    color: "gold",
    badgeClass: "bg-amber-500/[0.08] text-amber-600 border border-amber-500/15",
  },
  xpressbees_surface: {
    label: "Xpressbees Zonewise",
    color: "gold",
    badgeClass: "bg-amber-500/[0.08] text-amber-600 border border-amber-500/15",
  },
  xpressbees_express: {
    label: "Xpressbees Express/Air",
    color: "gold",
    badgeClass: "bg-amber-500/[0.08] text-amber-600 border border-amber-500/15",
  },
  nimbuspost: {
    label: "N_XB 500g",
    color: "purple",
    badgeClass: "bg-purple-500/[0.08] text-purple-600 border border-purple-500/15",
  },
  nimbuspost_1kg: {
    label: "N_XB 1kg",
    color: "purple",
    badgeClass: "bg-purple-500/[0.08] text-purple-600 border border-purple-500/15",
  },
  nimbuspost_surface: {
    label: "N_XB Zonewise",
    color: "purple",
    badgeClass: "bg-purple-500/[0.08] text-purple-600 border border-purple-500/15",
  },
  nimbuspost_express: {
    label: "N_XB Express/Air",
    color: "purple",
    badgeClass: "bg-purple-500/[0.08] text-purple-600 border border-purple-500/15",
  },
  dpworld: {
    label: "Courier Partner",
    color: "cyan",
    badgeClass: "bg-cyan-500/[0.08] text-cyan-600 border border-cyan-500/15",
  },
  shipexindia: {
    label: "Courier Partner",
    color: "green",
    badgeClass: "bg-emerald-500/[0.08] text-emerald-600 border border-emerald-500/15",
  },
  manual: {
    label: "Manual Courier",
    color: "purple",
    badgeClass: "bg-purple-500/[0.08] text-purple-600 border border-purple-500/15",
  },
} as const;

/** Fallback variant for unknown providers */
export const SP_FALLBACK_VARIANT: ServiceProviderVariant = {
  label: "Unknown",
  color: "default",
  badgeClass: "bg-surface-muted text-muted border border-border-light",
};

/** Get the variant for a provider slug, with fallback */
export function getSpVariant(slug: string): ServiceProviderVariant {
  return SERVICE_PROVIDER_VARIANTS[slug] ?? SP_FALLBACK_VARIANT;
}
