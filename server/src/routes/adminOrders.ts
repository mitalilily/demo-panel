import { Router, type Request, type Response } from "express";
import { param, body, query } from "express-validator";
import { handleAdminListOrders, handleAdminGetOrderById } from "../controllers/adminOrder.controller.js";
import { requireAdminAuth } from "../middleware/auth.js";
import { attachAdminScope } from "../middleware/adminScope.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import { validate } from "../middleware/validate.js";
import { parseSortParams } from "../utils/parseQuery.js";
import { updateOrderStatus, getValidTransitions } from "../services/manualStatusUpdate.js";
import { listNdrOrders, recordNdr, takeNdrAction } from "../services/ndrService.js";
import { listRtoOrders, updateManualRto } from "../services/rtoService.js";
import { cancelOrder } from "../services/orderCancellation.js";
import { TrackingEvent } from "../models/TrackingEvent.js";
import { NdrEvent } from "../models/NdrEvent.js";
import { RtoEvent } from "../models/RtoEvent.js";
import { recordAudit } from "../utils/auditLog.js";
import { PERMISSIONS } from "../config/permissions.js";

const router = Router();

router.use(requireAdminAuth);
router.use(attachAdminScope);

// ── Orders CRUD ──
router.get(
  "/",
  [
    query("dateFrom").optional().matches(/^\d{4}-\d{2}-\d{2}$/).bail().isISO8601({ strict: true })
      .withMessage("`dateFrom` must be a valid date in YYYY-MM-DD format"),
    query("dateTo").optional().matches(/^\d{4}-\d{2}-\d{2}$/).bail().isISO8601({ strict: true })
      .withMessage("`dateTo` must be a valid date in YYYY-MM-DD format")
      .bail()
      .custom((dateTo: string, { req }) => {
        const dateFrom = req.query?.dateFrom;
        if (typeof dateFrom === "string" && dateTo < dateFrom) throw new Error("`dateTo` must be on or after `dateFrom`");
        return true;
      }),
  ],
  validate,
  asyncHandler(handleAdminListOrders),
);
router.get(
  "/:id",
  [param("id").isMongoId().withMessage("Invalid order ID")],
  validate,
  asyncHandler(handleAdminGetOrderById),
);

// ── Manual Status Update ──

/** PATCH /admin/orders/:id/status — Update order status (admin) */
router.patch(
  "/:id/status",
  [
    param("id").isMongoId().withMessage("Invalid order ID"),
    body("status").isString().notEmpty().withMessage("Status is required"),
  ],
  validate,
  asyncHandler(async (req: Request, res: Response) => {
    req.adminScope!.requirePermission(PERMISSIONS.ORDER_UPDATE_STATUS);
    const { Order } = await import("../models/Order.js");
    const existing = await Order.findById(req.params.id).select("userId status").lean();
    if (!existing) { res.status(404).json({ message: "Order not found" }); return; }
    req.adminScope!.assertCanAccessSeller(existing.userId.toString());

    const order = await updateOrderStatus({
      orderId: req.params.id,
      status: req.body.status,
      remarks: req.body.remarks,
      location: req.body.location,
      ndrReason: req.body.ndrReason,
      ndrNextAction: req.body.ndrNextAction,
      rtoPhase: req.body.rtoPhase,
      rtoCharges: req.body.rtoCharges,
      codAmount: req.body.codAmount,
    });
    recordAudit(req, {
      action: PERMISSIONS.ORDER_UPDATE_STATUS,
      targetType: "Order",
      targetId: req.params.id,
      sellerId: existing.userId,
      metadata: { from: existing.status, to: req.body.status, remarks: req.body.remarks },
    });
    res.json({ message: "Status updated", order });
  }),
);

/** GET /admin/orders/:id/transitions — Get valid status transitions */
router.get(
  "/:id/transitions",
  [param("id").isMongoId().withMessage("Invalid order ID")],
  validate,
  asyncHandler(async (req: Request, res: Response) => {
    const { Order } = await import("../models/Order.js");
    const order = await Order.findById(req.params.id).select("status userId").lean();
    if (!order) { res.status(404).json({ message: "Order not found" }); return; }
    req.adminScope!.assertCanAccessSeller(order.userId.toString());
    const transitions = getValidTransitions(order.status as any);
    res.json({ currentStatus: order.status, validTransitions: transitions });
  }),
);

/** POST /admin/orders/:id/cancel — Cancel order (admin) */
router.post(
  "/:id/cancel",
  [param("id").isMongoId().withMessage("Invalid order ID")],
  validate,
  asyncHandler(async (req: Request, res: Response) => {
    req.adminScope!.requirePermission(PERMISSIONS.ORDER_CANCEL);
    const { Order } = await import("../models/Order.js");
    const order = await Order.findById(req.params.id).select("userId").lean();
    if (!order) { res.status(404).json({ message: "Order not found" }); return; }
    req.adminScope!.assertCanAccessSeller(order.userId.toString());
    const result = await cancelOrder(req.params.id, order.userId.toString(), req.body.reason);
    recordAudit(req, {
      action: PERMISSIONS.ORDER_CANCEL,
      targetType: "Order",
      targetId: req.params.id,
      sellerId: order.userId,
      metadata: { reason: req.body.reason, outcome: result.outcome },
    });
    res.json(result);
  }),
);

// ── Tracking ──

/** GET /admin/orders/:id/tracking — Get tracking history */
router.get(
  "/:id/tracking",
  [param("id").isMongoId().withMessage("Invalid order ID")],
  validate,
  asyncHandler(async (req: Request, res: Response) => {
    const { Order } = await import("../models/Order.js");
    const order = await Order.findById(req.params.id).select("userId").lean();
    if (!order) { res.status(404).json({ message: "Order not found" }); return; }
    req.adminScope!.assertCanAccessSeller(order.userId.toString());
    const events = await TrackingEvent.find({ orderId: req.params.id })
      .sort({ createdAt: -1 })
      .lean();
    res.json(events);
  }),
);

// ── NDR Management ──

/** GET /admin/orders/ndr/list — List all NDR orders */
router.get(
  "/ndr/list",
  asyncHandler(async (req: Request, res: Response) => {
    const { page, limit, search, category, courier, payment, dateFrom, dateTo, pending } = req.query;
    const sort = parseSortParams(req, ["createdAt", "ndrAttemptedAt", "orderAmount", "ndrAttemptCount"], "ndrAttemptedAt");
    const scope = req.adminScope!;
    const result = await listNdrOrders({
      page: page ? Number(page) : undefined,
      limit: limit ? Number(limit) : undefined,
      search: search as string,
      category: category as string,
      courier: courier as string,
      payment: payment as string,
      dateFrom: dateFrom as string,
      dateTo: dateTo as string,
      pending: pending as string,
      scopeSellerIds: scope.canAccessAllSellers ? undefined : scope.scopedSellerIds,
      sort,
    });
    res.json(result);
  }),
);

/** GET /admin/orders/:id/ndr-events — Get NDR events for an order */
router.get(
  "/:id/ndr-events",
  [param("id").isMongoId().withMessage("Invalid order ID")],
  validate,
  asyncHandler(async (req: Request, res: Response) => {
    const { Order } = await import("../models/Order.js");
    const order = await Order.findById(req.params.id).select("userId").lean();
    if (!order) { res.status(404).json({ message: "Order not found" }); return; }
    req.adminScope!.assertCanAccessSeller(order.userId.toString());
    const events = await NdrEvent.find({ orderId: req.params.id })
      .sort({ createdAt: -1 })
      .lean();
    res.json(events);
  }),
);

/** POST /admin/orders/:id/ndr — Record NDR event */
router.post(
  "/:id/ndr",
  [
    param("id").isMongoId().withMessage("Invalid order ID"),
    body("reason").isString().notEmpty().withMessage("Reason is required"),
  ],
  validate,
  asyncHandler(async (req: Request, res: Response) => {
    req.adminScope!.requirePermission(PERMISSIONS.ORDER_MANAGE_NDR);
    const { Order } = await import("../models/Order.js");
    const order = await Order.findById(req.params.id).select("userId").lean();
    if (!order) { res.status(404).json({ message: "Order not found" }); return; }
    req.adminScope!.assertCanAccessSeller(order.userId.toString());
    await recordNdr({
      orderId: req.params.id,
      userId: order.userId.toString(),
      reason: req.body.reason,
      remarks: req.body.remarks,
      location: req.body.location,
      attemptDate: req.body.attemptDate,
      nextAction: req.body.nextAction,
      source: "admin",
    });
    recordAudit(req, {
      action: PERMISSIONS.ORDER_MANAGE_NDR,
      targetType: "Order",
      targetId: req.params.id,
      sellerId: order.userId,
      metadata: { event: "record", reason: req.body.reason, remarks: req.body.remarks },
    });
    res.json({ message: "NDR recorded" });
  }),
);

/** POST /admin/orders/:id/ndr-action — Take action on NDR */
router.post(
  "/:id/ndr-action",
  [
    param("id").isMongoId().withMessage("Invalid order ID"),
    body("action").isIn(["reattempt", "rto", "reschedule"]).withMessage("Invalid action"),
    body("instructions").optional().isString().withMessage("instructions must be a string"),
    body("links").optional().isArray().withMessage("links must be an array"),
    body("links.*").optional().isString().withMessage("links must contain strings"),
  ],
  validate,
  asyncHandler(async (req: Request, res: Response) => {
    req.adminScope!.requirePermission(PERMISSIONS.ORDER_MANAGE_NDR);
    const { Order } = await import("../models/Order.js");
    const order = await Order.findById(req.params.id).select("userId").lean();
    if (!order) { res.status(404).json({ message: "Order not found" }); return; }
    req.adminScope!.assertCanAccessSeller(order.userId.toString());
    await takeNdrAction({
      orderId: req.params.id,
      action: req.body.action,
      remarks: req.body.remarks,
      rescheduledDate: req.body.rescheduledDate,
      updatedPhone: req.body.updatedPhone,
      updatedAddress: req.body.updatedAddress,
      instructions: req.body.instructions,
      links: req.body.links,
    });
    recordAudit(req, {
      action: PERMISSIONS.ORDER_MANAGE_NDR,
      targetType: "Order",
      targetId: req.params.id,
      sellerId: order.userId,
      metadata: { event: "action", action: req.body.action, remarks: req.body.remarks },
    });
    res.json({ message: `NDR action "${req.body.action}" taken` });
  }),
);

// ── RTO Management ──

/** GET /admin/orders/rto/list — List all RTO orders */
router.get(
  "/rto/list",
  asyncHandler(async (req: Request, res: Response) => {
    const { page, limit, search, rtoPhase } = req.query;
    const sort = parseSortParams(req, ["createdAt", "updatedAt", "orderAmount"], "updatedAt");
    const scope = req.adminScope!;
    const result = await listRtoOrders({
      page: page ? Number(page) : undefined,
      limit: limit ? Number(limit) : undefined,
      search: search as string,
      rtoPhase: rtoPhase as any,
      scopeSellerIds: scope.canAccessAllSellers ? undefined : scope.scopedSellerIds,
      sort,
    });
    res.json(result);
  }),
);

/** GET /admin/orders/:id/rto-events — Get RTO events for an order */
router.get(
  "/:id/rto-events",
  [param("id").isMongoId().withMessage("Invalid order ID")],
  validate,
  asyncHandler(async (req: Request, res: Response) => {
    const { Order } = await import("../models/Order.js");
    const order = await Order.findById(req.params.id).select("userId").lean();
    if (!order) { res.status(404).json({ message: "Order not found" }); return; }
    req.adminScope!.assertCanAccessSeller(order.userId.toString());
    const events = await RtoEvent.find({ orderId: req.params.id })
      .sort({ createdAt: -1 })
      .lean();
    res.json(events);
  }),
);

/** POST /admin/orders/:id/refund — Debit order amount from seller wallet as buyer refund */
router.post(
  "/:id/refund",
  [
    param("id").isMongoId().withMessage("Invalid order ID"),
    body("amount").isFloat({ gt: 0 }).withMessage("Amount must be a positive number"),
    body("reason").isString().trim().notEmpty().withMessage("Reason is required"),
  ],
  validate,
  asyncHandler(async (req: Request, res: Response) => {
    req.adminScope!.requirePermission(PERMISSIONS.WALLET_ADJUST);
    const { Order } = await import("../models/Order.js");
    const { adjustWallet } = await import("../services/wallet.js");
    const { TransactionType } = await import("../models/WalletTransaction.js");

    const order = await Order.findById(req.params.id).select("userId orderId orderAmount rate isRefunded").lean();
    if (!order) { res.status(404).json({ message: "Order not found" }); return; }
    req.adminScope!.assertCanAccessSeller(order.userId.toString());

    if (order.isRefunded) {
      res.status(400).json({ message: "This order has already been refunded" });
      return;
    }

    const { wallet, transaction } = await adjustWallet({
      userId: order.userId.toString(),
      type: TransactionType.DEBIT,
      amount: Number(req.body.amount),
      reason: `Refunded`,
      notes: req.body.reason,
      adminId: req.actorId!,
      ref: order.orderId,
    });

    await Order.findByIdAndUpdate(req.params.id, {
      isRefunded: true,
      refundedAt: new Date(),
    });

    recordAudit(req, {
      action: PERMISSIONS.WALLET_ADJUST,
      targetType: "Order",
      targetId: req.params.id,
      sellerId: order.userId,
      metadata: { event: "refund", amount: req.body.amount, reason: req.body.reason, transactionId: transaction._id },
    });

    res.json({ message: "Refund processed. Amount debited from seller wallet.", wallet, transaction });
  }),
);

/** POST /admin/orders/:id/rto — Update RTO phase (manual couriers) */
router.post(
  "/:id/rto",
  [
    param("id").isMongoId().withMessage("Invalid order ID"),
    body("phase").isIn(["initiated", "in_transit", "delivered"]).withMessage("Invalid RTO phase"),
  ],
  validate,
  asyncHandler(async (req: Request, res: Response) => {
    req.adminScope!.requirePermission(PERMISSIONS.ORDER_MANAGE_RTO);
    const { Order } = await import("../models/Order.js");
    const order = await Order.findById(req.params.id).select("userId").lean();
    if (!order) { res.status(404).json({ message: "Order not found" }); return; }
    req.adminScope!.assertCanAccessSeller(order.userId.toString());
    await updateManualRto({
      orderId: req.params.id,
      phase: req.body.phase,
      remarks: req.body.remarks,
      rtoCharges: req.body.rtoCharges,
    });
    recordAudit(req, {
      action: PERMISSIONS.ORDER_MANAGE_RTO,
      targetType: "Order",
      targetId: req.params.id,
      sellerId: order.userId,
      metadata: { phase: req.body.phase, remarks: req.body.remarks, rtoCharges: req.body.rtoCharges },
    });
    res.json({ message: `RTO phase updated to "${req.body.phase}"` });
  }),
);

export default router;
