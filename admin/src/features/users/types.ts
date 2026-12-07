import type { Pagination } from "../service-providers/types";
import type { B2cPricingItem, UpsertPricingPayload } from "../b2c-pricing/types";

export type KycStatus = "not_started" | "pending" | "verification_in_progress" | "verified" | "rejected";

export interface UserListItem {
  id: string;
  name: string | null;
  firstName: string | null;
  lastName: string | null;
  email: string | null;
  phone: string | null;
  merchantId: string | null;
  businessName: string | null;
  brandName: string | null;
  pincode: string | null;
  city: string | null;
  state: string | null;
  website: string | null;
  supportEmail: string | null;
  contactNumber: string | null;
  address: string | null;
  sellsOn: string[];
  monthlyShipmentVolume: string | null;
  lastLogin: string | null;
  isActive: boolean;
  onboardingComplete: boolean;
  isVerified: boolean;
  kycStatus: KycStatus;
  plan: string;
  codPayoutCycle?: {
    _id: string;
    name: string;
    daysAfterDelivery: number;
    description?: string;
  } | null;
  createdAt: string;
  updatedAt: string;
}

export interface ListUsersResponse {
  users: UserListItem[];
  pagination: Pagination;
  stats: {
    total: number;
    verified: number;
    onboarded: number;
    active: number;
    kycPending: number;
    kycVerified: number;
    inactive: number;
    notOnboarded: number;
    kycNotStarted: number;
  };
}

// ── Team members ──

export type TeamRole = "owner" | "member";

export interface TeamMember {
  id: string;
  name: string | null;
  firstName: string | null;
  lastName: string | null;
  email: string | null;
  phone: string | null;
  teamRole: TeamRole;
  parentUserId: string | null;
  isActive: boolean;
  lastLogin: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ListTeamMembersResponse {
  members: TeamMember[];
}

export interface CreateTeamMemberPayload {
  firstName: string;
  lastName: string;
  email: string;
  phone?: string;
  password: string;
}

export interface ResetPasswordResponse {
  message: string;
  tempPassword: string;
  resetBy: "owner" | "admin";
}

// ── User summary ──

export interface UserSummary {
  orders: {
    total: number;
    byStatus: Record<string, number>;
    byType: { B2B: number; B2C: number };
    byPayment: { prepaid: number; cod: number };
  };
  revenue: {
    total: number;
    freight: number;
    cod: number;
  };
  remittance: {
    totalCodCollected: number;
    totalRemitted: number;
    pendingRemittance: number;
    pendingCount: number;
    creditedCount: number;
    totalBankSettled?: number;
    bankSettledCount?: number;
  };
  wallet: {
    balance: number;
    totalCredits: number;
    totalDebits: number;
  };
  topProviders: { provider: string; count: number; revenue: number }[];
}

// ── Custom (per-seller) pricing ──

export interface SellerPricingResponse {
  /** True when the seller is on the custom plan, i.e. these rates are in use. */
  enabled: boolean;
  plan: string;
  pricing: B2cPricingItem[];
}

export type SellerPricingPayload = Omit<UpsertPricingPayload, "plan">;

/** One CSV line: the rate of one courier in one zone for one weight slab. */
export interface SellerPricingImportRow {
  courier: string;
  serviceProvider?: string;
  mode: string;
  otherCharges: number | null;
  zone: string;
  minWeight: number;
  maxWeight: number | null;
  forward: number;
  rto: number;
  codCharges: number | null;
  codPercent: number | null;
  taxPercent: number | null;
  tailStepWeight: number | null;
  tailForward: number | null;
  tailRto: number | null;
}

export interface SellerPricingImportError {
  /** CSV line number (the header is line 1); 0 when not tied to one line. */
  row: number;
  message: string;
}

// ── Per-seller courier on/off ──

export interface SellerCourierAccess {
  id: string;
  name: string;
  serviceProvider: string;
  logo: string | null;
  businessType: Array<"b2c" | "b2b">;
  /** Courier.isEnabled — the global switch on the Couriers page. */
  globallyEnabled: boolean;
  /** False when this seller has the courier switched off. */
  enabledForSeller: boolean;
}

export interface SellerCouriersResponse {
  success: boolean;
  message: string;
  data: { couriers: SellerCourierAccess[] };
}
