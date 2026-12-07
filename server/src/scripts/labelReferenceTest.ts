import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import puppeteer, { type Page } from "puppeteer";
import { load } from "cheerio";
import { referenceTemplates, renderReferenceLabel, type ReferenceSettings } from "../services/documents/referenceLabels.js";
import { buildReferenceDocument, printReferenceDocument } from "../services/documents/referencePdf.js";
import type { IOrder } from "../models/Order.js";

const order = {
  deliveryAddress: { contactName: "Test Buyer With A Deliberately Long Recipient Name", addressLine1: "Unit 123, Main Road, Opposite Central Business Park", addressLine2: "Industrial Area West, Landmark Near Metro Station", city: "Mumbai Metropolitan Region", state: "Maharashtra", pincode: "400001", phone: "9876543210" },
  products: [{ name: "Test Product With A Deliberately Long Description And Variant Name", quantity: 8, unitPrice: 120, hsn: "1234" }],
  serviceProvider: "ekart", orderId: "DP-TEST-ORDER-20260905-00000011", awb: "123456789012345678", orderDate: "2026-09-05", paymentType: "cod", codAmount: 960, orderAmount: 960, weight: 2500,
} as IOrder;
const pickup = { contactName: "Test Seller", addressLine1: "Warehouse Test", city: "Delhi", state: "Delhi", pincode: "110001", phone: "9123456789", gstNumber: "TESTGST123" };
const output = path.join(os.tmpdir(), "demopanel-label-qa");
const qrPath = fs.readFileSync("src/assets/label-reference/source.html", "utf8").match(/const QR_PATH = "([^"]+)"/)![1];
fs.mkdirSync(output, { recursive: true });

async function changedPixelRatio(page: Page, actual: Buffer, expected: Buffer) {
  const actualUrl = `data:image/png;base64,${actual.toString("base64")}`;
  const expectedUrl = `data:image/png;base64,${expected.toString("base64")}`;
  return page.evaluate(`(async () => {
    const actualImage = await createImageBitmap(await (await fetch(${JSON.stringify(actualUrl)})).blob());
    const expectedImage = await createImageBitmap(await (await fetch(${JSON.stringify(expectedUrl)})).blob());
    const canvas = document.createElement("canvas");
    canvas.width = actualImage.width; canvas.height = actualImage.height;
    const context = canvas.getContext("2d");
    context.drawImage(actualImage, 0, 0);
    const actualPixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.drawImage(expectedImage, 0, 0);
    const expectedPixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
    let changed = 0;
    for (let index = 0; index < actualPixels.length; index += 4) {
      if (Math.abs(actualPixels[index] - expectedPixels[index]) > 8
        || Math.abs(actualPixels[index + 1] - expectedPixels[index + 1]) > 8
        || Math.abs(actualPixels[index + 2] - expectedPixels[index + 2]) > 8) changed += 1;
    }
    return changed / (actualPixels.length / 4);
  })()`) as Promise<number>;
}
const browser = await puppeteer.launch({ headless: true, channel: "chrome" });
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1000, height: 1400 });
  assert.equal(referenceTemplates.length, 31);
  for (const template of referenceTemplates) {
    const label = renderReferenceLabel(template.id, {}, order, pickup);
    const $ = load(label.html);
    assert(!/Ananya|Sharma|Little Acre|560099|Sarjapur|884517|1,248|Rohit|Meera|Devansh|Coconut|Beeswax|Terracotta|11\.08|HSR|4712|Soy Candle/.test($.text()), `${template.title}: stale specimen data`);
    assert($.text().includes(order.awb), `${template.title}: missing waybill`);
    assert($.text().includes("Test Buyer With A Deliberately Long Recipient Name"), `${template.title}: missing buyer`);
    const hidden = renderReferenceLabel(template.id, { hideCustomerMobile: true, hideRtoAddress: true, hidePickupAddress: true, hidePickupName: true, hidePickupMobile: true, hideQty: true, hideOrderAmount: true }, order, pickup);
    assert(!load(hidden.html).text().includes("9876543210"), `${template.title}: hidden customer phone leaked`);
    const size = template.width === template.height ? "4x4" : template.sourceId === "1e" ? "A4" : "4x6";
    const doc = buildReferenceDocument([renderReferenceLabel(template.id, {})], { labelSize: size });
    await page.setContent(doc.html, { waitUntil: "load" });
    await page.evaluate(() => document.fonts.ready);
    const clip = { x: 0, y: 0, width: Math.ceil(doc.width), height: Math.ceil(doc.height) };
    const rendered = await page.screenshot({ path: path.join(output, `${template.id}.png`), clip });
    if (template.sourceId !== "1e") {
      const original = buildReferenceDocument([template], { labelSize: size });
      await page.setContent(original.html, { waitUntil: "load" });
      await page.evaluate(async (qr) => {
        for (const element of document.querySelectorAll("path[d='{{ qrPath }}']")) element.setAttribute("d", qr);
        await document.fonts.ready;
      }, qrPath);
      const expected = Buffer.from(await page.screenshot({ clip }));
      const difference = await changedPixelRatio(page, Buffer.from(rendered), expected);
      assert(difference < 0.001, `${template.title}: differs from source pixels (${(difference * 100).toFixed(3)}%)`);
    }
  }
  const phoneName = { ...order, deliveryAddress: { ...order.deliveryAddress, contactName: order.deliveryAddress.phone } } as IOrder;
  assert(load(renderReferenceLabel("template-02", {}, phoneName, pickup).html).text().includes("Recipient"), "phone-only buyer name was not replaced");

  for (const layout of [
    { labelSize: "4x6" as const, a4LabelsPerPage: 2 as const, perPage: 1 },
    { labelSize: "4x4" as const, a4LabelsPerPage: 2 as const, perPage: 1 },
    { labelSize: "A4" as const, a4LabelsPerPage: 2 as const, perPage: 2 },
    { labelSize: "A4" as const, a4LabelsPerPage: 4 as const, perPage: 4 },
  ]) {
    const settings: ReferenceSettings = layout;
    const label = renderReferenceLabel("template-02", settings, order, pickup);
    const labels = Array.from({ length: layout.labelSize === "A4" ? 5 : 1 }, () => label);
    const pdf = await printReferenceDocument(buildReferenceDocument(labels, settings));
    assert.equal((pdf.toString("latin1").match(/\/Type \/Page\b/g) || []).length, Math.ceil(labels.length / layout.perPage));
    fs.writeFileSync(path.join(output, `sizes-${layout.labelSize}-${layout.a4LabelsPerPage}.pdf`), pdf);
  }
  console.log(`Verified 31 templates, long-field binding, privacy, all sizes and PDF pagination. Artifacts: ${output}`);
} finally { await browser.close(); }
