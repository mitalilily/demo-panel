import { Tag } from "antd";
import { PAYMENT_STATUS_META, STATUS_META } from "../schemas";
import type { ExpenseStatus, PaymentStatus } from "../types";

export function StatusTag({ status }: { status: ExpenseStatus }) {
  const meta = STATUS_META[status];
  return <Tag color={meta.color}>{meta.label}</Tag>;
}

export function PaymentTag({ status }: { status: PaymentStatus }) {
  const meta = PAYMENT_STATUS_META[status];
  return <Tag color={meta.color}>{meta.label}</Tag>;
}
