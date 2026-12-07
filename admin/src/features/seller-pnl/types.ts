/** Forward / COD / RTO split, used for both sides and the margin. */
export interface Split {
  forward: number;
  cod: number;
  rto: number;
  total: number;
}

/** Mirrors `NotCosted` in server/src/services/sellerPnl.ts (order counts only) */
export interface NotCosted {
  noCourierRate: number;
  overWeight: number;
  noRtoRate: number;
  noCodRate: number;
  /** Heaviest over-weight parcel, grams */
  heaviestGrams: number;
  couriersWithoutRates: string[];
}

/** Mirrors `PnlFigures` in server/src/services/sellerPnl.ts */
export interface PnlFigures {
  /** Shipped orders (cancelled orders are left out) */
  orders: number;
  codOrders: number;
  returnedOrders: number;
  /** What the seller paid us: totalCharge (incl. GST) + RTO billed */
  sellerPaid: Split;
  /** GST included in seller paid */
  gst: number;
  /** Orders that have every rate they need */
  costedOrders: number;
  /** Why the other orders have no cost */
  notCosted: NotCosted;
  /** What the couriers charge us (costed orders only, incl. GST) */
  courierCost: Split | null;
  /** GST included in courierCost (from the per-courier GST rate in the rate card) */
  courierGst: number | null;
  /** Seller paid minus courier cost (costed orders only) */
  margin: Split | null;
  marginPercent: number | null;
}

export interface SellerInfo {
  userId: string;
  name: string | null;
  businessName: string | null;
  merchantId: string | null;
}

export type SellerPnlRow = SellerInfo & PnlFigures;

export interface SellerPnlReport {
  period: string;
  totals: PnlFigures;
  sellers: SellerPnlRow[];
}

/** One courier family (all its variants together, e.g. Ekart 500g + Ekart 1kg). */
export interface CourierPnlRow extends PnlFigures {
  /** Family slug, e.g. "ekart" */
  courier: string;
  courierName: string;
  /** serviceProvider variants in this family, e.g. ["ekart", "ekart_1kg"] */
  variants: string[];
}

export interface SellerPnlDetail {
  period: string;
  seller: SellerInfo;
  totals: PnlFigures;
  couriers: CourierPnlRow[];
}

/** Mirrors getNotCostedOrders in server/src/services/sellerPnl.ts (no amounts) */
export interface NotCostedOrders {
  period: string;
  total: number;
  /** One row per missing .env variable */
  missing: { needs: string; reason: string; courier: string; orders: number }[];
  orders: {
    _id: string;
    orderId: string;
    awb: string;
    seller: string | null;
    merchantId: string | null;
    courier: string | null;
    weightGrams: number;
    status: string;
    paymentType: string | null;
    createdAt: string;
    reason: string;
    /** The .env variable to add for this order */
    needs: string;
  }[];
}
