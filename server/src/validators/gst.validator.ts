import { body, query } from "express-validator";
import { regex } from "../config/regex.js";

export const requireGstNoValidation = [
  query("gstNo")
    .if((_value, { req }) => req.method !== "POST")
    .exists({ values: "falsy" })
    .withMessage("gstNo is required")
    .bail()
    .isString()
    .trim()
    .toUpperCase()
    .matches(regex.gstin)
    .withMessage("Invalid GSTIN format"),
  body("gstNo")
    .if((_value, { req }) => req.method === "POST")
    .exists({ values: "falsy" })
    .withMessage("gstNo is required")
    .bail()
    .isString()
    .trim()
    .toUpperCase()
    .matches(regex.gstin)
    .withMessage("Invalid GSTIN format"),
];

export const gstYearValidation = [
  query("year")
    .if((_value, { req }) => req.method !== "POST")
    .exists({ values: "falsy" })
    .withMessage("year is required")
    .bail()
    .matches(/^\d{4}-\d{2}$/)
    .withMessage("year must use YYYY-YY format"),
  body("year")
    .if((_value, { req }) => req.method === "POST")
    .exists({ values: "falsy" })
    .withMessage("year is required")
    .bail()
    .matches(/^\d{4}-\d{2}$/)
    .withMessage("year must use YYYY-YY format"),
];

export const hsnCodeValidation = [
  query("hsnCode")
    .if((_value, { req }) => req.method !== "POST")
    .exists({ values: "falsy" })
    .withMessage("hsnCode is required")
    .bail()
    .matches(/^\d{4,8}$/)
    .withMessage("HSN/SAC code must be 4 to 8 digits"),
  body("hsnCode")
    .if((_value, { req }) => req.method === "POST")
    .exists({ values: "falsy" })
    .withMessage("hsnCode is required")
    .bail()
    .matches(/^\d{4,8}$/)
    .withMessage("HSN/SAC code must be 4 to 8 digits"),
];
