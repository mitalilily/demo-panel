import type { Request, Response } from "express";
import mongoose, { type QueryFilter } from "mongoose";
import { AdminAuditLog, AUDIT_TARGET_TYPES, type AuditTargetType, type IAdminAuditLog } from "../models/AdminAuditLog.js";

const MAX_LIMIT = 200;

type AuditFilter = QueryFilter<IAdminAuditLog>;

function isAuditTargetType(value: string): value is AuditTargetType {
  return (AUDIT_TARGET_TYPES as readonly string[]).includes(value);
}

function buildFilter(req: Request, opts: { restrictToScope: boolean }): AuditFilter {
  const filter: AuditFilter = {};

  if (typeof req.query.actorAdminId === "string" && mongoose.isValidObjectId(req.query.actorAdminId)) {
    filter.actorAdminId = new mongoose.Types.ObjectId(req.query.actorAdminId);
  }

  if (typeof req.query.sellerId === "string" && mongoose.isValidObjectId(req.query.sellerId)) {
    filter.sellerId = new mongoose.Types.ObjectId(req.query.sellerId);
  } else if (opts.restrictToScope) {
    const scope = req.adminScope!;
    if (!scope.canAccessAllSellers) {
      filter.sellerId = { $in: scope.scopedSellerIds };
    }
  }

  if (typeof req.query.action === "string" && req.query.action.trim()) {
    const action = req.query.action.trim();
    // Allow prefix searches like "wallet." → matches "wallet.adjust", "wallet.view", etc.
    if (action.endsWith(".")) {
      filter.action = { $regex: `^${action.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, $options: "" };
    } else {
      filter.action = action;
    }
  }

  if (typeof req.query.targetType === "string" && req.query.targetType.trim()) {
    const targetType = req.query.targetType.trim();
    if (isAuditTargetType(targetType)) {
      filter.targetType = targetType;
    }
  }

  if (typeof req.query.from === "string" || typeof req.query.to === "string") {
    const created: { $gte?: Date; $lte?: Date } = {};
    if (typeof req.query.from === "string") {
      const d = new Date(req.query.from);
      if (!Number.isNaN(d.getTime())) created.$gte = d;
    }
    if (typeof req.query.to === "string") {
      const d = new Date(req.query.to);
      if (!Number.isNaN(d.getTime())) {
        d.setHours(23, 59, 59, 999);
        created.$lte = d;
      }
    }
    if (Object.keys(created).length > 0) filter.createdAt = created;
  }

  return filter;
}

/** GET /admin/audit-logs — global audit feed (superadmin only). */
export async function handleListAuditLogs(req: Request, res: Response) {
  const page = Number(req.query.page) || 1;
  const limit = Math.min(MAX_LIMIT, Number(req.query.limit) || 50);
  const skip = (page - 1) * limit;

  const filter = buildFilter(req, { restrictToScope: false });

  const [items, total] = await Promise.all([
    AdminAuditLog.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    AdminAuditLog.countDocuments(filter),
  ]);

  res.json({
    items,
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  });
}

/**
 * GET /admin/audit-logs/seller/:sellerId — audit feed for one seller.
 * Staff admins can read this if the seller is in their scope; superadmin sees
 * any seller's feed.
 */
export async function handleSellerAuditLogs(req: Request, res: Response) {
  const { sellerId } = req.params;
  if (!mongoose.isValidObjectId(sellerId)) {
    res.status(400).json({ error: "Invalid seller id" });
    return;
  }
  req.adminScope!.assertCanAccessSeller(sellerId);

  const page = Number(req.query.page) || 1;
  const limit = Math.min(MAX_LIMIT, Number(req.query.limit) || 50);
  const skip = (page - 1) * limit;

  const filter: AuditFilter = {
    sellerId: new mongoose.Types.ObjectId(sellerId),
  };

  if (typeof req.query.action === "string" && req.query.action.trim()) {
    const action = req.query.action.trim();
    if (action.endsWith(".")) {
      filter.action = { $regex: `^${action.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, $options: "" };
    } else {
      filter.action = action;
    }
  }

  const [items, total] = await Promise.all([
    AdminAuditLog.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    AdminAuditLog.countDocuments(filter),
  ]);

  res.json({
    items,
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  });
}
