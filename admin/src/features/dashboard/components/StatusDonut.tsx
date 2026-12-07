import { useMemo } from "react";
import { useTheme } from "@/contexts/ThemeContext";
import { formatKeyword } from "@/lib/utils";
import { DonutBreakdown, type DonutItem } from "./DonutBreakdown";

interface StatusCount {
  status: string;
  count: number;
}

interface StatusGroup {
  key: string;
  label: string;
  statuses: string[];
  /** Validated as a set (CVD + normal-vision separation of ring neighbours) per theme mode. */
  color: { light: string; dark: string };
}

// Ring order = legend order = shipment lifecycle. The hue assignment is one of the few ring
// orderings that keeps every neighbouring slice distinguishable in both light and dark mode.
const STATUS_GROUPS: StatusGroup[] = [
  { key: "pending", label: "Pending pickup", statuses: ["created", "processing", "booked", "pickup_initiated"], color: { light: "#D9A441", dark: "#D9A441" } },
  { key: "transit", label: "In transit", statuses: ["shipped", "in_transit"], color: { light: "#168594", dark: "#168594" } },
  { key: "ofd", label: "Out for delivery", statuses: ["out_for_delivery"], color: { light: "#73C6CC", dark: "#73C6CC" } },
  { key: "delivered", label: "Delivered", statuses: ["delivered"], color: { light: "#B8654B", dark: "#B8654B" } },
  { key: "ndr", label: "NDR", statuses: ["ndr"], color: { light: "#7FA3A0 ", dark: "#7FA3A0" } },
  { key: "rto", label: "RTO", statuses: ["rto_initiated", "rto_in_transit", "rto_delivered"], color: { light: " #C9B58A", dark: "#C9B58A" } },
  { key: "closed", label: "Cancelled & lost", statuses: ["cancelled", "lost"], color: { light: "#8A6A8E", dark: "#8A6A8E" } },
];

const ordersLink = (statuses: string[]) => `/orders?${statuses.map((s) => `status=${s}`).join("&")}`;

export function StatusDonut({ distribution }: { distribution: StatusCount[] }) {
  const { mode } = useTheme();

  const items = useMemo<DonutItem[]>(() => {
    const byStatus = new Map(distribution.map((d) => [d.status, d.count]));
    return STATUS_GROUPS.map((g) => {
      const breakdown = g.statuses
        .map((status) => ({ status, count: byStatus.get(status) ?? 0 }))
        .filter((b) => b.count > 0)
        .sort((a, b) => b.count - a.count);
      return {
        key: g.key,
        label: g.label,
        count: breakdown.reduce((acc, b) => acc + b.count, 0),
        color: mode === "dark" ? g.color.dark : g.color.light,
        link: ordersLink(g.statuses),
        details:
          breakdown.length > 1
            ? breakdown.map((b) => ({ label: formatKeyword(b.status), value: b.count.toLocaleString() }))
            : undefined,
      };
    });
  }, [distribution, mode]);

  return <DonutBreakdown items={items} centerLabel="Total orders" countNoun="orders" emptyText="No orders in this period" />;
}
