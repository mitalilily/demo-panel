export interface CompanyProfile {
  _id: string;
  firstName?: string;
  lastName?: string;
  email?: string;
  phone?: string;
  businessName?: string;
  brandName?: string;
  website?: string;
  supportEmail?: string;
  contactNumber?: string;
  address?: string;
  pincode?: string;
  city?: string;
  state?: string;
  plan?: string;
  codPayoutCycleId?: {
    _id: string;
    name: string;
    daysAfterDelivery: number;
    description?: string;
  } | null;
}

export interface ProfileResponse {
  success: boolean;
  profile: CompanyProfile;
}

export interface ProfileUpdatePayload {
  businessName?: string;
  brandName?: string;
  website?: string;
  supportEmail?: string;
  contactNumber?: string;
  address?: string;
  pincode?: string;
  city?: string;
  state?: string;
}
