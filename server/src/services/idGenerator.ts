import { IdSequence } from "../models/IdSequence.js";

export type IdSeries =
  | "franchise"
  | "franchiseApplication"
  | "franchiseSettlement"
  | "transport"
  | "merchant"
  | "order"
  | "invoice"
  | "remittance"
  | "walletTransaction"
  | "payment"
  | "ticket"
  | "webhook"
  | "webhookDelivery"
  | "batch"
  | "label"
  | "dispute"
  | "expense"
  | "referral"
  | "advance";

interface SeriesConfig {
  prefix: string;
  period: "none" | "day" | "month";
}

const SERIES: Record<IdSeries, SeriesConfig> = {
  franchise: { prefix: "DP-FRN", period: "none" },
  franchiseApplication: { prefix: "DP-FRA", period: "month" },
  franchiseSettlement: { prefix: "DP-FRS", period: "month" },
  transport: { prefix: "DP-BKG", period: "month" },
  merchant: { prefix: "DP-MER", period: "none" },
  order: { prefix: "DP-ORD", period: "day" },
  invoice: { prefix: "DP-INV", period: "month" },
  remittance: { prefix: "DP-REM", period: "month" },
  walletTransaction: { prefix: "DP-WLT", period: "day" },
  payment: { prefix: "DP-PAY", period: "day" },
  ticket: { prefix: "DP-TKT", period: "day" },
  webhook: { prefix: "DP-WHK", period: "day" },
  webhookDelivery: { prefix: "DP-WHK", period: "day" },
  batch: { prefix: "DP-BAT", period: "day" },
  label: { prefix: "DP-LBL", period: "day" },
  dispute: { prefix: "DP-DSP", period: "day" },
  expense: { prefix: "DP-EXP", period: "month" },
  referral: { prefix: "DP-REF", period: "month" },
  advance: { prefix: "DP-ADV", period: "none" },
};

function partsFor(date: Date): { day: string; month: string } {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return { day: `${year}${month}${day}`, month: `${year}${month}` };
}

function sequenceKey(series: IdSeries, date: Date): string {
  const config = SERIES[series];
  const { day, month } = partsFor(date);
  if (config.period === "day") return `${series}:${day}`;
  if (config.period === "month") return `${series}:${month}`;
  return series;
}

function formatId(series: IdSeries, seq: number, date: Date): string {
  const config = SERIES[series];
  const suffix = String(seq).padStart(6, "0");
  const { day, month } = partsFor(date);

  if (config.period === "day") return `${config.prefix}-${day}-${suffix}`;
  if (config.period === "month") return `${config.prefix}-${month}-${suffix}`;
  return `${config.prefix}-${suffix}`;
}

export async function generateSeriesId(series: IdSeries, date = new Date()): Promise<string> {
  const counter = await IdSequence.findByIdAndUpdate(
    sequenceKey(series, date),
    { $inc: { seq: 1 } },
    { returnDocument: "after", upsert: true, setDefaultsOnInsert: true },
  ).lean();

  return formatId(series, counter.seq, date);
}

export async function generateMerchantId(date?: Date) {
  return generateSeriesId("merchant", date);
}

export async function generateOrderId(date?: Date) {
  return generateSeriesId("order", date);
}

export async function generateInvoiceId(date?: Date) {
  return generateSeriesId("invoice", date);
}

export async function generateRemittanceId(date?: Date) {
  return generateSeriesId("remittance", date);
}

export async function generateWalletTransactionId(date?: Date) {
  return generateSeriesId("walletTransaction", date);
}

export async function generatePaymentId(date?: Date) {
  return generateSeriesId("payment", date);
}

export async function generateTicketId(date?: Date) {
  return generateSeriesId("ticket", date);
}

export async function generateWebhookId(date?: Date) {
  return generateSeriesId("webhook", date);
}

export async function generateWebhookDeliveryId(date?: Date) {
  return generateSeriesId("webhookDelivery", date);
}

export async function generateBatchId(date?: Date) {
  return generateSeriesId("batch", date);
}

export async function generateLabelId(date?: Date) {
  return generateSeriesId("label", date);
}

export async function generateDisputeId(date?: Date) {
  return generateSeriesId("dispute", date);
}

export async function generateExpenseId(date?: Date) {
  return generateSeriesId("expense", date);
}

export async function generateReferralId(date?: Date) {
  return generateSeriesId("referral", date);
}

export async function generateAdvanceId(date?: Date) {
  return generateSeriesId("advance", date);
}

export async function generateSettlementId(merchantId: string, date: Date | string = new Date()): Promise<string> {
  const cleanMerchant = (merchantId || "MER-000000").trim();
  let dateStr = "";
  if (typeof date === "string") {
    dateStr = date.replace(/[^0-9]/g, "").slice(0, 8);
  }
  if (!dateStr || dateStr.length < 8) {
    const d = date instanceof Date ? date : new Date(date);
    const year = d.getUTCFullYear();
    const month = String(d.getUTCMonth() + 1).padStart(2, "0");
    const day = String(d.getUTCDate()).padStart(2, "0");
    dateStr = `${year}${month}${day}`;
  }

  const key = `settlement:${cleanMerchant}`;
  const counter = await IdSequence.findByIdAndUpdate(
    key,
    { $inc: { seq: 1 } },
    { returnDocument: "after", upsert: true, setDefaultsOnInsert: true },
  ).lean();

  const suffix = String(counter.seq).padStart(4, "0");
  return `STL-${cleanMerchant}-${dateStr}-${suffix}`;
}
