import type { Pagination } from "../service-providers/types";

// ── Pincodes ──

export interface ManualPincode {
  _id: string;
  courier: string;
  pincode: string;
  city: string;
  state: string;
  isActive: boolean;
  importBatch: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ListManualPincodesResponse {
  pincodes: ManualPincode[];
  pagination: Pagination;
}

export interface BulkImportResult {
  message: string;
  batchId: string;
  inserted: number;
  updated: number;
  total: number;
}

// ── Orders ──

export interface ManualOrderProduct {
  name: string;
  unitPrice: number;
  quantity: number;
  description?: string;
  taxRate?: number;
  hsn?: string;
}

export interface ManualOrderInvoice {
  invoiceNumber: string;
  invoiceDate: string;
  invoiceValue: number;
  ebnNumber?: string;
}

export interface ManualOrderPayload {
  userId: string;
  courierId: string;
  orderType: "B2C" | "B2B";
  paymentType: "prepaid" | "cod";
  orderAmount: number;
  codAmount?: number;
  weight: number;
  length: number;
  breadth: number;
  height: number;
  products: ManualOrderProduct[];
  deliveryAddress: {
    contactName: string;
    phone: string;
    email?: string;
    addressLine1: string;
    addressLine2?: string;
    city: string;
    state: string;
    pincode: string;
    country?: string;
  };
  pickupAddressId: string;
  preferredPickupDate: string;
  preferredPickupTime: string;
  manualRateOverride?: number;
  // B2B fields
  companyName?: string;
  gstin?: string;
  invoices?: ManualOrderInvoice[];
  // Extra charges
  transactionFee?: number;
  discount?: number;
  prepaidAmount?: number;
}
