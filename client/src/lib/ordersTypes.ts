export type OrderStatus =
  | "created"
  | "processing"
  | "booked"
  | "pickup_initiated"
  | "shipped"
  | "in_transit"
  | "out_for_delivery"
  | "delivered"
  | "ndr"
  | "rto_initiated"
  | "rto_in_transit"
  | "rto_delivered"
  | "cancelled"
  | "lost";

export interface OrderAddress {
  contactName: string;
  phone: string;
  email?: string;
  addressLine1: string;
  addressLine2?: string;
  city: string;
  state: string;
  country: string;
  pincode: string;
}

export interface OrderProduct {
  name: string;
  unitPrice: number;
  quantity: number;
  sku?: string;
  hsn?: string;
  taxRate?: number;
}

export interface OrderRate {
  forward: number;
  rto: number;
  codCharges: number;
  otherCharges: number;
  /** Tax on freight + COD + other charges; already included in totalCharge. */
  taxCharges?: number;
  freightCharge: number;
  totalCharge: number;
  zone: string;
}

export interface Order {
  _id: string;
  userId: string;
  orderId: string;
  clientOrderId?: string;
  channel?: string;
  channelOrderId?: string;
  channelOrderName?: string;
  channelOrderStatus?: string;
  financialStatus?: string;
  fulfillmentStatus?: string;
  orderType: "B2B" | "B2C";
  shipmentFlow?: "forward" | "reverse";
  paymentType: "prepaid" | "cod";
  status: OrderStatus;
  courierId: string;
  serviceProvider: string;
  awb: string;
  providerOrderId?: string;
  pickupAddressId: string;
  deliveryAddress: OrderAddress;
  rtoAddress?: OrderAddress;
  weight: number;
  length: number;
  breadth: number;
  height: number;
  chargeableWeight: number;
  products: OrderProduct[];
  orderAmount: number;
  codAmount: number;
  rate: OrderRate;
  labelUrl?: string;
  invoiceUrl?: string;
  manifestUrl?: string;
  cancellationStatus?: "pending" | "confirmed" | "failed";
  cancellationRequestedAt?: string;
  cancellationReason?: string;
  cancellationError?: string;
  isRefunded?: boolean;
  refundedAt?: string;
  pickedUpAt?: string;
  shippedAt?: string;
  deliveredAt?: string;
  cancelledAt?: string;
  pickupRequestedAt?: string;
  ndrReason?: string;
  ndrAttemptedAt?: string;
  rtoStatus?: string;
  rtoReturnedAt?: string;
  createdAt: string;
  updatedAt: string;
  // ── B2B-specific fields ──
  companyName?: string;
  companyGst?: string;
  packages?: OrderPackage[];
  invoices?: OrderInvoice[];
  chargesBreakdown?: ChargesBreakdown;
}

export interface TrackingEvent {
  _id: string;
  orderId: string;
  awb: string;
  statusCode: string;
  statusText: string;
  location?: string;
  remarks?: string;
  source: string;
  eventTimestamp?: string;
  createdAt: string;
}

export interface OrderPackage {
  boxId: string;
  quantity?: number; // number of identical boxes; defaults to 1
  weight: number; // kg per box
  length: number; // cm
  breadth: number; // cm
  height: number; // cm
}

export interface OrderInvoice {
  invoiceNumber: string;
  invoiceDate: string;
  invoiceValue: number;
  ebn?: string;
  ebnExpiry?: string; // YYYY-MM-DD
  fileUrl?: string;
}

export interface ChargesBreakdown {
  baseFreight: number;
  overheads: Array<{
    code: string;
    name: string;
    type: string;
    amount: number;
  }>;
  total: number;
}

export interface CreateOrderPayload {
  orderId: string;
  orderDate: string;
  orderType: "B2B" | "B2C";
  shipmentFlow?: "forward" | "reverse";
  paymentType: "prepaid" | "cod";

  // Delivery
  buyerName: string;
  buyerPhone: string;
  buyerEmail?: string;
  address: string;
  address2?: string;
  city: string;
  state: string;
  pincode: string;

  // Package
  weight: number;
  length: number;
  breadth: number;
  height: number;
  chargeableWeight: number;

  // Products & value
  products: OrderProduct[];
  orderAmount: number;
  codAmount: number;
  discount?: number;

  // Courier & pickup
  courierId: string;
  pickupAddressId: string;
  preferredPickupDate: string;
  preferredPickupTime?: string;

  // Rate snapshot
  rate: OrderRate;

  // ── B2B-specific fields ──
  companyName?: string;
  companyGst?: string;
  packages?: OrderPackage[];
  invoices?: OrderInvoice[];
  chargesBreakdown?: ChargesBreakdown;
}

export interface BulkBatchStatusResponse {
  batchId: string;
  flow: "B2C" | "B2B";
  fileName?: string;
  status: "queued" | "processing" | "completed" | "partial" | "failed" | "cancelled";
  totalOrders: number;
  processedCount: number;
  successCount: number;
  failedCount: number;
  progressPercent: number;
  /** Only present when status is "cancelled" — how many created orders are now cancelled. */
  cancelledOrderCount?: number;
  /** Labels are built after booking; absent on batches from before this was tracked. */
  labelsStatus?: "pending" | "building" | "done";
  labelsBuilt?: number;
  labelsTotal?: number;
  createdAt: string;
  updatedAt: string;
  errors?: Array<{ rowNumber: number; orderId?: string; error?: string }>;
  /** Rows booked on a lower-priority courier because the first one refused. */
  reassigned?: BulkBatchReassignment[];
}

/** A row that shipped on a different courier than it was quoted for. */
export type BulkBatchReassignment = { rowNumber: number; orderId?: string; awb?: string; note: string };

/** pendingOrderId is set when the rejected order was kept as a Pending order to reassign. */
export type BulkBatchFailure = { rowNumber: number; orderId?: string; error?: string; pendingOrderId?: string };

/** Pushed over the socket as 'bulk:progress'. Totals are absolute, never increments. */
export interface BulkBatchProgressEvent {
  batchId: string;
  status: BulkBatchStatusResponse["status"];
  totalOrders: number;
  processedCount: number;
  successCount: number;
  failedCount: number;
  labelsStatus?: BulkBatchStatusResponse["labelsStatus"];
  labelsBuilt?: number;
  labelsTotal?: number;
  newFailures?: BulkBatchFailure[];
}

export interface ActiveBulkBatch extends Omit<BulkBatchProgressEvent, "newFailures"> {
  flow: "B2C" | "B2B";
  fileName?: string;
  createdAt: string;
}
