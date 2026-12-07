// ── Enums / Unions ──

export const ADDRESS_ROLES = [
  "warehouse_manager",
  "warehouse_assistant",
  "warehouse_helper",
] as const;

export const ADDRESS_TYPES = ["pickup", "rto"] as const;

export type AddressRole = (typeof ADDRESS_ROLES)[number];
export type AddressType = (typeof ADDRESS_TYPES)[number];

export interface GstVerification {
  status: "verified" | "failed" | "skipped";
  legalName?: string;
  tradeName?: string;
  taxpayerStatus?: string;
  verifiedAt?: string;
  message?: string;
}

// ── RTO sub-address ──

export interface RtoAddress {
  contactName: string;
  phone: string;
  email: string;
  role: AddressRole;
  landmark?: string;
  addressLine1: string;
  addressLine2?: string;
  city: string;
  state: string;
  country: string;
  pincode: string;
  gstNumber?: string;
  gstVerification?: GstVerification;
  latitude?: number;
  longitude?: number;
}

// ── Main pickup address ──

export interface PickupAddress {
  id: string;
  nickname: string;
  delhiveryWarehouseName?: string;
  contactName: string;
  phone: string;
  email: string;
  role: AddressRole;
  landmark?: string;
  addressLine1: string;
  addressLine2?: string;
  city: string;
  state: string;
  country: string;
  pincode: string;
  gstNumber?: string;
  gstVerification?: GstVerification;
  isPrimary: boolean;
  addressType: AddressType;
  isSameAsRto: boolean;
  rtoAddress?: RtoAddress;
  latitude?: number;
  longitude?: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

// ── Form values ──

export interface PickupAddressFormValues {
  nickname: string;
  delhiveryWarehouseName: string;
  contactName: string;
  phone: string;
  email: string;
  role: AddressRole;
  landmark: string;
  addressLine1: string;
  addressLine2: string;
  city: string;
  state: string;
  country: string;
  pincode: string;
  gstNumber: string;
  isSameAsRto: boolean;
  latitude?: number;
  longitude?: number;
  rtoAddress: RtoAddressFormValues;
}

export interface RtoAddressFormValues {
  contactName: string;
  phone: string;
  email: string;
  role: AddressRole;
  landmark: string;
  addressLine1: string;
  addressLine2: string;
  city: string;
  state: string;
  country: string;
  pincode: string;
  gstNumber: string;
  latitude?: number;
  longitude?: number;
}

// ── API responses ──

export interface PickupAddressListResponse {
  addresses: PickupAddress[];
}

export interface PickupAddressSingleResponse {
  message: string;
  address: PickupAddress;
}

// ── Geocode ──

export interface GeocodeResult {
  addressLine1: string;
  city: string;
  state: string;
  country: string;
  pincode: string;
  formatted: string;
  latitude: number;
  longitude: number;
}
