import fs from "node:fs";
import path from "node:path";
import { load } from "cheerio";
import bwipjs from "bwip-js";
import type { IOrder } from "../../models/Order.js";
import type { ILabelSettings } from "../../models/LabelSettings.js";

// Keep the supplied artwork intact. Bind data on a fresh DOM for each label.
const source = fs.readFileSync(path.resolve(process.cwd(), "src/assets/label-reference/source.html"), "utf8");
const reference = load(source);
export const referenceCss = reference("style").text();
export const referenceTemplates = reference(".dv-opt").toArray().map((element, index) => {
  const option = reference(element);
  const card = option.children(".dv-card").first();
  return {
    id: `template-${String(index + 1).padStart(2, "0")}`,
    sourceId: option.attr("id")!,
    title: option.find(".dv-olabel b").first().text(),
    html: reference.html(card),
    width: parseFloat(card.css("width") || "400"),
    height: parseFloat(card.css("height") || "600"),
  };
});

export function getReferenceTemplate(id: string) {
  return referenceTemplates.find((template) => template.id === id) ?? referenceTemplates[0];
}

type Address = { contactName?: string; addressLine1?: string; addressLine2?: string; city?: string; state?: string; pincode?: string; phone?: string; gstNumber?: string };
export type ReferenceSettings = Partial<ILabelSettings>;

export function getLabelRecipientName(name?: string, phone?: string) {
  const cleaned = (name || "").replace(/\s+/g, " ").trim();
  const nameDigits = cleaned.replace(/\D/g, "");
  const phoneDigits = (phone || "").replace(/\D/g, "");
  const letterCount = (cleaned.match(/\p{L}/gu) || []).length;
  if (letterCount < 2 || (phoneDigits && nameDigits === phoneDigits)) return "Recipient";
  return cleaned;
}

export function renderReferenceLabel(id: string, settings: ReferenceSettings, order?: IOrder, pickup?: Address | null, logo?: string, courierName?: string) {
  const template = getReferenceTemplate(id);
  const fourUp = settings.labelSize === "A4" && settings.a4LabelsPerPage === 4;
  const width = template.sourceId === "1e" ? fourUp ? 294 : 590 : template.width;
  const height = template.sourceId === "1e" ? fourUp ? 417.75 : 404 : template.height;
  const $ = load(template.html, null, false);
  $("sc-if").each((_, element) => {
    const el = $(element);
    const key = el.attr("value") || "";
    if ((key.includes("showReturnAddress") && settings.hideRtoAddress) || key.includes(fourUp ? "sheetTwoUp" : "sheetFourUp")) el.remove();
    else {
      if (key.includes("showReturnAddress")) el.children().attr("data-return", "true");
      el.replaceWith(el.contents());
    }
  });
  const qrPath = source.match(/const QR_PATH = "([^"]+)"/)?.[1] || "";
  $("path[d='{{ qrPath }}']").attr("d", qrPath);
  // The A4 reference contains distinct example shipments; extract a single slot for real pagination.
  if (template.sourceId === "1e") {
    const slot = $(".dv-card > div").eq(1).children("div").first();
    if (slot.length) {
      const markup = slot.clone().addClass("lb").css({ width: `${width}px`, height: `${height}px`, flex: "none" });
      $.root().empty().append(markup);
    }
  }

  const recipient = order?.deliveryAddress;
  const recipientName = getLabelRecipientName(recipient?.contactName, recipient?.phone);
  const rto: Address = order?.rtoAddress || pickup || {};
  const currency = (value: number) => `\u20b9${value.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const date = order ? new Date(order.orderDate || order.createdAt) : null;
  const dateText = date && !Number.isNaN(date.valueOf()) ? date.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }) : "";
  const shortDate = dateText.replace(/\d{4}$/, year => year.slice(-2));
  const numericDate = date && !Number.isNaN(date.valueOf()) ? date.toLocaleDateString("en-GB", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Asia/Kolkata" }).replaceAll("/", ".") : "";
  const provider = order?.serviceProvider.replace(/[_-]/g, " ").replace(/\bb2c\b/gi, "").trim() || "";
  const mode = /express|air/i.test(courierName || "") ? "EXPRESS" : /surface/i.test(courierName || "") ? "SURFACE" : "PARCEL";
  const productNames = ["Cold-Pressed Coconut Oil 500ml", "Coconut Oil 500ml", "Beeswax Wrap Set, 3 pc", "Beeswax Wrap Set, 3pc", "Beeswax Wrap Set", "Beeswax Wrap", "Terracotta Planter, Small", "Terracotta Planter, S", "Planter, S", "Soy Candle, Vetiver"];
  const products = order?.products || [];
  const replacements: Array<[string, string]> = order ? [
    ["402, Sunrise Residency, 14th Cross, HSR Layout Sector 6, Bengaluru, Karnataka", [recipient?.addressLine1, recipient?.addressLine2, recipient?.city, recipient?.state].filter(Boolean).join(", ")],
    ["402, Sunrise Residency, 14th Cross, HSR Layout Sector 6", [recipient?.addressLine1, recipient?.addressLine2].filter(Boolean).join(", ")],
    ["402, Sunrise Residency, 14th Cross,", recipient?.addressLine1 || ""],
    ["402 Sunrise Residency", recipient?.addressLine1 || ""],
    ["14th Cross, HSR Layout Sector 6", recipient?.addressLine2 || ""],
    ["HSR Layout Sector 6, Bengaluru, Karnataka", [recipient?.addressLine2, recipient?.city, recipient?.state].filter(Boolean).join(", ")],
    ["HSR Layout Sector 6, Bengaluru", [recipient?.addressLine2, recipient?.city].filter(Boolean).join(", ")],
    ["HSR Layout Sector 6", recipient?.addressLine2 || ""],
    ["Bengaluru, Karnataka", [recipient?.city, recipient?.state].filter(Boolean).join(", ")],
    ["Ananya Sharma", recipientName], ["Ananya", recipientName], ["Sharma", ""],
    ["560102", recipient?.pincode || ""], ["Karnataka", recipient?.state || ""],
    ["BENGALURU", (recipient?.city || "").toUpperCase()],
    ["TEL +91 98450 22147", settings.hideCustomerMobile ? "" : recipient?.phone || ""],
    ["+91 98450 22147", settings.hideCustomerMobile ? "" : recipient?.phone || ""],
    ["+91 98450", settings.hideCustomerMobile ? "" : recipient?.phone || ""], ["22147", ""],
    ["ORD-2026-884517", order.clientOrderId || order.orderId],
    ["ACCOUNT 4471-08", order.orderId],
    ...["SURFACE EXPRESS", "SURFACE", "Surface", "EXPRESS", "DOMESTIC PRIORITY", "DOM PRIORITY", "Domestic Priority", "Priority", "SAME-DAY", "Same-day", "Speed Post"].map((text): [string, string] => [text, mode]),
    ["25 AUG 2026", dateText.toUpperCase()], ["11 AUG 2026", dateText.toUpperCase()], ["11 AUG 26", shortDate.toUpperCase()],
    ["11 Aug 2026", dateText], ["11 Aug", dateText.replace(/ \d{4}$/, "")], ["11.08.2026", numericDate], ["11.08.26", numericDate.replace(/\d{4}$/, year => year.slice(-2))],
    ["1.240", (order.weight / 1000).toFixed(3)], ["1.24", (order.weight / 1000).toFixed(2)], ["0.90", (order.weight / 1000).toFixed(2)],
    ["4 units", `${products.reduce((sum, p) => sum + p.quantity, 0)} units`], ["4 items", `${products.reduce((sum, p) => sum + p.quantity, 0)} items`], ["3 SKU", `${products.length} SKU`],
    ["\u20b91,248.00", settings.hideOrderAmount ? "" : currency(order.paymentType === "cod" ? order.codAmount : order.orderAmount)],
    ["\u20b91,248", settings.hideOrderAmount ? "" : currency(order.paymentType === "cod" ? order.codAmount : order.orderAmount)],
    ["\u20b9690.00", settings.hideOrderAmount ? "" : currency(order.paymentType === "cod" ? order.codAmount : order.orderAmount)],
    ...["DL 9400 8912 3456 78", "DL 6621 4408 91", "EK 7714 2265 08", "8912 3456 7890 12", "SFX 4471 8890 24", "FMPP 0092 4471 88", "6612 4478 9903", "XB 3390 5527 041", "SFX 7781 2049 66", "EM 4471 8890 3 IN"].map((text): [string, string] => [text, order.awb]),
    ...["Delhivery Surface", "Delhivery", "DELHIVERY", "Ekart Logistics", "Ekart", "Blue Dart", "Shadowfax", "XpressBees", "India Post", "Generic courier", "[ COURIER MARK ]"].map((text): [string, string] => [text, provider]),
    ...["BLR / HSR-06 / D14", "BLR / HSR-06 \u00b7 D-14", "BLR / HSR-06 \u00b7 D14", "BLR/HSR-06", "BLR / HSR-06", "HSR-06 / D14", "HSR-06", "HSR/06", "SORT D-14", "D-14", "BLR"].map((text): [string, string] => [text, ""]),
  ] : [];
  replacements.sort((a, b) => b[0].length - a[0].length);
  const pattern = replacements.length ? new RegExp(replacements.map(([text]) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"), "g") : null;
  const values = new Map(replacements);
  const originalTexts = $("*").contents().filter((_, node) => node.type === "text").toArray();
  for (const node of originalTexts) {
    if (node.type !== "text") continue;
    const original = node.data;
    const parent = $(node.parent!);
    const productIndex = productNames.findIndex((name) => original.includes(name));
    if (productIndex >= 0) {
      const index = productIndex < 2 ? 0 : productIndex < 6 ? 1 : 2;
      if (settings.hideProduct) { (parent.is("span") ? parent.parent() : parent).css("visibility", "hidden"); continue; }
      if (order) {
        const product = products[index];
        node.data = product ? (index === 2 ? products.slice(2).map(p => p.name).join("; ") : product.name) : "";
        if (product) {
          const detail = [!settings.hideHsn && product.hsn ? `HSN ${product.hsn}` : "", !settings.hideTotalAmount ? currency(product.unitPrice * product.quantity) : ""].filter(Boolean).join(" \u00b7 ");
          if (detail) node.data += ` (${detail})`;
        }
        parent.parent().find(".mono, b").each((_, quantity) => {
          if (/^\u00d7\d+$/.test($(quantity).text().trim())) $(quantity).text(settings.hideQty || !product ? "" : `\u00d7${product.quantity}`);
        });
      }
      if (node.data !== original) parent.attr("data-label-fit", "true");
      continue;
    }
    const isReturn = !!parent.closest("[data-return]").length || /Return|seller/i.test(parent.parent().text()) && /Little Acre|Plot 22|560099|4712|29AAFCL/.test(original);
    if (/Little Acre|LITTLE ACRE|Plot 22|PLOT 22|560099|4712|29AAFCL/.test(original)) {
      const address = isReturn ? rto : pickup || {};
      const hideName = isReturn ? settings.hideRtoName : settings.hidePickupName;
      const hideAddress = isReturn ? settings.hideRtoAddress : settings.hidePickupAddress;
      const hidePhone = isReturn ? settings.hideRtoMobile : settings.hidePickupMobile;
      let text = original;
      if (order) {
        text = text.replace(/Little Acre Goods|LITTLE ACRE GOODS/g, hideName ? "" : address.contactName || "")
          .replace(/(?:, |\u00b7 )?Plot 22, Sarjapur Industrial Estate,?\s*(?:Bengaluru,?\s*(?:Karnataka\s*)?560099)?|PLOT 22, SARJAPUR INDUSTRIAL ESTATE/g, hideAddress ? "" : [address.addressLine1, address.addressLine2, address.city, address.state, address.pincode].filter(Boolean).join(", "))
          .replace(/BENGALURU KA 560099|Bengaluru, Karnataka 560099/g, "")
          .replace(/\+91 80 4712 9900/g, hidePhone ? "" : address.phone || "")
          .replace(/GSTIN 29AAFCL2201R1ZP/g, settings.hideGstNumber ? "" : address.gstNumber ? `GSTIN ${address.gstNumber}` : "");
      } else {
        if (hideName) text = text.replace(/Little Acre Goods|LITTLE ACRE GOODS/g, "");
        if (hideAddress) text = text.replace(/(?:, |\u00b7 )?Plot 22[^+]*|PLOT 22, SARJAPUR INDUSTRIAL ESTATE|BENGALURU KA 560099/g, "");
        if (hidePhone) text = text.replace(/\+91 80 4712 9900/g, "");
        if (settings.hideGstNumber) text = text.replace(/GSTIN 29AAFCL2201R1ZP/g, "");
      }
      node.data = pattern ? text.replace(pattern, match => values.get(match) || "") : text;
    } else if (pattern) node.data = original.replace(pattern, match => values.get(match) || "");
    if (settings.hideCustomerMobile && /98450|22147|99012|97400|98867/.test(original)) node.data = "";
    if (settings.hideQty && /^\s*\u00d7\d+\s*$/.test(original)) node.data = "";
    if (settings.hideOrderAmount && /\u20b9/.test(original)) node.data = "";
    if (order && /^(COD|PREPAID|CASH ON DELIVERY)$/.test(original.trim())) node.data = order.paymentType.toUpperCase();
    if (order && order.paymentType === "cod" && /DO NOT COLLECT CASH|Nothing to collect|Paid online|any amount from the customer/.test(original)) {
      node.data = "COLLECTABLE AMOUNT";
    } else if (order && order.paymentType === "prepaid" && /C\.O\.D\. AMOUNT DUE|COLLECTABLE AMOUNT|Collectable amount/.test(original)) {
      node.data = "PREPAID - DO NOT COLLECT CASH";
    }
    if (node.data !== original) parent.attr("data-label-fit", "true");
  }
  if (order) {
    $("div[style*='repeating-linear-gradient']").each((_, element) => {
      const el = $(element);
      const nearby = el.parent().text();
      const isOrder = /Order|order|ORD-/.test(nearby) && !/AWB|waybill|Airway|Tracking/.test(nearby) && !nearby.includes(order.awb);
      if (isOrder && settings.hideCustomerOrderBarcode) { el.css("visibility", "hidden"); return; }
      const value = isOrder ? order.clientOrderId || order.orderId : order.awb;
      const svg = bwipjs.toSVG({ bcid: "code128", text: value, height: 10, includetext: false, paddingwidth: 8 });
      el.css({ background: "none", position: "relative" }).html(svg);
      el.children("svg").attr("width", "100%").attr("height", "100%").attr("preserveAspectRatio", "none").attr("style", "position:absolute;inset:0;width:100%;height:100%");
    });
    $("svg").filter((_, el) => $(el).attr("viewBox") === "0 0 25 25").each((_, element) => {
      const el = $(element);
      const svg = load(bwipjs.toSVG({ bcid: "qrcode", text: order.awb, scale: 2 }), null, false)("svg");
      el.attr("viewBox", svg.attr("viewBox")!).html(svg.html()!);
    });
  } else if (settings.hideCustomerOrderBarcode) {
    $("div[style*='repeating-linear-gradient']").each((_, element) => {
      const el = $(element);
      if (/Order|order/.test(el.parent().text()) && !/AWB|waybill|Tracking/.test(el.parent().text())) el.css("visibility", "hidden");
    });
  }
  if (settings.showLogo && logo) {
    const image = $("<img>").attr({ src: logo, alt: "Seller logo", style: "max-width:72px;max-height:28px;object-fit:contain;float:right" });
    $(".lb").first().children().first().append(image);
  }
  return { html: $.html(), width, height };
}
