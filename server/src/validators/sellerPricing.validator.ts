import { body, param } from "express-validator";
import { weightSlabsValidation, zoneRatesValidation } from "./b2cPricing.validator.js";

export const sellerIdParamValidation = [
  param("userId").isMongoId().withMessage("Invalid user ID"),
];

export const sellerPricingIdValidation = [
  ...sellerIdParamValidation,
  param("pricingId").isMongoId().withMessage("Invalid pricing ID"),
];

export const upsertSellerPricingValidation = [
  ...sellerIdParamValidation,
  body("courierId").isMongoId().withMessage("Valid courier ID is required"),
  body("mode")
    .isIn(["air", "surface"])
    .withMessage("Mode must be air or surface"),
  body("otherCharges")
    .isFloat({ min: 0 })
    .withMessage("Other charges must be a non-negative number"),
  ...weightSlabsValidation,
  ...zoneRatesValidation("zoneRates"),
];

// Row contents are checked in the service so every problem can be reported
// with its CSV line number.
export const importSellerPricingValidation = [
  ...sellerIdParamValidation,
  body("rows")
    .isArray({ min: 1, max: 5000 })
    .withMessage("rows must be an array of 1-5000 CSV rows"),
  body("rows.*").isObject().withMessage("Each row must be an object"),
];
