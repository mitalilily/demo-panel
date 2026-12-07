import type { Pagination } from "../service-providers/types";

export interface CourierListItem {
  id: string;
  name: string;
  serviceProvider: string;
  serviceProviderDisplayName: string;
  courierType: "manual" | "delivery";
  businessType: string[];
  isEnabled: boolean;
  logo: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CourierStats {
  total: number;
  enabled: number;
  disabled: number;
  delivery: number;
  manual: number;
}

export interface CreateCourierPayload {
  name: string;
  serviceProvider: string;
  courierType: "manual" | "delivery";
  businessType?: string[];
  isEnabled?: boolean;
  logo?: string | null;
}

export interface ListCouriersResponse {
  couriers: CourierListItem[];
  pagination: Pagination;
  stats: CourierStats;
}
