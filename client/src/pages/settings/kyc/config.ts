import type { BusinessStructure, CompanyType, DocumentKey } from "./types";

/** Human-readable labels for each document key */
export const DOCUMENT_LABELS: Record<DocumentKey, string> = {
  selfie: "Selfie Photo",
  panCard: "PAN Card",
  aadhaar: "Aadhaar Card (Front)",
  aadhaarBack: "Aadhaar Card (Back)",
  cancelledCheque: "Cancelled Cheque",
  boardResolution: "Board Resolution",
  partnershipDeed: "Partnership Deed",
  llpAgreement: "LLP Agreement",
  companyAddressProof: "Company Address Proof",
  businessPan: "Business PAN Card",
  gstCertificate: "GST Certificate",
  incorporationCertificate: "Certificate of Incorporation",
};

/** Accepted file types per document */
export const DOCUMENT_ACCEPT: Record<DocumentKey, string> = {
  selfie: "image/jpeg,image/png,image/webp",
  panCard: "image/jpeg,image/png,image/webp,application/pdf",
  aadhaar: "image/jpeg,image/png,image/webp,application/pdf",
  aadhaarBack: "image/jpeg,image/png,image/webp,application/pdf",
  cancelledCheque: "image/jpeg,image/png,image/webp,application/pdf",
  boardResolution: "image/jpeg,image/png,image/webp,application/pdf",
  partnershipDeed: "image/jpeg,image/png,image/webp,application/pdf",
  llpAgreement: "image/jpeg,image/png,image/webp,application/pdf",
  companyAddressProof: "image/jpeg,image/png,image/webp,application/pdf",
  businessPan: "image/jpeg,image/png,image/webp,application/pdf",
  gstCertificate: "image/jpeg,image/png,image/webp,application/pdf",
  incorporationCertificate: "image/jpeg,image/png,image/webp,application/pdf",
};

/** Required documents per business structure */
export const REQUIRED_DOCUMENTS: Record<BusinessStructure, DocumentKey[]> = {
  individual: ["selfie", "panCard", "aadhaar", "aadhaarBack", "cancelledCheque"],
  sole_proprietor: [
    "selfie",
    "panCard",
    "aadhaar",
    "aadhaarBack",
    "cancelledCheque",
    "gstCertificate",
  ],
  partnership_firm: [
    "selfie",
    "partnershipDeed",
    "panCard",
    "aadhaar",
    "aadhaarBack",
    "cancelledCheque",
    "gstCertificate",
  ],
  company: [], // resolved by company type
};

/** Required documents per company type */
export const COMPANY_REQUIRED_DOCUMENTS: Record<CompanyType, DocumentKey[]> = {
  private_limited: [
    "selfie",
    "businessPan",
    "aadhaar",
    "aadhaarBack",
    "gstCertificate",
  ],
  public_limited: ["selfie", "businessPan", "aadhaar", "aadhaarBack", "gstCertificate"],
  one_person_company: [
    "selfie",
    "businessPan",
    "aadhaar",
    "aadhaarBack",
    "companyAddressProof",
    "cancelledCheque",
  ],
  llp: [
    "selfie",
    "businessPan",
    "aadhaar",
    "aadhaarBack",
    "companyAddressProof",
    "cancelledCheque",
    "llpAgreement",
  ],
  section_8_company: [
    "selfie",
    "businessPan",
    "aadhaar",
    "aadhaarBack",
    "companyAddressProof",
    "boardResolution",
    "cancelledCheque",
  ],
};

/** The selfie (webcam + face detection) step is skipped on the local dev server; the API does the same. */
export const SELFIE_STEP_ENABLED = !import.meta.env.DEV;

/** Get required documents for the given structure + company type */
export function getRequiredDocuments(
  structure: BusinessStructure,
  companyType?: CompanyType,
): DocumentKey[] {
  const documents =
    structure === "company" && companyType
      ? COMPANY_REQUIRED_DOCUMENTS[companyType] || []
      : REQUIRED_DOCUMENTS[structure] || [];
  return SELFIE_STEP_ENABLED ? documents : documents.filter((key) => key !== "selfie");
}

/** Documents a company type may upload but does not need to submit — mirrors the server */
export const COMPANY_OPTIONAL_DOCUMENTS: Partial<Record<CompanyType, DocumentKey[]>> = {
  private_limited: ["incorporationCertificate", "boardResolution"],
  one_person_company: ["gstCertificate"],
  llp: ["gstCertificate"],
  section_8_company: ["gstCertificate"],
};

/** Optional documents for non-company structures — mirrors the server */
export const STRUCTURE_OPTIONAL_DOCUMENTS: Partial<Record<BusinessStructure, DocumentKey[]>> = {
  individual: ["gstCertificate"],
};

/** Get optional documents for the given structure + company type */
export function getOptionalDocuments(
  structure: BusinessStructure,
  companyType?: CompanyType,
): DocumentKey[] {
  if (structure === "company" && companyType) {
    return COMPANY_OPTIONAL_DOCUMENTS[companyType] || [];
  }
  return STRUCTURE_OPTIONAL_DOCUMENTS[structure] || [];
}

/** Options for the business structure select */
export const BUSINESS_STRUCTURE_OPTIONS = [
  { label: "Individual", value: "individual" },
  { label: "Sole Proprietor", value: "sole_proprietor" },
  { label: "Partnership Firm", value: "partnership_firm" },
  { label: "Company", value: "company" },
] as const;

/** Options for the company type select */
export const COMPANY_TYPE_OPTIONS = [
  { label: "Private Limited", value: "private_limited" },
  { label: "Public Limited", value: "public_limited" },
  { label: "One Person Company (OPC)", value: "one_person_company" },
  { label: "LLP", value: "llp" },
  { label: "Section 8 Company", value: "section_8_company" },
] as const;

/** Step titles */
export const KYC_STEPS = [
  "Business Structure",
  "Selfie Capture",
  "Document Upload",
] as const;

export const KYC_QUERY_KEY = ["kyc"] as const;

/** Whether the GSTIN field should be shown — all structures can optionally have GST */
export function needsGstin(_structure: BusinessStructure): boolean {
  return true;
}

/** Whether a document key needs CIN to be entered */
export function needsCin(structure: BusinessStructure, companyType?: CompanyType): boolean {
  if (structure !== "company") return false;
  return companyType === "private_limited" || companyType === "one_person_company";
}
