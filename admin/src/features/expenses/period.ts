import dayjs, { type Dayjs } from "dayjs";

/** Current Indian financial year (April–March) as month bounds. */
export function currentFy(): [Dayjs, Dayjs] {
  const now = dayjs();
  const start = now.month() >= 3 ? now.year() : now.year() - 1;
  return [dayjs(`${start}-04-01`), dayjs(`${start + 1}-03-01`)];
}

/** Start of the current financial year to today, as YYYY-MM-DD. */
export function fyToDate(): [string, string] {
  return [currentFy()[0].format("YYYY-MM-DD"), dayjs().format("YYYY-MM-DD")];
}

export const toPeriod = (range: [Dayjs, Dayjs]) => ({ from: range[0].format("YYYY-MM"), to: range[1].format("YYYY-MM") });

export const periodLabel = (ym: string) => dayjs(`${ym}-01`).format("MMM YYYY");

/** ₹ axis labels: 1.2Cr, 3.4L, 12K. */
export const compactInr = (n: number) =>
  n >= 1e7 ? `₹${(n / 1e7).toFixed(1)}Cr` : n >= 1e5 ? `₹${(n / 1e5).toFixed(1)}L` : n >= 1e3 ? `₹${(n / 1e3).toFixed(0)}K` : `₹${n}`;
