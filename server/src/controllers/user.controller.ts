import type { Request, Response } from "express";
import { listUsers, getUserById, toggleUserActive, updateUserPlan, updateUserCodPayoutCycle, getUserSummary } from "../services/user.js";
import { PickupAddress } from "../models/PickupAddress.js";
import { parseQuery, QType } from "../utils/parseQuery.js";
import { recordAudit } from "../utils/auditLog.js";
import { PERMISSIONS } from "../config/permissions.js";
import { listSellerCourierAccess, setSellerCourierEnabled } from "../services/courierPriority.js";
import logger from "../config/logger.js";

export async function handleListUsers(req: Request, res: Response) {
  const { search, page, limit, onboardingComplete, isVerified, isActive, plan, kycStatus, sortField, sortOrder } = parseQuery(req, {
    search: QType.STRING,
    page: QType.NUMBER,
    limit: QType.NUMBER,
    onboardingComplete: QType.BOOLEAN,
    isVerified: QType.BOOLEAN,
    isActive: QType.BOOLEAN,
    plan: QType.STRING,
    kycStatus: QType.STRING,
    sortField: QType.STRING,
    sortOrder: QType.STRING,
  });

  const scope = req.adminScope!;
  const result = await listUsers({
    search,
    onboardingComplete,
    isVerified,
    isActive,
    plan,
    kycStatus,
    page,
    limit,
    sortField,
    sortOrder: sortOrder as "asc" | "desc" | undefined,
    scopeSellerIds: scope.canAccessAllSellers ? undefined : scope.assignedSellerIds,
  });
  res.json(result);
}

export async function handleGetUser(req: Request, res: Response) {
  req.adminScope!.assertCanAccessSeller(req.params.id);
  const user = await getUserById(req.params.id);
  res.json({ user });
}

export async function handleToggleUserActive(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.SELLER_TOGGLE_ACTIVE);
  req.adminScope!.assertCanAccessSeller(req.params.id);
  const doc = await toggleUserActive(req.params.id);
  recordAudit(req, {
    action: PERMISSIONS.SELLER_TOGGLE_ACTIVE,
    targetType: "User",
    targetId: req.params.id,
    sellerId: req.params.id,
    metadata: { isActive: doc.isActive },
  });
  res.json({ message: `User ${doc.isActive ? "activated" : "deactivated"}` });
}

export async function handleUpdateUserPlan(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.SELLER_UPDATE_PLAN);
  req.adminScope!.assertCanAccessSeller(req.params.id);
  const doc = await updateUserPlan(req.params.id, req.body.plan);
  recordAudit(req, {
    action: PERMISSIONS.SELLER_UPDATE_PLAN,
    targetType: "User",
    targetId: req.params.id,
    sellerId: req.params.id,
    metadata: { plan: doc.plan },
  });
  res.json({ message: `User plan updated to ${doc.plan}` });
}

export async function handleUpdateUserCodPayoutCycle(req: Request, res: Response) {
  req.adminScope!.requirePermission(PERMISSIONS.SELLER_UPDATE_PLAN);
  req.adminScope!.assertCanAccessSeller(req.params.id);
  const doc = await updateUserCodPayoutCycle(req.params.id, req.body.cycleId);
  recordAudit(req, {
    action: PERMISSIONS.SELLER_UPDATE_PLAN,
    targetType: "User",
    targetId: req.params.id,
    sellerId: req.params.id,
    metadata: { codPayoutCycleId: doc.codPayoutCycleId?.toString() ?? null },
  });
  res.json({ message: "User COD payout cycle updated" });
}

export async function handleGetUserSummary(req: Request, res: Response) {
  req.adminScope!.assertCanAccessSeller(req.params.id);
  const summary = await getUserSummary(req.params.id);
  res.json(summary);
}

export async function handleGetUserPickupAddresses(req: Request, res: Response) {
  req.adminScope!.assertCanAccessSeller(req.params.id);
  const addresses = await PickupAddress.find({ userId: req.params.id })
    .sort({ isPrimary: -1, createdAt: -1 })
    .lean();
  res.json({ addresses });
}

// ── Per-seller courier on/off ──

interface SellerCourierToggleBody {
  enabled: boolean;
}

export const handleGetSellerCouriers = async (req: Request, res: Response): Promise<void> => {
  try {
    req.adminScope!.assertCanAccessSeller(req.params.id);
    const couriers = await listSellerCourierAccess(req.params.id);
    res.status(200).json({ success: true, message: "Seller couriers fetched", data: { couriers } });
  } catch (error) {
    logger.error(`[Users] Get seller couriers failed: sellerId=${req.params.id} ${error instanceof Error ? error.message : "Unknown error"}`);
    throw error;
  }
};

export const handleToggleSellerCourier = async (req: Request, res: Response): Promise<void> => {
  try {
    req.adminScope!.requirePermission(PERMISSIONS.SELLER_MANAGE_COURIERS);
    req.adminScope!.assertCanAccessSeller(req.params.id);

    const { enabled } = req.body as SellerCourierToggleBody;
    const { courierName } = await setSellerCourierEnabled({
      sellerId: req.params.id,
      courierId: req.params.courierId,
      enabled,
    });

    recordAudit(req, {
      action: PERMISSIONS.SELLER_MANAGE_COURIERS,
      targetType: "User",
      targetId: req.params.id,
      sellerId: req.params.id,
      metadata: { courierId: req.params.courierId, courierName, enabled },
    });

    res.status(200).json({
      success: true,
      message: `${courierName} ${enabled ? "enabled" : "disabled"} for this seller`,
      data: { courierId: req.params.courierId, enabled },
    });
  } catch (error) {
    logger.error(`[Users] Toggle seller courier failed: sellerId=${req.params.id} courierId=${req.params.courierId} ${error instanceof Error ? error.message : "Unknown error"}`);
    throw error;
  }
};
