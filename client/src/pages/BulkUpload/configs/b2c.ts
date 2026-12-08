import { ratesApi, AVAILABILITY_BATCH_SIZE, type AvailableCourier } from "@/lib/ratesApi";
import { ordersApi } from "@/lib/ordersApi";
import type { CreateOrderPayload, OrderProduct } from "@/lib/ordersTypes";
import type { PickupAddress } from "@/pages/settings/pickup-addresses/types";
import type { BulkUploadConfig, CourierFetchResult, GenericCourierOption, RowError, ValidatedRow } from "../types";

const MAX_PRODUCTS = 1;

interface B2CBase extends Omit<CreateOrderPayload, "courierId" | "pickupAddressId" | "rate"> {}

interface B2CCourier extends GenericCourierOption {
  raw: AvailableCourier;
}

const TEMPLATE_HEADER_ROWS = [[
  "",
  "Pickup Details",
  "Buyer's Details",
  "",
  "",
  "",
  "",
  "",
  "",
  "",
  "",
  "",
  "",
  "",
  "",
  "",
  "",
  "",
  "Order Details",
  "",
  "",
  "",
  "",
  "",
  "",
  "Package Details",
  "",
  "",
  "",
  "Courier Details",
]] as const;

const TEMPLATE_COLUMNS = [
  "*Order Id",
  "Pickup Address Id (Optional)",
  "*Buyer's Mobile No.",
  "*Buyer's First Name",
  "Buyer's Last Name (Optional)",
  "Email (Optional)",
  "*Shipping Complete Address",
  "Shipping Address Landmark (Optional)",
  "*Shipping Address Pincode",
  "*Shipping Address City",
  "*Shipping Address State",
  "*Shipping Address Country",
  "Billing Complete Address (Optional)",
  "Billing Landmark (Optional)",
  "Billing Pincode (Optional)",
  "Billing City (Optional)",
  "Billing State (Optional)",
  "Billing Country (Optional)",
  "*Product Name",
  "*Per Unit Price in INR (Inclusive of Tax)",
  "*Product Quantity",
  "*Master SKU",
  "*Payment Method (COD/Prepaid)",
  "*Partial COD (Yes/No)",
  "Paid Amount (Rs.)",
  "*Weight Of Shipment (kg)",
  "*Length (cm)",
  "*Breadth (cm)",
  "*Height (cm)",
  "Courier ID (Optional)",
] as const;

const REQUIRED_COLUMNS = [
  "orderId",
  "buyerPhone",
  "buyerName",
  "address",
  "pincode",
  "city",
  "state",
  "country",
  "product_1_name",
  "product_1_price",
  "product_1_quantity",
  "masterSku",
  "paymentType",
  "partialCod",
  "weight_kg",
  "length_cm",
  "breadth_cm",
  "height_cm",
] as const;

const SAMPLE_ROWS = [
  {
    "*Order Id": "456651001",
    "Pickup Address Id (Optional)": "",
    "*Buyer's Mobile No.": "8630463978",
    "*Buyer's First Name": "Vishal",
    "Buyer's Last Name (Optional)": "Vishal",
    "Email (Optional)": "",
    "*Shipping Complete Address": "Village Badhpura Sharqi post Loha mile Bhamrao road rampur, Near by tarachand dhaba",
    "Shipping Address Landmark (Optional)": "",
    "*Shipping Address Pincode": "244901",
    "*Shipping Address City": "Rampur",
    "*Shipping Address State": "Uttar Pradesh",
    "*Shipping Address Country": "India",
    "Billing Complete Address (Optional)": "",
    "Billing Landmark (Optional)": "",
    "Billing Pincode (Optional)": "",
    "Billing City (Optional)": "",
    "Billing State (Optional)": "",
    "Billing Country (Optional)": "",
    "*Product Name": "Premium Detox Foot Patches (Pack of 10) BUY 1 GET 1 FREE",
    "*Per Unit Price in INR (Inclusive of Tax)": "599",
    "*Product Quantity": "1",
    "*Master SKU": "Health",
    "*Payment Method (COD/Prepaid)": "COD",
    "*Partial COD (Yes/No)": "No",
    "Paid Amount (Rs.)": "",
    "*Weight Of Shipment (kg)": "0.2",
    "*Length (cm)": "5",
    "*Breadth (cm)": "5",
    "*Height (cm)": "5",
    "Courier ID (Optional)": "",
  },
] as const;

const GUIDE = [
  { column: "*Order Id", required: true, description: "Unique seller order number. Duplicate rows are blocked.", example: "456651001" },
  { column: "Pickup Address Id (Optional)", required: false, description: "Use a saved pickup address ID or nickname. If blank, the primary pickup is used.", example: "Warehouse 1" },
  { column: "*Buyer's Mobile No.", required: true, description: "10-digit Indian mobile number.", example: "8630463978" },
  { column: "*Buyer's First Name", required: true, description: "Buyer name printed on the shipment.", example: "Vishal" },
  { column: "Buyer's Last Name (Optional)", required: false, description: "Appended to buyer first name when present.", example: "Kumar" },
  { column: "Email (Optional)", required: false, description: "Buyer email address.", example: "buyer@example.com" },
  { column: "*Shipping Complete Address", required: true, description: "Full delivery address, minimum 5 characters.", example: "House 12, MG Road" },
  { column: "Shipping Address Landmark (Optional)", required: false, description: "Landmark or address line 2.", example: "Near Metro Station" },
  { column: "*Shipping Address Pincode", required: true, description: "6-digit destination pincode.", example: "244901" },
  { column: "*Shipping Address City", required: true, description: "Destination city.", example: "Rampur" },
  { column: "*Shipping Address State", required: true, description: "Destination state.", example: "Uttar Pradesh" },
  { column: "*Shipping Address Country", required: true, description: "Use India.", example: "India" },
  { column: "*Product Name", required: true, description: "Primary product name.", example: "Premium Detox Foot Patches" },
  { column: "*Per Unit Price in INR (Inclusive of Tax)", required: true, description: "Selling price including tax. Used as the order amount as entered; it is not multiplied by quantity.", example: "599" },
  { column: "*Product Quantity", required: true, description: "Positive whole number.", example: "1" },
  { column: "*Master SKU", required: true, description: "Seller SKU/category reference shown during review.", example: "Health" },
  { column: "*Payment Method (COD/Prepaid)", required: true, description: "Use COD or Prepaid.", example: "COD" },
  { column: "*Partial COD (Yes/No)", required: true, description: "Use Yes only when a part payment is already collected.", example: "No" },
  { column: "Paid Amount (Rs.)", required: false, description: "For partial COD, COD amount becomes product total minus this amount.", example: "100" },
  { column: "*Weight Of Shipment (kg)", required: true, description: "Shipment dead weight in kg. Backend receives grams.", example: "0.2" },
  { column: "*Length (cm)", required: true, description: "Package length in cm.", example: "5" },
  { column: "*Breadth (cm)", required: true, description: "Package breadth in cm.", example: "5" },
  { column: "*Height (cm)", required: true, description: "Package height in cm.", example: "5" },
  { column: "Courier ID (Optional)", required: false, description: "Use a courier ID or name preference. If blank, your courier-priority setting is used.", example: "" },
] as const;

function parseProducts(raw: Record<string, string>): { products: OrderProduct[]; errors: RowError[] } {
  const products: OrderProduct[] = [];
  const errors: RowError[] = [];

  for (let i = 1; i <= MAX_PRODUCTS; i++) {
    const name = (raw[`product_${i}_name`] ?? "").trim();
    const priceStr = (raw[`product_${i}_price`] ?? "").trim();
    const qtyStr = (raw[`product_${i}_quantity`] ?? "").trim();
    if (!name && !priceStr && !qtyStr) continue;

    const price = Number(priceStr);
    const qty = Number(qtyStr);
    if (!name) errors.push({ field: `product_${i}_name`, message: `Product ${i} name is required` });
    if (!Number.isFinite(price) || price < 0) errors.push({ field: `product_${i}_price`, message: `Product ${i} price invalid` });
    if (!Number.isFinite(qty) || qty < 1 || !Number.isInteger(qty)) {
      errors.push({ field: `product_${i}_quantity`, message: `Product ${i} qty must be a positive integer` });
    }

    products.push({ name, unitPrice: price, quantity: qty });
  }

  if (products.length === 0) errors.push({ field: "product_1_name", message: "At least one product is required" });
  return { products, errors };
}

function validateRow(raw: Record<string, string>, pickups: PickupAddress[]): ValidatedRow<B2CBase> {
  const errors: RowError[] = [];
  const req = (key: string, label = key) => {
    const v = (raw[key] ?? "").trim();
    if (!v) errors.push({ field: key, message: `${label} is required` });
    return v;
  };
  const num = (key: string, label = key, min = 0) => {
    const v = (raw[key] ?? "").trim();
    if (!v) {
      errors.push({ field: key, message: `${label} is required` });
      return NaN;
    }
    const n = Number(v);
    if (!Number.isFinite(n) || n < min) {
      errors.push({ field: key, message: `${label} must be at least ${min}` });
      return NaN;
    }
    return n;
  };

  const orderId = req("orderId", "Order ID");
  const orderDate = (raw.orderDate ?? "").trim() || new Date().toISOString().slice(0, 10);
  const paymentTypeRaw = req("paymentType", "Payment Method").toLowerCase();
  const paymentType = paymentTypeRaw === "prepaid" ? "prepaid" : paymentTypeRaw === "cod" ? "cod" : paymentTypeRaw;
  if (paymentType && paymentType !== "prepaid" && paymentType !== "cod") {
    errors.push({ field: "paymentType", message: "Payment Method must be COD or Prepaid" });
  }

  const buyerFirstName = req("buyerName", "Buyer's First Name");
  const buyerLastName = (raw.buyerLastName ?? "").trim();
  const buyerName = [buyerFirstName, buyerLastName].filter(Boolean).join(" ");
  if (buyerName && (buyerName.match(/\p{L}/gu) || []).length < 2) {
    errors.push({ field: "buyerName", message: "Buyer name must contain at least two letters" });
  }
  const buyerPhone = req("buyerPhone", "Buyer Phone");
  if (buyerPhone && !/^[6-9]\d{9}$/.test(buyerPhone)) {
    errors.push({ field: "buyerPhone", message: "Phone must be a 10-digit Indian mobile" });
  }

  const address = req("address", "Shipping Complete Address");
  if (address && address.length < 5) errors.push({ field: "address", message: "Address must be at least 5 characters" });
  const city = req("city", "Shipping Address City");
  const state = req("state", "Shipping Address State");
  const country = req("country", "Shipping Address Country");
  if (country && country.toLowerCase() !== "india" && country.toUpperCase() !== "IN") {
    errors.push({ field: "country", message: "Country must be India" });
  }
  const pincode = req("pincode", "Shipping Address Pincode");
  if (pincode && !/^\d{6}$/.test(pincode)) errors.push({ field: "pincode", message: "Pincode must be 6 digits" });

  const weight = raw.weight_kg?.trim()
    ? Math.round(num("weight_kg", "Weight (kg)", 0.001) * 1000)
    : num("weight_grams", "Weight (g)", 1);
  const length = num("length_cm", "Length (cm)", 0.1);
  const breadth = num("breadth_cm", "Breadth (cm)", 0.1);
  const height = num("height_cm", "Height (cm)", 0.1);

  const partialCod = req("partialCod", "Partial COD").toLowerCase();
  if (partialCod && !["yes", "no", "y", "n"].includes(partialCod)) {
    errors.push({ field: "partialCod", message: "Partial COD must be Yes or No" });
  }
  const paidAmount = Number((raw.paidAmount ?? "").trim() || 0);
  if (!Number.isFinite(paidAmount) || paidAmount < 0) errors.push({ field: "paidAmount", message: "Paid amount must be non-negative" });

  const pickupRef = (raw.pickupAddressId ?? raw.warehouse_name ?? "").trim();
  const activePickups = pickups.filter((p) => p.isActive !== false);
  let pickup: PickupAddress | undefined;
  if (pickupRef) {
    const needle = pickupRef.toLowerCase();
    pickup = activePickups.find((p) => p.id.toLowerCase() === needle || p.nickname.trim().toLowerCase() === needle);
    if (!pickup) errors.push({ field: "pickupAddressId", message: `No saved pickup address matching "${pickupRef}"` });
  } else {
    pickup = activePickups.find((p) => p.isPrimary) ?? activePickups[0];
    if (!pickup) errors.push({ field: "pickupAddressId", message: "Add a pickup address or fill Pickup Address Id" });
  }

  const { products, errors: productErrors } = parseProducts(raw);
  errors.push(...productErrors);
  const masterSku = (raw.masterSku ?? "").trim();
  if (!masterSku) errors.push({ field: "masterSku", message: "Master SKU is required" });
  if (masterSku && products[0]) products[0].sku = masterSku;

  // Price is taken as entered; it is not multiplied by quantity.
  const orderAmount = +products.reduce((sum, product) => sum + product.unitPrice, 0).toFixed(2);
  const isPartialCod = ["yes", "y"].includes(partialCod);
  const codAmount = paymentType === "cod" ? Math.max(0, +(orderAmount - (isPartialCod ? paidAmount : 0)).toFixed(2)) : 0;
  const preferredPickupDate = (raw.preferredPickupDate ?? "").trim() || new Date().toISOString().slice(0, 10);
  const preferredPickupTime = (raw.preferredPickupTime ?? "").trim() || "10:00";

  const itemsSummary = products.length
    ? `${products[0].name}${products.length > 1 ? ` +${products.length - 1}` : ""}`
    : "-";

  if (errors.length) return { errors, pickup, itemsSummary };

  const chargeableWeight = Math.ceil(Math.max(weight, (length * breadth * height) / 5));
  const base: B2CBase = {
    orderId,
    orderDate,
    orderType: "B2C",
    paymentType: paymentType as "prepaid" | "cod",
    buyerName,
    buyerPhone,
    buyerEmail: (raw.buyerEmail ?? "").trim() || undefined,
    address,
    address2: (raw.address2 ?? "").trim() || undefined,
    city,
    state,
    pincode,
    weight,
    length,
    breadth,
    height,
    chargeableWeight,
    products,
    orderAmount,
    codAmount,
    preferredPickupDate,
    preferredPickupTime,
  };

  return {
    errors,
    pickup,
    itemsSummary,
    base,
    extras: {
      SKU: masterSku,
      Paid: paidAmount ? String(paidAmount) : "",
    },
  };
}

export const b2cBulkConfig: BulkUploadConfig<B2CBase, B2CCourier, CreateOrderPayload> = {
  flow: "B2C",
  title: "Bulk B2C Upload",
  subtitle: "Upload B2C orders using the SearchCraft order sheet format. Columns marked with * are mandatory.",
  backTo: "/orders/b2c",

  requiredColumns: REQUIRED_COLUMNS,
  templateColumns: TEMPLATE_COLUMNS,
  templateHeaderRows: TEMPLATE_HEADER_ROWS,
  templateFileName: "demopanel-b2c-orders-template.xlsx",
  sampleCsvFileName: "demopanel-b2c-orders-sample.csv",
  sampleRows: SAMPLE_ROWS,
  guide: GUIDE,

  validateRow,

  fetchCouriers: async (rows) => {
    const out: CourierFetchResult<B2CCourier>[] = new Array(rows.length);

    for (let start = 0; start < rows.length; start += AVAILABILITY_BATCH_SIZE) {
      const slice = rows.slice(start, start + AVAILABILITY_BATCH_SIZE);
      try {
        const results = await ratesApi.getAvailableCouriersBulk(
          slice.map(({ base, pickup }) => ({
            origin: pickup.pincode,
            destination: base.pincode,
            weight: base.weight,
            length: base.length,
            breadth: base.breadth,
            height: base.height,
            paymentType: base.paymentType,
            orderAmount: base.orderAmount,
            orderType: "B2C" as const,
          })),
        );
        for (const r of results) {
          out[start + r.index] = r.success
            ? {
                ok: true,
                couriers: r.couriers.map((c) => ({
                  courierId: c.courierId,
                  name: c.name,
                  totalCharge: c.rate.totalCharge,
                  raw: c,
                })),
              }
            : { ok: false, error: r.error };
        }
      } catch (err) {
        // The whole request failed (network/auth), so every row in it failed.
        const message = (err as Error).message || "Could not fetch couriers";
        for (let i = 0; i < slice.length; i++) out[start + i] = { ok: false, error: message };
      }
    }

    // Defensive: a short response would otherwise leave holes in the array.
    for (let i = 0; i < out.length; i++) {
      if (!out[i]) out[i] = { ok: false, error: "No response for this row" };
    }
    return out;
  },

  matchCourierByPreference: (list, raw) => {
    const preference = (raw.courierIdPreference ?? raw.courier_name ?? "").trim().toLowerCase();
    if (!preference) return undefined;
    return list.find((c) => c.courierId.toLowerCase() === preference)
      ?? list.find((c) => c.name.toLowerCase() === preference)
      ?? list.find((c) => c.name.toLowerCase().includes(preference));
  },

  toPayload: (row) => {
    const c = row.selectedCourier!.raw;
    return {
      ...row.base!,
      courierId: c.courierId,
      pickupAddressId: row.pickup!.id,
      chargeableWeight: c.chargeableWeight,
      rate: {
        forward: c.rate.forward,
        rto: c.rate.rto,
        codCharges: c.rate.codCharges,
        otherCharges: c.rate.otherCharges,
        taxCharges: c.rate.taxCharges,
        freightCharge: c.rate.freightCharge,
        totalCharge: c.rate.totalCharge,
        zone: c.zone.code,
      },
    };
  },

  submit: (payloads) => ordersApi.bulkCreate(payloads),
};
