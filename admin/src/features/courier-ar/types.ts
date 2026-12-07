export type ArBatchStatus = "processing" | "done" | "error";
export type ArMatchStatus = "matched" | "unmatched" | "amount_discrepancy";
export type ArRemittanceStatus = "pending" | "remitted";

export interface CourierArBatch {
  _id: string;
  courierSlug: string;
  batchLabel: string;
  fileName: string;
  uploadedBy: string;
  totalRows: number;
  matchedCount: number;
  unmatchedCount: number;
  discrepancyCount: number;
  totalCodAmount: number;
  status: ArBatchStatus;
  errorMessage?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CourierArEntry {
  _id: string;
  batchId: string;
  courierSlug: string;
  awbNumber: string;
  deliveryDate: string | null;
  courierCodAmount: number;
  dueRemittanceDate: string | null;
  actualRemittanceDate: string | null;
  bankName: string;
  bankReferenceNo: string;
  totalBatchAmount: number;
  invoiceDate: string | null;
  transactionMode: string;
  mpId: string;
  orderId: { _id: string; orderId: string; awb: string } | null;
  ourCodAmount: number | null;
  matchStatus: ArMatchStatus;
  remittanceStatus: ArRemittanceStatus;
  resolvedAt: string | null;
  resolvedBy: string | null;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface BatchSummary {
  pending: number;
  remitted: number;
  matched: number;
  discrepancy: number;
  unmatched: number;
}

export interface ListBatchesResponse {
  batches: CourierArBatch[];
  total: number;
}

export interface GetBatchResponse {
  batch: CourierArBatch;
  summary: BatchSummary;
}

export interface ListEntriesResponse {
  entries: CourierArEntry[];
  total: number;
}

export interface BatchFilters {
  page?: number;
  limit?: number;
  courierSlug?: string;
}

export interface EntryFilters {
  page?: number;
  limit?: number;
  matchStatus?: ArMatchStatus | "";
  remittanceStatus?: ArRemittanceStatus | "";
}

export interface CourierArStats {
  courierCodPending: number;
  codReceived: number;
  pendingCount: number;
  receivedCount: number;
}
