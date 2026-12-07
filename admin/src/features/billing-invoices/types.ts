import type { Pagination } from "../service-providers/types";

export interface InvoiceSeller {
  name?: string;
  businessName?: string;
  merchantId?: string;
  email?: string;
  phone?: string;
  address?: string;
  city?: string;
  state?: string;
  pincode?: string;
  gstin?: string;
  pan?: string;
  cin?: string;
}

export interface BillingInvoiceItem {
  _id: string;
  userId: string;
  invoiceNumber: string;
  periodStart: string;
  periodEnd: string;
  status: "generated" | "void";
  type: "weekly" | "monthly_summary" | "manual";
  seller?: InvoiceSeller;
  taxableValue: number;
  cgst: number;
  sgst: number;
  igst: number;
  gstRate: number;
  totalAmount: number;
  orderCount: number;
  orderNumbers: string[];
  pdfUrl?: string;
  csvUrl?: string;
  remarks?: string;
  createdAt: string;
  user?: {
    email: string;
    name: string | null;
    businessName: string | null;
    merchantId?: string | null;
  };
}

export interface ListInvoicesResponse {
  invoices: BillingInvoiceItem[];
  pagination: Pagination;
}

export interface ListInvoicesParams {
  search?: string;
  page?: number;
  limit?: number;
  sortField?: string;
  sortOrder?: string;
}

export interface InvoiceOrdersResponse {
  invoice: BillingInvoiceItem;
  orders: Array<{
    _id: string;
    orderId: string;
    orderType: string;
    awb: string;
    status: string;
    rate: {
      freightCharge: number;
      codCharges: number;
      otherCharges?: number;
      totalCharge: number;
    };
    orderDate: string;
  }>;
}

export interface GenerateInvoicePayload {
  /** Omit to generate for every seller with billable orders in the period. */
  userId?: string;
  periodStart: string;
  periodEnd: string;
}

export interface GenerateInvoiceResponse {
  message: string;
  invoices: BillingInvoiceItem[];
  skipped: number;
  errors: string[];
}
