/**
 * Word-level overrides for formatKeyword — acronyms, abbreviations, etc.
 * Keys must be lowercase.
 */
const KEYWORD_OVERRIDES: Record<string, string> = {
  utr: "UTR",
  llp: "LLP",
  gst: "GST",
  pan: "PAN",
  cod: "COD",
  awb: "AWB",
  kyc: "KYC",
  ndr: "NDR",
  rto: "RTO",
  api: "API",
  id: "ID",
  otp: "OTP",
  sku: "SKU",
  ifsc: "IFSC",
  aadhaar: "Aadhaar",
  shipexindia: "Shipex India"
};

/**
 * Convert a snake_case / camelCase key into a human-readable label.
 * Applies word-level overrides for acronyms (UTR, LLP, GST, etc.).
 *
 * Examples:
 *   "partnership_firm"  → "Partnership Firm"
 *   "one_person_company" → "One Person Company"
 *   "llp"               → "LLP"
 *   "utr_number"        → "UTR Number"
 *   "section_8_company" → "Section 8 Company"
 */
export function formatKeyword(key: string): string {
  return key
    .replace(/([a-z])([A-Z])/g, "$1 $2") // camelCase → spaced
    .replace(/_/g, " ")
    .split(" ")
    .map((word) => {
      const lower = word.toLowerCase();
      return KEYWORD_OVERRIDES[lower] ?? lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .join(" ");
}

export function formatCourierDisplay(serviceProvider?: string | number | null): string {
  if (typeof serviceProvider === "string") {
    const normalized = serviceProvider.toLowerCase();
    if (normalized === "amazon" || normalized === "amazon_b2c") return "Amazon Shipping 500g";
    if (normalized === "amazon_1kg") return "Amazon Shipping 1kg";
    if (normalized === "amazon_surface") return "Amazon Shipping Zonewise";
    if (normalized === "amazon_express") return "Amazon Shipping Express/Air";
    if (normalized === "fship" || normalized === "fship_b2c") return "F_BD 500g";
    if (normalized === "fship_1kg") return "F_BD 1kg";
    if (normalized === "fship_surface") return "F_BD Zonewise";
    if (normalized === "fship_express") return "F_BD Express/Air";
    if (normalized === "delhivery" || normalized === "delhivery_b2c") return "Delhivery 500g";
    if (normalized === "delhivery_1kg") return "Delhivery 1kg";
    if (normalized === "delhivery_surface") return "Delhivery Zonewise";
    if (normalized === "delhivery_express") return "Delhivery Express/Air";
    if (normalized === "ekart" || normalized === "ekart_b2c") return "Ekart 500g";
    if (normalized === "ekart_1kg") return "Ekart 1kg";
    if (normalized === "ekart_surface") return "Ekart Zonewise";
    if (normalized === "ekart_express") return "Ekart Express/Air";
    if (normalized === "shadowfax" || normalized === "shadowfax_b2c") return "Shadowfax 500g";
    if (normalized === "shadowfax_1kg" || normalized === "shadowfax_1kg_surface") return "Shadowfax 1kg";
    if (normalized === "shadowfax_surface") return "Shadowfax Zonewise";
    if (normalized === "shadowfax_express") return "Shadowfax Express/Air";
    if (normalized === "xpressbees" || normalized === "xpressbees_b2c") return "Xpressbees 500g";
    if (normalized === "xpressbees_1kg") return "Xpressbees 1kg";
    if (normalized === "xpressbees_surface") return "Xpressbees Zonewise";
    if (normalized === "xpressbees_express") return "Xpressbees Express/Air";
    if (normalized === "nimbuspost") return "N_XB 500g";
    if (normalized === "nimbuspost_1kg") return "N_XB 1kg";
    if (normalized === "nimbuspost_surface") return "N_XB Zonewise";
    if (normalized === "nimbuspost_express") return "N_XB Express/Air";
    if (normalized === "shipexindia") return "ShipEx India";
  }
  return "Courier";
}

/**
 * Format number as Indian Rupee (₹) with en-IN locale grouping.
 * E.g., ₹11,74,325.51
 */
export function formatCurrency(amount: number): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

/** Format a date string as "25 Feb 2026" */
export function formatDate(dateStr: string): string {
  return new Date(dateStr).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  });
}

/** Format a date string as "25 Feb 2026, 02:30 pm" */
export function formatDateTime(dateStr: string): string {
  return new Date(dateStr).toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Kolkata",
  });
}

/**
 * Export an array of objects as a CSV file download.
 * @param data       Array of row objects
 * @param filename   Output filename (without extension)
 * @param columns    Optional column config to control order/labels.
 *                   If omitted, all keys from the first row are used.
 */
export function exportToCsv<T extends Record<string, unknown>>(
  data: T[],
  filename: string,
  columns?: { key: keyof T; label: string }[],
): void {
  if (!data.length) return;

  const cols =
    columns ?? (Object.keys(data[0]) as (keyof T)[]).map((k) => ({ key: k, label: String(k) }));

  const escape = (val: unknown): string => {
    const str = val == null ? "" : String(val);
    return str.includes(",") || str.includes('"') || str.includes("\n")
      ? `"${str.replace(/"/g, '""')}"`
      : str;
  };

  const header = cols.map((c) => escape(c.label)).join(",");
  const rows = data.map((row) => cols.map((c) => escape(row[c.key])).join(","));
  const csv = [header, ...rows].join("\n");

  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${filename}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

/** Trigger a browser file download from a Blob. */
export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/** Human-readable relative time: "Just now", "5m ago", "3h ago", "2d ago", or formatted date */
export function timeAgo(dateStr: string): string {
  const diffMs = Date.now() - new Date(dateStr).getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return formatDate(dateStr);
}
