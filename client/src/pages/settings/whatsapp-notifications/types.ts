export const WA_STATUSES = [
  "pickup",
  "out_for_delivery",
  "cod_reminder",
  "ndr",
  "action_required",
  "delivered",
  "rto_warning",
] as const;

export type WaStatus = (typeof WA_STATUSES)[number];

export const WA_STATUS_LABELS: Record<WaStatus, string> = {
  pickup:           "Pickup Scheduled",
  out_for_delivery: "Out for Delivery",
  cod_reminder:     "COD Reminder (Cash on Delivery orders)",
  ndr:              "Failed Delivery Attempt (NDR)",
  action_required:  "Action Required",
  delivered:        "Delivered",
  rto_warning:      "RTO Warning",
};

export interface WhatsappSettings {
  _id: string;
  userId: string;
  enabled: boolean;
  brandName: string;
  phoneNumberId: string;
  enabledStatuses: WaStatus[];
  pricePerMessage: number;
  activatedAt?: string;
}

export interface WhatsappMessage {
  _id: string;
  orderDisplayId: string;
  buyerPhone: string;
  buyerName: string;
  productName: string;
  templateName: string;
  status: "sent" | "delivered" | "read" | "failed";
  cost: number;
  sentAt?: string;
  createdAt: string;
}

export interface PerformanceStats {
  total: number;
  sentPct: number;
  deliveredPct: number;
  readPct: number;
  failedPct: number;
  totalCost: number;
}

export interface PerformanceResponse {
  stats: PerformanceStats;
  items: WhatsappMessage[];
  pagination: { page: number; limit: number; total: number; pages: number };
}

export interface SaveSettingsPayload {
  brandName: string;
  phoneNumberId?: string;
  enabledStatuses: WaStatus[];
  enabled?: boolean;
}
