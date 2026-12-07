import type { Request, Response } from "express";
import {
  getSellerPricing,
  upsertSellerPricing,
  importSellerPricing,
  deleteSellerPricing,
  toggleSellerPricing,
  sellerPricingExists,
} from "../services/sellerPricing.js";
import { recordAudit } from "../utils/auditLog.js";
import { PERMISSIONS, type PermissionKey } from "../config/permissions.js";

function auditPricingChange(req: Request, action: PermissionKey, metadata: Record<string, unknown>) {
  recordAudit(req, {
    action,
    targetType: "User",
    targetId: req.params.userId,
    sellerId: req.params.userId,
    metadata,
  });
}

/** Checks each permission and that the seller is in the staff admin's scope. */
function assertCanManagePricing(req: Request, ...permissions: PermissionKey[]) {
  for (const permission of permissions) req.adminScope!.requirePermission(permission);
  req.adminScope!.assertCanAccessSeller(req.params.userId);
}

export async function handleGetSellerPricing(req: Request, res: Response) {
  assertCanManagePricing(req, PERMISSIONS.SELLER_PRICING_VIEW);
  const result = await getSellerPricing(req.params.userId);
  res.json(result);
}

export async function handleUpsertSellerPricing(req: Request, res: Response) {
  // Saving over a courier that already has rates is an edit, otherwise an add.
  const isEdit = await sellerPricingExists(req.params.userId, req.body.courierId);
  const action = isEdit ? PERMISSIONS.SELLER_PRICING_UPDATE : PERMISSIONS.SELLER_PRICING_CREATE;
  assertCanManagePricing(req, action);
  const doc = await upsertSellerPricing(req.params.userId, req.body);
  auditPricingChange(req, action, { customPricing: "saved", courierId: doc.courier.toString() });
  res.json({
    message: "Custom pricing saved",
    pricing: { id: doc._id, courier: doc.courier },
  });
}

export async function handleImportSellerPricing(req: Request, res: Response) {
  // An import adds new couriers and overwrites existing ones, so it needs both.
  assertCanManagePricing(req, PERMISSIONS.SELLER_PRICING_CREATE, PERMISSIONS.SELLER_PRICING_UPDATE);
  const result = await importSellerPricing(req.params.userId, req.body.rows);
  if (result.errors.length > 0) {
    res.status(400).json({
      error: `CSV has ${result.errors.length} error(s). Nothing was imported.`,
      rowErrors: result.errors,
    });
    return;
  }
  auditPricingChange(req, PERMISSIONS.SELLER_PRICING_CREATE, { customPricing: "imported", couriers: result.saved });
  res.json({
    message: `Custom pricing imported for ${result.saved} courier(s)`,
    saved: result.saved,
  });
}

export async function handleToggleSellerPricing(req: Request, res: Response) {
  assertCanManagePricing(req, PERMISSIONS.SELLER_PRICING_TOGGLE);
  const doc = await toggleSellerPricing(req.params.userId, req.params.pricingId);
  auditPricingChange(req, PERMISSIONS.SELLER_PRICING_TOGGLE, {
    customPricing: "toggled",
    courierId: doc.courier.toString(),
    isActive: doc.isActive,
  });
  res.json({
    message: doc.isActive ? "Courier enabled for this seller" : "Courier disabled for this seller",
    pricing: { id: doc._id, isActive: doc.isActive },
  });
}

export async function handleDeleteSellerPricing(req: Request, res: Response) {
  assertCanManagePricing(req, PERMISSIONS.SELLER_PRICING_DELETE);
  await deleteSellerPricing(req.params.userId, req.params.pricingId);
  auditPricingChange(req, PERMISSIONS.SELLER_PRICING_DELETE, { customPricing: "deleted", pricingId: req.params.pricingId });
  res.json({ message: "Custom pricing deleted" });
}
