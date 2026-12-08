import { Router } from "express";
import { requireAdminAuth } from "../middleware/auth.js";
import { attachAdminScope } from "../middleware/adminScope.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import { PERMISSIONS } from "../config/permissions.js";
import { Webhook } from "../models/Webhook.js";
import { WebhookDelivery } from "../models/WebhookDelivery.js";
import { objectId, bool } from "../services/adminOperations.js";
import { queueWebhook } from "../services/webhookQueue.js";
import { pagination, scopedFilter } from "./adminOperations.js";
import { AppError } from "../utils/AppError.js";
import { recordAudit } from "../utils/auditLog.js";

const router = Router();
router.use(requireAdminAuth, attachAdminScope);
router.get(
  "/health",
  asyncHandler(async (req, res) => {
    req.adminScope!.requirePermission(PERMISSIONS.WEBHOOK_MANAGE);
    const counts = await WebhookDelivery.aggregate([
      { $match: scopedFilter(req) },
      { $group: { _id: "$status", count: { $sum: 1 } } },
    ]);
    res.json({
      counts: Object.fromEntries(counts.map((row) => [row._id, row.count])),
      activeEndpoints: await Webhook.countDocuments({
        ...req.adminScope!.scopeFilter(),
        isActive: true,
      }),
      maxAttempts: 5,
    });
  }),
);
for (const kind of ["deliveries", "endpoints"] as const)
  router.get(
    `/${kind}`,
    asyncHandler(async (req, res) => {
      req.adminScope!.requirePermission(PERMISSIONS.WEBHOOK_MANAGE);
      const { page, limit } = pagination(req),
        filter = scopedFilter(req);
      const model: any = kind === "deliveries" ? WebhookDelivery : Webhook;
      const [rows, total] = await Promise.all([
        model
          .find(filter)
          .select("-secret")
          .populate("userId", "firstName lastName email")
          .sort({ createdAt: -1 })
          .skip((page - 1) * limit)
          .limit(limit)
          .lean(),
        model.countDocuments(filter),
      ]);
      res.json({ rows, pagination: { page, limit, total } });
    }),
  );
router.patch(
  "/endpoints/:id",
  asyncHandler(async (req, res) => {
    req.adminScope!.requirePermission(PERMISSIONS.WEBHOOK_MANAGE);
    const row = await Webhook.findById(objectId(req.params.id));
    if (!row) throw new AppError(404, "Endpoint not found");
    req.adminScope!.assertCanAccessSeller(row.userId);
    row.isActive = bool(req.body.isActive);
    await row.save();
    recordAudit(req, {
      action: "webhooks.toggle",
      targetType: "Webhook",
      targetId: row._id,
      sellerId: row.userId,
      metadata: { isActive: row.isActive },
    });
    res.json({ success: true });
  }),
);
router.post(
  "/deliveries/:id/redeliver",
  asyncHandler(async (req, res) => {
    req.adminScope!.requirePermission(PERMISSIONS.WEBHOOK_MANAGE);
    const row = await WebhookDelivery.findById(objectId(req.params.id));
    if (!row) throw new AppError(404, "Delivery not found");
    req.adminScope!.assertCanAccessSeller(row.userId);
    if (row.status !== "failed")
      throw new AppError(409, "Only failed deliveries can be redelivered");
    const webhook = await Webhook.findOne({
      _id: row.webhookId,
      userId: row.userId,
      isActive: true,
    }).lean();
    if (!webhook)
      throw new AppError(409, "Enable the endpoint before redelivery");
    try {
      const queued = await queueWebhook(
        webhook,
        row.event,
        row.payload,
        String(row._id),
      );
      res.status(202).json({ deliveryId: queued._id });
    } catch (error: any) {
      if (error.code === 11000)
        throw new AppError(
          409,
          "A redelivery has already been queued; inspect that delivery",
        );
      throw error;
    }
    recordAudit(req, {
      action: "webhooks.redeliver",
      targetType: "Webhook",
      targetId: webhook._id,
      sellerId: row.userId,
    });
  }),
);
export default router;
