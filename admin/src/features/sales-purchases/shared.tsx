import { Tag } from "antd";
import dayjs from "dayjs";
import { formatCurrency } from "@/lib/utils";
import type { PaymentState, ReconciliationState } from "./types";

export const BACK = { backTo: "/sales-purchases", backLabel: "Sales & Purchases" };

/** Start of the current Indian financial year (1 April) to today. */
export function fyToDate(): [string, string] {
  const now = dayjs();
  const start = now.month() >= 3 ? now.year() : now.year() - 1;
  return [`${start}-04-01`, now.format("YYYY-MM-DD")];
}

export const periodLabel = (ym: string) => dayjs(`${ym}-01`).format("MMM YYYY");

export const compactInr = (n: number) =>
  n >= 1e7 ? `₹${(n / 1e7).toFixed(1)}Cr` : n >= 1e5 ? `₹${(n / 1e5).toFixed(1)}L` : n >= 1e3 ? `₹${(n / 1e3).toFixed(0)}K` : `₹${n}`;

const PAYMENT_META: Record<PaymentState, { label: string; color: string }> = {
  paid: { label: "Paid", color: "green" },
  partial: { label: "Partial", color: "orange" },
  unpaid: { label: "Unpaid", color: "red" },
};

const RECON_META: Record<ReconciliationState, { label: string; color: string }> = {
  pending: { label: "Pending", color: "gold" },
  matched: { label: "Matched", color: "green" },
  disputed: { label: "Disputed", color: "red" },
};

export const PAYMENT_OPTIONS = Object.entries(PAYMENT_META).map(([value, m]) => ({ value: value as PaymentState, label: m.label }));
export const RECON_OPTIONS = Object.entries(RECON_META).map(([value, m]) => ({ value: value as ReconciliationState, label: m.label }));

export function PaymentTag({ status }: { status: PaymentState }) {
  return <Tag color={PAYMENT_META[status].color}>{PAYMENT_META[status].label}</Tag>;
}

export function ReconTag({ status }: { status: ReconciliationState }) {
  return <Tag color={RECON_META[status].color}>{RECON_META[status].label}</Tag>;
}

/** "CGST+SGST" or "IGST" with the split amounts underneath. */
export function GstCell({ taxType, cgst, sgst, igst, gst }: { taxType: string; cgst: number; sgst: number; igst: number; gst: number }) {
  const fmt = formatCurrency;
  return (
    <div className="tabular-nums">
      <div className="text-sm font-semibold">{fmt(gst)}</div>
      <div className="text-xs text-muted">{taxType === "inter" ? `IGST ${fmt(igst)}` : `C ${fmt(cgst)} · S ${fmt(sgst)}`}</div>
    </div>
  );
}
