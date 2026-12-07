import { useMemo } from "react";
import { useTheme } from "@/contexts/ThemeContext";
import type { CourierInsight } from "../types";
import { DonutBreakdown, type DonutItem } from "./DonutBreakdown";

interface CourierSlot {
  key: string;
  label: string;
  color: { light: string; dark: string };
}

const OTHER_KEY = "other";

// Fixed ring order + hue per courier, validated as a ring (incl. the wrap from last to first) for
// colour-blind and normal-vision separation in both modes. Colour follows the courier, never its rank.
const COURIER_SLOTS: CourierSlot[] = [
  { key: "amazon", label: "Amazon Shipping", color: { light: "#eb6834", dark: "#d95926" } },
  { key: "shadowfax", label: "Shadowfax", color: { light: "#1baf7a", dark: "#199e70" } },
  { key: "xpressbees", label: "Xpressbees", color: { light: "#eda100", dark: "#c98500" } },
  { key: "shipex", label: "Shipex", color: { light: "#e87ba4", dark: "#d55181" } },
  { key: "fship", label: "F_BD", color: { light: "#4a3aa7", dark: "#9085e9" } },
  { key: "delhivery", label: "Delhivery", color: { light: "#e34948", dark: "#e66767" } },
  { key: "ekart", label: "Ekart", color: { light: "#2a78d6", dark: "#3987e5" } },
  // Neutral sits between Ekart and Amazon in the ring — the only position where it stays distinct
  { key: OTHER_KEY, label: "Other / unassigned", color: { light: "#8f9184", dark: "#8f9184" } },
];

const KNOWN_KEYS = new Set(COURIER_SLOTS.map((s) => s.key).filter((k) => k !== OTHER_KEY));

/** "delhivery_b2b" → { base: "delhivery", segment: "B2B" }; missing/unknown couriers fold into Other. */
function parseCourier(raw: string | null | undefined): { base: string; segment: "B2C" | "B2B" } {
  const value = (raw ?? "").toLowerCase().trim();
  const segment = value.endsWith("_b2b") ? "B2B" : "B2C";
  const base = value.replace(/_(b2b|b2c)$/, "");
  return { base: KNOWN_KEYS.has(base) ? base : OTHER_KEY, segment };
}

const pct = (part: number, whole: number) => (whole ? `${((part / whole) * 100).toFixed(1)}%` : "—");

export function CourierDonut({ data }: { data: CourierInsight[] }) {
  const { mode } = useTheme();

  const items = useMemo<DonutItem[]>(() => {
    const totals = new Map<string, { orders: number; delivered: number; b2c: number; b2b: number; unassigned: number }>();
    for (const c of data) {
      const { base, segment } = parseCourier(c.courier);
      const t = totals.get(base) ?? { orders: 0, delivered: 0, b2c: 0, b2b: 0, unassigned: 0 };
      t.orders += c.totalOrders;
      t.delivered += c.delivered;
      if (!c.courier) t.unassigned += c.totalOrders;
      else if (segment === "B2B") t.b2b += c.totalOrders;
      else t.b2c += c.totalOrders;
      totals.set(base, t);
    }

    return COURIER_SLOTS.filter((slot) => totals.has(slot.key)).map((slot) => {
      const t = totals.get(slot.key)!;
      const details = [{ label: "Delivered", value: pct(t.delivered, t.orders) }];
      if (t.b2c && t.b2b) {
        details.push({ label: "B2C", value: t.b2c.toLocaleString() }, { label: "B2B", value: t.b2b.toLocaleString() });
      }
      if (slot.key === OTHER_KEY && t.unassigned) {
        details.push({ label: "No courier yet", value: t.unassigned.toLocaleString() });
      }
      return {
        key: slot.key,
        label: slot.label,
        count: t.orders,
        color: mode === "dark" ? slot.color.dark : slot.color.light,
        details,
      };
    });
  }, [data, mode]);

  return <DonutBreakdown items={items} centerLabel="Orders" countNoun="orders" />;
}
