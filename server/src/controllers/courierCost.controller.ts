import type { Request, Response } from "express";
import { CourierCostConfig } from "../models/CourierCostConfig.js";
import { loadCourierCostsFromDb } from "../config/courierCost.js";
import { AppError } from "../utils/AppError.js";

export async function handleListCourierCosts(_req: Request, res: Response) {
  const docs = await CourierCostConfig.find({}).sort({ serviceProvider: 1 }).lean();
  res.json({ success: true, data: docs });
}

export async function handleGetCourierCost(req: Request, res: Response) {
  const doc = await CourierCostConfig.findOne({
    serviceProvider: req.params.serviceProvider.toLowerCase(),
  }).lean();
  if (!doc) throw new AppError(404, "No cost config found for this service provider");
  res.json({ success: true, data: doc });
}

export async function handleUpsertCourierCost(req: Request, res: Response) {
  const serviceProvider = req.params.serviceProvider.toLowerCase();
  const { slabs, cod, gstPercent } = req.body as {
    slabs: Array<{ maxGrams: number; forward: number; rto: number }>;
    cod: { flat: number; percent: number };
    gstPercent?: number;
  };

  const sorted = [...slabs].sort((a, b) => a.maxGrams - b.maxGrams);

  const doc = await CourierCostConfig.findOneAndUpdate(
    { serviceProvider },
    { $set: { serviceProvider, slabs: sorted, cod, gstPercent: gstPercent ?? 18, updatedBy: req.actorId } },
    { upsert: true, new: true, runValidators: true },
  ).lean();

  await loadCourierCostsFromDb();

  res.json({ success: true, message: "Courier cost config saved", data: doc });
}

export async function handleDeleteCourierCost(req: Request, res: Response) {
  const serviceProvider = req.params.serviceProvider.toLowerCase();
  const deleted = await CourierCostConfig.findOneAndDelete({ serviceProvider });
  if (!deleted) throw new AppError(404, "No cost config found for this service provider");

  await loadCourierCostsFromDb();

  res.json({ success: true, message: "Courier cost config deleted (env fallback will apply)" });
}
