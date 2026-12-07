import { query } from "express-validator";
import { ShipmentMode } from "../services/delhivery.js";

export const delhiveryRateValidation = [
  query("o_pin").isString().isLength({ min: 6, max: 6 }).withMessage("Valid 6-digit origin pincode required"),
  query("d_pin").isString().isLength({ min: 6, max: 6 }).withMessage("Valid 6-digit destination pincode required"),
  query("cgm").isInt({ min: 1 }).withMessage("Weight in grams (cgm) must be a positive integer"),
  query("md").optional().isIn(Object.values(ShipmentMode)).withMessage("md must be S or E"),
  query("ss").optional().isIn(["Delivered", "RTO", "DTO"]).withMessage("ss must be Delivered, RTO, or DTO"),
  query("pt").optional().isIn(["Pre-paid", "COD"]).withMessage("pt must be Pre-paid or COD"),
  query("l").optional().isInt({ min: 1 }).withMessage("l must be a positive integer"),
  query("b").optional().isInt({ min: 1 }).withMessage("b must be a positive integer"),
  query("h").optional().isInt({ min: 1 }).withMessage("h must be a positive integer"),
  query("ipkg_type").optional().isIn(["box", "flyer"]).withMessage("ipkg_type must be box or flyer"),
];
