import { body, param, query } from "express-validator";
import {
  ACCOUNTING_TYPES,
  EXPENSE_STATUSES,
  GST_TYPES,
  PAYMENT_MODES,
  PAYMENT_STATUSES,
} from "../models/Expense.js";
import { EXCEPTION_TYPES, GST_BILL_FLAGS, REPORT_GROUPS, WORKFLOW_ACTIONS } from "../services/expense.js";
import { regex } from "../config/regex.js";

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

export const GST_RATES = [0, 5, 9, 12, 18, 28];

export const idValidation = [param("id").isMongoId().withMessage("Invalid ID")];

/** Multipart sends everything as text: "" means not set, JSON fields arrive as strings. */
const emptyToNull = (v: unknown) => (v === "" || v === "null" || v === undefined ? null : v);
const parseJson = (v: unknown) => {
  if (typeof v !== "string") return v;
  try {
    return JSON.parse(v);
  } catch {
    return v;
  }
};

// ── Categories ──

const categoryName = () =>
  body("name")
    .isString()
    .trim()
    .notEmpty()
    .withMessage("Category name is required")
    .isLength({ max: 60 })
    .withMessage("Category name must be 60 characters or less");

const categoryDescription = () =>
  body("description")
    .optional()
    .isString()
    .trim()
    .isLength({ max: 200 })
    .withMessage("Description must be 200 characters or less");

export const createExpenseCategoryValidation = [categoryName(), categoryDescription()];

export const updateExpenseCategoryValidation = [...idValidation, categoryName().optional(), categoryDescription()];

// ── Cost centers ──

const costCenterName = () =>
  body("name")
    .isString()
    .trim()
    .notEmpty()
    .withMessage("Cost center name is required")
    .isLength({ max: 60 })
    .withMessage("Cost center name must be 60 characters or less");

const costCenterFields = [
  body("location").optional().isString().trim().isLength({ max: 120 }).withMessage("Location must be 120 characters or less"),
  body("description").optional().isString().trim().isLength({ max: 200 }).withMessage("Description must be 200 characters or less"),
  body("isActive").optional().isBoolean().withMessage("isActive must be true or false").toBoolean(),
];

export const createCostCenterValidation = [costCenterName(), ...costCenterFields];

export const updateCostCenterValidation = [...idValidation, costCenterName().optional(), ...costCenterFields];

// ── Expenses ──

export const listExpensesValidation = [
  query("page").optional().isInt({ min: 1 }).withMessage("page must be a positive integer"),
  query("limit").optional().isInt({ min: 1, max: 100 }).withMessage("limit must be 1-100"),
  query("category").optional().isMongoId().withMessage("Invalid category"),
  query("costCenter").optional().isMongoId().withMessage("Invalid cost center"),
  query("status").optional().isIn(EXPENSE_STATUSES).withMessage("Invalid status"),
  query("accountingType").optional().isIn(ACCOUNTING_TYPES).withMessage("Invalid accounting type"),
  query("paymentStatus").optional().isIn(PAYMENT_STATUSES).withMessage("Invalid payment status"),
  query("dateFrom").optional().matches(DATE_ONLY).withMessage("dateFrom must be YYYY-MM-DD"),
  query("dateTo").optional().matches(DATE_ONLY).withMessage("dateTo must be YYYY-MM-DD"),
  query("search").optional().isString().trim(),
];

export const overviewValidation = [
  query("from").optional().matches(MONTH).withMessage("from must be YYYY-MM"),
  query("to").optional().matches(MONTH).withMessage("to must be YYYY-MM"),
];

export const overviewRangeValidation = [
  query("dateFrom").optional().matches(DATE_ONLY).withMessage("dateFrom must be YYYY-MM-DD"),
  query("dateTo").optional().matches(DATE_ONLY).withMessage("dateTo must be YYYY-MM-DD"),
];

export const duplicateCheckValidation = [
  query("vendorGstin").optional().isString().trim(),
  query("invoiceNumber").optional().isString().trim(),
  query("vendor").optional().isString().trim(),
  query("totalAmount").optional().isFloat({ gt: 0 }).toFloat(),
  query("date").optional().matches(DATE_ONLY).withMessage("date must be YYYY-MM-DD"),
  query("excludeId").optional().isMongoId(),
];

const money = (field: string, label: string) =>
  body(field).optional({ values: "falsy" }).isFloat({ min: 0, max: 100000000 }).withMessage(`${label} must be 0 or more`).toFloat();

const paymentFields = (prefix: string) => [
  body(`${prefix}amount`).isFloat({ gt: 0, max: 100000000 }).withMessage("Payment amount must be greater than 0").toFloat(),
  body(`${prefix}mode`).isIn(PAYMENT_MODES).withMessage("Payment mode must be cash or online"),
  body(`${prefix}date`).matches(DATE_ONLY).withMessage("Payment date must be YYYY-MM-DD"),
  body(`${prefix}sourceAccount`).optional().isString().trim().isLength({ max: 120 }),
  body(`${prefix}utr`).optional().isString().trim().isLength({ max: 60 }),
  body(`${prefix}reconciled`).optional().isBoolean().toBoolean(),
];

const expenseBody = [
  // ── Basic ──
  body("category").isMongoId().withMessage("Category is required"),
  body("date")
    .matches(DATE_ONLY)
    .withMessage("Date must be YYYY-MM-DD")
    .bail()
    .isISO8601({ strict: true })
    .withMessage("Date is not valid"),
  body("accountingPeriod").optional({ values: "falsy" }).matches(MONTH).withMessage("Accounting period must be YYYY-MM"),
  body("costCenter").customSanitizer(emptyToNull).optional({ values: "null" }).isMongoId().withMessage("Invalid cost center"),
  body("officeLocation").optional().isString().trim().isLength({ max: 120 }),
  body("description")
    .isString()
    .trim()
    .notEmpty()
    .withMessage("Description is required")
    .isLength({ max: 500 })
    .withMessage("Description must be 500 characters or less"),
  body("vendor")
    .isString()
    .trim()
    .notEmpty()
    .withMessage("Vendor name is required")
    .isLength({ max: 120 })
    .withMessage("Vendor name must be 120 characters or less"),

  // ── Invoice & GST ──
  body("invoiceNumber").optional().isString().trim().isLength({ max: 60 }),
  body("invoiceDate").customSanitizer(emptyToNull).optional({ values: "null" }).matches(DATE_ONLY).withMessage("Invoice date must be YYYY-MM-DD"),
  body("vendorGstin")
    .optional({ values: "falsy" })
    .trim()
    .toUpperCase()
    .matches(regex.gstin)
    .withMessage("Vendor GSTIN is not a valid 15-character GSTIN"),
  body("gstInclusive").optional().isBoolean().toBoolean(),
  body("amount").isFloat({ gt: 0, max: 100000000 }).withMessage("Amount must be greater than 0").toFloat(),
  body("gstPercent")
    .optional()
    .isIn(GST_RATES)
    .withMessage(`GST must be one of ${GST_RATES.join(", ")}%`)
    .toFloat(),
  body("gstType").optional().isIn(GST_TYPES).withMessage("GST type must be intra or inter"),
  money("otherCharges", "Other charges"),
  money("discount", "Discount"),
  body("itcEligible").optional().isBoolean().toBoolean(),
  body("tdsApplicable").optional().isBoolean().toBoolean(),
  body("tdsSection").optional().isString().trim().isLength({ max: 20 }),
  body("tdsPercent").optional({ values: "falsy" }).isFloat({ min: 0, max: 30 }).withMessage("TDS must be 0-30%").toFloat(),

  // ── Accounting ──
  body("accountingType").optional().isIn(ACCOUNTING_TYPES).withMessage("Invalid accounting type"),

  // ── Payments (JSON array in multipart) ──
  body("payments").optional().customSanitizer(parseJson).isArray({ max: 50 }).withMessage("payments must be a list"),
  ...paymentFields("payments.*."),
  body("payments.*._id").optional().isMongoId(),

  // ── Documents & approval ──
  body("remark")
    .optional()
    .isString()
    .trim()
    .isLength({ max: 500 })
    .withMessage("Remark must be 500 characters or less"),
  body("submit").optional().isBoolean().toBoolean(),
];

export const createExpenseValidation = expenseBody;

export const updateExpenseValidation = [
  ...idValidation,
  ...expenseBody,
  body("removeAttachment").optional().isBoolean().withMessage("removeAttachment must be true or false").toBoolean(),
  body("removeDocumentIds").optional().customSanitizer(parseJson).isArray().withMessage("removeDocumentIds must be a list"),
  body("removeDocumentIds.*").optional().isMongoId(),
];

export const addPaymentValidation = [...idValidation, ...paymentFields("")];

export const paymentParamValidation = [...idValidation, param("paymentId").isMongoId().withMessage("Invalid payment ID")];

export const reconcilePaymentValidation = [
  ...paymentParamValidation,
  body("reconciled").isBoolean().withMessage("reconciled must be true or false").toBoolean(),
];

export const documentParamValidation = [...idValidation, param("documentId").isMongoId().withMessage("Invalid document ID")];

export const workflowValidation = [
  ...idValidation,
  body("action").isIn(WORKFLOW_ACTIONS).withMessage(`action must be one of ${WORKFLOW_ACTIONS.join(", ")}`),
  body("comment").optional().isString().trim().isLength({ max: 500 }).withMessage("Comment must be 500 characters or less"),
];

// ── GST, reports, exceptions, audit ──

const pageQuery = [
  query("page").optional().isInt({ min: 1 }).withMessage("page must be a positive integer"),
  query("limit").optional().isInt({ min: 1, max: 100 }).withMessage("limit must be 1-100"),
];

export const gstBillsValidation = [
  ...overviewValidation,
  ...pageQuery,
  query("flag").optional().isIn(GST_BILL_FLAGS).withMessage("Invalid flag"),
];

export const itcVerifyValidation = [
  ...idValidation,
  body("verified").isBoolean().withMessage("verified must be true or false").toBoolean(),
];

export const reportValidation = [
  ...overviewValidation,
  query("groupBy").optional().isIn(REPORT_GROUPS).withMessage(`groupBy must be one of ${REPORT_GROUPS.join(", ")}`),
  query("scope").optional().isIn(["posted", "all"]).withMessage("scope must be posted or all"),
];

export const exceptionsValidation = [
  ...pageQuery,
  query("type").optional().isIn(EXCEPTION_TYPES).withMessage("Invalid exception type"),
];

export const auditValidation = [
  ...pageQuery,
  query("action").optional().isString().trim(),
  query("search").optional().isString().trim(),
  query("dateFrom").optional().matches(DATE_ONLY).withMessage("dateFrom must be YYYY-MM-DD"),
  query("dateTo").optional().matches(DATE_ONLY).withMessage("dateTo must be YYYY-MM-DD"),
];
