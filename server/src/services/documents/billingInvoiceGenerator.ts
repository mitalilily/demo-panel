import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";
import PDFDocument from "pdfkit";
import type { IOrder } from "../../models/Order.js";
import type { IInvoiceSeller } from "../../models/BillingInvoice.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LOGO_PATHS = [
  path.resolve(__dirname, "../../../../client/src/assets/demo-panel-wordmark.png"),
  path.resolve(__dirname, "../../../../admin/src/assets/demo-panel-wordmark.png"),
];

interface BillingInvoicePdfInput {
  invoiceNumber: string;
  periodStart: Date;
  periodEnd: Date;
  seller: IInvoiceSeller;
  orders: IOrder[];
  taxableValue: number;
  cgst: number;
  sgst: number;
  igst: number;
  gstRate: number;
  netPayable: number;
  /** Charges of orders booked with tax (18% GST on the invoice) and without tax (0% GST). */
  charges: { taxed: InvoiceChargeGroup; untaxed: InvoiceChargeGroup };
}

export interface InvoiceChargeGroup {
  freight: number;
  cod: number;
  other: number;
  orderCount: number;
  codOrderCount: number;
}

interface InvoiceLineItem {
  description: string;
  subtext: string;
  hsnSac: string;
  qty: number;
  rate: number;
  discount: number;
  gstRate: number;
  taxableValue: number;
  cgst: number;
  sgst: number;
  igst: number;
  amount: number;
}

const COLORS = {
  primary: "#546b41",
  secondary: "#99ad7a",
  border: "#dcccac",
  paper: "#fff8ec",
  text: "#2f3428",
  muted: "#637255",
  subtle: "#8b9d72",
  row: "#fffdf7",
};

const PAGE = { width: 595.28, height: 841.92, margin: 26 };
const CONTENT_WIDTH = PAGE.width - PAGE.margin * 2;

let PLATFORM_LEGAL_NAME = "";
let PLATFORM_DISPLAY_NAME = "";
let PLATFORM_ADDRESS = "";
let PLATFORM_GSTIN = "";
let PLATFORM_PAN = "";
let PLATFORM_CIN = "";
let PLATFORM_STATE = "";
let PLATFORM_STATE_CODE = "";
let PLATFORM_EMAIL = "";
let PLATFORM_PHONE = "";
let PLATFORM_WEBSITE = "";
let PLATFORM_TERMS: string[] = [];

// Loaded per render rather than at import: .env is read after this module is imported.
function loadPlatformDetails(): void {
  PLATFORM_LEGAL_NAME = process.env.INVOICE_PLATFORM_LEGAL_NAME || "SearchCraft";
  PLATFORM_DISPLAY_NAME = process.env.INVOICE_PLATFORM_DISPLAY_NAME || "SearchCraft";
  PLATFORM_ADDRESS = process.env.INVOICE_PLATFORM_ADDRESS || "India";
  PLATFORM_GSTIN = process.env.INVOICE_PLATFORM_GSTIN || "";
  PLATFORM_PAN = process.env.INVOICE_PLATFORM_PAN || "";
  PLATFORM_CIN = process.env.INVOICE_PLATFORM_CIN || "";
  PLATFORM_STATE = process.env.INVOICE_PLATFORM_STATE || "Gujarat";
  PLATFORM_STATE_CODE = process.env.INVOICE_PLATFORM_STATE_CODE || "";
  PLATFORM_EMAIL = process.env.INVOICE_PLATFORM_EMAIL || process.env.SUPPORT_EMAIL || "support@demo-panel.local";
  PLATFORM_PHONE = process.env.INVOICE_PLATFORM_PHONE || "";
  PLATFORM_WEBSITE = process.env.INVOICE_PLATFORM_WEBSITE || "demo-panel.local";
  PLATFORM_TERMS = [
    process.env.INVOICE_TERM_1 || "Payment due within the configured invoice due period.",
    process.env.INVOICE_TERM_2 || "Interest may be charged on overdue amounts as per applicable policy.",
    process.env.INVOICE_TERM_3 || "Subject to applicable jurisdiction only.",
  ];
}

function formatDate(d: Date): string {
  return new Date(d).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  });
}

function formatCurrency(n: number): string {
  return n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function formatMoney(n: number): string {
  return `Rs. ${formatCurrency(n)}`;
}

function safeText(value?: string | number | null, fallback = "-"): string {
  if (value === undefined || value === null) return fallback;
  const text = String(value).trim();
  return text || fallback;
}

function stateWithCode(state?: string, code?: string): string {
  const name = safeText(state, "India");
  return code ? `${name} (${code})` : name;
}

function amountInWords(amount: number): string {
  const ones = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
  const tens = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
  const underHundred = (n: number) => (n < 20 ? ones[n] : `${tens[Math.floor(n / 10)]}${n % 10 ? ` ${ones[n % 10]}` : ""}`);
  const underThousand = (n: number) => {
    const hundred = Math.floor(n / 100);
    const rest = n % 100;
    return `${hundred ? `${ones[hundred]} Hundred` : ""}${hundred && rest ? " " : ""}${rest ? underHundred(rest) : ""}`;
  };

  let rupees = Math.round(amount);
  if (rupees <= 0) return "Indian Rupees Zero Only";
  const parts: string[] = [];
  const crore = Math.floor(rupees / 10000000);
  if (crore) {
    parts.push(`${underThousand(crore)} Crore`);
    rupees %= 10000000;
  }
  const lakh = Math.floor(rupees / 100000);
  if (lakh) {
    parts.push(`${underThousand(lakh)} Lakh`);
    rupees %= 100000;
  }
  const thousand = Math.floor(rupees / 1000);
  if (thousand) {
    parts.push(`${underThousand(thousand)} Thousand`);
    rupees %= 1000;
  }
  if (rupees) parts.push(underThousand(rupees));
  return `Indian Rupees ${parts.join(" ")} Only`;
}

function addBusinessDays(date: Date, days: number): Date {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

function drawRoundedCard(
  doc: PDFKit.PDFDocument,
  x: number,
  y: number,
  w: number,
  h: number,
  stroke = COLORS.border,
  fill = "#fffdf7",
) {
  doc.roundedRect(x, y, w, h, 5).fillAndStroke(fill, stroke);
}

/**
 * Signature printed above "Authorized Signatory": INVOICE_SIGNATURE_IMAGE (absolute path),
 * else server/assets/invoice-signature.(png|jpg|jpeg). PNG or JPEG only. Optional.
 */
function getSignaturePath(): string | undefined {
  const custom = process.env.INVOICE_SIGNATURE_IMAGE?.trim();
  const defaults = ["png", "jpg", "jpeg"].map((ext) =>
    path.resolve(__dirname, `../../../assets/invoice-signature.${ext}`),
  );
  return [custom, ...defaults].find((candidate) => candidate && fs.existsSync(candidate));
}

function getLogoPath(): string | undefined {
  return LOGO_PATHS.find((candidate) => fs.existsSync(candidate));
}

function drawLabelValue(
  doc: PDFKit.PDFDocument,
  label: string,
  value: string,
  x: number,
  y: number,
  w: number,
) {
  doc.font("Helvetica").fontSize(8.5).fillColor(COLORS.muted).text(label, x, y, { width: w * 0.48 });
  doc.font("Helvetica-Bold").fontSize(8.5).fillColor(COLORS.text).text(value, x + w * 0.48, y, { width: w * 0.52, align: "right" });
}

function sellerAddress(seller: IInvoiceSeller): string {
  const location = [seller.city, seller.state, seller.pincode].filter(Boolean).join(", ");
  return [seller.address, location].filter(Boolean).join(", ");
}

function buildLineItems(input: BillingInvoicePdfInput): InvoiceLineItem[] {
  const useIgst = input.igst > 0;
  const items: InvoiceLineItem[] = [];
  const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

  const addLine = (description: string, subtext: string, hsnSac: string, qty: number, value: number, gstRate: number) => {
    const taxableValue = +value.toFixed(2);
    const igst = useIgst ? +(taxableValue * (gstRate / 100)).toFixed(2) : 0;
    const half = useIgst ? 0 : +(taxableValue * (gstRate / 200)).toFixed(2);
    items.push({
      description,
      subtext,
      hsnSac,
      qty,
      rate: +(taxableValue / qty).toFixed(2),
      discount: 0,
      gstRate,
      taxableValue,
      cgst: half,
      sgst: half,
      igst,
      amount: +(taxableValue + half * 2 + igst).toFixed(2),
    });
  };

  // Orders booked before tax was added to rates paid no tax, so they are billed at 0% GST
  const addGroup = (group: InvoiceChargeGroup, gstRate: number, suffix: string) => {
    const shipments = Math.max(group.orderCount, 1);
    if (group.freight > 0) {
      addLine("Shipping Charges", `${plural(shipments, "shipment")} ${suffix}`, "996812", shipments, group.freight, gstRate);
    }
    if (group.cod > 0) {
      const codShipments = group.codOrderCount || shipments;
      addLine("COD Charges", `${plural(codShipments, "COD shipment")} ${suffix}`, "996812", codShipments, group.cod, gstRate);
    }
    if (group.other > 0.009) {
      addLine("Platform / Other Charges", `Additional service charges ${suffix}`, "998439", shipments, group.other, gstRate);
    }
  };
  addGroup(input.charges.taxed, input.gstRate, "in invoice period");
  addGroup(input.charges.untaxed, 0, "booked without tax");

  if (items.length === 0) {
    addLine("Shipping Charges", `${plural(Math.max(input.orders.length, 1), "shipment")} in invoice period`, "996812", Math.max(input.orders.length, 1), 0, input.gstRate);
  }

  // Each line is rounded on its own; the last line (and the last taxed line for GST) absorbs
  // the paisa difference so the table columns add up exactly to the totals in the summary box.
  const remainder = (key: "taxableValue" | "cgst" | "sgst" | "igst", total: number, line: InvoiceLineItem) =>
    +(total - items.reduce((sum, item) => (item === line ? sum : sum + item[key]), 0)).toFixed(2);
  const last = items[items.length - 1];
  const lastTaxed = [...items].reverse().find((item) => item.gstRate > 0);
  if (input.taxableValue > 0) {
    last.taxableValue = remainder("taxableValue", input.taxableValue, last);
  }
  if (lastTaxed) {
    lastTaxed.cgst = remainder("cgst", input.cgst, lastTaxed);
    lastTaxed.sgst = remainder("sgst", input.sgst, lastTaxed);
    lastTaxed.igst = remainder("igst", input.igst, lastTaxed);
  }
  for (const item of items) {
    item.amount = +(item.taxableValue + item.cgst + item.sgst + item.igst).toFixed(2);
  }

  return items;
}

function drawHeader(doc: PDFKit.PDFDocument) {
  doc.roundedRect(PAGE.margin, 26, CONTENT_WIDTH, 64, 4).fill(COLORS.primary);
  const logoPath = getLogoPath();
  try {
    if (!logoPath) throw new Error("Invoice logo not found");
    doc.image(logoPath, PAGE.margin + 12, 34, { fit: [56, 48] });
    doc.font("Helvetica-Bold").fontSize(17).fillColor("#fff8ec").text("SearchCraft", PAGE.margin + 72, 48);
  } catch {
    doc.font("Helvetica-Bold").fontSize(20).fillColor("#fff8ec").text(PLATFORM_DISPLAY_NAME.toLowerCase(), PAGE.margin + 16, 48);
  }
  doc.font("Helvetica-Bold").fontSize(16).fillColor("#fff8ec").text("TAX INVOICE", PAGE.width - PAGE.margin - 170, 42, { width: 150, align: "right" });
  doc.font("Helvetica").fontSize(8).fillColor("#eadfca").text("Original for Recipient", PAGE.width - PAGE.margin - 170, 63, { width: 150, align: "right" });
}

function drawCompanyAndMeta(doc: PDFKit.PDFDocument, input: BillingInvoicePdfInput, dueDate: Date): number {
  const y = 102;
  const leftW = 310;
  const rightW = CONTENT_WIDTH - leftW - 14;
  const textW = leftW - 20;
  const companyName = PLATFORM_LEGAL_NAME.toUpperCase();
  const companyLines = [
    PLATFORM_ADDRESS,
    [PLATFORM_GSTIN ? `GSTIN: ${PLATFORM_GSTIN}` : "", PLATFORM_PAN ? `PAN: ${PLATFORM_PAN}` : ""].filter(Boolean).join("  |  "),
    PLATFORM_CIN ? `CIN: ${PLATFORM_CIN}` : "",
    // `State: ${stateWithCode(PLATFORM_STATE, PLATFORM_STATE_CODE)}`,
    [PLATFORM_EMAIL, PLATFORM_PHONE, PLATFORM_WEBSITE].filter(Boolean).join("  |  "),
  ].filter(Boolean);

  // Measure first so a long name, address or ID line wraps inside the card instead of onto the next line
  const nameFont = () => doc.font("Helvetica-Bold").fontSize(10).fillColor(COLORS.primary);
  const bodyFont = () => doc.font("Helvetica").fontSize(8.5).fillColor(COLORS.text);
  const lineGap = 4;
  const nameH = nameFont().heightOfString(companyName, { width: textW });
  const lineHeights = companyLines.map((line) => bodyFont().heightOfString(line, { width: textW }));
  const contentH = 12 + nameH + 5 + lineHeights.reduce((sum, h) => sum + h + lineGap, 0) + 6;
  const cardH = Math.max(136, contentH);

  drawRoundedCard(doc, PAGE.margin, y, leftW, cardH, COLORS.secondary, "#fffaf1");
  drawRoundedCard(doc, PAGE.margin + leftW + 14, y, rightW, cardH, COLORS.border, "#fffaf1");

  nameFont().text(companyName, PAGE.margin + 10, y + 12, { width: textW });
  let ty = y + 12 + nameH + 5;
  bodyFont();
  companyLines.forEach((line, idx) => {
    doc.text(line, PAGE.margin + 10, ty, { width: textW });
    ty += lineHeights[idx] + lineGap;
  });

  const metaX = PAGE.margin + leftW + 24;
  const metaW = rightW - 20;
  const place = stateWithCode(input.seller.state, input.seller.gstin?.slice(0, 2));
  [
    ["Invoice No.", input.invoiceNumber],
    ["Invoice Date", formatDate(input.periodEnd)],
    ["Period From", formatDate(input.periodStart)],
    ["Period To", formatDate(input.periodEnd)],
    ["Due Date", formatDate(dueDate)],
    ["Place of Supply", place],
    ["Reverse Charge", "No"],
    ["Currency", "INR (Rs.)"],
  ].forEach(([label, value], idx) => drawLabelValue(doc, label, value, metaX, y + 12 + idx * 16, metaW));

  return y + cardH + 12;
}

function drawAddressCards(doc: PDFKit.PDFDocument, input: BillingInvoicePdfInput, y: number): number {
  const cardW = (CONTENT_WIDTH - 14) / 2;
  const textW = cardW - 20;
  const rightX = PAGE.margin + cardW + 14;
  const { seller } = input;
  const name = safeText(seller.businessName || seller.name || seller.email, "Seller");
  const address = sellerAddress(seller) || "-";
  const detailLines = [
    [seller.gstin ? `GSTIN: ${seller.gstin}` : "", seller.pan ? `PAN: ${seller.pan}` : ""].filter(Boolean).join("  |  "),
    seller.state ? `State: ${stateWithCode(seller.state, seller.gstin?.slice(0, 2))}` : "",
    seller.cin ? `CIN: ${seller.cin}` : "",
    seller.merchantId ? `Merchant ID: ${seller.merchantId}` : "",
    [seller.phone, seller.email].filter(Boolean).join("  |  "),
  ].filter(Boolean);

  // Measure first so the cards grow with a long name or a multi-line address instead of overlapping
  const nameFont = () => doc.font("Helvetica-Bold").fontSize(8.5).fillColor(COLORS.text);
  const bodyFont = () => doc.font("Helvetica").fontSize(8.2).fillColor(COLORS.text);
  const lineGap = 3;
  const nameH = nameFont().heightOfString(name, { width: textW });
  const addressH = bodyFont().heightOfString(address, { width: textW });
  const detailHeights = detailLines.map((line) => doc.heightOfString(line, { width: textW }));
  const cardH = 25 + nameH + lineGap + addressH + 8 + detailHeights.reduce((sum, h) => sum + h + lineGap, 0) + 6;

  drawRoundedCard(doc, PAGE.margin, y, cardW, cardH);
  drawRoundedCard(doc, rightX, y, cardW, cardH);

  const writeParty = (x: number, title: string) => {
    doc.font("Helvetica-Bold").fontSize(8).fillColor(COLORS.subtle).text(title, x + 10, y + 10, { characterSpacing: 0.5 });
    let ty = y + 25;
    nameFont().text(name, x + 10, ty, { width: textW });
    ty += nameH + lineGap;
    bodyFont().text(address, x + 10, ty, { width: textW });
    ty += addressH + 8;
    detailLines.forEach((line, idx) => {
      doc.text(line, x + 10, ty, { width: textW });
      ty += detailHeights[idx] + lineGap;
    });
  };

  // Services are billed and supplied to the same registered address
  writeParty(PAGE.margin, "BILL TO");
  writeParty(rightX, "SHIP TO");
  return y + cardH + 12;
}

function drawTableHeader(doc: PDFKit.PDFDocument, y: number, useIgst: boolean) {
  const cols = getTableColumns(useIgst);
  doc.rect(PAGE.margin, y, CONTENT_WIDTH, 20).fill(COLORS.primary);
  doc.font("Helvetica-Bold").fontSize(7.2).fillColor("#fff8ec");
  for (const col of cols) {
    doc.text(col.label, col.x + 4, y + 6, { width: col.w - 8, align: col.align });
  }
  return y + 20;
}

function getTableColumns(useIgst: boolean) {
  if (useIgst) {
    return [
      { key: "idx", label: "#", x: PAGE.margin, w: 18, align: "center" as const },
      { key: "description", label: "Description", x: 44, w: 190, align: "left" as const },
      { key: "hsnSac", label: "HSN/SAC", x: 234, w: 48, align: "center" as const },
      { key: "qty", label: "Qty", x: 282, w: 30, align: "right" as const },
      { key: "rate", label: "Rate", x: 312, w: 48, align: "right" as const },
      { key: "gstRate", label: "GST %", x: 360, w: 38, align: "right" as const },
      { key: "taxableValue", label: "Taxable Val.", x: 398, w: 70, align: "right" as const },
      { key: "igst", label: "IGST", x: 468, w: 50, align: "right" as const },
      { key: "amount", label: "Amount", x: 518, w: 51, align: "right" as const },
    ];
  }
  return [
    { key: "idx", label: "#", x: PAGE.margin, w: 18, align: "center" as const },
    { key: "description", label: "Description", x: 44, w: 176, align: "left" as const },
    { key: "hsnSac", label: "HSN/SAC", x: 220, w: 46, align: "center" as const },
    { key: "qty", label: "Qty", x: 266, w: 30, align: "right" as const },
    { key: "rate", label: "Rate", x: 296, w: 42, align: "right" as const },
    { key: "gstRate", label: "GST %", x: 338, w: 38, align: "right" as const },
    { key: "taxableValue", label: "Taxable Val.", x: 376, w: 70, align: "right" as const },
    { key: "cgst", label: "CGST", x: 446, w: 42, align: "right" as const },
    { key: "sgst", label: "SGST", x: 488, w: 42, align: "right" as const },
    { key: "amount", label: "Amount", x: 530, w: 39, align: "right" as const },
  ];
}

function drawLineItems(doc: PDFKit.PDFDocument, items: InvoiceLineItem[], y: number, useIgst: boolean): number {
  let cursor = drawTableHeader(doc, y, useIgst);
  const cols = getTableColumns(useIgst);
  items.forEach((item, idx) => {
    const rowH = 34;
    if (idx % 2 === 0) doc.rect(PAGE.margin, cursor, CONTENT_WIDTH, rowH).fill(COLORS.row);
    doc.rect(PAGE.margin, cursor, CONTENT_WIDTH, rowH).stroke(COLORS.border);
    doc.font("Helvetica").fontSize(7.4).fillColor(COLORS.text);
    for (const col of cols) {
      const value = (() => {
        if (col.key === "idx") return String(idx + 1);
        if (col.key === "description") return item.description;
        if (col.key === "qty") return String(item.qty);
        if (col.key === "rate") return formatCurrency(item.rate);
        if (col.key === "gstRate") return `${item.gstRate}%`;
        if (["taxableValue", "cgst", "sgst", "igst", "amount"].includes(col.key)) return formatCurrency(item[col.key as keyof InvoiceLineItem] as number);
        return String(item[col.key as keyof InvoiceLineItem] ?? "");
      })();
      doc.font(col.key === "amount" || col.key === "taxableValue" ? "Helvetica-Bold" : "Helvetica");
      doc.text(value, col.x + 4, cursor + 9, { width: col.w - 8, align: col.align });
      if (col.key === "description") {
        doc.font("Helvetica").fontSize(6.8).fillColor(COLORS.subtle).text(item.subtext, col.x + 4, cursor + 20, { width: col.w - 8 });
        doc.fontSize(7.4).fillColor(COLORS.text);
      }
    }
    cursor += rowH;
  });
  return cursor + 8;
}

/** Draws the left column (words, terms) and the totals box; returns where each column ends. */
function drawSummary(
  doc: PDFKit.PDFDocument,
  input: BillingInvoicePdfInput,
  y: number,
): { leftBottom: number; rightBottom: number } {
  const summaryX = 325;
  const summaryW = PAGE.width - PAGE.margin - summaryX;
  const subtotal = input.taxableValue;
  const rounded = Math.round(input.netPayable);
  const roundOff = +(rounded - input.netPayable).toFixed(2);
  const total = +(input.netPayable + roundOff).toFixed(2);
  // Under IGST the CGST/SGST lines stay on the invoice at 0%
  const splitRate = input.igst > 0 || input.cgst + input.sgst === 0 ? 0 : input.gstRate / 2;
  const rows: Array<[string, number]> = [
    ["Subtotal", subtotal],
    ["Discount", 0],
    ["Taxable Value", input.taxableValue],
    [`CGST @${splitRate}%`, input.cgst],
    [`SGST @${splitRate}%`, input.sgst],
    ...(input.igst > 0 ? [[`IGST @${input.gstRate}%`, input.igst] as [string, number]] : []),
    ["Round Off", roundOff],
  ];

  doc.font("Helvetica-Bold").fontSize(7.5).fillColor(COLORS.subtle).text("AMOUNT IN WORDS", PAGE.margin, y);
  doc.font("Helvetica-Bold").fontSize(8.5).fillColor(COLORS.text).text(amountInWords(total), PAGE.margin, y + 14, { width: 285 });

  let leftY = y + 40;
  doc.font("Helvetica-Bold").fontSize(7.5).fillColor(COLORS.subtle).text("TERMS & CONDITIONS", PAGE.margin, leftY);
  leftY += 13;
  doc.font("Helvetica").fontSize(8).fillColor(COLORS.muted);
  PLATFORM_TERMS.forEach((term, index) => {
    doc.text(`${index + 1}. ${term}`, PAGE.margin + 3, leftY, { width: 285 });
    leftY += 13;
  });
  leftY += 6;
  doc.font("Helvetica-Bold").fontSize(7.5).fillColor(COLORS.subtle).text("DECLARATION", PAGE.margin, leftY);
  leftY += 13;
  doc.font("Helvetica").fontSize(8).fillColor(COLORS.muted).text(
    "We declare that this invoice reflects the actual value of services supplied and that all particulars stated herein are true and correct.",
    PAGE.margin,
    leftY,
    { width: 285 },
  );

  const summaryH = 32 + rows.length * 16;
  drawRoundedCard(doc, summaryX, y - 2, summaryW, summaryH, COLORS.secondary, "#fffaf1");
  let sy = y + 12;
  doc.font("Helvetica").fontSize(8.5).fillColor(COLORS.muted);
  rows.forEach(([label, value]) => {
    doc.text(label, summaryX + 12, sy, { width: 115 });
    doc.fillColor(COLORS.text).text(formatCurrency(value), summaryX + 130, sy, { width: summaryW - 145, align: "right" });
    doc.fillColor(COLORS.muted);
    sy += 16;
  });
  doc.moveTo(summaryX + 12, sy - 4).lineTo(summaryX + summaryW - 12, sy - 4).lineWidth(0.5).stroke(COLORS.primary);
  doc.font("Helvetica-Bold").fontSize(10).fillColor(COLORS.primary).text("Total", summaryX + 12, sy + 2);
  doc.text(formatMoney(total), summaryX + 130, sy + 2, { width: summaryW - 145, align: "right" });

  return { leftBottom: leftY + 24, rightBottom: y - 2 + summaryH };
}

/** Space between the totals box and the signature, and the signature block's height. */
const SIGNATURE_BLOCK_GAP = 16;
const SIGNATURE_BLOCK_H = 80;

function drawSignatoryAndFooter(doc: PDFKit.PDFDocument, y: number) {
  const signW = 230;
  const signX = PAGE.width - PAGE.margin - signW;
  const forLine = `For ${PLATFORM_LEGAL_NAME}`;
  doc.font("Helvetica-Bold").fontSize(8.5).fillColor(COLORS.text);
  const forH = doc.heightOfString(forLine, { width: signW, align: "center" });
  doc.text(forLine, signX, y, { width: signW, align: "center" });

  const lineY = y + Math.max(62, forH + 50);
  const signaturePath = getSignaturePath();
  if (signaturePath) {
    try {
      doc.image(signaturePath, signX + (signW - 140) / 2, lineY - 46, { fit: [140, 42], align: "center", valign: "bottom" });
    } catch {
      // Unreadable image — leave the space blank rather than fail the invoice
    }
  }
  doc.moveTo(signX + 40, lineY).lineTo(signX + signW - 40, lineY).lineWidth(0.7).stroke(COLORS.primary);
  doc.font("Helvetica").fontSize(8).fillColor(COLORS.muted).text("Authorized Signatory", signX, lineY + 6, { width: signW, align: "center" });
  doc.moveTo(PAGE.margin, PAGE.height - 50).lineTo(PAGE.width - PAGE.margin, PAGE.height - 50).lineWidth(0.5).stroke(COLORS.border);
  doc.font("Helvetica").fontSize(7.2).fillColor(COLORS.subtle).text(
    "This is a computer-generated invoice and does not require a physical signature.",
    PAGE.margin,
    PAGE.height - 37,
    { width: CONTENT_WIDTH, align: "center" },
  );
}

export async function generateBillingInvoicePdf(input: BillingInvoicePdfInput): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: "A4",
      margins: { top: PAGE.margin, bottom: PAGE.margin, left: PAGE.margin, right: PAGE.margin },
      bufferPages: true,
    });

    const chunks: Buffer[] = [];
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    loadPlatformDetails();
    drawHeader(doc);
    const dueDate = addBusinessDays(input.periodEnd, Number(process.env.INVOICE_DUE_DAYS || 15));
    let y = drawCompanyAndMeta(doc, input, dueDate);
    y = drawAddressCards(doc, input, y);

    const items = buildLineItems(input);
    const useIgst = input.igst > 0;
    y = drawLineItems(doc, items, y, useIgst);

    // The signature sits under the totals box (right column), beside the terms (left column).
    // Both columns move to a new page together when they no longer fit under the table.
    const summaryRows = useIgst ? 7 : 6;
    const leftColumnH = 149;
    const rightColumnH = 32 + summaryRows * 16 + SIGNATURE_BLOCK_GAP + SIGNATURE_BLOCK_H;
    if (y + 4 + Math.max(leftColumnH, rightColumnH) > PAGE.height - 56) {
      doc.addPage();
      y = PAGE.margin;
    }
    const { rightBottom } = drawSummary(doc, input, y + 4);
    drawSignatoryAndFooter(doc, rightBottom + SIGNATURE_BLOCK_GAP);

    doc.end();
  });
}
