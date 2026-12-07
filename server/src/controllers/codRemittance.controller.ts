import type { Request, Response } from "express";
import {
  getSellerStats,
  listRemittances,
  listSellerDailySettlements,
  getRemittancesForExport,
} from "../services/codRemittance.js";
import {
  listPayoutCycles,
  getSellerPayoutPreference,
} from "../services/codPayoutCycle.js";
import { parseSortParams } from "../utils/parseQuery.js";

const REMITTANCE_SORT_FIELDS = ["createdAt", "codAmount", "remittableAmount", "collectedAt", "creditedAt"];

// ── Seller: get stats ──

export async function handleGetMyStats(req: Request, res: Response) {
  const stats = await getSellerStats(req.userId!);
  const payoutPreference = await getSellerPayoutPreference(req.userId!);
  res.json({ ...stats, payoutPreference });
}

export async function handleListPayoutCycles(_req: Request, res: Response) {
  const cycles = await listPayoutCycles({ activeOnly: true });
  res.json({ cycles });
}

export async function handleGetPayoutPreference(req: Request, res: Response) {
  const preference = await getSellerPayoutPreference(req.userId!);
  res.json(preference);
}

// ── Seller: list daily settlements ──

export async function handleGetMyRemittances(req: Request, res: Response) {
  const sort = parseSortParams(req, REMITTANCE_SORT_FIELDS);
  const result = await listSellerDailySettlements({
    userId: req.userId!,
    status: req.query.status as string | undefined,
    dateFrom: req.query.dateFrom as string | undefined,
    dateTo: req.query.dateTo as string | undefined,
    search: req.query.search as string | undefined,
    page: req.query.page ? Number(req.query.page) : undefined,
    limit: req.query.limit ? Number(req.query.limit) : undefined,
    sort,
  });
  res.json({
    settlements: result.settlements,
    remittances: result.settlements,
    pagination: result.pagination,
  });
}

// ── Seller: export remittances (individual order detail) ──

export async function handleExportMyRemittances(req: Request, res: Response) {
  const remittances = await getRemittancesForExport({
    userId: req.userId!,
    status: req.query.status as string | undefined,
    dateFrom: req.query.dateFrom as string | undefined,
    dateTo: req.query.dateTo as string | undefined,
  });

  const csvRows = [
    [
      "Expected Payout Date",
      "Collected Date",
      "Order Number",
      "AWB",
      "Courier",
      "COD Amount",
      "Remittable Amount",
      "Status",
      "Credited At",
      "UTR Number",
      "Bank Settled At",
    ],
    ...remittances.map((r) => [
      r.expectedPayoutAt ? new Date(r.expectedPayoutAt).toISOString().slice(0, 10) : "",
      r.collectedAt ? new Date(r.collectedAt).toISOString().slice(0, 10) : "",
      r.orderNumber,
      r.awbNumber,
      r.courierPartner,
      r.codAmount.toFixed(2),
      r.remittableAmount.toFixed(2),
      r.status,
      r.creditedAt ? new Date(r.creditedAt).toISOString().slice(0, 10) : "",
      r.utrNumber || "",
      r.bankSettledAt ? new Date(r.bankSettledAt).toISOString().slice(0, 10) : "",
    ]),
  ];

  const csv = csvRows.map((row) => row.join(",")).join("\n");

  res.setHeader("Content-Type", "text/csv");
  res.setHeader("Content-Disposition", "attachment; filename=cod-order-details.csv");
  res.send(csv);
}

// ── Seller: export grouped settlements (table view, all rows, no pagination) ──

export async function handleExportMySettlements(req: Request, res: Response) {
  const result = await listSellerDailySettlements({
    userId: req.userId!,
    status: req.query.status as string | undefined,
    dateFrom: req.query.dateFrom as string | undefined,
    dateTo: req.query.dateTo as string | undefined,
    limit: 10000, // no pagination — fetch all
  });

  const settlements = result.settlements;

  const csvRows = [
    [
      "Collected Date",
      "Next Date (Expected Payout)",
      "Courier(s)",
      "Total Orders",
      "COD Amount",
      "Remittable Amount",
      "Status",
      "Credited At",
      "Bank Settled At",
    ],
    ...settlements.map((s) => {
      const collectedDate =
        s.collectedDateStr ||
        (s.orders?.[0]?.collectedAt
          ? new Date(s.orders[0].collectedAt).toISOString().slice(0, 10)
          : "");
      return [
        collectedDate,
        s.settlementDate,
        (s.couriers || []).join(" | "),
        String(s.ordersCount),
        (s.codAmount ?? s.codCollected ?? 0).toFixed(2),
        s.remittableAmount.toFixed(2),
        s.status,
        s.creditedAt ? new Date(s.creditedAt).toISOString().slice(0, 10) : "",
        s.bankSettledAt ? new Date(s.bankSettledAt).toISOString().slice(0, 10) : "",
      ];
    }),
  ];

  const csv = csvRows.map((row) => row.join(",")).join("\n");

  res.setHeader("Content-Type", "text/csv");
  res.setHeader("Content-Disposition", "attachment; filename=cod-settlements.csv");
  res.send(csv);
}


// ── Seller: export single remittance receipt ──

export async function handleExportSingleRemittance(req: Request, res: Response) {

  const result = await listRemittances({
    userId: req.userId!,
  });

  const remittance = result.remittances.find(
    (r) => r._id.toString() === req.params.id,
  );

  if (!remittance) {
    res.status(404).json({ error: "Remittance not found" });
    return;
  }

  const receipt = {
    orderNumber: remittance.orderNumber,
    awbNumber: remittance.awbNumber,
    courierPartner: remittance.courierPartner,
    codAmount: remittance.codAmount,
    remittableAmount: remittance.remittableAmount,
    status: remittance.status,
    collectedAt: remittance.collectedAt,
    creditedAt: remittance.creditedAt,
    walletTransactionId: remittance.walletTransactionId?.toString(),
    bankSettledAt: remittance.bankSettledAt,
    bankSettledAmount: remittance.bankSettledAmount,
    utrNumber: remittance.utrNumber,
  };

  res.json(receipt);
}
