import { query, type ValidationChain } from "express-validator";
import { PAYMENT_TYPES } from "../models/Order.js";

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const MAX_RANGE_DAYS = 365;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

/** Shared period params: calendar range (`from`/`to`, YYYY-MM-DD) or legacy `days` window. */
const periodValidation = (): ValidationChain[] => [
  query("from")
    .optional()
    .matches(DATE_ONLY).withMessage("`from` must be a date in YYYY-MM-DD format")
    .bail()
    .isISO8601({ strict: true }).withMessage("`from` must be a valid date"),
  query("to")
    .optional()
    .matches(DATE_ONLY).withMessage("`to` must be a date in YYYY-MM-DD format")
    .bail()
    .isISO8601({ strict: true }).withMessage("`to` must be a valid date")
    .bail()
    .custom((to: string, { req }) => {
      const from = req.query?.from;
      if (typeof from !== "string") return true;
      const diff = (new Date(to).getTime() - new Date(from).getTime()) / MS_PER_DAY;
      if (diff < 0) throw new Error("`to` must be on or after `from`");
      if (diff > MAX_RANGE_DAYS) throw new Error(`Date range cannot exceed ${MAX_RANGE_DAYS} days`);
      return true;
    }),
  query("days").optional().isInt({ min: 1, max: MAX_RANGE_DAYS }).withMessage("`days` must be between 1 and 365"),
];

// ── GET /dashboard/summary ──

export const sellerDashboardValidation: ValidationChain[] = [
  ...periodValidation(),
  query("orderType").optional().isIn(["B2B", "B2C"]).withMessage("`orderType` must be B2B or B2C"),
];

// ── GET /admin/dashboard ──

export const adminDashboardValidation: ValidationChain[] = [
  ...periodValidation(),
  query("serviceProvider").optional().isString().trim().isLength({ max: 100 }),
  query("paymentType")
    .optional()
    .isIn(PAYMENT_TYPES as readonly string[])
    .withMessage(`\`paymentType\` must be one of: ${PAYMENT_TYPES.join(", ")}`),
];
