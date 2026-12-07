import { body, param, type ValidationChain } from "express-validator";
import { regex } from "../config/regex.js";

function getOrderTypeForValidation(req: { body?: unknown }, path: string): string | undefined {
  if (!path.startsWith("orders")) return (req.body as { orderType?: string } | undefined)?.orderType;

  const match = path.match(/^orders(?:\[(\d+)\]|\.(\d+))/);
  const index = match?.[1] ?? match?.[2];
  if (index === undefined) return undefined;
  return (req.body as { orders?: Array<{ orderType?: string }> } | undefined)?.orders?.[Number(index)]?.orderType;
}

// Returns all validation chains for an order payload rooted at `prefix`.
// prefix = "" → top-level (single order). prefix = "orders.*." → each row in a bulk payload.
function orderFieldValidation(prefix: string): ValidationChain[] {
  const f = (k: string) => `${prefix}${k}`;
  const ifB2B = (chain: ValidationChain) => chain.if(body(f("orderType")).equals("B2B"));
  const ifB2C = (chain: ValidationChain) => chain.if(body(f("orderType")).equals("B2C"));

  return [
    // Order details
    body(f("orderId")).optional({ values: "falsy" }).isString().trim(),
    body(f("orderType")).isIn(["B2B", "B2C"]).withMessage("orderType must be 'B2B' or 'B2C'"),
    body(f("shipmentFlow")).optional().isIn(["forward", "reverse"]).withMessage("shipmentFlow must be 'forward' or 'reverse'"),
    body(f("shipmentFlow")).custom((val, { req, path }) => {
      if (val !== "reverse") return true;
      const orderType = getOrderTypeForValidation(req, path);
      if (orderType !== "B2C") throw new Error("Reverse pickup is supported for B2C orders only");
      return true;
    }),
    body(f("paymentType")).isIn(["prepaid", "cod"]).withMessage("paymentType must be 'prepaid' or 'cod'"),

    // Delivery
    body(f("buyerName")).isString().trim().notEmpty().withMessage("Buyer name is required").bail()
      .custom((value: string) => (value.match(/\p{L}/gu) || []).length >= 2)
      .withMessage("Buyer name must contain at least two letters"),
    body(f("buyerPhone")).isString().trim().matches(regex.phone).withMessage("Valid 10-digit phone required"),
    body(f("buyerEmail")).optional({ values: "falsy" }).isString().trim().isEmail().withMessage("Valid email required"),
    body(f("address")).isString().trim().isLength({ min: 5 }).withMessage("Address must be at least 5 characters"),
    body(f("address2")).optional({ values: "falsy" }).isString().trim(),
    body(f("city")).isString().trim().notEmpty().withMessage("City is required"),
    body(f("state")).isString().trim().notEmpty().withMessage("State is required"),
    body(f("pincode")).isString().trim().matches(regex.pincode).withMessage("Valid 6-digit pincode required"),

    // Package (B2C required; B2B uses packages[])
    ifB2C(body(f("weight"))).isFloat({ min: 1 }).withMessage("Weight in grams must be positive"),
    ifB2C(body(f("length"))).isFloat({ min: 0.1 }).withMessage("Length is required"),
    ifB2C(body(f("breadth"))).isFloat({ min: 0.1 }).withMessage("Breadth is required"),
    ifB2C(body(f("height"))).isFloat({ min: 0.1 }).withMessage("Height is required"),
    body(f("chargeableWeight")).isFloat({ min: 1 }).withMessage("Chargeable weight is required"),

    // Products
    body(f("products")).isArray({ min: 1 }).withMessage("At least one product is required"),
    body(f("products.*.name")).isString().trim().notEmpty().withMessage("Product name is required"),
    body(f("products.*.unitPrice")).isFloat({ min: 0 }).withMessage("Product price must be non-negative"),
    body(f("products.*.quantity")).isInt({ min: 1 }).withMessage("Quantity must be at least 1"),
    body(f("products.*.sku")).optional({ values: "falsy" }).isString().trim(),
    body(f("products.*.hsn")).optional({ values: "falsy" }).isString().trim(),
    body(f("products.*.taxRate")).optional().isFloat({ min: 0, max: 100 }),

    body(f("orderAmount")).isFloat({ min: 0 }).withMessage("Order amount must be non-negative"),
    body(f("codAmount")).isFloat({ min: 0 }).withMessage("COD amount must be non-negative"),

    body(f("orderDate")).isDate({ format: "YYYY-MM-DD", strictMode: true }).withMessage("Order date must be YYYY-MM-DD"),

    // Courier & pickup
    body(f("courierId")).isMongoId().withMessage("Valid courier ID is required"),
    body(f("pickupAddressId")).isMongoId().withMessage("Valid pickup address ID is required"),
    body(f("preferredPickupDate"))
      .isDate({ format: "YYYY-MM-DD", strictMode: true }).withMessage("Preferred pickup date must be YYYY-MM-DD").bail()
      .custom((val: string) => {
        const selected = new Date(val);
        selected.setHours(0, 0, 0, 0);
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        if (selected < today) throw new Error("Preferred pickup date cannot be in the past");
        return true;
      }),
    body(f("preferredPickupTime")).default("10:00").isTime({ hourFormat: "hour24", mode: "default" })
      .withMessage("Preferred pickup time must be HH:MM"),

    // Rate snapshot
    body(f("rate")).isObject().withMessage("Rate snapshot is required"),
    body(f("rate.forward")).isFloat({ min: 0 }),
    body(f("rate.rto")).isFloat({ min: 0 }),
    body(f("rate.codCharges")).isFloat({ min: 0 }),
    body(f("rate.otherCharges")).isFloat({ min: 0 }),
    body(f("rate.taxCharges")).optional().isFloat({ min: 0 }),
    body(f("rate.freightCharge")).isFloat({ min: 0 }),
    body(f("rate.totalCharge")).isFloat({ min: 0 }),
    body(f("rate.zone")).isString().trim().notEmpty(),

    // B2B conditional
    ifB2B(body(f("companyName"))).isString().trim().notEmpty().withMessage("Company name is required for B2B orders"),
    ifB2B(body(f("companyGst"))).optional({ values: "falsy" }).isString().trim().toUpperCase().matches(regex.gstin).withMessage("Valid GSTIN required"),
    ifB2B(body(f("packages"))).isArray({ min: 1 }).withMessage("At least one package is required for B2B orders"),
    ifB2B(body(f("packages.*.boxId"))).isString().trim().notEmpty(),
    ifB2B(body(f("packages.*.quantity"))).optional().isInt({ min: 1 }).withMessage("Quantity must be a positive integer"),
    ifB2B(body(f("packages.*.weight"))).isFloat({ min: 0.01 }),
    ifB2B(body(f("packages.*.length"))).isFloat({ min: 0.1 }),
    ifB2B(body(f("packages.*.breadth"))).isFloat({ min: 0.1 }),
    ifB2B(body(f("packages.*.height"))).isFloat({ min: 0.1 }),
    ifB2B(body(f("invoices"))).isArray({ min: 1 }),
    ifB2B(body(f("invoices.*.invoiceNumber"))).isString().trim().notEmpty(),
    ifB2B(body(f("invoices.*.invoiceDate"))).isDate({ format: "YYYY-MM-DD", strictMode: true }),
    ifB2B(body(f("invoices.*.invoiceValue"))).isFloat({ min: 0 }),
    ifB2B(body(f("invoices.*.ebn"))).optional({ values: "falsy" }).isString().trim(),
    ifB2B(body(f("invoices.*.ebnExpiry"))).optional({ values: "falsy" }).isDate({ format: "YYYY-MM-DD", strictMode: true }),
    ifB2B(body(f("invoices.*.fileUrl"))).optional({ values: "falsy" }).isString().trim(),
    ifB2B(body(f("chargesBreakdown"))).optional().isObject(),
    ifB2B(body(f("chargesBreakdown.baseFreight"))).optional().isFloat({ min: 0 }),
    ifB2B(body(f("chargesBreakdown.total"))).optional().isFloat({ min: 0 }),
  ];
}

export const createOrderValidation = orderFieldValidation("");

// Bulk B2C: array of rows, each row validated as a B2C order.
export const bulkCreateB2COrdersValidation: ValidationChain[] = [
  body("orders").isArray({ min: 1, max: 500 }).withMessage("orders must be an array of 1–500 items"),
  body("orders.*.orderType").custom((val) => {
    if (val !== "B2C") throw new Error("Use /orders/bulk-create-b2b for B2B orders");
    return true;
  }),
  ...orderFieldValidation("orders.*."),
];

// Bulk B2B: array of rows, each row validated as a B2B order.
export const bulkCreateB2BOrdersValidation: ValidationChain[] = [
  body("orders").isArray({ min: 1, max: 500 }).withMessage("orders must be an array of 1–500 items"),
  body("orders.*.orderType").custom((val) => {
    if (val !== "B2B") throw new Error("Use /orders/bulk-create for B2C orders");
    return true;
  }),
  ...orderFieldValidation("orders.*."),
];

export const bulkManifestValidation: ValidationChain[] = [
  body("orderIds").isArray({ min: 1, max: 500 }).withMessage("orderIds must be an array of 1–500 items"),
  body("orderIds.*").isMongoId().withMessage("Each orderId must be a valid ObjectId"),
];

// NDR actions: "reattempt"/"reschedule" need a rescheduledDate, "rto" doesn't — hence the custom check.
export const ndrActionValidation: ValidationChain[] = [
  param("id").isMongoId().withMessage("Invalid order ID"),

  body("action").isIn(["reattempt", "rto", "reschedule"]).withMessage("Invalid action"),
  body("remarks").optional().isString().isLength({ max: 1000 }).withMessage("Remarks must be at most 1000 characters"),
  body("updatedPhone").optional().matches(regex.phone).withMessage("Valid 10-digit phone required"),
  body("updatedAddress").optional().isString().isLength({ min: 5, max: 500 }).withMessage("Address must be 5–500 characters"),

  body("rescheduledDate")
    .optional()
    .isDate({ format: "YYYY-MM-DD", strictMode: true }).withMessage("Re-attempt date must be YYYY-MM-DD"),
  body("rescheduledDate").custom((value, { req }) => {
    const requiresDate = ["reattempt", "reschedule"].includes(req.body.action);
    if (requiresDate && !value) throw new Error("Re-attempt date is required");
    return true;
  }),

  body("instructions").optional().isString().withMessage("instructions must be a string"),
  body("links").optional().isArray().withMessage("links must be an array"),
  body("links.*").optional().isString().withMessage("links must contain strings"),
];

export const bulkBatchIdParamValidation: ValidationChain[] = [
  param("batchId").isString().matches(/^[A-Z0-9-]{1,40}$/).withMessage("Invalid batch id"),
];
