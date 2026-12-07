import { body, param } from "express-validator";
import {
  BUSINESS_STRUCTURES,
  COMPANY_TYPES,
  DOCUMENT_KEYS,
} from "../models/KycDocument.js";
import { regex } from "../config/regex.js";

export const submitKycValidation = [
  body("businessStructure")
    .isString()
    .isIn(BUSINESS_STRUCTURES)
    .withMessage(`businessStructure must be one of: ${BUSINESS_STRUCTURES.join(", ")}`),

  body("companyType")
    .optional({ values: "falsy" })
    .isString()
    .isIn(COMPANY_TYPES)
    .withMessage(`companyType must be one of: ${COMPANY_TYPES.join(", ")}`),

  body("gstin")
    .optional({ values: "falsy" })
    .isString()
    .trim()
    .toUpperCase()
    .matches(regex.gstin)
    .withMessage("Invalid GSTIN format"),

  body("cin")
    .optional({ values: "falsy" })
    .isString()
    .trim()
    .toUpperCase()
    .matches(regex.cin)
    .withMessage("Invalid CIN format"),

  body("panNumber")
    .optional({ values: "falsy" })
    .isString()
    .trim()
    .toUpperCase()
    .matches(regex.pan)
    .withMessage("Invalid PAN format"),
];

export const uploadDocumentValidation = [
  body("documentKey")
    .isString()
    .isIn([...DOCUMENT_KEYS])
    .withMessage(`documentKey must be one of: ${DOCUMENT_KEYS.join(", ")}`),
];

/**
 * The document key and file extension both land in the S3 object key, so they
 * are whitelisted here rather than trusted from the URL.
 */
export const serveDocumentValidation = [
  param("key")
    .isString()
    .isIn([...DOCUMENT_KEYS])
    .withMessage(`Document key must be one of: ${DOCUMENT_KEYS.join(", ")}`),

  param("filename")
    .isString()
    .matches(/^[A-Za-z0-9_-]+\.(jpg|jpeg|png|webp|pdf)$/)
    .withMessage("Invalid document filename"),
];

export const adminRejectValidation = [
  body("rejectionReason")
    .isString()
    .trim()
    .notEmpty()
    .withMessage("Rejection reason is required"),
];

export const updatePanNumberValidation = [
  body("panNumber")
    .isString()
    .trim()
    .toUpperCase()
    .matches(regex.pan)
    .withMessage("Invalid PAN format"),
];

export const adminPanNumberValidation = [
  param("id").isMongoId().withMessage("Invalid KYC ID"),
  body("panNumber")
    .isString()
    .trim()
    .toUpperCase()
    .matches(regex.pan)
    .withMessage("Invalid PAN format"),
];

export const updateGstinValidation = [
  body("gstin")
    .isString()
    .trim()
    .toUpperCase()
    .matches(regex.gstin)
    .withMessage("Invalid GSTIN format"),
];

export const adminGstinValidation = [
  param("id").isMongoId().withMessage("Invalid KYC ID"),
  body("gstin")
    .isString()
    .trim()
    .toUpperCase()
    .matches(regex.gstin)
    .withMessage("Invalid GSTIN format"),
];

export const adminDocumentKeyParam = [
  param("key")
    .isString()
    .isIn([...DOCUMENT_KEYS])
    .withMessage(`Document key must be one of: ${DOCUMENT_KEYS.join(", ")}`),
];
