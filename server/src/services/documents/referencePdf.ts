import fs from "node:fs";
import path from "node:path";
import puppeteer, { type Browser, type Page } from "puppeteer";
import { referenceCss, type ReferenceSettings } from "./referenceLabels.js";

const fonts = [400, 600, 700].map(weight => `@font-face{font-family:Figtree;font-weight:${weight};src:url(data:font/ttf;base64,${fs.readFileSync(path.resolve(process.cwd(), `src/assets/label-reference/Figtree-${weight}.ttf`)).toString("base64")})}`).join("");
type Artwork = { html: string; width: number; height: number };

export function buildReferenceDocument(labels: Artwork[], settings: ReferenceSettings) {
  const a4 = settings.labelSize === "A4";
  const width = a4 ? 793.7008 : 384;
  const height = a4 ? 1122.5197 : settings.labelSize === "4x4" ? 384 : 576;
  const count = a4 ? settings.a4LabelsPerPage === 4 ? 4 : 2 : 1;
  const columns = count === 4 ? 2 : 1;
  const rows = count > 1 ? 2 : 1;
  const margin = a4 ? 24 : 0;
  const gap = a4 ? 12 : 0;
  const slotWidth = (width - margin * 2 - gap * (columns - 1)) / columns;
  const slotHeight = (height - margin * 2 - gap * (rows - 1)) / rows;
  const pages: string[] = [];
  for (let index = 0; index < labels.length; index += count) {
    const slots = labels.slice(index, index + count).map(label => {
      const scale = Math.min(slotWidth / label.width, slotHeight / label.height);
      return `<div class="print-slot"><div class="print-artwork" style="width:${label.width}px;height:${label.height}px;transform:scale(${scale})">${label.html}</div></div>`;
    });
    pages.push(`<section class="print-page">${slots.join("")}</section>`);
  }
  return { width, height, html: `<!doctype html><html><head><meta charset="utf-8"><style>${fonts}${referenceCss}
    @page{size:${width}px ${height}px;margin:0}
    html,body{margin:0;padding:0;background:white}
    *{-webkit-print-color-adjust:exact;print-color-adjust:exact}
    .print-page{width:${width}px;height:${height}px;box-sizing:border-box;padding:${margin}px;display:grid;grid-template-columns:repeat(${columns},${slotWidth}px);grid-template-rows:repeat(${rows},${slotHeight}px);gap:${gap}px;break-after:page;overflow:hidden}
    .print-page:last-child{break-after:auto}.print-slot{overflow:hidden;min-width:0;min-height:0;display:flex;align-items:center;justify-content:center}
    .print-artwork{flex:none;transform-origin:center center}
    [data-label-fit]{overflow-wrap:anywhere;word-break:break-word}
    sc-if{display:contents}
  </style></head><body>${pages.join("")}</body></html>` };
}

// ── Shared Chrome ──
// Launching Chrome took ~2.5s and dominated every label; opening a tab in a
// browser that is already running takes milliseconds. So one browser is kept
// warm and each document still gets its own fresh tab, closed when done. The
// browser is relaunched if it crashes, closed after a quiet minute so an idle
// server does not hold its memory, and retired after a run of documents so a
// long-lived process never accumulates Chrome's leaks.

const BROWSER_IDLE_MS = 60_000;
const BROWSER_MAX_DOCUMENTS = 500;
const PAGE_CLOSE_TIMEOUT_MS = 5_000;

let browserPromise: Promise<Browser> | null = null;
let documentsOnBrowser = 0;
let idleTimer: NodeJS.Timeout | undefined;

function launchBrowser(): Promise<Browser> {
  return puppeteer.launch({
    headless: true,
    ...(process.platform === "win32" ? { channel: "chrome" as const } : {}),
    ...(process.env.LABEL_CHROME_PATH ? { executablePath: process.env.LABEL_CHROME_PATH } : {}),
    args: process.platform === "linux" ? ["--no-sandbox", "--disable-dev-shm-usage"] : [],
  });
}

async function getBrowser(): Promise<Browser> {
  for (;;) {
    const current = browserPromise;
    if (current) {
      const browser = await current.catch(() => null);
      if (browser?.connected) return browser;
      // Crashed or failed to start. Only the caller that still sees this same
      // promise clears it, so two callers can never both launch a replacement.
      if (browserPromise === current) browserPromise = null;
      continue;
    }

    const launching = launchBrowser();
    browserPromise = launching;
    documentsOnBrowser = 0;
    launching.then(
      (browser) => browser.once("disconnected", () => {
        if (browserPromise === launching) browserPromise = null;
      }),
      () => {
        if (browserPromise === launching) browserPromise = null;
      },
    );
    return launching;
  }
}

function retireBrowser(): void {
  const retiring = browserPromise;
  browserPromise = null;
  void retiring?.then((browser) => browser.close()).catch(() => {});
}

/** Called when nothing is rendering: recycle a well-used browser, or close an idle one later. */
function afterLastDocument(): void {
  if (documentsOnBrowser >= BROWSER_MAX_DOCUMENTS) {
    retireBrowser();
    return;
  }
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    if (active === 0) retireBrowser();
  }, BROWSER_IDLE_MS);
  idleTimer.unref?.();
}

// Bound concurrent renders so bulk downloads do not exhaust API memory.
let active = 0;
const waiting: Array<() => void> = [];
export async function printReferenceDocument(printDocument: ReturnType<typeof buildReferenceDocument>) {
  if (active >= 2) await new Promise<void>(resolve => waiting.push(resolve));
  else active += 1;
  clearTimeout(idleTimer);
  let page: Page | undefined;
  try {
    const browser = await getBrowser();
    documentsOnBrowser += 1;
    page = await browser.newPage();
    await page.setJavaScriptEnabled(false);
    await page.setRequestInterception(true);
    page.on("request", request => {
      if (request.url().startsWith("data:") || request.url() === "about:blank") void request.continue();
      else void request.abort();
    });
    await page.setContent(printDocument.html, { waitUntil: "load", timeout: 30000 });
    await page.evaluate(async () => {
      await document.fonts.ready;
      for (const element of Array.from(document.querySelectorAll<HTMLElement>("[data-label-fit]"))) {
        const boundary = element.parentElement;
        if (!boundary || element.querySelector("svg, img")) continue;
        let font = parseFloat(getComputedStyle(element).fontSize);
        if (!Number.isFinite(font)) continue;
        for (let attempts = 0; attempts < 16; attempts += 1) {
          const content = element.getBoundingClientRect();
          const box = boundary.getBoundingClientRect();
          const ownOverflow = element.clientWidth > 0 && element.clientHeight > 0
            && (element.scrollWidth > element.clientWidth + 1 || element.scrollHeight > element.clientHeight + 1);
          const exceedsBoundary = box.width > 0 && box.height > 0
            && (content.width > box.width + 1 || content.height > box.height + 1);
          if (!ownOverflow && !exceedsBoundary) break;
          font = Math.max(5, font * 0.9);
          element.style.fontSize = `${font}px`;
          element.style.lineHeight = "1.12";
          if (font === 5) break;
        }
        if (element.clientWidth > 0 && element.clientHeight > 0
          && (element.scrollWidth > element.clientWidth + 1 || element.scrollHeight > element.clientHeight + 1)) {
          element.style.overflow = "hidden";
          element.style.textOverflow = "ellipsis";
        }
      }
    });
    return Buffer.from(await page.pdf({ width: `${printDocument.width}px`, height: `${printDocument.height}px`, printBackground: true, preferCSSPageSize: true, timeout: 120000 }));
  } finally {
    // Close the tab, never the shared browser. A tab that will not close is
    // abandoned after a few seconds rather than blocking the next document.
    if (page) {
      await Promise.race([
        page.close().catch(() => {}),
        new Promise<void>((resolve) => setTimeout(resolve, PAGE_CLOSE_TIMEOUT_MS)),
      ]);
    }
    const next = waiting.shift();
    if (next) next();
    else {
      active -= 1;
      if (active === 0) afterLastDocument();
    }
  }
}
