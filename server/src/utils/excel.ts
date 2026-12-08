import ExcelJS from "exceljs";

// ── SearchCraft finance workbook styling (same green/tan palette as the admin Finance pages) ──

const BRAND = "FF546B41";
const BRAND_DARK = "FF3C4E2E";
const TAN = "FFC28E4E";
const TAN_LIGHT = "FFEFE1C5";
const ROW_A = "FFFFFDF9";
const ROW_B = "FFF7F1E6";
const GRID = "FFEADBC4";
const MUTED = "FF6B6B6B";

/** Indian digit grouping: ₹1,23,45,678.90 */
const INR = '[>=10000000]"₹"##\\,##\\,##\\,##0.00;[>=100000]"₹"##\\,##\\,##0.00;"₹"#,##0.00';
const DATE = "dd-mmm-yyyy";

/** Light fill + dark text for status words, matched case-insensitively. */
const STATUS_COLORS: Record<string, { fill: string; font: string }> = {
  paid: { fill: "FFE3F1DA", font: "FF2F5D1E" },
  matched: { fill: "FFE3F1DA", font: "FF2F5D1E" },
  yes: { fill: "FFE3F1DA", font: "FF2F5D1E" },
  partial: { fill: "FFFDEFD3", font: "FF8A5A00" },
  pending: { fill: "FFFDEFD3", font: "FF8A5A00" },
  unpaid: { fill: "FFFBE1DE", font: "FF9B1C1C" },
  disputed: { fill: "FFFBE1DE", font: "FF9B1C1C" },
  no: { fill: "FFF1F1F1", font: "FF555555" },
};

export type CellType = "text" | "money" | "number" | "date" | "status" | "percent";

export interface SheetColumn<T> {
  header: string;
  width?: number;
  type?: CellType;
  value: (row: T) => string | number | Date | null | undefined;
  /** Adds a SUM in the totals row */
  total?: boolean;
}

export interface SheetSpec<T> {
  name: string;
  title: string;
  subtitle: string;
  columns: SheetColumn<T>[];
  rows: T[];
  /** Shown when there are no rows */
  emptyText?: string;
}

export interface SummaryItem {
  label: string;
  value: string | number;
  type?: CellType;
  /** Draws this line in bold with a tan band */
  highlight?: boolean;
}

const thin = (argb = GRID): Partial<ExcelJS.Border> => ({ style: "thin", color: { argb } });
const fill = (argb: string): ExcelJS.Fill => ({ type: "pattern", pattern: "solid", fgColor: { argb } });

function applyType(cell: ExcelJS.Cell, type: CellType | undefined) {
  if (type === "money") {
    cell.numFmt = INR;
    cell.alignment = { horizontal: "right", vertical: "middle" };
  } else if (type === "number") {
    cell.numFmt = "#,##0";
    cell.alignment = { horizontal: "right", vertical: "middle" };
  } else if (type === "percent") {
    cell.numFmt = '0.##"%"';
    cell.alignment = { horizontal: "right", vertical: "middle" };
  } else if (type === "date") {
    cell.numFmt = DATE;
    cell.alignment = { horizontal: "center", vertical: "middle" };
  } else if (type === "status") {
    cell.alignment = { horizontal: "center", vertical: "middle" };
    const c = STATUS_COLORS[String(cell.value ?? "").toLowerCase()];
    if (c) {
      cell.fill = fill(c.fill);
      cell.font = { bold: true, color: { argb: c.font }, size: 10 };
    }
  } else {
    cell.alignment = { vertical: "middle", wrapText: false };
  }
}

/** Title + subtitle band across the sheet width. */
function addBanner(ws: ExcelJS.Worksheet, width: number, title: string, subtitle: string) {
  ws.mergeCells(1, 1, 1, width);
  const t = ws.getCell(1, 1);
  t.value = title;
  t.font = { bold: true, size: 16, color: { argb: "FFFFFFFF" } };
  t.fill = fill(BRAND);
  t.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
  ws.getRow(1).height = 30;

  ws.mergeCells(2, 1, 2, width);
  const s = ws.getCell(2, 1);
  s.value = subtitle;
  s.font = { italic: true, size: 10, color: { argb: BRAND_DARK } };
  s.fill = fill(TAN_LIGHT);
  s.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
  ws.getRow(2).height = 20;
}

function addTableSheet<T>(wb: ExcelJS.Workbook, spec: SheetSpec<T>) {
  const ws = wb.addWorksheet(spec.name, {
    views: [{ state: "frozen", ySplit: 4 }],
    pageSetup: { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
    properties: { tabColor: { argb: BRAND } },
  });
  const width = spec.columns.length;
  addBanner(ws, width, spec.title, spec.subtitle);
  spec.columns.forEach((c, i) => (ws.getColumn(i + 1).width = c.width ?? 16));

  // Header
  const headerRow = ws.getRow(4);
  spec.columns.forEach((c, i) => {
    const cell = headerRow.getCell(i + 1);
    cell.value = c.header;
    cell.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 10 };
    cell.fill = fill(BRAND_DARK);
    cell.alignment = { vertical: "middle", horizontal: c.type && c.type !== "text" ? "center" : "left", wrapText: true };
    cell.border = { top: thin(BRAND_DARK), bottom: thin(BRAND_DARK), left: thin(BRAND_DARK), right: thin(BRAND_DARK) };
  });
  headerRow.height = 30;

  if (spec.rows.length === 0) {
    ws.mergeCells(5, 1, 5, width);
    const e = ws.getCell(5, 1);
    e.value = spec.emptyText ?? "No records in this period";
    e.font = { italic: true, color: { argb: MUTED } };
    e.alignment = { horizontal: "center" };
    return ws;
  }

  // Body
  spec.rows.forEach((row, r) => {
    const excelRow = ws.getRow(5 + r);
    spec.columns.forEach((c, i) => {
      const cell = excelRow.getCell(i + 1);
      const v = c.value(row);
      cell.value = v === undefined ? null : (v as ExcelJS.CellValue);
      cell.fill = fill(r % 2 === 0 ? ROW_A : ROW_B);
      cell.font = { size: 10 };
      cell.border = { bottom: thin(), left: thin(), right: thin() };
      applyType(cell, c.type);
    });
    excelRow.height = 18;
  });

  // Totals
  const first = 5;
  const last = 4 + spec.rows.length;
  const totalRow = ws.getRow(last + 1);
  spec.columns.forEach((c, i) => {
    const cell = totalRow.getCell(i + 1);
    const col = ws.getColumn(i + 1).letter;
    if (i === 0) cell.value = "Total";
    else if (c.total) {
      const result = spec.rows.reduce((s, row) => s + (Number(c.value(row)) || 0), 0);
      cell.value = { formula: `SUM(${col}${first}:${col}${last})`, result: Math.round(result * 100) / 100 };
      applyType(cell, c.type);
    }
    cell.font = { bold: true, size: 10, color: { argb: BRAND_DARK } };
    cell.fill = fill(TAN_LIGHT);
    cell.border = { top: { style: "medium", color: { argb: TAN } }, bottom: { style: "medium", color: { argb: TAN } } };
  });
  totalRow.height = 22;

  ws.autoFilter = { from: { row: 4, column: 1 }, to: { row: last, column: width } };
  return ws;
}

function addSummarySheet(wb: ExcelJS.Workbook, title: string, subtitle: string, items: SummaryItem[]) {
  const ws = wb.addWorksheet("Summary", { properties: { tabColor: { argb: TAN } } });
  ws.getColumn(1).width = 42;
  ws.getColumn(2).width = 24;
  addBanner(ws, 2, title, subtitle);

  items.forEach((item, i) => {
    const row = ws.getRow(4 + i);
    const label = row.getCell(1);
    const value = row.getCell(2);
    label.value = item.label;
    value.value = item.value;
    applyType(value, item.type);
    const band = item.highlight ? TAN_LIGHT : i % 2 === 0 ? ROW_A : ROW_B;
    for (const cell of [label, value]) {
      cell.fill = fill(band);
      cell.border = { bottom: thin(), left: thin(), right: thin() };
      cell.font = { size: 11, bold: !!item.highlight, color: { argb: item.highlight ? BRAND_DARK : "FF222222" } };
    }
    row.height = 20;
  });
  return ws;
}

/** One workbook: a Summary sheet first, then one styled table sheet per spec. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function buildFinanceWorkbook(opts: { title: string; subtitle: string; summary: SummaryItem[]; sheets: SheetSpec<any>[] }) {
  const wb = new ExcelJS.Workbook();
  wb.creator = "SearchCraft";
  wb.created = new Date();
  addSummarySheet(wb, opts.title, opts.subtitle, opts.summary);
  for (const sheet of opts.sheets) addTableSheet(wb, sheet);
  return Buffer.from(await wb.xlsx.writeBuffer());
}
