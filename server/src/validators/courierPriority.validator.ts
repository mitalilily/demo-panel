import { body } from "express-validator";
import { COURIER_PRIORITY_MODES } from "../models/CourierPrioritySetting.js";

export const updateCourierPriorityValidation = [
  body("mode")
    .isIn(COURIER_PRIORITY_MODES)
    .withMessage("mode must be fastest, economical, custom, or manual"),
  body("courierOrder")
    .optional()
    .isArray()
    .withMessage("courierOrder must be an array"),
  body("courierOrder.*")
    .optional()
    .isMongoId()
    .withMessage("Each courier ID must be valid"),
  body("disabledCouriers")
    .optional()
    .isArray({ max: 500 })
    .withMessage("disabledCouriers must be an array"),
  body("disabledCouriers.*")
    .optional()
    .isMongoId()
    .withMessage("Each disabled courier ID must be valid"),
  // Percentage-sum-to-100 and switched-on-coverage rules are cross-field business
  // rules checked in the service layer (saveCourierPrioritySetting), not here.
  body("manualAllocation")
    .optional()
    .isArray({ max: 500 })
    .withMessage("manualAllocation must be an array"),
  body("manualAllocation.*.courierId")
    .optional()
    .isMongoId()
    .withMessage("Each manual allocation entry needs a valid courier ID"),
  body("manualAllocation.*.percentage")
    .optional()
    .isInt({ min: 0, max: 100 })
    .withMessage("Each manual allocation percentage must be a whole number between 0 and 100"),
];
