import bwipjs from "bwip-js";

/**
 * Generate a CODE128 barcode as a PNG buffer.
 * Returns a Buffer that can be embedded in PDFKit via `doc.image(buffer, ...)`.
 */
export async function generateBarcodePng(
  text: string,
  opts?: { width?: number; height?: number; scale?: number },
): Promise<Buffer> {
  const png = await bwipjs.toBuffer({
    bcid: "code128",
    text,
    scale: opts?.scale ?? 3,
    height: opts?.height ?? 10,
    includetext: true,
    textxalign: "center",
    textsize: 8,
    paddingwidth: 2,
    paddingheight: 2,
  });
  return Buffer.from(png);
}
