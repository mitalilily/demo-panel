import { Package, Building2, UserRound } from "lucide-react";
import { ORDER_STATUS_CONFIG } from "@/lib/ordersConfig";
import type { Order } from "@/lib/ordersApi";

// ── Page labels ──

export const PAGE_LABELS: Record<string, { title: string; description: string; icon: React.ReactNode }> = {
  all: {
    title: "Orders",
    description: "Manage and track all your shipping orders",
    icon: <Package className="w-8 h-8 text-primary" />,
  },
  b2b: {
    title: "B2B Orders",
    description: "Manage your business-to-business shipments",
    icon: <Building2 className="w-8 h-8 text-primary" />,
  },
  b2c: {
    title: "B2C Orders",
    description: "Manage your business-to-consumer shipments",
    icon: <UserRound className="w-8 h-8 text-primary" />,
  },
};

// ── Filter options ──

export const STATUS_OPTIONS: { value: string; label: string }[] = [
  { value: "", label: "All Statuses" },
  { value: "pending", label: "Pending" },
  { value: "rto", label: "RTO" },
  { value: "failed", label: "Failed" },
  ...Object.entries(ORDER_STATUS_CONFIG)
    .filter(([value]) => value !== "processing" && value !== "shipped")
    .map(([value, { label }]) => ({ value, label })),
];

export const STATUS_TABS: Array<{ value: string; label: string; statKeys?: string[] }> = [
  { value: "", label: "All", statKeys: ["total"] },
  { value: "pending", label: "Pending", statKeys: ["created"] },
  { value: "booked", label: "Booked", statKeys: ["booked", "pickup_initiated"] },
  { value: "in_transit", label: "In Transit", statKeys: ["in_transit", "shipped"] },
  { value: "out_for_delivery", label: "Out For Delivery", statKeys: ["out_for_delivery"] },
  { value: "delivered", label: "Delivered", statKeys: ["delivered"] },
  { value: "rto", label: "RTO", statKeys: ["rto_initiated", "rto_in_transit", "rto_delivered"] },
  { value: "ndr", label: "NDR", statKeys: ["ndr"] },
  { value: "cancelled", label: "Cancelled", statKeys: ["cancelled"] },
  { value: "failed", label: "Failed", statKeys: ["failed"] },
];

export const PAYMENT_OPTIONS = [
  { value: "", label: "All Payments" },
  { value: "prepaid", label: "Prepaid" },
  { value: "cod", label: "COD" },
];

// ── Status helpers ──

const CANCELLABLE_STATUSES = ["created", "processing", "booked", "pickup_initiated"];
const MANIFESTABLE_STATUSES = ["created", "booked", "pickup_initiated"];
const LABEL_DOWNLOADABLE_STATUSES = ["created", "processing", "booked", "pickup_initiated"];

export function canManifest(order: Order): boolean {
  return (
    !!order.awb &&
    !order.awb.startsWith("PENDING-") &&
    !order.manifestUrl &&
    !order.serviceProvider?.startsWith("manual") &&
    MANIFESTABLE_STATUSES.includes(order.status)
  );
}

export function canDownloadManifest(order: Order): boolean {
  return !!order.manifestUrl;
}

export function canCancel(order: Order): boolean {
  return order.cancellationStatus !== "pending" && CANCELLABLE_STATUSES.includes(order.status);
}

export function canDownloadLabel(order: Order): boolean {
  return !!order.awb && !order.awb.startsWith("PENDING-") && LABEL_DOWNLOADABLE_STATUSES.includes(order.status);
}
