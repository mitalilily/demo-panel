import type { Request, Response, NextFunction } from "express";
import { KycDocument, KycStatus } from "../models/KycDocument.js";
import logger from "../config/logger.js";

/**
 * Middleware that checks if the authenticated user has a verified KYC.
 * Must be placed AFTER requireAuth (needs req.userId).
 */
export function requireKyc(requiredStatus: KycStatus = KycStatus.VERIFIED) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const kyc = await KycDocument.findOne(
        { userId: req.userId },
        { status: 1 },
      ).lean();

      const currentStatus = kyc?.status ?? KycStatus.NOT_STARTED;

      if (currentStatus !== requiredStatus) {
        logger.warn(
          `[RequireKyc] Blocked ${req.method} ${req.path} — userId=${req.userId} kycStatus=${currentStatus} required=${requiredStatus}`,
        );
        res.status(403).json({
          error: "KYC verification required for this action",
          kycStatus: currentStatus,
        });
        return;
      }

      next();
    } catch (err) {
      logger.error("[RequireKyc] Error checking KYC status", err);
      res.status(500).json({ error: "Internal server error" });
    }
  };
}
