import { body, param, query } from "express-validator";
import { regex } from "../config/regex.js";

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

const rangeQuery = [
  query("dateFrom").optional().matches(DATE_ONLY).withMessage("dateFrom must be YYYY-MM-DD"),
  query("dateTo").optional().matches(DATE_ONLY).withMessage("dateTo must be YYYY-MM-DD"),
];

const pageQuery = [
  query("page").optional().isInt({ min: 1 }).withMessage("page must be a positive integer"),
  query("limit").optional().isInt({ min: 1, max: 100 }).withMessage("limit must be 1-100"),
];

const paymentQuery = query("paymentStatus").optional().isIn(["paid", "partial", "unpaid"]).withMessage("Invalid payment status");

export const rangeValidation = rangeQuery;

export const salesValidation = [
  ...rangeQuery,
  ...pageQuery,
  query("search").optional().isString().trim(),
  query("taxType").optional().isIn(["intra", "inter"]).withMessage("taxType must be intra or inter"),
];

export const courierPurchasesValidation = [
  ...rangeQuery,
  ...pageQuery,
  query("search").optional().isString().trim(),
  query("courierSlug").optional().isString().trim(),
  query("reconciliation").optional().isIn(["pending", "matched", "disputed"]).withMessage("Invalid reconciliation status"),
  paymentQuery,
];

export const vendorPurchasesValidation = [...rangeQuery, ...pageQuery, query("search").optional().isString().trim(), paymentQuery];

export const courierTaxProfileValidation = [
  param("slug").isString().trim().notEmpty().withMessage("Courier is required"),
  body("legalName").optional().isString().trim().isLength({ max: 160 }).withMessage("Legal name must be 160 characters or less"),
  body("gstin")
    .optional({ values: "falsy" })
    .trim()
    .toUpperCase()
    .matches(regex.gstin)
    .withMessage("GSTIN is not a valid 15-character GSTIN"),
  body("state").optional().isString().trim().isLength({ max: 60 }),
];

// ── Courier credit / debit notes ──

const noteKind = (where: typeof query | typeof body) =>
  where("kind").isIn(["credit", "debit"]).withMessage("kind must be credit or debit");

export const listCourierNotesValidation = [
  noteKind(query),
  ...rangeQuery,
  ...pageQuery,
  query("courierSlug").optional().isString().trim(),
  query("search").optional().isString().trim(),
];

export const createCourierNoteValidation = [
  noteKind(body),
  body("courierSlug").isString().trim().notEmpty().withMessage("Select a courier"),
  body("courierInvoiceId")
    .customSanitizer((v) => (v === "" || v === "null" ? null : v))
    .optional({ values: "null" })
    .isMongoId()
    .withMessage("Invalid courier bill"),
  body("noteNumber")
    .isString()
    .trim()
    .notEmpty()
    .withMessage("Note number is required")
    .isLength({ max: 60 })
    .withMessage("Note number must be 60 characters or less"),
  body("noteDate").matches(DATE_ONLY).withMessage("Note date must be YYYY-MM-DD"),
  body("amount").isFloat({ gt: 0, max: 100000000 }).withMessage("Amount must be greater than 0").toFloat(),
  body("remarks").optional().isString().trim().isLength({ max: 500 }).withMessage("Remarks must be 500 characters or less"),
];

export const courierNoteIdValidation = [param("id").isMongoId().withMessage("Invalid note ID")];
