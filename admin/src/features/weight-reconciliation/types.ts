export type WeightDiscrepancyStatus = "pending" | "accepted" | "disputed" | "resolved" | "rejected";
export type WeightDiscrepancyPriority = "low" | "medium" | "high";

export interface WeightDiscrepancyUser {
  _id: string;
  name?: string;
  email?: string;
  businessName?: string;
  phone?: string;
}

export interface WeightDiscrepancyItem {
  _id: string;
  userId: string | WeightDiscrepancyUser;
  orderId: string;
  orderNumber: string;
  awbNumber: string;
  courierPartner: string;
  declaredWeightKg: number;
  chargedWeightKg: number;
  differenceKg: number;
  extraCharge: number;
  status: WeightDiscrepancyStatus;
  priority: WeightDiscrepancyPriority;
  hasDispute: boolean;
  disputeReason?: string;
  disputeComment?: string;
  adminNotes?: string;
  source: "manual" | "courier";
  createdAt: string;
  updatedAt: string;
}

export interface WeightDiscrepancyStats {
  total: number;
  pending: number;
  disputed: number;
  accepted: number;
  resolved: number;
  rejected: number;
  totalExtraCharge: number;
}

export interface WeightDiscrepancyListParams {
  search?: string;
  status?: string;
  hasDispute?: boolean;
  userId?: string;
  dateFrom?: string;
  dateTo?: string;
  page?: number;
  limit?: number;
  sortField?: string;
  sortOrder?: string;
}

export interface WeightDiscrepancyListResponse {
  discrepancies: WeightDiscrepancyItem[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
  stats: WeightDiscrepancyStats;
}

export interface CreateWeightDiscrepancyPayload {
  orderRef: string;
  chargedWeightKg: number;
  extraCharge: number;
  priority?: WeightDiscrepancyPriority;
  adminNotes?: string;
}

export interface ImportWeightDiscrepanciesResponse {
  message: string;
  totalRows: number;
  createdCount: number;
  failedCount: number;
  results: Array<{
    row: number;
    orderRef: string;
    status: "created" | "failed";
    message: string;
    discrepancyId?: string;
  }>;
}
