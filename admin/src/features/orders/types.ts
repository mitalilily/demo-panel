import type { Pagination } from "../service-providers/types";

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

export interface OrderUser {
  _id: string;
  name?: string;
  email?: string;
  phone?: string;
  merchantId?: string;
  businessName?: string;
}

export interface OrderListItem {
  _id: string;
  userId: OrderUser;
  orderId: string;
  orderType: "B2B" | "B2C";
  shipmentFlow?: "forward" | "reverse";
  paymentType: "prepaid" | "cod";
  status: OrderStatus;
  serviceProvider: string;
  awb: string;
  deliveryAddress: OrderAddress;
  weight: number;
  chargeableWeight: number;
  products: OrderProduct[];
  orderAmount: number;
  codAmount: number;
  rate: OrderRate;
  createdAt: string;
}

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

export interface OrderStats {
  total: number;
  created: number;
  processing: number;
  booked: number;
  pickup_initiated: number;
  shipped: number;
  in_transit: number;
  out_for_delivery: number;
  delivered: number;
  ndr: number;
  rto_initiated: number;
  rto_in_transit: number;
  rto_delivered: number;
  cancelled: number;
  lost: number;
  totalRevenue: number;
}

// ── Tracking & NDR/RTO types ──

export interface TrackingEvent {
  _id: string;
  orderId: string;
  awb: string;
  statusCode: string;
  statusText: string;
  location?: string;
  remarks?: string;
  source: "webhook" | "admin" | "system" | "polling";
  courierEventCode?: string;
  eventTimestamp?: string;
  createdAt: string;
}

export interface NdrEventItem {
  _id: string;
  orderId: string;
  awb: string;
  status: string;
  reason: string;
  remarks?: string;
  nextAction?: "reattempt" | "rto" | "reschedule";
  location?: string;
  attemptDate?: string;
  attemptCount: number;
  actionTaken?: string;
  actionTakenAt?: string;
  source: string;
  createdAt: string;
}

export interface RtoEventItem {
  _id: string;
  orderId: string;
  awb: string;
  status: string;
  phase: "initiated" | "in_transit" | "delivered";
  reason?: string;
  remarks?: string;
  rtoCharges?: number;
  source: string;
  createdAt: string;
}

export interface ListOrdersResponse {
  orders: OrderListItem[];
  pagination: Pagination;
  stats: OrderStats;
}

// ── Single order detail ──

export interface PickupAddressDetail {
  _id: string;
  nickname: string;
  contactName: string;
  phone: string;
  addressLine1: string;
  addressLine2?: string;
  city: string;
  state: string;
  pincode: string;
}

export interface OrderPackage {
  boxId: string;
  quantity?: number;
  weight: number;
  length: number;
  breadth: number;
  height: number;
}

export interface OrderDetail extends OrderListItem {
  orderDate: string;
  length: number;
  breadth: number;
  height: number;
  pickupAddressId: string;
  pickedUpAt?: string;
  shippedAt?: string;
  deliveredAt?: string;
  cancelledAt?: string;
  updatedAt: string;
  // NDR/RTO fields
  ndrReason?: string;
  ndrAttemptedAt?: string;
  ndrNextAction?: string;
  rtoStatus?: "not_started" | "initiated" | "in_transit" | "delivered";
  rtoBilled?: boolean;
  rtoRemarks?: string;
  rtoReturnedAt?: string;
  rtoCharges?: number;
  codCollected?: boolean;
  codCollectedAmount?: number;
  pickupRequestedAt?: string;
  manifestUrl?: string;
  isRefunded?: boolean;
  refundedAt?: string;
  // B2B
  packages?: OrderPackage[];
}

export interface GetOrderDetailResponse {
  order: OrderDetail;
  pickupAddress: PickupAddressDetail | null;
}
