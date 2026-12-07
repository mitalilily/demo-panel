import { body, param, query } from "express-validator";

export const applyReferralValidation = [
  body("name").isString().trim().notEmpty().withMessage("Full name is required"),
  body("email").isEmail().normalizeEmail().withMessage("Valid email address is required"),
  body("phone").isString().trim().isLength({ min: 10, max: 15 }).withMessage("Valid phone number is required"),
  body("businessName").optional().isString().trim(),
  body("promotionChannel").optional().isString().trim(),
  body("channelUrl").optional().isString().trim(),
  body("promotionPlan").optional().isString().trim(),
  body("street").optional().isString().trim(),
  body("city").optional().isString().trim(),
  body("state").optional().isString().trim(),
  body("pincode").optional().isString().trim(),
  body("accountHolderName").isString().trim().notEmpty().withMessage("Account holder name is required"),
  body("accountNumber").isString().trim().notEmpty().withMessage("Bank account number is required"),
  body("bankName").isString().trim().notEmpty().withMessage("Bank name is required"),
  body("ifsc").isString().trim().notEmpty().withMessage("IFSC code is required"),
  body("panNumber").isString().trim().notEmpty().withMessage("PAN number is required"),
  body("aadhaarNumber").isString().trim().notEmpty().withMessage("Aadhaar number is required"),
  body("gstin").optional().isString().trim(),
  body("referredByCode").isString().trim().toUpperCase().notEmpty().withMessage("Referral code of the person who referred you is required"),
  body("referredByName").isString().trim().notEmpty().withMessage("Name of the person who referred you is required"),
];

export const adminListReferralsValidation = [
  query("search").optional({ values: "falsy" }).isString().trim(),
  query("status").optional({ values: "falsy" }).isIn(["all", "pending", "under_review", "approved", "rejected"]).withMessage("Invalid status filter"),
  query("isActive").optional({ values: "falsy" }).isIn(["all", "true", "false"]).withMessage("isActive must be true or false"),
  query("page").optional({ values: "falsy" }).isInt({ min: 1 }).toInt().withMessage("page must be a positive integer"),
  query("limit").optional({ values: "falsy" }).isInt({ min: 1, max: 200 }).toInt().withMessage("limit must be 1-200"),
  query("sortField").optional({ values: "falsy" }).isIn(["createdAt", "name", "email", "status", "commissionRate"]).withMessage("Invalid sortField"),
  query("sortOrder").optional({ values: "falsy" }).isIn(["asc", "desc"]).withMessage("sortOrder must be asc or desc"),
];

export const referralIdValidation = [
  param("id").isMongoId().withMessage("Invalid referral ID"),
];

export const updateReferralStatusValidation = [
  ...referralIdValidation,
  body("status").optional().isIn(["pending", "under_review", "approved", "rejected"]).withMessage("Invalid status"),
  body("commissionRate").optional().isNumeric().withMessage("commissionRate must be a number"),
  body("referralCode").optional().isString().trim().toUpperCase(),
  body("notes").optional().isString(),
  body("rejectionReason").optional().isString(),
];
