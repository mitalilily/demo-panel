export const LABEL_SETTINGS_QUERY_KEY = ["label-settings"] as const;

export interface SettingToggle {
  key: string;
  label: string;
}

export const COMMON_SETTINGS: SettingToggle[] = [
  { key: "showLogo", label: "Show Logo on Label" },
  { key: "hideCustomerMobile", label: "Hide Customer Mobile Number" },
  { key: "hideCustomerOrderBarcode", label: "Hide Customer Order Barcode" },
];

export const WAREHOUSE_SETTINGS: SettingToggle[] = [
  { key: "hideGstNumber", label: "Hide GST Number" },
  { key: "hidePickupAddress", label: "Hide Pickup Address" },
  { key: "hideRtoAddress", label: "Hide RTO Address" },
  { key: "hideRtoName", label: "Hide RTO Name" },
  { key: "hidePickupMobile", label: "Hide Pickup Mobile" },
  { key: "hideRtoMobile", label: "Hide RTO Mobile" },
  { key: "hidePickupName", label: "Hide Pickup Name" },
];

export const PRODUCT_SETTINGS: SettingToggle[] = [
  { key: "hideHsn", label: "Hide HSN" },
  { key: "hideSku", label: "Hide SKU" },
  { key: "hideQty", label: "Hide Qty" },
  { key: "hideTotalAmount", label: "Hide Total Amount" },
  { key: "hideOrderAmount", label: "Hide Order Amount" },
  { key: "hideProduct", label: "Hide Product" },
];

export type LabelLayout =
  | "express"
  | "single-stamp"
  | "perforated-strip"
  | "tear-off-receipt"
  | "vertical-spine"
  | "split-head"
  | "code-column"
  | "pincode-band"
  | "two-column"
  | "ledger"
  | "zoned"
  | "quad-grid"
  | "address-first"
  | "qr-hero"
  | "ticket"
  | "numbered-zones"
  | "badge-rail"
  | "payment-stamp"
  | "carrier-spine"
  | "waybill-form"
  | "rules-only"
  | "edge-scan"
  | "tear-off-copy"
  | "classic-thermal"
  | "brand-band"
  | "compact"
  | "airy"
  | "a4-sheet"
  | "scan-first";

export interface LabelTemplateDefinition {
  id: string;
  sourceId: string;
  title: string;
  description: string;
  name: string;
  label: string;
  layout: LabelLayout;
}

const SOURCE_TEMPLATES: Array<Omit<LabelTemplateDefinition, "id" | "name" | "label">> = [
  { sourceId: "7a", title: "US express-carrier layout", description: "Indian shipment · service band, routing block, ship-to indent", layout: "express" },
  { sourceId: "6a", title: "Single stamp", description: "Delhivery · perforated frame, cancellation postmark", layout: "single-stamp" },
  { sourceId: "6b", title: "Perforated strip", description: "Ekart · three stamps, two tear rows", layout: "perforated-strip" },
  { sourceId: "5a", title: "Tear-off receipt", description: "Blue Dart · lower half detaches for the buyer", layout: "tear-off-receipt" },
  { sourceId: "5b", title: "Vertical spine", description: "Shadowfax · codes read sideways down the left edge", layout: "vertical-spine" },
  { sourceId: "4a", title: "Split head", description: "AWB and QR share the top band", layout: "split-head" },
  { sourceId: "4b", title: "Code column", description: "all three codes stacked down the right edge", layout: "code-column" },
  { sourceId: "4c", title: "Pincode band", description: "inverted PIN strip for hub sorting", layout: "pincode-band" },
  { sourceId: "4d", title: "Two column", description: "buyer left, codes right, trust icons on the base rule", layout: "two-column" },
  { sourceId: "4e", title: "Ledger", description: "ruled label-and-value rows, no badges", layout: "ledger" },
  { sourceId: "3a", title: "Zoned", description: "AWB and QR share the top band, everything else in fixed stacked zones", layout: "zoned" },
  { sourceId: "3b", title: "Quad grid", description: "four equal quadrants, then the payment bar across the base", layout: "quad-grid" },
  { sourceId: "3c", title: "Address first", description: "buyer block at the top at postal size, codes stacked below", layout: "address-first" },
  { sourceId: "3d", title: "QR hero", description: "large QR anchors the top-left, AWB reads beside it", layout: "qr-hero" },
  { sourceId: "3e", title: "Ticket", description: "dashed dividers, centred codes, boarding-pass rhythm", layout: "ticket" },
  { sourceId: "3f", title: "Numbered zones", description: "each block numbered so packers can be trained on positions", layout: "numbered-zones" },
  { sourceId: "3g", title: "Badge rail", description: "seller badges run vertically down the right edge", layout: "badge-rail" },
  { sourceId: "3h", title: "Pincode band", description: "sorting PIN inverted across the middle for hub reads", layout: "pincode-band" },
  { sourceId: "3i", title: "Ledger", description: "label-and-value rows, ruled like an invoice", layout: "ledger" },
  { sourceId: "3j", title: "Stamp", description: "payment state as a boxed stamp beside the address, carrier kept quiet", layout: "payment-stamp" },
  { sourceId: "2a", title: "Carrier spine", description: "courier name runs up the left edge, freeing the full width for content", layout: "carrier-spine" },
  { sourceId: "2b", title: "Waybill form", description: "every field boxed and captioned, like a carrier manifest", layout: "waybill-form" },
  { sourceId: "2c", title: "Rules only", description: "no boxes, no fills — hierarchy carried by type size and hairlines", layout: "rules-only" },
  { sourceId: "2d", title: "Edge scan", description: "both barcodes rotated onto the right margin, address gets full width", layout: "edge-scan" },
  { sourceId: "2e", title: "Tear-off copy", description: "perforated seller stub at the base — keep it, stick the rest", layout: "tear-off-copy" },
  { sourceId: "1a", title: "Classic thermal", description: "4×6in · black-only · Delhivery", layout: "classic-thermal" },
  { sourceId: "1b", title: "Brand band", description: "4×6in · colour laser · Ekart", layout: "brand-band" },
  { sourceId: "1c", title: "Compact", description: "4×4in · black-only · Blue Dart · everything at maximum density", layout: "compact" },
  { sourceId: "1d", title: "Airy, seller-forward", description: "4×6in · colour · XpressBees · badges get real space", layout: "airy" },
  { sourceId: "1e", title: "A4 sheet, 2-up", description: "office printer · 2 or 4 labels per sheet — switch it in Tweaks", layout: "a4-sheet" },
  { sourceId: "1f", title: "Scan-first", description: "4×6in · black-only · generic courier lockup · barcode owns the top third", layout: "scan-first" },
];

export const LABEL_TEMPLATES: LabelTemplateDefinition[] = SOURCE_TEMPLATES.map((template, index) => ({
  ...template,
  id: `template-${String(index + 1).padStart(2, "0")}`,
  name: `${template.title} · ${template.description}`,
  label: template.sourceId,
}));

export const LABEL_SIZE_OPTIONS = [
  { value: "4x6", label: "4 x 6" },
  { value: "4x4", label: "4 x 4" },
  { value: "A4", label: "A4" },
] as const;

export const A4_LAYOUT_OPTIONS = [
  { value: 2, label: "2 labels / page" },
  { value: 4, label: "4 labels / page" },
] as const;
