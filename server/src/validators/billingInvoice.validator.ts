import { body, param, query } from "express-validator";

export const listInvoicesValidation = [
  query("page").optional().isInt({ min: 1 }).toInt(),
  query("limit").optional().isInt({ min: 1, max: 100 }).toInt(),
  query("search").optional().isString().trim(),
];

export const invoiceIdValidation = [
  param("id").isMongoId().withMessage("Invalid invoice ID"),
];

const periodValidation = [
  body("periodStart").isISO8601().withMessage("Period start is required"),
  body("periodEnd").isISO8601().withMessage("Period end is required"),
];

export const generateInvoiceValidation = [
  body("userId").optional({ values: "falsy" }).isMongoId().withMessage("Invalid user ID"),
  ...periodValidation,
];

export const generateMyInvoiceValidation = periodValidation;

export const billingPreferenceValidation = [
  body("frequency").optional().isIn(["weekly", "monthly", "manual", "custom"]),
  body("autoGenerate").optional().isBoolean(),
  body("gstInvoiceEnabled").optional().isBoolean(),
  body("customFrequencyDays").optional().isInt({ min: 1, max: 90 }),
];
