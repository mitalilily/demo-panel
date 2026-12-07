import type { Pagination } from "../service-providers/types";

/** "credited" = credited to wallet; "settled_bank" = paid by direct bank transfer (wallet untouched); "settled_advance" = recovered against a bank advance. */
export type CodRemittanceStatus = "pending" | "credited" | "settled_bank" | "settled_advance";

/** Status of a day/seller group of remittances. */
export type CodSettlementGroupStatus = "pending" | "partial" | "credited" | "settled_bank" | "advance" | "settled_advance_wallet" | "settled";

export type CodSettlementMode = "wallet" | "bank";

export interface CodRemittanceItem {
  _id: string;
  userId: string;
  orderId: string;
  orderType: "B2B" | "B2C";
  orderNumber: string;
  awbNumber: string;
  courierPartner: string;
  codAmount: number;
  remittableAmount: number;
  status: CodRemittanceStatus;
  collectedAt: string;
  expectedPayoutAt?: string | null;
  creditedAt?: string;
  bankSettledAt?: string | null;
  bankSettledAmount?: number | null;
  utrNumber?: string;
  notes?: string;
  settlementId?: string;
  user?: {
    email: string;
    name: string | null;
    businessName: string | null;
    merchantId?: string | null;
  };
  payoutCycle?: CodPayoutCycle | null;
}

export interface CodRemittanceOrderItem {
  _id: string;
  orderId: string;
  orderNumber: string;
  awbNumber: string;
  courierPartner: string;
  codAmount: number;
  remittableAmount: number;
  status: CodRemittanceStatus;
  collectedAt: string;
  deliveredDate?: string;
  creditedAt?: string | null;
  bankSettledAt?: string | null;
  bankSettledAmount?: number | null;
  utrNumber?: string | null;
  notes?: string;
  settlementId?: string;
}

export interface AdminCodSettlementItem {
  _id: string;
  collectedDateStr: string;
  settlementDate: string;
  settlementId?: string;
  utrNumber?: string | null;
  userId: string;
  user: {
    _id: string;
    email?: string;
    name?: string | null;
    businessName?: string | null;
    merchantId?: string | null;
  } | null;
  payoutCycle?: CodPayoutCycle | null;
  couriers: string[];
  ordersCount: number;
  totalOrders: number;
  codAmount: number;
  codCollected: number;
  remittableAmount: number;
  pendingCount: number;
  creditedCount: number;
  bankSettledCount?: number;
  status: CodSettlementGroupStatus;
  creditedAt?: string | null;
  bankSettledAt?: string | null;
  /** Seller's current wallet balance; absent when the admin lacks wallet.view. */
  walletBalance?: number | null;
  orders: CodRemittanceOrderItem[];
}

export interface CodRemittanceStats {
  totalPending: number;
  todayCredited: number;
  totalCredited: number;
  totalBankSettled?: number;
  usersWithPending: number;
}

export interface ListRemittancesResponse {
  settlements?: AdminCodSettlementItem[];
  remittances: AdminCodSettlementItem[];
  pagination: Pagination;
}

export interface ListUserRemittancesResponse {
  remittances: CodRemittanceItem[];
  pagination: Pagination;
}

export interface ListRemittancesParams {
  status?: string;
  search?: string;
  dateFrom?: string;
  dateTo?: string;
  nextDateFrom?: string;
  nextDateTo?: string;
  page?: number;
  limit?: number;
  sortField?: string;
  sortOrder?: string;
  userId?: string;
}

export interface CreditRemittancePayload {
  utrNumber?: string;
  creditDate?: string;
  amount?: number;
  notes?: string;
}

export interface SettleBankPayload {
  utrNumber?: string;
  settledDate?: string;
  amount?: number;
  notes?: string;
}

export interface SettlementPreviewItem {
  awbNumber: string;
  courierAmount: number;
  remittanceId?: string;
  ourAmount?: number;
  category: "matched" | "discrepancy" | "not_found" | "already_credited" | "already_settled_bank";
  difference?: number;
}

export interface SettlementPreviewResponse {
  items: SettlementPreviewItem[];
  summary: {
    matched: number;
    discrepancies: number;
    notFound: number;
    alreadyCredited: number;
    alreadySettledBank?: number;
  };
}

export interface ConfirmSettlementPayload {
  remittanceIds: string[];
  /** Required in wallet mode, optional in bank mode. */
  utrNumber?: string;
  creditDate?: string;
  amount?: number;
  notes?: string;
  settlementId?: string;
  mode?: CodSettlementMode;
}

export interface ConfirmSettlementResponse {
  message: string;
  /** Entries credited to wallet (0 in bank mode). */
  credited: number;
  /** Entries settled in either mode. */
  settled?: number;
  failed: number;
  errors: string[];
  mode?: CodSettlementMode;
  users?: Array<{
    userId: string;
    credited: number;
    settled?: number;
    failed: number;
    errors: string[];
  }>;
}

export interface CodPayoutCycle {
  _id: string;
  name: string;
  daysAfterDelivery: number;
  description?: string;
  isCustom?: boolean;
  isActive?: boolean;
}

export interface CourierLedgerRow {
  courierPartner: string;
  totalCodCollected: number;
  totalRemittable: number;
  pendingAmount: number;
  settledToWallet: number;
  settledToBank: number;
  totalSettled: number;
  pendingCount: number;
  totalCount: number;
}

export interface UserWisePendingSettlement {
  userId: string;
  user: {
    email?: string;
    name?: string | null;
    businessName?: string | null;
    merchantId?: string | null;
  };
  pendingAmount: number;
  codAmount: number;
  pendingCount: number;
  oldestCollectedAt?: string;
  newestCollectedAt?: string;
  expectedPayoutAt?: string | null;
  remittanceIds: string[];
  payoutCycle?: CodPayoutCycle | null;
}
