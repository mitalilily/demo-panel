import { query, type ValidationChain } from "express-validator";

// ── GET /notifications and /admin/notifications ──

export const listNotificationsValidation: ValidationChain[] = [
  query("page").optional().isInt({ min: 1 }).withMessage("`page` must be a positive integer"),
  query("limit").optional().isInt({ min: 1, max: 100 }).withMessage("`limit` must be between 1 and 100"),
  query("unread").optional().isIn(["true", "false"]).withMessage("`unread` must be true or false"),
];
