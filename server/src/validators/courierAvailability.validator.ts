import { body, type ValidationChain } from "express-validator";

/** Largest number of rows one bulk availability request may carry. */
export const BULK_AVAILABILITY_MAX_ROWS = 100;

// Returns the field rules for one availability request rooted at `prefix`.
// prefix = "" → a single request. prefix = "rows.*." → each row of a bulk request.
function availabilityFields(prefix: string): ValidationChain[] {
  const f = (k: string) => `${prefix}${k}`;

  return [
    body(f("origin"))
      .isString()
      .isLength({ min: 6, max: 6 })
      .withMessage("Valid 6-digit origin pincode required"),
    body(f("destination"))
      .isString()
      .isLength({ min: 6, max: 6 })
      .withMessage("Valid 6-digit destination pincode required"),
    body(f("weight"))
      .isFloat({ min: 1 })
      .withMessage("Weight in grams must be a positive number"),
    body(f("length"))
      .optional()
      .isFloat({ min: 0 })
      .withMessage("Length must be a positive number (cm)"),
    body(f("breadth"))
      .optional()
      .isFloat({ min: 0 })
      .withMessage("Breadth must be a positive number (cm)"),
    body(f("height"))
      .optional()
      .isFloat({ min: 0 })
      .withMessage("Height must be a positive number (cm)"),
    body(f("paymentType"))
      .isIn(["prepaid", "cod"])
      .withMessage("paymentType must be 'prepaid' or 'cod'"),
    body(f("orderAmount"))
      .optional()
      .isFloat({ min: 0 })
      .withMessage("orderAmount must be a non-negative number"),
    body(f("orderType"))
      .optional()
      .isIn(["B2B", "B2C"])
      .withMessage("orderType must be 'B2B' or 'B2C'"),
    body(f("shipmentFlow"))
      .optional()
      .isIn(["forward", "reverse"])
      .withMessage("shipmentFlow must be 'forward' or 'reverse'"),
  ];
}

export const availableCouriersValidation = availabilityFields("");

export const bulkAvailableCouriersValidation: ValidationChain[] = [
  body("rows")
    .isArray({ min: 1, max: BULK_AVAILABILITY_MAX_ROWS })
    .withMessage(`rows must be an array of 1–${BULK_AVAILABILITY_MAX_ROWS} items`),
  ...availabilityFields("rows.*."),
];
