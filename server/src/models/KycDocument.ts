import mongoose, { Schema, type Document } from "mongoose";

// ── Enums ──

export enum BusinessStructure {
  INDIVIDUAL = "individual",
  COMPANY = "company",
  PARTNERSHIP_FIRM = "partnership_firm",
  SOLE_PROPRIETOR = "sole_proprietor",
}
export const BUSINESS_STRUCTURES = Object.values(BusinessStructure);

export enum CompanyType {
  PRIVATE_LIMITED = "private_limited",
  PUBLIC_LIMITED = "public_limited",
  ONE_PERSON_COMPANY = "one_person_company",
  LLP = "llp",
  SECTION_8_COMPANY = "section_8_company",
}
export const COMPANY_TYPES = Object.values(CompanyType);

export enum KycStatus {
  NOT_STARTED = "not_started",
  PENDING = "pending",
  VERIFICATION_IN_PROGRESS = "verification_in_progress",
  VERIFIED = "verified",
  REJECTED = "rejected",
}
export const KYC_STATUSES = Object.values(KycStatus);

export enum DocumentStatus {
  NOT_UPLOADED = "not_uploaded",
  PENDING = "pending",
  APPROVED = "approved",
  REJECTED = "rejected",
}
export const DOCUMENT_STATUSES = Object.values(DocumentStatus);

/** All valid document keys that can be uploaded */
export const DOCUMENT_KEYS = [
  "selfie",
  "panCard",
  "aadhaar",
  "aadhaarBack",
  "cancelledCheque",
  "boardResolution",
  "partnershipDeed",
  "llpAgreement",
  "companyAddressProof",
  "businessPan",
  "gstCertificate",
  "incorporationCertificate",
] as const;

export type DocumentKey = (typeof DOCUMENT_KEYS)[number];

/** Required documents per business structure */
export const REQUIRED_DOCUMENTS: Record<BusinessStructure, DocumentKey[]> = {
  [BusinessStructure.INDIVIDUAL]: [
    "panCard",
    "aadhaar",
    "aadhaarBack",
    "cancelledCheque",
  ],
  [BusinessStructure.SOLE_PROPRIETOR]: [
    "panCard",
    "aadhaar",
    "aadhaarBack",
    "cancelledCheque",
    "gstCertificate",
  ],
  [BusinessStructure.PARTNERSHIP_FIRM]: [
    "partnershipDeed",
    "panCard",
    "aadhaar",
    "aadhaarBack",
    "cancelledCheque",
    "gstCertificate",
  ],
  [BusinessStructure.COMPANY]: [], // resolved dynamically by companyType
};

/** Additional required documents per company type */
export const COMPANY_REQUIRED_DOCUMENTS: Record<CompanyType, DocumentKey[]> = {
  [CompanyType.PRIVATE_LIMITED]: [
    "businessPan",
    "aadhaar",
    "aadhaarBack",
    "gstCertificate",
  ],
  [CompanyType.PUBLIC_LIMITED]: [
    "businessPan",
    "aadhaar",
    "aadhaarBack",
    "gstCertificate",
  ],
  [CompanyType.ONE_PERSON_COMPANY]: [
    "businessPan",
    "aadhaar",
    "aadhaarBack",
    "companyAddressProof",
    "cancelledCheque",
  ],
  [CompanyType.LLP]: [
    "businessPan",
    "aadhaar",
    "aadhaarBack",
    "companyAddressProof",
    "cancelledCheque",
    "llpAgreement",
  ],
  [CompanyType.SECTION_8_COMPANY]: [
    "businessPan",
    "aadhaar",
    "aadhaarBack",
    "companyAddressProof",
    "boardResolution",
    "cancelledCheque",
  ],
};

/** Documents a company type may upload but does not need to submit */
export const COMPANY_OPTIONAL_DOCUMENTS: Partial<Record<CompanyType, DocumentKey[]>> = {
  [CompanyType.PRIVATE_LIMITED]: ["incorporationCertificate", "boardResolution"],
  [CompanyType.ONE_PERSON_COMPANY]: ["gstCertificate"],
  [CompanyType.LLP]: ["gstCertificate"],
  [CompanyType.SECTION_8_COMPANY]: ["gstCertificate"],
};

/** Optional documents for non-company structures */
export const STRUCTURE_OPTIONAL_DOCUMENTS: Partial<Record<BusinessStructure, DocumentKey[]>> = {
  [BusinessStructure.INDIVIDUAL]: ["gstCertificate"],
};

/**
 * The selfie (webcam + face detection) step is skipped on a developer machine.
 * Read at call time: .env is loaded after this module is imported.
 */
function isSelfieRequired(): boolean {
  return process.env.NODE_ENV !== "development";
}

/** Get the required document keys for a given business structure + company type */
export function getRequiredDocuments(
  structure: BusinessStructure,
  companyType?: CompanyType,
): DocumentKey[] {
  const selfie: DocumentKey[] = isSelfieRequired() ? ["selfie"] : [];
  if (structure === BusinessStructure.COMPANY && companyType) {
    return [...selfie, ...(COMPANY_REQUIRED_DOCUMENTS[companyType] || [])];
  }
  return [...selfie, ...(REQUIRED_DOCUMENTS[structure] || [])];
}

/** Get the optional document keys for a given business structure + company type */
export function getOptionalDocuments(
  structure: BusinessStructure,
  companyType?: CompanyType,
): DocumentKey[] {
  if (structure === BusinessStructure.COMPANY && companyType) {
    return COMPANY_OPTIONAL_DOCUMENTS[companyType] || [];
  }
  return STRUCTURE_OPTIONAL_DOCUMENTS[structure] || [];
}

// ── Interface ──

/** Sub-document shape for each uploaded document */
interface IDocumentField {
  url?: string;
  status: DocumentStatus;
  rejectionReason?: string;
  mime?: string;
}

export interface IKycDocument extends Document {
  _id: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  businessStructure?: BusinessStructure;
  companyType?: CompanyType;
  status: KycStatus;
  // Documents
  selfie: IDocumentField;
  panCard: IDocumentField;
  aadhaar: IDocumentField;
  aadhaarBack: IDocumentField;
  cancelledCheque: IDocumentField;
  boardResolution: IDocumentField;
  partnershipDeed: IDocumentField;
  llpAgreement: IDocumentField;
  companyAddressProof: IDocumentField;
  businessPan: IDocumentField;
  gstCertificate: IDocumentField;
  incorporationCertificate: IDocumentField;
  // Identifiers
  gstin?: string;
  gstVerificationStatus?: "verified" | "failed" | "skipped";
  gstVerifiedAt?: Date;
  gstVerificationMessage?: string;
  gstVerificationData?: Record<string, unknown>;
  cin?: string;
  /** PAN as printed on the uploaded PAN card (business PAN for companies). */
  panNumber?: string;
  createdAt: Date;
  updatedAt: Date;
}

// ── Schema helpers ──

const documentFieldSchema = {
  url: { type: String },
  status: {
    type: String,
    enum: DOCUMENT_STATUSES,
    default: DocumentStatus.NOT_UPLOADED,
  },
  rejectionReason: { type: String },
  mime: { type: String },
};

// ── Schema ──

const kycDocumentSchema = new Schema<IKycDocument>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      unique: true,
    },
    businessStructure: {
      type: String,
      enum: BUSINESS_STRUCTURES,
    },
    companyType: {
      type: String,
      enum: COMPANY_TYPES,
    },
    status: {
      type: String,
      enum: KYC_STATUSES,
      default: KycStatus.NOT_STARTED,
    },
    // Document fields
    selfie: { type: documentFieldSchema, default: () => ({}) },
    panCard: { type: documentFieldSchema, default: () => ({}) },
    aadhaar: { type: documentFieldSchema, default: () => ({}) },
    aadhaarBack: { type: documentFieldSchema, default: () => ({}) },
    cancelledCheque: { type: documentFieldSchema, default: () => ({}) },
    boardResolution: { type: documentFieldSchema, default: () => ({}) },
    partnershipDeed: { type: documentFieldSchema, default: () => ({}) },
    llpAgreement: { type: documentFieldSchema, default: () => ({}) },
    companyAddressProof: { type: documentFieldSchema, default: () => ({}) },
    businessPan: { type: documentFieldSchema, default: () => ({}) },
    gstCertificate: { type: documentFieldSchema, default: () => ({}) },
    incorporationCertificate: { type: documentFieldSchema, default: () => ({}) },
    // Identifiers
    gstin: { type: String, trim: true, uppercase: true },
    gstVerificationStatus: {
      type: String,
      enum: ["verified", "failed", "skipped"],
    },
    gstVerifiedAt: { type: Date },
    gstVerificationMessage: { type: String, trim: true },
    gstVerificationData: { type: Schema.Types.Mixed },
    cin: { type: String, trim: true, uppercase: true },
    panNumber: { type: String, trim: true, uppercase: true },
  },
  { timestamps: true },
);

kycDocumentSchema.index({ status: 1 });

export const KycDocument = mongoose.model<IKycDocument>(
  "KycDocument",
  kycDocumentSchema, "demo_panel_kyc_documents",
);
