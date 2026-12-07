import type { Request } from "express";
import mongoose from "mongoose";
import {
  AdminAuditLog,
  type AuditTargetType,
} from "../models/AdminAuditLog.js";
import { User } from "../models/User.js";
import logger from "../config/logger.js";

export interface RecordAuditInput {
  action: string; // permission key (e.g. "wallet.adjust") or "staff.*" / "presets.*"
  targetType: AuditTargetType;
  targetId: mongoose.Types.ObjectId | string;
  sellerId?: mongoose.Types.ObjectId | string | null;
  /** Optional override — defaults to looking up the seller name by `sellerId`. */
  sellerName?: string | null;
  metadata?: Record<string, unknown>;
}

/**
 * Append a row to the admin audit log. Fire-and-forget — failures are logged
 * but never block the caller's response.
 *
 * Pass the request so the helper can pull actor info and IP/UA off it.
 * Routes must run `attachAdminScope` before calling this (it relies on
 * `req.adminScope`).
 */
export function recordAudit(req: Request, input: RecordAuditInput): void {
  const scope = req.adminScope;
  if (!scope) {
    logger.warn("[Audit] recordAudit called without req.adminScope — skipping");
    return;
  }

  const targetId =
    typeof input.targetId === "string"
      ? new mongoose.Types.ObjectId(input.targetId)
      : input.targetId;

  const sellerId = input.sellerId
    ? typeof input.sellerId === "string"
      ? new mongoose.Types.ObjectId(input.sellerId)
      : input.sellerId
    : null;

  void (async () => {
    let sellerName = input.sellerName ?? null;
    if (sellerId && sellerName === undefined) {
      const seller = await User.findById(sellerId)
        .select("businessName name email")
        .lean();
      sellerName =
        seller?.businessName ?? seller?.name ?? seller?.email ?? null;
    }

    try {
      await AdminAuditLog.create({
        actorAdminId: new mongoose.Types.ObjectId(scope.adminId),
        actorRole: scope.role,
        actorName: scope.adminName,
        action: input.action,
        targetType: input.targetType,
        targetId,
        sellerId,
        sellerName,
        metadata: input.metadata ?? {},
        ipAddress: req.ip,
        userAgent: req.headers["user-agent"],
      });
    } catch (err) {
      logger.error(
        `[Audit] Failed to record ${input.action} target=${input.targetType}:${targetId}`,
        err,
      );
    }
  })();
}
