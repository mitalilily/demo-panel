import type { Request, Response } from "express";
import {
  listCouriers,
  createCourier,
  deleteCourier,
  toggleCourier,
} from "../services/courier.js";
import { recordAudit } from "../utils/auditLog.js";

export async function handleListCouriers(req: Request, res: Response) {
  const serviceProvider = req.query.serviceProvider as string | undefined;
  const courierType = req.query.courierType as string | undefined;
  const businessType = req.query.businessType as string | undefined;
  const isEnabled = req.query.isEnabled === "true" ? true : req.query.isEnabled === "false" ? false : undefined;
  const page = req.query.page ? Number(req.query.page) : undefined;
  const limit = req.query.limit ? Number(req.query.limit) : undefined;
  const result = await listCouriers({ serviceProvider, courierType, businessType, isEnabled, page, limit });
  res.json(result);
}

export async function handleCreateCourier(req: Request, res: Response) {
  const doc = await createCourier(req.body);
  res.status(201).json({
    message: "Courier created",
    courier: { id: doc._id, name: doc.name, serviceProvider: doc.serviceProvider },
  });
}

export async function handleDeleteCourier(req: Request, res: Response) {
  await deleteCourier(req.params.id);
  res.json({ message: "Courier deleted" });
}

export async function handleToggleCourier(req: Request, res: Response) {
  const doc = await toggleCourier(req.params.id);
  // Global switch — affects every seller, so keep a trail of who flipped it
  recordAudit(req, {
    action: "courier.toggle",
    targetType: "Courier",
    targetId: req.params.id,
    metadata: { courierName: doc.name, serviceProvider: doc.serviceProvider, isEnabled: doc.isEnabled },
  });
  res.json({ message: `Courier ${doc.isEnabled ? "enabled" : "disabled"}` });
}
