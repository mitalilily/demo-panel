import type { CodRemittanceStatus, CodSettlementGroupStatus } from "./types";

/** Labels/colours for a single remittance entry. */
export const REMITTANCE_STATUS_META: Record<CodRemittanceStatus, { label: string; color: string }> = {
  pending: { label: "Pending", color: "orange" },
  credited: { label: "Credited to Wallet", color: "green" },
  settled_bank: { label: "Settled with Bank", color: "purple" },
  settled_advance: { label: "Advance Recovery", color: "gold" },
};

export function remittanceStatusMeta(status: string) {
  return REMITTANCE_STATUS_META[status as CodRemittanceStatus] ?? { label: status, color: "default" };
}

/** Labels/colours for a day/seller group. */
export const GROUP_STATUS_META: Record<CodSettlementGroupStatus, { label: string; color: string }> = {
  pending: { label: "Pending", color: "orange" },
  partial: { label: "Partial", color: "blue" },
  credited: { label: "Credited to Wallet", color: "green" },
  settled_bank: { label: "Settled with Bank", color: "purple" },
  advance: { label: "Advance Recovery", color: "gold" },
  settled_advance_wallet: { label: "Wallet + Advance Recovery", color: "lime" },
  settled: { label: "Settled (Wallet + Bank)", color: "cyan" },
};

export function groupStatusMeta(status: string) {
  return GROUP_STATUS_META[status as CodSettlementGroupStatus] ?? { label: status, color: "default" };
}
