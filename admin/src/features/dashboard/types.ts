// ── System Overview ──
export interface SystemOverview {
  totalOrders: number;
  previousOrders: number;
  ordersToday: number;
  activeSellers: number;
  revenue: number;
  previousRevenue: number;
  deliveryRate: number;
  previousDeliveryRate: number;
  /** Delivered orders in the period (Delivery Rate numerator). */
  delivered: number;
  /** Orders that reached the customer's door at least once (Delivery Rate base). */
  attemptedOrders: number;
  avgDeliveryDays: number | null;
}

// ── Courier Insights ──
export interface CourierInsight {
  courier: string;
  totalOrders: number;
  /** Delivered orders (Success % numerator). */
  delivered: number;
  /** Orders that reached the customer's door at least once (Success % / Failure % base). */
  attempted: number;
  /** Attempted orders that ended in NDR or RTO (Failure % numerator). */
  failed: number;
  successRate: number;
  failureRate: number;
  revenue: number;
  avgDeliveryDays: number | null;
}

// ── Trend Point ──
export interface TrendPoint {
  date: string;
  orders: number;
  delivered: number;
  rto: number;
  revenue: number;
}

// ── Revenue & Margins ──
export interface CourierMargin {
  courier: string;
  revenue: number;
  cost: number;
  margin: number;
  marginPercent: number;
  orderCount: number;
  revenuePerOrder: number;
}

export interface RevenueData {
  margins: CourierMargin[];
  totalRevenue: number;
  totalCost: number;
  totalMargin: number;
}

// ── Seller Insights ──
export interface SellerRow {
  id: string;
  name: string;
  email: string;
  totalOrders: number;
  delivered: number;
  rto: number;
  revenue: number;
  rtoRate: number;
}

// ── Alerts ──
export interface FailureSpike {
  courier: string;
  total: number;
  failed: number;
  failureRate: number;
}

export interface AdminAlerts {
  failureSpikes: FailureSpike[];
  delayedShipments: number;
  ndrPending: number;
  totalAlerts: number;
}

// ── Pending Actions ──
export interface PendingActions {
  kycPending: number;
  bankApprovalsPending: number;
  codRemittancesPending: number;
  codRemittancesPendingSellerCount: number;
  supportTicketsPending?: number;
}

// ── Payment Split ──
export interface PaymentBucket {
  orders: number;
  delivered: number;
  revenue: number;
  codAmount: number;
}

// ── Top State ──
export interface StateData {
  state: string;
  orders: number;
  /** Delivered orders (Delivery % numerator). */
  delivered: number;
  /** Orders that reached the customer's door at least once (base for all three rates). */
  attempted: number;
  /** Open NDRs: status ndr, or back in transit / out for delivery for a re-attempt. */
  ndr: number;
  /** RTO initiated, in transit or delivered. */
  rto: number;
  deliveryRate: number;
  ndrRate: number;
  rtoRate: number;
  revenue: number;
}

// ── Status Distribution ──
export interface StatusBucket {
  status: string;
  count: number;
}

// ── Dashboard Filters ──
export interface DashboardFilters {
  userId?: string;
  days?: number;
  /** Calendar range (YYYY-MM-DD, India time); takes precedence over `days`. */
  from?: string;
  to?: string;
  serviceProvider?: string;
  paymentType?: string;
}

// ── Full Dashboard Response ──
export interface AdminDashboardData {
  overview: SystemOverview;
  courierInsights: CourierInsight[];
  trends: TrendPoint[];
  revenue: RevenueData;
  sellers: {
    topSellers: SellerRow[];
    highRtoSellers: SellerRow[];
  };
  alerts: AdminAlerts;
  pendingActions: PendingActions;
  paymentSplit: {
    prepaid: PaymentBucket;
    cod: PaymentBucket;
  };
  topStates: StateData[];
  statusDistribution: StatusBucket[];
}
