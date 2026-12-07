import { body, param, query } from "express-validator";

// ── Shared ──
export const courierIdParam = [
  param("courierId").isMongoId().withMessage("Invalid courier ID"),
];

const idParam = [param("id").isMongoId().withMessage("Invalid ID")];

const paginationQuery = [
  query("page").optional().isInt({ min: 1 }).toInt(),
  query("limit").optional().isInt({ min: 1, max: 500 }).toInt(),
];

// ── Pincodes ──

export const listPincodesValidation = [
  ...courierIdParam,
  query("search").optional().isString().trim(),
  query("state").optional().isString().trim(),
  query("isActive").optional().isIn(["true", "false"]),
  ...paginationQuery,
];

export const addSinglePincodeValidation = [
  ...courierIdParam,
  body("pincode")
    .isString()
    .trim()
    .matches(/^\d{6}$/)
    .withMessage("Pincode must be 6 digits"),
];

export const bulkImportValidation = [
  ...courierIdParam,
  body("entries")
    .isArray({ min: 1, max: 10000 })
    .withMessage("entries must be an array (1-10000)"),
  body("entries.*.pincode")
    .isString()
    .trim()
    .matches(/^\d{6}$/)
    .withMessage("Each pincode must be 6 digits"),
];

export const pincodeIdValidation = [...idParam];

export const rollbackBatchValidation = [
  param("batchId").isString().trim().notEmpty().withMessage("Batch ID is required"),
];

// ── Orders ──

export const createManualOrderValidation = [
  body("userId").isMongoId().withMessage("Invalid user ID"),
  body("courierId").isMongoId().withMessage("Invalid courier ID"),
  body("paymentType").isIn(["prepaid", "cod"]).withMessage("Invalid payment type"),
  body("orderAmount").isFloat({ min: 0 }).withMessage("orderAmount must be >= 0"),
  body("codAmount").optional().isFloat({ min: 0 }),
  body("weight").isFloat({ min: 1 }).withMessage("weight must be >= 1"),
  body("length").isFloat({ min: 1 }).withMessage("length must be >= 1"),
  body("breadth").isFloat({ min: 1 }).withMessage("breadth must be >= 1"),
  body("height").isFloat({ min: 1 }).withMessage("height must be >= 1"),
  body("products").isArray({ min: 1 }).withMessage("At least one product is required"),
  body("products.*.name").isString().trim().notEmpty(),
  body("products.*.unitPrice").isFloat({ min: 0 }),
  body("products.*.quantity").isInt({ min: 1 }),
  body("deliveryAddress.contactName").isString().trim().notEmpty(),
  body("deliveryAddress.phone").isString().trim().notEmpty(),
  body("deliveryAddress.addressLine1").isString().trim().notEmpty(),
  body("deliveryAddress.city").isString().trim().notEmpty(),
  body("deliveryAddress.state").isString().trim().notEmpty(),
  body("deliveryAddress.pincode")
    .isString()
    .trim()
    .matches(/^\d{6}$/)
    .withMessage("Pincode must be 6 digits"),
  body("pickupAddressId").isMongoId().withMessage("Invalid pickup address ID"),
  body("preferredPickupDate").isString().trim().notEmpty().withMessage("Preferred pickup date is required"),
  body("preferredPickupTime").isString().trim().notEmpty().withMessage("Preferred pickup time is required"),
  body("manualRateOverride").optional().isFloat({ min: 0 }),
];

export const userIdParam = [
  param("userId").isMongoId().withMessage("Invalid user ID"),
];

// ── Regions ──

export const stateParam = [
  query("state").isString().trim().notEmpty().withMessage("State is required"),
];
