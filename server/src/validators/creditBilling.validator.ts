import { body, param, query } from "express-validator";

const settlementModes = ["cod", "razorpay", "manual"];
const frequencies = ["weekly", "monthly", "manual"];
const statuses = ["open", "partially_settled", "settled", "overdue"];

export const creditSettingValidation = [
  body("creditLimit").isFloat({ min: 0 }).withMessage("creditLimit must be zero or greater"),
  body("statementFrequency").isIn(frequencies).withMessage("Invalid statementFrequency"),
  body("statementGenerationDay").isInt({ min: 1, max: 31 }).withMessage("statementGenerationDay must be 1-31"),
  body("creditDueDate").optional({ nullable: true }).isISO8601().withMessage("creditDueDate must be a valid date"),
  body("settlementModes").isArray({ min: 1 }).withMessage("settlementModes is required"),
  body("settlementModes.*").isIn(settlementModes).withMessage("Invalid settlement mode"),
  body("usageAlertThresholdPercent").isInt({ min: 1, max: 100 }).withMessage("usageAlertThresholdPercent must be 1-100"),
];

export const sellerParamValidation = [
  param("userId").isMongoId().withMessage("Invalid seller userId"),
];

export const statementParamValidation = [
  param("id").isMongoId().withMessage("Invalid statement id"),
];

export const listStatementsValidation = [
  query("userId").optional().isMongoId().withMessage("Invalid seller userId"),
  query("status").optional().isIn(statuses).withMessage("Invalid status"),
  query("search").optional().isString().trim(),
  query("dateFrom").optional().isISO8601().withMessage("dateFrom must be a valid date"),
  query("dateTo").optional().isISO8601().withMessage("dateTo must be a valid date"),
  query("page").optional().isInt({ min: 1 }).toInt(),
  query("limit").optional().isInt({ min: 1, max: 100 }).toInt(),
];

export const generateStatementValidation = [
  body("userId").optional().isMongoId().withMessage("Invalid seller userId"),
  body("periodStart").optional().isISO8601().withMessage("periodStart must be a valid date"),
  body("periodEnd").optional().isISO8601().withMessage("periodEnd must be a valid date"),
  body("dueDate").optional().isISO8601().withMessage("dueDate must be a valid date"),
  body("notes").optional().isString().trim(),
];

export const manualSettlementValidation = [
  ...statementParamValidation,
  body("amount").isFloat({ min: 0.01 }).withMessage("amount must be positive"),
  body("utrNumber").optional().isString().trim(),
  body("notes").optional().isString().trim(),
];

export const codSettlementValidation = [
  ...statementParamValidation,
  body("remittanceId").optional().isMongoId().withMessage("Valid remittanceId is required"),
  body("remittanceIds").optional().isArray().withMessage("remittanceIds must be an array of IDs"),
  body("remittanceIds.*").optional().isMongoId().withMessage("Invalid remittance ID"),
  body("amount").optional().isFloat({ min: 0.01 }).withMessage("amount must be positive"),
  body("notes").optional().isString().trim(),
  body().custom((val) => {
    if (!val.remittanceId && (!Array.isArray(val.remittanceIds) || val.remittanceIds.length === 0)) {
      throw new Error("Either remittanceId or remittanceIds is required");
    }
    return true;
  }),
];

export const razorpayOrderValidation = [
  ...statementParamValidation,
  body("amount").optional().isFloat({ min: 0.01 }).withMessage("amount must be positive"),
];

export const razorpayVerifyValidation = [
  ...statementParamValidation,
  body("razorpayOrderId").isString().notEmpty(),
  body("razorpayPaymentId").isString().notEmpty(),
  body("razorpaySignature").isString().notEmpty(),
];
