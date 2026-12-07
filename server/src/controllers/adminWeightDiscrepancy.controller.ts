import type { Request, Response } from "express";
import { WeightDiscrepancy } from "../models/WeightDiscrepancy.js";
import {
  createManualWeightDiscrepancy,
  listWeightDiscrepancies,
  updateWeightDiscrepancyStatus,
  weightDiscrepanciesToCsv,
} from "../services/weightDiscrepancy.js";
import { parseQuery, parseSortParams, QType } from "../utils/parseQuery.js";

const SORT_FIELDS = ["createdAt", "declaredWeightKg", "chargedWeightKg", "differenceKg", "extraCharge", "status"];

export async function handleAdminListWeightDiscrepancies(req: Request, res: Response) {
  const { search, status, hasDispute, userId, dateFrom, dateTo, page, limit } = parseQuery(req, {
    search: QType.STRING,
    status: QType.STRING,
    hasDispute: QType.BOOLEAN,
    userId: QType.STRING,
    dateFrom: QType.STRING,
    dateTo: QType.STRING,
    page: QType.NUMBER,
    limit: QType.NUMBER,
  });

  if (userId) req.adminScope!.assertCanAccessSeller(userId);
  const scope = req.adminScope!;
  const result = await listWeightDiscrepancies({
    userId,
    search,
    status: status as any,
    hasDispute,
    dateFrom,
    dateTo,
    page,
    limit,
    sort: parseSortParams(req, SORT_FIELDS),
    scopeSellerIds: scope.canAccessAllSellers ? undefined : scope.scopedSellerIds,
  });
  res.json(result);
}

export async function handleAdminWeightStats(req: Request, res: Response) {
  const scope = req.adminScope!;
  const result = await listWeightDiscrepancies({
    limit: 1,
    scopeSellerIds: scope.canAccessAllSellers ? undefined : scope.scopedSellerIds,
  });
  res.json(result.stats);
}

export async function handleCreateManualWeightDiscrepancy(req: Request, res: Response) {
  const scope = req.adminScope!;
  const discrepancy = await createManualWeightDiscrepancy({
    orderRef: req.body.orderRef,
    chargedWeightKg: Number(req.body.chargedWeightKg),
    extraCharge: Number(req.body.extraCharge),
    priority: req.body.priority,
    adminNotes: req.body.adminNotes,
    adminId: req.actorId ?? req.userId!,
    scopeSellerIds: scope.canAccessAllSellers ? undefined : scope.scopedSellerIds,
  });
  res.locals.discrepancy = discrepancy;
  res.status(201).json({ message: "Weight discrepancy added", discrepancy });
}

function parseCsvLine(line: string): string[] {
  const values: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];
    const next = line[i + 1];
    if (char === '"' && inQuotes && next === '"') {
      current += '"';
      i += 1;
      continue;
    }
    if (char === '"') {
      inQuotes = !inQuotes;
      continue;
    }
    if (char === "," && !inQuotes) {
      values.push(current.trim());
      current = "";
      continue;
    }
    current += char;
  }

  values.push(current.trim());
  return values;
}

function normalizeCsvKey(key: string): string {
  return key.trim().toLowerCase().replace(/^\*/, "").replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
}

function csvValue(row: Record<string, string>, keys: string[]): string {
  for (const key of keys) {
    const value = row[normalizeCsvKey(key)];
    if (value !== undefined && value !== "") return value;
  }
  return "";
}

function csvEscape(value: unknown): string {
  return `"${String(value ?? "").replace(/"/g, '""')}"`;
}

export async function handleImportAdminWeightDiscrepancies(req: Request, res: Response) {
  const file = req.file;
  if (!file) {
    res.status(400).json({ message: "CSV file is required" });
    return;
  }

  const text = file.buffer.toString("utf8").replace(/^\uFEFF/, "");
  const lines = text.split(/\r?\n/).filter((line) => line.trim().length > 0);
  if (lines.length < 2) {
    res.status(400).json({ message: "CSV must include a header row and at least one data row" });
    return;
  }

  const headers = parseCsvLine(lines[0]).map(normalizeCsvKey);
  const results: Array<{ row: number; orderRef: string; status: "created" | "failed"; message: string; discrepancyId?: string }> = [];
  const scope = req.adminScope!;

  for (const [index, line] of lines.slice(1).entries()) {
    const rowNumber = index + 2;
    const cells = parseCsvLine(line);
    const row = headers.reduce<Record<string, string>>((acc, header, cellIndex) => {
      acc[header] = cells[cellIndex]?.trim() ?? "";
      return acc;
    }, {});

    const orderRef = csvValue(row, ["order_ref", "order_number", "order_id", "awb", "awb_number"]);
    const chargedWeightKg = Number(csvValue(row, ["charged_weight_kg", "charged_weight", "actual_weight_kg"]));
    const extraCharge = Number(csvValue(row, ["extra_charge", "amount", "charge"]));
    const priorityRaw = csvValue(row, ["priority"]).toLowerCase();
    const priority = ["low", "medium", "high"].includes(priorityRaw) ? priorityRaw as "low" | "medium" | "high" : undefined;
    const adminNotes = csvValue(row, ["admin_notes", "notes", "remark", "remarks"]);

    if (!orderRef) {
      results.push({ row: rowNumber, orderRef, status: "failed", message: "order_ref is required" });
      continue;
    }
    if (!Number.isFinite(chargedWeightKg) || chargedWeightKg <= 0) {
      results.push({ row: rowNumber, orderRef, status: "failed", message: "charged_weight_kg must be greater than 0" });
      continue;
    }
    if (!Number.isFinite(extraCharge) || extraCharge < 0) {
      results.push({ row: rowNumber, orderRef, status: "failed", message: "extra_charge must be 0 or greater" });
      continue;
    }

    try {
      const discrepancy = await createManualWeightDiscrepancy({
        orderRef,
        chargedWeightKg,
        extraCharge,
        priority,
        adminNotes,
        adminId: req.actorId ?? req.userId!,
        scopeSellerIds: scope.canAccessAllSellers ? undefined : scope.scopedSellerIds,
      });
      results.push({
        row: rowNumber,
        orderRef,
        status: "created",
        message: "Created",
        discrepancyId: discrepancy._id.toString(),
      });
    } catch (err) {
      results.push({
        row: rowNumber,
        orderRef,
        status: "failed",
        message: err instanceof Error ? err.message : "Could not create discrepancy",
      });
    }
  }

  const createdCount = results.filter((item) => item.status === "created").length;
  const failedCount = results.length - createdCount;
  res.json({
    message: `${createdCount} discrepancy record(s) imported${failedCount ? `, ${failedCount} failed` : ""}`,
    totalRows: results.length,
    createdCount,
    failedCount,
    results,
  });
}

export async function handleWeightDiscrepancyImportTemplate(_req: Request, res: Response) {
  const headers = ["*order_ref", "*charged_weight_kg", "*extra_charge", "priority", "admin_notes"];
  const sampleRows = [
    ["DP-ORDER-001", "1.25", "42", "medium", "Courier charged higher weight"],
    ["123456789012", "2.00", "85", "high", "AWB reference is also accepted"],
  ];
  const csv = [headers, ...sampleRows]
    .map((row) => row.map(csvEscape).join(","))
    .join("\n");

  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", 'attachment; filename="weight-discrepancy-import-template.csv"');
  res.send(csv);
}

export async function handleUpdateAdminWeightDiscrepancyStatus(req: Request, res: Response) {
  const existing = await WeightDiscrepancy.findById(req.params.id).select("userId").lean();
  if (!existing) {
    res.status(404).json({ message: "Weight discrepancy not found" });
    return;
  }
  req.adminScope!.assertCanAccessSeller(existing.userId.toString());
  const discrepancy = await updateWeightDiscrepancyStatus(req.params.id, req.body.status, req.body.adminNotes);
  res.json({ message: "Weight discrepancy updated", discrepancy });
}

export async function handleExportAdminWeightDiscrepancies(req: Request, res: Response) {
  const { search, status, hasDispute, userId, dateFrom, dateTo } = parseQuery(req, {
    search: QType.STRING,
    status: QType.STRING,
    hasDispute: QType.BOOLEAN,
    userId: QType.STRING,
    dateFrom: QType.STRING,
    dateTo: QType.STRING,
  });

  if (userId) req.adminScope!.assertCanAccessSeller(userId);
  const scope = req.adminScope!;
  const result = await listWeightDiscrepancies({
    userId,
    search,
    status: status as any,
    hasDispute,
    dateFrom,
    dateTo,
    page: 1,
    limit: 10000,
    scopeSellerIds: scope.canAccessAllSellers ? undefined : scope.scopedSellerIds,
  });
  res.setHeader("Content-Type", "text/csv");
  res.setHeader("Content-Disposition", "attachment; filename=weight-discrepancies.csv");
  res.send(weightDiscrepanciesToCsv(result.discrepancies));
}
