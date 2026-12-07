import type { Request, Response } from "express";
import { getSellerPnlReport, getSellerPnlDetail, getNotCostedOrders } from "../services/sellerPnl.js";
import { parseQuery, QType } from "../utils/parseQuery.js";

// ── Seller P&L (superadmin only: built on confidential courier costs) ──

function periodParams(req: Request) {
  return parseQuery(req, { month: QType.STRING, from: QType.STRING, to: QType.STRING });
}

export async function handleGetSellerPnl(req: Request, res: Response) {
  res.json(await getSellerPnlReport(periodParams(req)));
}

export async function handleGetNotCostedOrders(req: Request, res: Response) {
  const { userId, ...period } = parseQuery(req, { month: QType.STRING, from: QType.STRING, to: QType.STRING, userId: QType.STRING });
  res.json(await getNotCostedOrders(period, userId));
}

export async function handleGetSellerPnlDetail(req: Request, res: Response) {
  res.json(await getSellerPnlDetail(req.params.userId, periodParams(req)));
}
