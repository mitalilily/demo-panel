import { body, param } from "express-validator";
import { B2C_ZONES } from "../models/CourierCostConfig.js";

export const upsertCourierCostValidation = [
  param("serviceProvider").notEmpty().withMessage("serviceProvider is required"),

  body("slabs").isArray({ min: 1 }).withMessage("At least one weight slab is required"),
  body("slabs.*.maxGrams")
    .isFloat({ min: 1 })
    .withMessage("Each slab maxGrams must be ≥ 1"),
  body("slabs.*.zone")
    .optional({ nullable: true })
    .isIn([...B2C_ZONES, null])
    .withMessage(`zone must be one of: ${B2C_ZONES.join(", ")}`),
  body("slabs.*.forward")
    .isFloat({ min: 0 })
    .withMessage("Each slab forward cost must be ≥ 0"),
  body("slabs.*.rto")
    .isFloat({ min: 0 })
    .withMessage("Each slab RTO cost must be ≥ 0"),

  body("cod.flat")
    .optional()
    .isFloat({ min: 0 })
    .withMessage("COD flat fee must be ≥ 0"),
  body("cod.percent")
    .optional()
    .isFloat({ min: 0, max: 100 })
    .withMessage("COD percent must be between 0 and 100"),

  body("gstPercent")
    .optional()
    .isFloat({ min: 0, max: 100 })
    .withMessage("GST percent must be between 0 and 100"),
];
