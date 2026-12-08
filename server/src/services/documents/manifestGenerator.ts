import PDFDocument from "pdfkit";
import fs from "node:fs";
import path from "node:path";
import type { IOrder } from "../../models/Order.js";

// ── Layout constants (A4: 595.28 × 841.89 pt) ──

const PAGE_W = 595.28;
const PAGE_H = 841.89;
const BM = 30;                           // border margin
const PAD = 10;                          // padding inside border
const CX = BM + PAD;                    // content left x = 40
const CW = PAGE_W - 2 * CX;            // content width = 515.28
const CR = CX + CW;                     // content right x = 555.28
const CONTENT_TOP = BM + PAD;           // 40
const CONTENT_BOT = PAGE_H - BM - PAD; // 801.89

// Table columns (total = CW = 515.28)
const COL_SNO = { x: CX, w: 40 };
const COL_ORDER = { x: CX + 40, w: 70 };
const COL_AWB = { x: CX + 110, w: 130 };
const COL_CONT = { x: CX + 240, w: CW - 240 }; // 275.28

const ROW_H = 22;   // minimum row height
const TH_H = 20;   // table header row height
const FOOTER_H = 140;  // reserved height for fill-in footer section
const MANIFEST_HEADER_H = 70; // height consumed by manifest title block

const FONT_REG = path.resolve(process.cwd(), "src/assets/label-reference/Figtree-400.ttf");
const FONT_BOLD = path.resolve(process.cwd(), "src/assets/label-reference/Figtree-700.ttf");
const WORDMARK_PATH = path.resolve(process.cwd(), "src/assets/demo-panel-wordmark.png");

function loadWordmark(): Buffer | null {
  try { return fs.readFileSync(WORDMARK_PATH); }
  catch { return null; }
}

// ── Formatters ──

function slugToName(slug: string): string {
  return slug
    .split("_")
    .map(p => {
      if (p === "b2b") return "B2B";
      if (p === "1kg") return "1Kg";
      return p.charAt(0).toUpperCase() + p.slice(1);
    })
    .join(" ");
}

function formatContents(order: IOrder): string {
  if (!Array.isArray(order.products) || order.products.length === 0) return "-";
  return order.products
    .map(p => `${p.name} - Rs.${p.unitPrice} | Qty: ${p.quantity}`)
    .join("\n");
}

function formatDate(d: Date): string {
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  return `${dd}-${mm}-${d.getFullYear()}`;
}

function genManifestId(): string {
  return String(Math.floor(Date.now() / 100) % 10_000_000_000).padStart(10, "0");
}

// ── Drawing primitives ──

function drawPageBorder(doc: InstanceType<typeof PDFDocument>): void {
  doc.save();
  doc.rect(BM, BM, PAGE_W - 2 * BM, PAGE_H - 2 * BM).lineWidth(1.5).strokeColor("#000000").stroke();
  doc.restore();
}

function drawManifestHeader(
  doc: InstanceType<typeof PDFDocument>,
  manifestId: string,
  courierName: string,
  totalOrders: number,
  wordmark: Buffer | null,
): number {
  const y0 = CONTENT_TOP + 6;

  // Left: wordmark logo (or fallback text)
  if (wordmark) {
    // Render the wordmark image; scale to fit within ~150 × 36 pt
    doc.image(wordmark, CX, y0, { fit: [150, 36] });
  } else {
    doc.font(FONT_BOLD).fontSize(16).fillColor("#000000");
    doc.text("SearchCraft Manifest", CX, y0, { width: CW / 2 - 5, lineBreak: false });
  }

  // Right: manifest info block (all four lines)
  const rX = CX + CW / 2 + 5;
  const rW = CW / 2 - 5;
  doc.font(FONT_REG).fontSize(9).fillColor("#000000");
  doc.text(`Manifest ID: ${manifestId}`,                    rX, y0,      { width: rW, lineBreak: false });
  doc.text(`Total shipments to dispatch: ${totalOrders}`,   rX, y0 + 14, { width: rW, lineBreak: false });
  doc.text(`Courier: ${courierName}`,                       rX, y0 + 28, { width: rW, lineBreak: false });
  doc.text(`Generated on: ${formatDate(new Date())}`,       rX, y0 + 42, { width: rW, lineBreak: false });

  // Horizontal rule below header (spans full inner width, touching the border)
  const lineY = y0 + 62;
  doc.save();
  doc.lineWidth(1).strokeColor("#000000").moveTo(BM, lineY).lineTo(PAGE_W - BM, lineY).stroke();
  doc.restore();

  return lineY + 8;
}

function drawTableHeader(doc: InstanceType<typeof PDFDocument>, y: number): number {
  // Header background
  doc.save();
  doc.rect(CX, y, CW, TH_H).fill("#e5e7eb");
  doc.restore();

  // Outer border of header row
  doc.save();
  doc.rect(CX, y, CW, TH_H).lineWidth(1).strokeColor("#000000").stroke();
  doc.restore();

  // Column dividers in header
  drawColDividers(doc, y, TH_H);

  // Header labels
  doc.font(FONT_BOLD).fontSize(9).fillColor("#000000");
  doc.text("S.No.", COL_SNO.x + 4, y + 6, { width: COL_SNO.w - 8, lineBreak: false });
  doc.text("Order no", COL_ORDER.x + 4, y + 6, { width: COL_ORDER.w - 8, lineBreak: false });
  doc.text("Awb no", COL_AWB.x + 4, y + 6, { width: COL_AWB.w - 8, lineBreak: false });
  doc.text("Contents", COL_CONT.x + 4, y + 6, { width: COL_CONT.w - 8, lineBreak: false });

  return y + TH_H;
}

function drawColDividers(doc: InstanceType<typeof PDFDocument>, y: number, h: number): void {
  doc.save();
  doc.lineWidth(0.75).strokeColor("#000000");
  for (const dx of [COL_ORDER.x, COL_AWB.x, COL_CONT.x]) {
    doc.moveTo(dx, y).lineTo(dx, y + h).stroke();
  }
  doc.restore();
}

function computeRowHeight(doc: InstanceType<typeof PDFDocument>, order: IOrder): number {
  doc.font(FONT_REG).fontSize(9);
  const textH = doc.heightOfString(formatContents(order), { width: COL_CONT.w - 8 });
  return Math.max(ROW_H, textH + 10);
}

function drawRow(
  doc: InstanceType<typeof PDFDocument>,
  order: IOrder,
  index: number,
  y: number,
  rowH: number,
): number {
  // Row border
  doc.save();
  doc.rect(CX, y, CW, rowH).lineWidth(0.75).strokeColor("#000000").stroke();
  doc.restore();

  // Column dividers
  drawColDividers(doc, y, rowH);

  // Cell text
  const ty = y + 6;
  doc.font(FONT_REG).fontSize(9).fillColor("#000000");
  doc.text(String(index + 1), COL_SNO.x + 4, ty, { width: COL_SNO.w - 8, lineBreak: false });
  doc.text(order.orderId || "-", COL_ORDER.x + 4, ty, { width: COL_ORDER.w - 8, lineBreak: false });
  doc.text(order.awb || "-", COL_AWB.x + 4, ty, { width: COL_AWB.w - 8, lineBreak: false });
  doc.text(formatContents(order), COL_CONT.x + 4, ty, { width: COL_CONT.w - 8 });

  return y + rowH;
}

function drawFooter(doc: InstanceType<typeof PDFDocument>, y: number): void {
  y += 10;

  // "To Be Filled By..." section label
  doc.font(FONT_REG).fontSize(9).fillColor("#000000");
  doc.text("To Be Filled By Logistics Executive", CX, y, { width: CW, lineBreak: false });
  y += 16;

  // Top rule
  doc.save();
  doc.lineWidth(0.75).strokeColor("#000000").moveTo(CX, y).lineTo(CR, y).stroke();
  doc.restore();
  y += 14;

  // Fill-in fields
  const lX = CX;            // left column x
  const rX = CX + CW / 2 + 10; // right column x
  const lineLen = 110;       // underline length
  const lineGap = 20;        // vertical gap between fields

  const fields: Array<{ label: string; x: number; row: number }> = [
    { label: "Pick up time:", x: lX, row: 0 },
    { label: "FE Name:", x: lX, row: 1 },
    { label: "FE Signature:", x: lX, row: 2 },
    { label: "FE Phone:", x: lX, row: 3 },
    { label: "Total items picked:", x: rX, row: 0 },
    { label: "Seller Name:", x: rX, row: 1 },
    { label: "Seller Signature:", x: rX, row: 2 },
  ];

  doc.font(FONT_BOLD).fontSize(9).fillColor("#000000");
  for (const f of fields) {
    const fy = y + f.row * lineGap;
    doc.text(f.label, f.x, fy, { lineBreak: false });
    const lw = doc.widthOfString(f.label);
    doc.save();
    doc.lineWidth(0.75).strokeColor("#000000")
      .moveTo(f.x + lw + 5, fy + 9)
      .lineTo(f.x + lw + 5 + lineLen, fy + 9)
      .stroke();
    doc.restore();
  }

  y += 4 * lineGap + 8;

  // Bottom rule
  doc.save();
  doc.lineWidth(0.75).strokeColor("#000000").moveTo(CX, y).lineTo(CR, y).stroke();
  doc.restore();
}

// ── Public API ──

/**
 * Generate a pickup manifest PDF matching the SearchCraft manifest design.
 * Supports multi-page output when the order count exceeds one page.
 */
export async function generateManifest(orders: IOrder[]): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: "A4",
      autoFirstPage: true,
      margins: { top: 0, bottom: 0, left: 0, right: 0 },
    });

    try {
      doc.registerFont("Figtree", FONT_REG);
      doc.registerFont("Figtree-Bold", FONT_BOLD);
    } catch {
      // Fall back to built-in Helvetica if custom fonts fail to load
    }

    const chunks: Buffer[] = [];
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    const manifestId = genManifestId();
    const courierName = orders.length > 0 ? slugToName(orders[0].serviceProvider) : "—";
    const wordmark = loadWordmark();

    // Pre-compute all row heights (needs font set correctly)
    const rowHeights = orders.map(o => computeRowHeight(doc, o));

    // ── Page 1: border + manifest header + table ──
    drawPageBorder(doc);
    let y = drawManifestHeader(doc, manifestId, courierName, orders.length, wordmark);
    y = drawTableHeader(doc, y);

    for (let i = 0; i < orders.length; i++) {
      const rh = rowHeights[i];
      const isLast = i === orders.length - 1;

      // Reserve footer space on the last row's page
      if (y + rh + (isLast ? FOOTER_H : 0) > CONTENT_BOT) {
        doc.addPage();
        drawPageBorder(doc);
        y = CONTENT_TOP;
        y = drawTableHeader(doc, y);
      }

      y = drawRow(doc, orders[i], i, y, rh);
    }

    // Footer: add a new page if not enough room
    if (y + FOOTER_H > CONTENT_BOT) {
      doc.addPage();
      drawPageBorder(doc);
      y = CONTENT_TOP;
    }
    drawFooter(doc, y);

    doc.end();
  });
}
