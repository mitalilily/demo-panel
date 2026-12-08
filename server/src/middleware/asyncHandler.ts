import type { Request, Response } from "express";
import { AppError } from "../utils/AppError.js";
import logger from "../config/logger.js";

type AsyncController = (req: any, res: Response) => Promise<any>;

export function asyncHandler(fn: AsyncController) {
  return async (req: Request, res: Response) => {
    try {
      await fn(req, res);
    } catch (err) {
      const databaseError = err as { code?: number; name?: string };
      if (databaseError?.code === 11000) { res.status(409).json({ error: "A record with this reference already exists" }); return; }
      if (["ValidationError", "CastError"].includes(databaseError?.name || "")) { res.status(400).json({ error: "One or more fields are invalid" }); return; }
      if (err instanceof AppError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      logger.error(`${req.method} ${req.path} failed`, err);
      res.status(500).json({ error: "Internal server error" });
    }
  };
}
