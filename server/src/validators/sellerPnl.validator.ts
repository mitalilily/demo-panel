import { param, query } from "express-validator";

const monthQuery = () =>
  query("month")
    .optional()
    .matches(/^\d{4}-(0[1-9]|1[0-2])$/)
    .withMessage("month must be YYYY-MM");

const dateQuery = (field: "from" | "to") =>
  query(field)
    .optional()
    .matches(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/)
    .withMessage(`${field} must be YYYY-MM-DD`);

const periodQueries = () => [monthQuery(), dateQuery("from"), dateQuery("to")];

export const sellerPnlValidation = periodQueries();

export const notCostedOrdersValidation = [
  ...periodQueries(),
  query("userId").optional().isMongoId().withMessage("Invalid seller ID"),
];

export const sellerPnlDetailValidation = [
  param("userId").isMongoId().withMessage("Invalid seller ID"),
  ...periodQueries(),
];
