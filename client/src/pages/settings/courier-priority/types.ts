export type CourierPriorityMode = "fastest" | "economical" | "custom" | "manual";

export interface CourierPriorityCourier {
  id: string;
  name: string;
  serviceProvider: string;
  logo: string | null;
  businessType: Array<"b2c" | "b2b">;
}

export interface ManualAllocationItem {
  courierId: string;
  /** 0–100 whole number. Across every switched-on B2C courier, must sum to 100. */
  percentage: number;
}

export interface CourierPriorityUpdatePayload {
  mode: CourierPriorityMode;
  courierOrder: string[];
  disabledCouriers: string[];
  /** Only sent (and only required to sum to 100) when mode === "manual". */
  manualAllocation?: ManualAllocationItem[];
}

export interface CourierPrioritySettings {
  mode: CourierPriorityMode;
  courierOrder: string[];
  /** Couriers switched off for this account — never quoted or booked. */
  disabledCouriers: string[];
  couriers: CourierPriorityCourier[];
  manualAllocation: ManualAllocationItem[];
}
