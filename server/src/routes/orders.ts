import { Router, type Request, type Response } from "express";
import { requireAuth } from "../middleware/auth.js";
import { requireKyc } from "../middleware/requireKyc.js";
import { validate } from "../middleware/validate.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import { parseSortParams } from "../utils/parseQuery.js";
import { createOrderValidation, bulkCreateB2COrdersValidation, bulkCreateB2BOrdersValidation, bulkManifestValidation, ndrActionValidation, bulkBatchIdParamValidation } from "../validators/order.validator.js";
import {
  handleCreateOrder,
  handleGetOrders,
  handleGetOrderById,
  handleBulkCreateB2COrders,
  handleBulkCreateB2BOrders,
  handleCreateBulkOrderBatch,
  handleGetBulkBatchStatus,
  handleListActiveBulkBatches,
  handleDownloadBulkBatchFailures,
  handleBulkManifest,
  handleBulkTemplate,
  handleExportOrders,
  handleRebookPendingOrder,
  handleBulkRebookPendingOrders,
  handleUploadInvoiceFile,
  handleBulkDeleteCancelledOrders,
} from "../controllers/order.controller.js";
import { handleGetLabel, handleGetInvoice, handleGenerateManifest, handleGetBulkLabels } from "../controllers/document.controller.js";
import { param, body } from "express-validator";
import { cancelOrder, cancelOrdersBulk } from "../services/orderCancellation.js";
import { cancelBulkOrderBatch } from "../services/bulkOrderBatch.js";
import { manifestOrders } from "../services/manifestService.js";
import { takeNdrAction } from "../services/ndrService.js";
import { listSellerNdr } from "../services/sellerNdr.js";
import { confirmNdrDelivery } from "../services/trackingPoller.js";
import { Order } from "../models/Order.js";
import { AppError } from "../utils/AppError.js";
import { listRtoOrders } from "../services/rtoService.js";
import { TrackingEvent } from "../models/TrackingEvent.js";
import logger from "../config/logger.js";
import multer from "multer";

const router = Router();
const invoiceUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});

router.post("/", requireAuth, requireKyc(), createOrderValidation, validate, asyncHandler(handleCreateOrder));
router.get("/", requireAuth, asyncHandler(handleGetOrders));
router.get("/export", requireAuth, asyncHandler(handleExportOrders));
router.post(
  "/invoice-files",
  requireAuth,
  requireKyc(),
  invoiceUpload.single("file"),
  asyncHandler(handleUploadInvoiceFile),
);

// ── Bulk B2C ──
router.get("/bulk-template", requireAuth, (req, res) => handleBulkTemplate(req, res));
router.post(
  "/bulk-create",
  requireAuth,
  requireKyc(),
  bulkCreateB2COrdersValidation,
  validate,
  asyncHandler(handleBulkCreateB2COrders),
);
router.post(
  "/bulk-create-b2b",
  requireAuth,
  requireKyc(),
  bulkCreateB2BOrdersValidation,
  validate,
  asyncHandler(handleBulkCreateB2BOrders),
);
router.post(
  "/bulk-manifest",
  requireAuth,
  bulkManifestValidation,
  validate,
  asyncHandler(handleBulkManifest),
);
router.post(
  "/bulk-upload-batch",
  requireAuth,
  requireKyc(),
  asyncHandler(handleCreateBulkOrderBatch),
);
router.get("/bulk-batches/active", requireAuth, asyncHandler(handleListActiveBulkBatches));
router.get(
  "/bulk-batch/:batchId/failed.csv",
  requireAuth,
  bulkBatchIdParamValidation,
  validate,
  asyncHandler(handleDownloadBulkBatchFailures),
);
router.get(
  "/bulk-batch/:batchId",
  requireAuth,
  asyncHandler(handleGetBulkBatchStatus),
);
router.post(
  "/bulk-batch/:batchId/cancel",
  requireAuth,
  bulkBatchIdParamValidation,
  validate,
  asyncHandler(async (req: Request, res: Response) => {
    const result = await cancelBulkOrderBatch(req.params.batchId, req.userId!);
    res.json({ success: true, ...result });
  }),
);

// Document endpoints
router.post("/manifest", requireAuth, asyncHandler(handleGenerateManifest));
router.post(
  "/labels/bulk",
  requireAuth,
  [
    body("orderIds").isArray({ min: 1, max: 500 }).withMessage("Select between 1 and 500 orders"),
    body("orderIds.*").isString().trim().notEmpty().withMessage("Invalid order ID"),
  ],
  validate,
  asyncHandler(handleGetBulkLabels),
);
router.post(
  "/rebook/bulk",
  requireAuth,
  requireKyc(),
  [
    body("assignments").isArray({ min: 1, max: 100 }).withMessage("Select between 1 and 100 orders"),
    body("assignments.*.orderId").isMongoId().withMessage("Invalid order ID"),
    body("assignments.*.courierId").isMongoId().withMessage("Valid courier ID is required"),
    body("assignments.*.chargeableWeight").optional().isFloat({ min: 1 }),
    body("assignments.*.rate").isObject().withMessage("Rate snapshot is required"),
    body("assignments.*.rate.forward").isFloat({ min: 0 }),
    body("assignments.*.rate.rto").isFloat({ min: 0 }),
    body("assignments.*.rate.codCharges").isFloat({ min: 0 }),
    body("assignments.*.rate.otherCharges").isFloat({ min: 0 }),
    body("assignments.*.rate.taxCharges").optional().isFloat({ min: 0 }),
    body("assignments.*.rate.freightCharge").isFloat({ min: 0 }),
    body("assignments.*.rate.totalCharge").isFloat({ min: 0 }),
    body("assignments.*.rate.zone").isString().trim().notEmpty(),
  ],
  validate,
  asyncHandler(handleBulkRebookPendingOrders),
);
router.post(
  "/:id/rebook",
  requireAuth,
  requireKyc(),
  [
    param("id").isMongoId().withMessage("Invalid order ID"),
    body("courierId").isMongoId().withMessage("Valid courier ID is required"),
    body("chargeableWeight").isFloat({ min: 1 }).withMessage("Chargeable weight is required"),
    body("rate").isObject().withMessage("Rate snapshot is required"),
    body("rate.forward").isFloat({ min: 0 }),
    body("rate.rto").isFloat({ min: 0 }),
    body("rate.codCharges").isFloat({ min: 0 }),
    body("rate.otherCharges").isFloat({ min: 0 }),
    body("rate.taxCharges").optional().isFloat({ min: 0 }),
    body("rate.freightCharge").isFloat({ min: 0 }),
    body("rate.totalCharge").isFloat({ min: 0 }),
    body("rate.zone").isString().trim().notEmpty(),
  ],
  validate,
  asyncHandler(handleRebookPendingOrder),
);
router.get("/:id/label", requireAuth, [param("id").isMongoId().withMessage("Invalid order ID")], validate, asyncHandler(handleGetLabel));
router.get("/:id/invoice", requireAuth, [param("id").isMongoId().withMessage("Invalid order ID")], validate, asyncHandler(handleGetInvoice));

// ── Order Lifecycle ──

/** POST /orders/manifest-orders — Manifest selected orders (generate docs + request pickup) */
router.post(
  "/manifest-orders",
  requireAuth,
  [body("orderIds").isArray({ min: 1 }).withMessage("orderIds must be a non-empty array")],
  validate,
  asyncHandler(async (req: Request, res: Response) => {
    const userId = req.userId!;
    const { orderIds } = req.body;
    const result = await manifestOrders(orderIds, userId);
    res.json(result);
  }),
);

/** POST /orders/:id/cancel — Cancel an order */
router.post(
  "/cancel/bulk",
  requireAuth,
  [
    body("orderIds").isArray({ min: 1, max: 500 }).withMessage("Select between 1 and 500 orders"),
    body("orderIds.*").isString().trim().notEmpty().withMessage("Invalid order ID"),
    body("reason").optional().isString().trim().isLength({ max: 500 }).withMessage("Reason is too long"),
  ],
  validate,
  asyncHandler(async (req: Request, res: Response) => {
    const result = await cancelOrdersBulk(req.body.orderIds, req.userId!, req.body.reason);
    res.json(result);
  }),
);

/** DELETE /orders/bulk-cancelled — Soft-delete cancelled orders (sets isDeleted=true, not removed from DB) */
router.delete(
  "/bulk-cancelled",
  requireAuth,
  [
    body("orderIds").isArray({ min: 1, max: 1000 }).withMessage("Select between 1 and 1000 orders to delete"),
    body("orderIds.*").isString().trim().notEmpty().withMessage("Invalid order ID"),
  ],
  validate,
  asyncHandler(handleBulkDeleteCancelledOrders),
);

router.post(
  "/:id/cancel",
  requireAuth,
  [param("id").isString().trim().notEmpty().withMessage("Invalid order ID")],
  validate,
  asyncHandler(async (req: Request, res: Response) => {
    const userId = req.userId!;
    const { reason } = req.body;
    const result = await cancelOrder(req.params.id, userId, reason);
    res.json(result);
  }),
);

/** GET /orders/:id/tracking — Get tracking history for an order */
router.get(
  "/:id/tracking",
  requireAuth,
  [param("id").isMongoId().withMessage("Invalid order ID")],
  validate,
  asyncHandler(async (req: Request, res: Response) => {
    const events = await TrackingEvent.find({ orderId: req.params.id })
      .sort({ createdAt: -1 })
      .lean();
    res.json(events);
  }),
);

// ── NDR (customer-facing) ──

/** GET /orders/ndr/list — List NDR orders for the logged-in user */
router.get(
  "/ndr/list",
  requireAuth,
  asyncHandler(async (req: Request, res: Response) => {
    const userId = req.userId!;
    logger.info(`listNdrOrders — userId: ${userId}`);
    const result = await listSellerNdr(userId, req.query);
    res.json(result);
  }),
);

/** POST /orders/:id/ndr-action — Take action on NDR (customer) */
router.post(
  "/:id/ndr-action",
  requireAuth,
  ndrActionValidation,
  validate,
  asyncHandler(async (req: Request, res: Response) => {
    await takeNdrAction({
      orderId: req.params.id,
      userId: req.userId!,
      action: req.body.action,
      remarks: req.body.remarks,
      rescheduledDate: req.body.rescheduledDate,
      updatedPhone: req.body.updatedPhone,
      updatedAddress: req.body.updatedAddress,
      instructions: req.body.instructions,
      links: req.body.links,
    });
    res.json({ message: `NDR action "${req.body.action}" taken` });
  }),
);

router.post("/:id/ndr-note", requireAuth,
  [param("id").isMongoId(), body("note").isString().trim().isLength({ min: 1, max: 1000 })], validate,
  asyncHandler(async (req: Request, res: Response) => {
    const order = await Order.findOneAndUpdate({ _id: req.params.id, userId: req.userId, status: "ndr" },
      { $push: { ndrNotes: { $each: [{ text: req.body.note, createdAt: new Date() }], $slice: -100 } } });
    if (!order) throw new AppError(404, "NDR order not found");
    res.json({ message: "Note saved" });
  }));

router.post("/:id/ndr-confirm-delivery", requireAuth, [param("id").isMongoId()], validate,
  asyncHandler(async (req: Request, res: Response) => {
    await confirmNdrDelivery(req.params.id, req.userId!);
    res.json({ message: "Delivery confirmed by courier" });
  }));

// ── RTO (customer-facing) ──

/** GET /orders/rto/list — List RTO orders for the logged-in user */
router.get(
  "/rto/list",
  requireAuth,
  asyncHandler(async (req: Request, res: Response) => {
    const userId = req.userId!;
    const { page, limit, search, rtoPhase } = req.query;
    const sort = parseSortParams(req, ["createdAt", "updatedAt", "orderAmount"], "updatedAt");
    const result = await listRtoOrders({
      userId,
      page: page ? Number(page) : undefined,
      limit: limit ? Number(limit) : undefined,
      search: search as string,
      rtoPhase: rtoPhase as any,
      sort,
    });
    res.json(result);
  }),
);

router.patch(
  "/:id",
  requireAuth,
  [
    param("id").isMongoId().withMessage("Invalid order ID"),
    body("paymentType").optional().isIn(["prepaid", "cod"]),
    body("shipmentFlow").optional().isIn(["forward", "reverse"]),
    body("buyerName").optional().isString().trim().notEmpty(),
    body("buyerPhone").optional().isString().trim().notEmpty(),
    body("buyerEmail").optional().isString().trim(),
    body("address").optional().isString().trim().notEmpty(),
    body("city").optional().isString().trim().notEmpty(),
    body("state").optional().isString().trim().notEmpty(),
    body("pincode").optional().isString().trim().notEmpty(),
    body("products").optional().isArray({ min: 1 }),
    body("weight").optional().isFloat({ min: 1 }),
    body("length").optional().isFloat({ min: 1 }),
    body("breadth").optional().isFloat({ min: 1 }),
    body("height").optional().isFloat({ min: 1 }),
    body("orderAmount").optional().isFloat({ min: 0 }),
    body("codAmount").optional().isFloat({ min: 0 }),
    body("companyName").optional().isString().trim(),
    body("companyGst").optional().isString().trim(),
    body("packages").optional().isArray({ min: 1 }),
    body("invoices").optional().isArray({ min: 1 }),
  ],
  validate,
  asyncHandler(async (req: Request, res: Response) => {
    const order = await Order.findOne({ _id: req.params.id, userId: req.userId });
    if (!order) throw new AppError(404, "Order not found");
    if (order.status !== "created") throw new AppError(400, "Only pending orders can be edited");

    const b = req.body;
    const update: Record<string, unknown> = {};

    if (b.paymentType !== undefined) update.paymentType = b.paymentType;
    if (b.shipmentFlow !== undefined) update.shipmentFlow = b.shipmentFlow;
    if (b.orderAmount !== undefined) update.orderAmount = b.orderAmount;
    if (b.codAmount !== undefined) update.codAmount = b.codAmount;
    if (b.products !== undefined) update.products = b.products;
    if (b.weight !== undefined) update.weight = b.weight;
    if (b.length !== undefined) update.length = b.length;
    if (b.breadth !== undefined) update.breadth = b.breadth;
    if (b.height !== undefined) update.height = b.height;
    if (b.companyName !== undefined) update.companyName = b.companyName;
    if (b.companyGst !== undefined) update.companyGst = b.companyGst;
    if (b.packages !== undefined) update.packages = b.packages;
    if (b.invoices !== undefined) update.invoices = b.invoices;

    if (b.buyerName !== undefined) update["deliveryAddress.contactName"] = b.buyerName;
    if (b.buyerPhone !== undefined) update["deliveryAddress.phone"] = b.buyerPhone;
    if ("buyerEmail" in b) update["deliveryAddress.email"] = b.buyerEmail || "";
    if (b.address !== undefined) update["deliveryAddress.addressLine1"] = b.address;
    if (b.city !== undefined) update["deliveryAddress.city"] = b.city;
    if (b.state !== undefined) update["deliveryAddress.state"] = b.state;
    if (b.pincode !== undefined) update["deliveryAddress.pincode"] = b.pincode;

    const updated = await Order.findByIdAndUpdate(
      req.params.id,
      { $set: update },
      { new: true, runValidators: true },
    ).lean();

    res.json({ order: updated });
  }),
);

router.get("/:id", requireAuth, [param("id").isMongoId().withMessage("Invalid order ID")], validate, asyncHandler(handleGetOrderById));

export default router;
