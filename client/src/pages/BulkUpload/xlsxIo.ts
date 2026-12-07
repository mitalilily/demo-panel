import * as XLSX from "xlsx";
import type { PickupAddress } from "@/pages/settings/pickup-addresses/types";

export const ORDERS_SHEET = "Orders";
export const PICKUPS_SHEET = "Pickup Locations";

export interface ReadSheetResult {
  /** Canonical keys, one per sheet column — what `rows` is keyed by. */
  header: string[];
  /** The sheet's own column headings, index-aligned with `header`. Kept so a
   *  failed-rows download can be written back in the seller's own format. */
  labels: string[];
  rows: Array<Record<string, string>>;
}

const HEADER_ALIASES: Record<string, string> = {
  "order id": "orderId",
  "pickup address id": "pickupAddressId",
  "preferred pickup date": "preferredPickupDate",
  "pickup date": "preferredPickupDate",
  "preferred pickup time": "preferredPickupTime",
  "pickup time": "preferredPickupTime",
  "buyer phone": "buyerPhone",
  "buyer phone number": "buyerPhone",
  "buyer mobile": "buyerPhone",
  "buyer mobile no": "buyerPhone",
  "buyer's mobile no.": "buyerPhone",
  "buyer's mobile no": "buyerPhone",
  "buyer's mobile number": "buyerPhone",
  "buyer's phone": "buyerPhone",
  "buyer's phone number": "buyerPhone",
  "buyer mobile no.": "buyerPhone",
  "buyer's first name": "buyerName",
  "buyer first name": "buyerName",
  "buyer's last name": "buyerLastName",
  "buyer last name": "buyerLastName",
  "email": "buyerEmail",
  "shipping complete address": "address",
  "shipping address landmark": "address2",
  "shipping address pincode": "pincode",
  "shipping address city": "city",
  "shipping address state": "state",
  "shipping address country": "country",
  "billing complete address": "billingAddress",
  "billing landmark": "billingLandmark",
  "billing pincode": "billingPincode",
  "billing city": "billingCity",
  "billing state": "billingState",
  "billing country": "billingCountry",
  "product name": "product_1_name",
  "per unit price in inr": "product_1_price",
  "per unit price in inr inclusive of tax": "product_1_price",
  "product quantity": "product_1_quantity",
  "master sku": "masterSku",
  "payment method": "paymentType",
  "payment method cod prepaid": "paymentType",
  "partial cod": "partialCod",
  "partial cod yes no": "partialCod",
  "paid amount": "paidAmount",
  "paid amount rs.": "paidAmount",
  "paid amount rs": "paidAmount",
  "weight of shipment": "weight_kg",
  "weight of shipment kg": "weight_kg",
  "length": "length_cm",
  "length cm": "length_cm",
  "breadth": "breadth_cm",
  "breadth cm": "breadth_cm",
  "height": "height_cm",
  "height cm": "height_cm",
  "courier id": "courierIdPreference",
};

function normalizeHeaderLabel(label: string): string {
  return label
    .trim()
    .replace(/^\*/, "")
    .replace(/\([^)]*\)/g, " ")
    .replace(/[^a-zA-Z0-9']+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function canonicalHeader(label: string): string {
  const trimmed = label.trim();
  if (!trimmed) return "";
  const normalized = normalizeHeaderLabel(trimmed);
  return HEADER_ALIASES[normalized] ?? trimmed;
}

function findHeaderRow(matrix: unknown[][]): number {
  let bestIndex = 0;
  let bestScore = -1;
  matrix.slice(0, 10).forEach((row, idx) => {
    const normalized = row.map((cell) => canonicalHeader(String(cell ?? "")));
    const score = [
      "orderId",
      "buyerPhone",
      "buyerName",
      "address",
      "pincode",
      "product_1_name",
      "paymentType",
    ].filter((key) => normalized.includes(key)).length;
    if (score > bestScore) {
      bestScore = score;
      bestIndex = idx;
    }
  });
  return bestIndex;
}

/**
 * Read the primary "Orders" sheet (or first sheet, if that name is missing).
 * All cells are coerced to trimmed strings so downstream validation doesn't
 * have to branch on numeric vs string cell types.
 */
export async function readOrdersFromFile(file: File): Promise<ReadSheetResult> {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: "array" });
  const name = wb.SheetNames.includes(ORDERS_SHEET) ? ORDERS_SHEET : wb.SheetNames[0];
  if (!name) throw new Error("Workbook has no sheets");
  const sheet = wb.Sheets[name];
  const matrix: unknown[][] = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: "", raw: false });
  if (matrix.length < 1) throw new Error(`Sheet "${name}" is empty`);
  const headerIndex = findHeaderRow(matrix);
  const headerRow = matrix[headerIndex];
  const data = matrix.slice(headerIndex + 1);
  const labels = headerRow.map((h) => String(h ?? "").trim());
  const header = headerRow.map((h) => canonicalHeader(String(h ?? "")));
  const rows = data
    .map((cells) => {
      const raw: Record<string, string> = {};
      header.forEach((h, i) => { raw[h] = String(cells[i] ?? "").trim(); });
      return raw;
    })
    .filter((r) => Object.values(r).some((v) => v.length > 0));
  return { header, labels, rows };
}

/**
 * Build a workbook with:
 *   - sheet 1 ("Orders")         — blank template (headers only)
 *   - sheet 2 ("Pickup Locations") — reference list of the user's saved pickups
 * The user fills sheet 1 using nicknames from sheet 2 for `warehouse_name`.
 */
export function buildTemplateWorkbook(
  columns: readonly string[],
  pickups: PickupAddress[],
  headerRows: readonly (readonly string[])[] = [],
  sampleRows: readonly Record<string, string>[] = [],
): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();

  const orderMatrix: string[][] = [
    ...headerRows.map((row) => columns.map((_, idx) => row[idx] ?? "")),
    [...columns],
    ...(sampleRows.length
      ? sampleRows.map((row) => columns.map((column) => row[column] ?? ""))
      : [columns.map(() => "")]),
  ];
  const ordersSheet = XLSX.utils.aoa_to_sheet(orderMatrix);
  ordersSheet["!cols"] = columns.map((c) => ({ wch: Math.max(12, c.length + 2) }));
  XLSX.utils.book_append_sheet(wb, ordersSheet, ORDERS_SHEET);

  // Pickup Locations reference
  const pickupHeader = ["warehouse_name", "contact_name", "phone", "address", "city", "state", "pincode"];
  const pickupMatrix: string[][] = [pickupHeader];
  for (const p of pickups) {
    pickupMatrix.push([
      p.nickname,
      p.contactName,
      p.phone,
      [p.addressLine1, p.addressLine2].filter(Boolean).join(", "),
      p.city,
      p.state,
      p.pincode,
    ]);
  }
  const pickupsSheet = XLSX.utils.aoa_to_sheet(pickupMatrix);
  pickupsSheet["!cols"] = [
    { wch: 24 }, { wch: 20 }, { wch: 14 }, { wch: 40 }, { wch: 16 }, { wch: 16 }, { wch: 10 },
  ];
  XLSX.utils.book_append_sheet(wb, pickupsSheet, PICKUPS_SHEET);

  return wb;
}

export function downloadWorkbook(wb: XLSX.WorkBook, fileName: string): void {
  XLSX.writeFile(wb, fileName, { bookType: "xlsx", compression: true });
}

function csvCell(value: string): string {
  if (!/[",\n\r]/.test(value)) return value;
  return `"${value.replace(/"/g, '""')}"`;
}

/** Excel and Sheets run a cell starting with = + - @ as a formula, so such a
 *  value is prefixed with an apostrophe: it reads the same but never executes.
 *  Mirrors the backend's `csvCell` (server/src/utils/csv.ts). */
function safeCsvCell(value: string): string {
  const text = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  // Quoted only where it has to be: a BOM sitting directly before an opening
  // quote stops some readers — including the xlsx parser this page itself uses
  // on re-upload — from seeing the first cell as quoted at all.
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export interface FailedRowExport {
  /** The row exactly as it was read from the sheet, keyed by canonical header. */
  raw: Record<string, string>;
  /** Why this row will not be ordered. */
  reason: string;
}

/**
 * Rebuilds the seller's own sheet containing only the rows that cannot be
 * ordered, with one extra column saying why. Columns, headings and values are
 * theirs untouched, so the file can be corrected and re-uploaded as-is.
 */
export function buildFailedRowsCsv(
  columns: readonly { label: string; key: string }[],
  rows: readonly FailedRowExport[],
  reasonHeader = "Reason not ordered",
): string {
  const usable = columns.filter((c) => c.label);
  const matrix = [
    [...usable.map((c) => c.label), reasonHeader],
    ...rows.map((r) => [...usable.map((c) => r.raw[c.key] ?? ""), r.reason]),
  ];
  // Leading BOM so Excel reads it as UTF-8 and does not mangle ₹ or accents.
  return `\uFEFF${matrix.map((cells) => cells.map(safeCsvCell).join(",")).join("\r\n")}`;
}

export function buildSampleCsv(columns: readonly string[], rows: readonly Record<string, string>[]): string {
  const body = rows.length ? rows : [Object.fromEntries(columns.map((column) => [column, ""]))];
  return [
    columns.map(csvCell).join(","),
    ...body.map((row) => columns.map((column) => csvCell(row[column] ?? "")).join(",")),
  ].join("\n");
}

export function downloadTextFile(content: string, fileName: string, type = "text/csv;charset=utf-8"): void {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
