import type { DocumentKey, KycStatus, DocumentStatus } from "./types";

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

export const KYC_STATUS_COLORS: Record<KycStatus, string> = {
  not_started: "default",
  pending: "orange",
  verification_in_progress: "blue",
  verified: "green",
  rejected: "red",
};

export const KYC_STATUS_LABELS: Record<KycStatus, string> = {
  not_started: "Not Started",
  pending: "Pending Review",
  verification_in_progress: "In Progress",
  verified: "Verified",
  rejected: "Rejected",
};

export const DOCUMENT_STATUS_COLORS: Record<DocumentStatus, string> = {
  not_uploaded: "default",
  pending: "orange",
  approved: "green",
  rejected: "red",
};


export const ADMIN_KYC_QUERY_KEY = ["admin-kyc"] as const;
