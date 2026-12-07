import { formatCurrency } from "@/lib/utils";
import { STATUS_META } from "../schemas";
import type { ExpenseAuditLog, ExpenseStatus } from "../types";

const statusLabel = (s: unknown) => STATUS_META[s as ExpenseStatus]?.label ?? String(s);

/** One-line summary of what an audit entry changed. */
export default function AuditDetails({ log }: { log: Pick<ExpenseAuditLog, "action" | "metadata"> }) {
  const m = log.metadata;
  const parts: string[] = [];

  if (m.from && m.to) parts.push(`${statusLabel(m.from)} → ${statusLabel(m.to)}`);
  else if (m.status && log.action !== "expense.payment_add") parts.push(statusLabel(m.status));
  if (typeof m.totalAmount === "number") parts.push(formatCurrency(m.totalAmount));
  if (log.action === "expense.payment_add" && typeof m.amount === "number") {
    parts.push(`${formatCurrency(m.amount)} ${m.mode === "cash" ? "cash" : "bank"}${m.utr ? ` · UTR ${m.utr}` : ""}`);
  }
  if (log.action === "expense.payment_reconcile") parts.push(m.reconciled ? "Marked reconciled" : "Marked unreconciled");
  if (typeof m.gstAmount === "number") parts.push(`GST ${formatCurrency(m.gstAmount)}`);
  if (log.action === "expense.update" && typeof m.vendor === "string") parts.push(m.vendor);
  if (m.comment) parts.push(`“${m.comment}”`);

  return <span className="text-xs text-muted">{parts.join(" · ") || "—"}</span>;
}
