import { body, param, query } from "express-validator";

// ── Common pagination & filters ──

export const listRemittancesValidation = [
  query("page").optional().isInt({ min: 1 }).toInt(),
  query("limit").optional().isInt({ min: 1, max: 10000 }).toInt(),
  query("status").optional().isIn(["pending", "credited", "settled_bank", "settled_advance"]),
  query("search").optional().isString().trim(),
  query("dateFrom").optional().isISO8601(),
  query("dateTo").optional().isISO8601(),
];

export const remittanceIdValidation = [
  param("id").isMongoId().withMessage("Invalid remittance ID"),
];

export const userIdParamValidation = [
  param("userId").isMongoId().withMessage("Invalid user ID"),
];

// ── Admin: manual credit ──

export const creditRemittanceValidation = [
  param("id").isMongoId().withMessage("Invalid remittance ID"),
  body("utrNumber").optional().isString().trim(),
  body("creditDate").optional().isISO8601(),
  body("amount").optional().isFloat({ min: 0.01 }),
  body("notes").optional().isString().trim(),
];

// ── Admin: settle directly with bank (no wallet credit) ──

export const settleBankValidation = [
  param("id").isMongoId().withMessage("Invalid remittance ID"),
  body("utrNumber").optional().isString().trim().isLength({ max: 64 }),
  body("settledDate").optional().isISO8601().withMessage("Invalid settledDate"),
  body("amount").optional().isFloat({ min: 0.01 }).withMessage("Amount must be a positive number"),
  body("notes").optional().isString().trim().isLength({ max: 1024 }),
];

const settlementModeValidation = body("mode")
  .optional()
  .isIn(["wallet", "bank"])
  .withMessage("mode must be 'wallet' or 'bank'");

// UTR is required when crediting the wallet in bulk (existing behaviour),
// optional when recording a direct bank settlement.
const bulkUtrValidation = body("utrNumber")
  .if(body("mode").not().equals("bank"))
  .isString()
  .trim()
  .notEmpty()
  .withMessage("utrNumber is required");

// ── Admin: update notes ──

export const updateNotesValidation = [
  param("id").isMongoId().withMessage("Invalid remittance ID"),
  body("notes").isString().trim().isLength({ max: 1024 }),
];

// ── Admin: preview CSV ──

export const previewCsvValidation = [
  body("rows").isArray({ min: 1 }).withMessage("rows array is required"),
  body("rows.*.awbNumber").isString().trim().notEmpty(),
  body("rows.*.amount").isFloat({ min: 0 }),
];

// ── Admin: confirm settlement ──

export const confirmSettlementValidation = [
  body("remittanceIds").isArray({ min: 1 }).withMessage("remittanceIds array is required"),
  body("remittanceIds.*").isMongoId(),
  settlementModeValidation,
  bulkUtrValidation,
  body("utrNumber").optional().isString().trim(),
  body("creditDate").optional().isISO8601().withMessage("Invalid creditDate"),
  body("amount").optional().isFloat({ min: 0.01 }).withMessage("Amount must be a positive number"),
  body("notes").optional().isString().trim(),
  body("settlementId").optional().isString().trim(),
];

export const payoutCycleValidation = [
  body("name").isString().trim().notEmpty().withMessage("Cycle name is required"),
  body("daysAfterDelivery").isInt({ min: 0, max: 365 }).withMessage("daysAfterDelivery must be between 0 and 365"),
  body("description").optional().isString().trim().isLength({ max: 240 }),
  body("isActive").optional().isBoolean(),
];

export const payoutCycleIdValidation = [
  param("id").isMongoId().withMessage("Invalid payout cycle ID"),
];

export const updatePayoutPreferenceValidation = [
  body("cycleId").isMongoId().withMessage("Valid cycleId is required"),
];

export const settleUserPendingValidation = [
  param("userId").isMongoId().withMessage("Invalid user ID"),
  settlementModeValidation,
  bulkUtrValidation,
  body("utrNumber").optional().isString().trim(),
];

export const settleUsersPendingValidation = [
  body("userIds").isArray({ min: 1, max: 100 }).withMessage("Select at least one seller"),
  body("userIds.*").isMongoId().withMessage("Invalid user ID"),
  settlementModeValidation,
  bulkUtrValidation,
  body("utrNumber").optional().isString().trim(),
];

export const autoCreditValidation = [
  body("daysOld").optional().isInt({ min: 1, max: 365 }),
];
