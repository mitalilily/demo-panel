import type { Request, Response } from "express";
import {
  acceptWeightDiscrepancy,
  disputeWeightDiscrepancy,
  getWeightAuditSettings,
  listWeightDiscrepancies,
  updateWeightAuditSettings,
  weightDiscrepanciesToCsv,
} from "../services/weightDiscrepancy.js";
import { parseQuery, parseSortParams, QType } from "../utils/parseQuery.js";

const SORT_FIELDS = ["createdAt", "declaredWeightKg", "chargedWeightKg", "differenceKg", "extraCharge", "status"];

export async function handleListSellerWeightDiscrepancies(req: Request, res: Response) {
  const { search, status, hasDispute, dateFrom, dateTo, page, limit } = parseQuery(req, {
    search: QType.STRING,
    status: QType.STRING,
    hasDispute: QType.BOOLEAN,
    dateFrom: QType.STRING,
    dateTo: QType.STRING,
    page: QType.NUMBER,
    limit: QType.NUMBER,
  });
  const sort = parseSortParams(req, SORT_FIELDS);
  const result = await listWeightDiscrepancies({
    userId: req.userId!,
    search,
    status: status as any,
    hasDispute,
    dateFrom,
    dateTo,
    page,
    limit,
    sort,
  });
  res.json(result);
}

export async function handleSellerWeightStats(req: Request, res: Response) {
  const result = await listWeightDiscrepancies({ userId: req.userId!, limit: 1 });
  res.json(result.stats);
}

export async function handleGetWeightAuditSettings(req: Request, res: Response) {
  const settings = await getWeightAuditSettings(req.userId!);
  res.json(settings);
}

export async function handleUpdateWeightAuditSettings(req: Request, res: Response) {
  const settings = await updateWeightAuditSettings(req.userId!, req.body);
  res.json({ message: "Settings saved", settings });
}

export async function handleAcceptWeightDiscrepancy(req: Request, res: Response) {
  const discrepancy = await acceptWeightDiscrepancy(req.params.id, req.userId!);
  res.json({ message: "Weight discrepancy accepted", discrepancy });
}

export async function handleDisputeWeightDiscrepancy(req: Request, res: Response) {
  const discrepancy = await disputeWeightDiscrepancy(req.params.id, req.userId!, {
    reason: req.body.reason,
    comment: req.body.comment,
  });
  res.json({ message: "Dispute submitted", discrepancy });
}

export async function handleExportSellerWeightDiscrepancies(req: Request, res: Response) {
  const { search, status, hasDispute, dateFrom, dateTo } = parseQuery(req, {
    search: QType.STRING,
    status: QType.STRING,
    hasDispute: QType.BOOLEAN,
    dateFrom: QType.STRING,
    dateTo: QType.STRING,
  });
  const result = await listWeightDiscrepancies({
    userId: req.userId!,
    search,
    status: status as any,
    hasDispute,
    dateFrom,
    dateTo,
    page: 1,
    limit: 10000,
  });
  res.setHeader("Content-Type", "text/csv");
  res.setHeader("Content-Disposition", "attachment; filename=weight-discrepancies.csv");
  res.send(weightDiscrepanciesToCsv(result.discrepancies));
}
