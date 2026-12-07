import type { Pagination } from "../service-providers/types";

export interface B2cZone {
  id: string;
  name: string;
  description: string;
  code: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ListZonesResponse {
  zones: B2cZone[];
  pagination: Pagination;
  stats: {
    total: number;
    active: number;
    inactive: number;
  };
}

export interface CreateZonePayload {
  name: string;
  description?: string;
  code: string;
}

export interface UpdateZonePayload {
  name?: string;
  description?: string;
  code?: string;
}

export interface WeightSlab {
  minWeight: number;
  maxWeight: number | null;
}

export interface SlabRate {
  forward: number;
  rto: number;
  codCharges: number;
  codPercent: number;
  /** Tax % added on top of freight + COD + other charges. Missing on older rows = 0. */
  taxPercent?: number;
}

export interface TailRate {
  stepWeight: number;
  forward: number;
  rto: number;
}

export interface ZoneRate {
  zone: string;
  slabRates: SlabRate[];
  tailRate?: TailRate;
}

export interface PopulatedZoneRate {
  zone: { _id: string; name: string; code: string };
  slabRates: SlabRate[];
  tailRate?: TailRate;
}

export interface B2cPricingItem {
  _id: string;
  courier: { _id: string; name: string; serviceProvider: string };
  plan: string;
  mode: "air" | "surface";
  isActive: boolean;
  otherCharges: number;
  weightSlabs: WeightSlab[];
  zoneRates: PopulatedZoneRate[];
  createdAt: string;
  updatedAt: string;
}

export interface ListPricingResponse {
  pricing: B2cPricingItem[];
  pagination: Pagination;
}

export interface PricedCourierItem {
  id: string;
  name: string;
  serviceProvider: string;
}

export interface ListPricedCouriersResponse {
  couriers: PricedCourierItem[];
}

export interface GetPricingByCourierResponse {
  pricing: B2cPricingItem | null;
}

export interface UpsertPricingPayload {
  courierId: string;
  plan: string;
  mode: "air" | "surface";
  otherCharges: number;
  weightSlabs: WeightSlab[];
  zoneRates: ZoneRate[];
}

export interface BatchUpsertPricingPayload {
  courierId: string;
  mode: "air" | "surface";
  otherCharges: number;
  weightSlabs: WeightSlab[];
  planRates: Record<string, ZoneRate[]>;
}
