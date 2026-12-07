export const B2C_ZONES = ["WITHIN_CITY", "WITHIN_REGION", "METRO_TO_METRO", "ROI", "SPECIAL_ZONE"] as const;
export type B2CZone = (typeof B2C_ZONES)[number];

export interface CostSlab {
  maxGrams: number;
  /** Absent means universal (applies to all zones). */
  zone?: B2CZone | null;
  forward: number;
  rto: number;
}

export interface CourierCostConfig {
  _id: string;
  serviceProvider: string;
  slabs: CostSlab[];
  cod: {
    flat: number;
    percent: number;
  };
  /** GST % the courier charges us (default 18). Used to add GST to expected cost in P&L. */
  gstPercent: number;
  updatedBy?: string;
  updatedAt: string;
}

export interface UpsertCourierCostPayload {
  slabs: CostSlab[];
  cod: {
    flat: number;
    percent: number;
  };
  gstPercent: number;
}
