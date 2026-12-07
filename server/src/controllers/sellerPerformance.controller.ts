import type { Request, Response } from "express";
import { getSellerPerformanceReport, getSellerTopProducts } from "../services/sellerPerformance.js";
import { parseQuery, QType } from "../utils/parseQuery.js";

// ── Seller Performance (superadmin only: shipments, delivery/NDR/RTO rates, wallet/COD/advance health — never revenue or profit, that's Seller P&L's job) ──

function periodParams(req: Request) {
  return parseQuery(req, { month: QType.STRING, from: QType.STRING, to: QType.STRING });
}

export async function handleGetSellerPerformance(req: Request, res: Response) {
  res.json(await getSellerPerformanceReport(periodParams(req)));
}

export async function handleGetSellerTopProducts(req: Request, res: Response) {
  res.json(await getSellerTopProducts(req.params.userId, periodParams(req)));
}
