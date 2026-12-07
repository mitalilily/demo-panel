import type { Request, Response } from "express";
import {
  getCourierPrioritySetting,
  saveCourierPrioritySetting,
} from "../services/courierPriority.js";

export async function handleGetCourierPriority(req: Request, res: Response) {
  const result = await getCourierPrioritySetting(req.userId!);
  res.json(result);
}

export async function handleUpdateCourierPriority(req: Request, res: Response) {
  const result = await saveCourierPrioritySetting({
    userId: req.userId!,
    mode: req.body.mode,
    courierOrder: req.body.courierOrder,
    disabledCouriers: req.body.disabledCouriers,
    manualAllocation: req.body.manualAllocation,
  });
  res.json({ message: "Courier priority saved", ...result });
}
