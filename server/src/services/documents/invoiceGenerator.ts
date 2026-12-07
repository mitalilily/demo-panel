import PDFDocument from "pdfkit";
import type { IOrder } from "../../models/Order.js";
import { PickupAddress } from "../../models/PickupAddress.js";
import { generateBarcodePng } from "./barcode.js";

/**
 * Generate a shipping invoice PDF for an order.
 * Returns a Buffer containing the PDF.
 */
export async function generateInvoice(order: IOrder): Promise<Buffer> {
  const [pickupAddr, awbBarcodePng] = await Promise.all([
    PickupAddress.findById(order.pickupAddressId).lean(),
    generateBarcodePng(order.awb, { height: 10, scale: 3 }).catch(() => null),
  ]);

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: "A4",
      margins: { top: 40, bottom: 40, left: 40, right: 40 },
    });

    const chunks: Buffer[] = [];
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    const pageWidth = 595.28; // A4
    const contentWidth = pageWidth - 80; // margins
    let y = 40;

    // ── Header ──
    doc.fontSize(18).font("Helvetica-Bold").text("TAX INVOICE", 40, y, {
      width: contentWidth,
      align: "center",
    });
    y += 30;

    // Invoice details
    doc.fontSize(9).font("Helvetica");
    doc.text(`Invoice No: INV-${order.orderId}`, 40, y);
    doc.text(`Date: ${order.orderDate}`, 350, y);
    y += 14;
    doc.text(`Order No: ${order.orderId}`, 40, y);
    doc.text(`AWB: ${order.awb}`, 350, y);
    y += 14;
    doc.text(`Payment: ${order.paymentType.toUpperCase()}`, 40, y);
    doc.text(`Courier: ${order.serviceProvider}`, 350, y);
    y += 20;

    // AWB Barcode
    if (awbBarcodePng) {
      try {
        doc.image(awbBarcodePng, 40, y, { fit: [200, 40] });
        y += 44;
      } catch {
        y += 4;
      }
    } else {
      y += 4;
    }

    // Divider
    doc.moveTo(40, y).lineTo(pageWidth - 40, y).lineWidth(0.5).stroke();
    y += 16;

    // ── Seller / Buyer columns ──
    const colWidth = contentWidth / 2 - 10;

    // From
    doc.fontSize(10).font("Helvetica-Bold").text("Sold By / Ship From:", 40, y);
    y += 16;
    doc.fontSize(9).font("Helvetica");
    if (pickupAddr) {
      doc.text(pickupAddr.contactName, 40, y, { width: colWidth });
      y += 12;
      doc.text(pickupAddr.addressLine1, 40, y, { width: colWidth });
      y += 12;
      if (pickupAddr.addressLine2) {
        doc.text(pickupAddr.addressLine2, 40, y, { width: colWidth });
        y += 12;
      }
      doc.text(`${pickupAddr.city}, ${pickupAddr.state} - ${pickupAddr.pincode}`, 40, y, { width: colWidth });
      y += 12;
      doc.text(`Phone: ${pickupAddr.phone}`, 40, y);
    }

    // To (right column, same vertical position)
    const buyerStartY = y - (pickupAddr?.addressLine2 ? 48 : 36);
    const rightX = 40 + colWidth + 20;
    doc.fontSize(10).font("Helvetica-Bold").text("Ship To:", rightX, buyerStartY - 16);
    doc.fontSize(9).font("Helvetica");
    let by = buyerStartY;
    const d = order.deliveryAddress;
    doc.text(d.contactName, rightX, by, { width: colWidth });
    by += 12;
    doc.text(d.addressLine1, rightX, by, { width: colWidth });
    by += 12;
    if (d.addressLine2) {
      doc.text(d.addressLine2, rightX, by, { width: colWidth });
      by += 12;
    }
    doc.text(`${d.city}, ${d.state} - ${d.pincode}`, rightX, by, { width: colWidth });
    by += 12;
    doc.text(`Phone: ${d.phone}`, rightX, by);

    y = Math.max(y, by) + 24;

    // Divider
    doc.moveTo(40, y).lineTo(pageWidth - 40, y).lineWidth(0.5).stroke();
    y += 10;

    // ── Product Table Header ──
    const cols = {
      name: { x: 40, w: 180 },
      hsn: { x: 220, w: 70 },
      qty: { x: 290, w: 50 },
      price: { x: 340, w: 80 },
      tax: { x: 420, w: 60 },
      total: { x: 480, w: 75 },
    };

    doc.fontSize(9).font("Helvetica-Bold");
    doc.text("Product", cols.name.x, y, { width: cols.name.w });
    doc.text("HSN", cols.hsn.x, y, { width: cols.hsn.w });
    doc.text("Qty", cols.qty.x, y, { width: cols.qty.w, align: "right" });
    doc.text("Unit Price", cols.price.x, y, { width: cols.price.w, align: "right" });
    doc.text("Tax %", cols.tax.x, y, { width: cols.tax.w, align: "right" });
    doc.text("Total", cols.total.x, y, { width: cols.total.w, align: "right" });
    y += 16;

    doc.moveTo(40, y).lineTo(pageWidth - 40, y).lineWidth(0.3).stroke();
    y += 8;

    // ── Product Rows ──
    doc.font("Helvetica").fontSize(9);
    let subtotal = 0;
    let totalTax = 0;

    for (const product of order.products) {
      const lineTotal = product.unitPrice * product.quantity;
      const taxAmount = product.taxRate ? (lineTotal * product.taxRate) / 100 : 0;
      subtotal += lineTotal;
      totalTax += taxAmount;

      doc.text(product.name, cols.name.x, y, { width: cols.name.w });
      doc.text(product.hsn || "-", cols.hsn.x, y, { width: cols.hsn.w });
      doc.text(String(product.quantity), cols.qty.x, y, { width: cols.qty.w, align: "right" });
      doc.text(`Rs.${product.unitPrice.toFixed(2)}`, cols.price.x, y, { width: cols.price.w, align: "right" });
      doc.text(product.taxRate ? `${product.taxRate}%` : "-", cols.tax.x, y, { width: cols.tax.w, align: "right" });
      doc.text(`Rs.${lineTotal.toFixed(2)}`, cols.total.x, y, { width: cols.total.w, align: "right" });
      y += 16;
    }

    y += 4;
    doc.moveTo(40, y).lineTo(pageWidth - 40, y).lineWidth(0.3).stroke();
    y += 12;

    // ── Totals ──
    const totalX = cols.price.x;
    const totalValX = cols.total.x;
    const totalW = cols.total.w;

    doc.font("Helvetica").fontSize(9);
    doc.text("Subtotal:", totalX, y, { width: 140 });
    doc.text(`Rs.${subtotal.toFixed(2)}`, totalValX, y, { width: totalW, align: "right" });
    y += 14;

    if (totalTax > 0) {
      doc.text("Tax:", totalX, y, { width: 140 });
      doc.text(`Rs.${totalTax.toFixed(2)}`, totalValX, y, { width: totalW, align: "right" });
      y += 14;
    }

    doc.text("Shipping:", totalX, y, { width: 140 });
    doc.text(`Rs.${order.rate.freightCharge.toFixed(2)}`, totalValX, y, { width: totalW, align: "right" });
    y += 14;

    if (order.rate.codCharges > 0) {
      doc.text("COD Charges:", totalX, y, { width: 140 });
      doc.text(`Rs.${order.rate.codCharges.toFixed(2)}`, totalValX, y, { width: totalW, align: "right" });
      y += 14;
    }

    y += 4;
    doc.moveTo(totalX, y).lineTo(pageWidth - 40, y).lineWidth(0.5).stroke();
    y += 8;

    const grandTotal = subtotal + totalTax;
    doc.font("Helvetica-Bold").fontSize(11);
    doc.text("Total:", totalX, y, { width: 140 });
    doc.text(`Rs.${grandTotal.toFixed(2)}`, totalValX, y, { width: totalW, align: "right" });
    y += 24;

    // ── Package Info ──
    doc.fontSize(8).font("Helvetica");
    doc.text(`Package: ${order.weight}g | ${order.length}×${order.breadth}×${order.height} cm | Chargeable: ${order.chargeableWeight}g`, 40, y, { width: contentWidth });

    doc.end();
  });
}
