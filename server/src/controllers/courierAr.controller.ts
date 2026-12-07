import type { Request, Response } from "express";
import multer from "multer";
import { PERMISSIONS } from "../config/permissions.js";
import { parseQuery, QType } from "../utils/parseQuery.js";
import {
  processCourierArCsv,
  listCourierArBatches,
  getCourierArBatch,
  listCourierArEntries,
  resolveArEntry,
  deleteCourierArBatch,
  getCourierArStats,
} from "../services/courierAr.js";

const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10 MB

const XLSX_MIMES = new Set([
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", // .xlsx
  "application/vnd.ms-excel", // .xls
]);

export const csvUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_SIZE },
  fileFilter: (_req, file, cb) => {
    const ok =
      file.mimetype === "text/csv" ||
      XLSX_MIMES.has(file.mimetype) ||
      file.originalname.endsWith(".csv") ||
      file.originalname.endsWith(".xlsx") ||
      file.originalname.endsWith(".xls");
    if (ok) cb(null, true);
    else cb(new Error("Only CSV or Excel (.xlsx / .xls) files are allowed"));
  },
});

export async function handleGetCourierArStats(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.COURIER_AR_MANAGE);
  const scopeSellerIds = req.adminScope?.assignedSellerIds?.map(String);

  const { dateFrom, dateTo } = parseQuery(req, {
    dateFrom: QType.STRING,
    dateTo: QType.STRING,
  });

  const stats = await getCourierArStats({
    scopeSellerIds: scopeSellerIds?.length ? scopeSellerIds : undefined,
    dateFrom: dateFrom ? new Date(dateFrom) : undefined,
    dateTo: dateTo ? new Date(dateTo) : undefined,
  });
  res.json({ stats });
}

export async function handleUploadCourierAr(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.COURIER_AR_MANAGE);

  const file = req.file;
  if (!file) {
    res.status(400).json({ error: "No file uploaded" });
    return;
  }

  const { courierSlug, batchLabel } = req.body as { courierSlug?: string; batchLabel?: string };
  if (!courierSlug?.trim()) {
    res.status(400).json({ error: "courierSlug is required" });
    return;
  }
  if (!batchLabel?.trim()) {
    res.status(400).json({ error: "batchLabel is required" });
    return;
  }

  const { batchId } = await processCourierArCsv({
    buffer: file.buffer,
    fileName: file.originalname,
    courierSlug: courierSlug.trim(),
    batchLabel: batchLabel.trim(),
    uploadedBy: req.adminScope!.adminId,
  });

  res.status(201).json({ message: "Upload received and processing", batchId });
}

export async function handleListCourierArBatches(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.COURIER_AR_MANAGE);

  const { page, limit, courierSlug } = parseQuery(req, {
    page: QType.NUMBER,
    limit: QType.NUMBER,
    courierSlug: QType.STRING,
  });

  const result = await listCourierArBatches({ page, limit, courierSlug });
  res.json(result);
}

export async function handleGetCourierArBatch(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.COURIER_AR_MANAGE);
  const result = await getCourierArBatch(req.params.id);
  res.json(result);
}

export async function handleListCourierArEntries(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.COURIER_AR_MANAGE);

  const { page, limit, matchStatus, remittanceStatus } = parseQuery(req, {
    page: QType.NUMBER,
    limit: QType.NUMBER,
    matchStatus: QType.STRING,
    remittanceStatus: QType.STRING,
  });

  const result = await listCourierArEntries({
    batchId: req.params.id,
    matchStatus,
    remittanceStatus,
    page,
    limit,
  });

  res.json(result);
}

export async function handleResolveArEntry(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.COURIER_AR_MANAGE);
  const { notes } = req.body as { notes?: string };
  const entry = await resolveArEntry(req.params.entryId, req.adminScope!.adminId, notes ?? "");
  res.json({ message: "Entry resolved", entry });
}

export async function handleDeleteCourierArBatch(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.COURIER_AR_MANAGE);
  await deleteCourierArBatch(req.params.id);
  res.json({ message: "Batch deleted" });
}
