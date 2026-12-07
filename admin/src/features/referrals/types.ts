export type ReferralStatus = "pending" | "under_review" | "approved" | "rejected";

export interface ReferralDocument {
  url: string;
  mime?: string;
  originalName?: string;
}

export interface ReferralListItem {
  id: string;
  referralId: string;
  name: string;
  email: string;
  phone: string;
  businessName?: string;
  promotionChannel: string;
  channelUrl?: string;
  referralCode: string;
  status: ReferralStatus;
  commissionRate: number;
  isActive: boolean;
  panNumber: string;
  aadhaarNumber: string;
  referredByCode?: string;
  referredByName?: string;
  referredByUserId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ReferralDetail extends ReferralListItem {
  promotionPlan?: string;
  address: {
    street: string;
    city: string;
    state: string;
    pincode: string;
  };
  bankDetails: {
    accountHolderName: string;
    accountNumber: string;
    bankName: string;
    ifsc: string;
  };
  panCard: ReferralDocument;
  aadhaarFront: ReferralDocument;
  aadhaarBack?: ReferralDocument;
  bankProof: ReferralDocument;
  gstin?: string;
  gstCertificate?: ReferralDocument;
  rejectionReason?: string;
  notes?: string;
  reviewedBy?: {
    _id: string;
    name: string;
    email: string;
  };
  reviewedAt?: string;
}

export interface ReferralStats {
  total: number;
  approved: number;
  pending: number;
  underReview: number;
  rejected: number;
  active: number;
  inactive: number;
}

export interface ListReferralsResponse {
  success: boolean;
  referrals: ReferralListItem[];
  pagination: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  };
  stats: ReferralStats;
}

export interface UpdateReferralStatusPayload {
  status?: ReferralStatus;
  commissionRate?: number;
  referralCode?: string;
  notes?: string;
  rejectionReason?: string;
}

export interface CommissionType {
  enabled: boolean;
  rate: number;
  commissionUnit: "percent" | "inr";
}

export interface ReferralSettings {
  perOrderCommission: CommissionType;
  perReferralCommission: CommissionType;
  billingCommission: CommissionType;
}
