import { Router } from "express";
import { validationResult } from "express-validator";
import { requireAdminAuth } from "../middleware/auth.js";
import { attachAdminScope } from "../middleware/adminScope.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import { createOrderValidation } from "../validators/order.validator.js";
import {
  ShipmentDraft,
  OperationalSetting,
} from "../models/AdminOperations.js";
import { KycDocument, KycStatus } from "../models/KycDocument.js";
import { PickupAddress } from "../models/PickupAddress.js";
import { Order } from "../models/Order.js";
import { User } from "../models/User.js";
import { PERMISSIONS } from "../config/permissions.js";
import { AppError } from "../utils/AppError.js";
import { objectId, assertSeller } from "../services/adminOperations.js";
import { fetchAvailableCouriers } from "../services/courierAvailability.js";
import { fetchB2bAvailableCouriers } from "../services/b2bRateCalculation.js";
import { resolveSellerPricingSource } from "../services/sellerPricing.js";
import {
  createOrder,
  CourierRejectionError,
  type CreateOrderInput,
} from "../services/orderCreation.js";
import { recordAudit } from "../utils/auditLog.js";
import {
  getBulkOrderLabels,
  getOrderInvoice,
  generateManifest,
} from "../services/documents/index.js";
import { PDFDocument } from "pdf-lib";
import { pagination, scopedFilter } from "./adminOperations.js";

const router = Router();
router.use((req, _res, next) =>
  next(
    req.path.startsWith("/orders/draft") ||
      req.path === "/orders/ship-drafts" ||
      req.path === "/orders/documents" ||
      req.path === "/booking/presets"
      ? undefined
      : "router",
  ),
);
router.use(requireAdminAuth, attachAdminScope);
const fields = [
  "orderId",
  "orderDate",
  "orderType",
  "shipmentFlow",
  "paymentType",
  "buyerName",
  "buyerPhone",
  "buyerEmail",
  "address",
  "address2",
  "city",
  "state",
  "pincode",
  "weight",
  "length",
  "breadth",
  "height",
  "products",
  "orderAmount",
  "codAmount",
  "pickupAddressId",
  "preferredPickupDate",
  "preferredPickupTime",
  "companyName",
  "companyGst",
  "packages",
  "invoices",
];
async function validateDraft(input: any, userId: string) {
  const payload: any = Object.fromEntries(
    fields
      .filter((key) => input[key] !== undefined)
      .map((key) => [key, input[key]]),
  );
  payload.shipmentFlow ||= "forward";
  payload.codAmount = payload.paymentType === "prepaid" ? 0 : payload.codAmount;
  const temp: any = {
    body: {
      ...payload,
      courierId: "000000000000000000000001",
      chargeableWeight: Math.max(1, Number(payload.weight) || 1),
      rate: {
        forward: 0,
        rto: 0,
        codCharges: 0,
        otherCharges: 0,
        freightCharge: 0,
        totalCharge: 0,
        zone: "A",
      },
    },
  };
  for (const chain of createOrderValidation) await chain.run(temp);
  const result = validationResult(temp);
  if (!result.isEmpty())
    throw new AppError(
      400,
      result
        .array()
        .map((error) => error.msg)
        .slice(0, 5)
        .join("; "),
    );
  if (
    !(await PickupAddress.exists({
      _id: payload.pickupAddressId,
      userId,
      isActive: true,
    }))
  )
    throw new AppError(
      400,
      "Select an active warehouse belonging to this seller",
    );
  return payload;
}
async function draftQuotes(draft: any) {
  const payload = draft.payload,
    userId = String(draft.userId);
  const warehouse = await PickupAddress.findOne({
    _id: payload.pickupAddressId,
    userId,
    isActive: true,
  }).lean();
  if (!warehouse) throw new AppError(400, "Warehouse is no longer active");
  const source = await resolveSellerPricingSource(userId);
  if (payload.orderType === "B2B") {
    const packages = payload.packages.flatMap((box: any) =>
      Array.from({ length: Math.min(100, box.quantity || 1) }, () => box),
    );
    const quotes = await fetchB2bAvailableCouriers({
      origin: warehouse.pincode,
      destination: payload.pincode,
      packages,
      paymentType: payload.paymentType,
      orderAmount: payload.orderAmount,
      userId,
      plan: source.custom ? "basic" : source.plan,
    });
    return quotes.map((quote) => ({
      ...quote,
      chargeableWeight: Math.ceil(quote.billableWeight * 1000),
      chargesBreakdown: {
        baseFreight: quote.rate.baseFreight,
        overheads: quote.rate.overheads,
        total: quote.rate.total,
      },
      rate: {
        forward: quote.rate.baseFreight,
        rto: quote.rate.rtoRate,
        codCharges: 0,
        otherCharges: Math.max(0, quote.rate.total - quote.rate.baseFreight),
        freightCharge: quote.rate.baseFreight,
        totalCharge: quote.rate.total,
        zone: `${quote.zone.originCode}-${quote.zone.destinationCode}`,
      },
    }));
  }
  const quotes = await fetchAvailableCouriers({
    origin: warehouse.pincode,
    destination: payload.pincode,
    weight: payload.weight,
    length: payload.length,
    breadth: payload.breadth,
    height: payload.height,
    paymentType: payload.paymentType,
    orderAmount: payload.orderAmount,
    orderType: "B2C",
    shipmentFlow: payload.shipmentFlow,
    plan: source.plan,
    customPricingUserId: source.custom ? userId : undefined,
    userId,
  });
  return quotes.map((quote) => ({
    ...quote,
    rate: { ...quote.rate, zone: quote.zone.code },
  }));
}
router.get(
  "/orders/drafts",
  asyncHandler(async (req, res) => {
    req.adminScope!.requirePermission(PERMISSIONS.ORDER_BOOK);
    const { page, limit } = pagination(req),
      filter = scopedFilter(req);
    const [rows, total] = await Promise.all([
      ShipmentDraft.find(filter)
        .populate("userId", "firstName lastName email")
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      ShipmentDraft.countDocuments(filter),
    ]);
    res.json({ rows, pagination: { page, limit, total } });
  }),
);
router.get(
  "/orders/drafts/:id",
  asyncHandler(async (req, res) => {
    req.adminScope!.requirePermission(PERMISSIONS.ORDER_BOOK);
    const row = await ShipmentDraft.findById(objectId(req.params.id)).lean();
    if (!row) throw new AppError(404, "Draft not found");
    req.adminScope!.assertCanAccessSeller(row.userId);
    res.json({ row });
  }),
);
router.post(
  "/orders/drafts",
  asyncHandler(async (req, res) => {
    req.adminScope!.requirePermission(PERMISSIONS.ORDER_BOOK);
    const userId = await assertSeller(req.body.userId);
    req.adminScope!.assertCanAccessSeller(userId);
    const payload = await validateDraft(req.body, String(userId));
    const row = await ShipmentDraft.create({
      userId,
      createdBy: req.userId,
      payload,
    });
    recordAudit(req, {
      action: "drafts.create",
      targetType: "ShipmentDraft",
      targetId: row._id,
      sellerId: userId,
    });
    res.status(201).json({ row });
  }),
);
router.put(
  "/orders/drafts/:id",
  asyncHandler(async (req, res) => {
    req.adminScope!.requirePermission(PERMISSIONS.ORDER_BOOK);
    const draft = await ShipmentDraft.findById(objectId(req.params.id));
    if (!draft) throw new AppError(404, "Draft not found");
    req.adminScope!.assertCanAccessSeller(draft.userId);
    if (!["draft", "failed"].includes(draft.status))
      throw new AppError(
        409,
        "This draft is already being booked or has been booked",
      );
    const payload = await validateDraft(req.body, String(draft.userId));
    const row = await ShipmentDraft.findOneAndUpdate(
      { _id: draft._id, status: draft.status, updatedAt: draft.updatedAt },
      { $set: { payload, status: "draft", error: "" } },
      { new: true },
    );
    if (!row) throw new AppError(409, "Draft changed; reload before saving");
    recordAudit(req, {
      action: "drafts.update",
      targetType: "ShipmentDraft",
      targetId: row._id,
      sellerId: row.userId,
    });
    res.json({ row });
  }),
);
router.post(
  "/orders/draft-rates",
  asyncHandler(async (req, res) => {
    req.adminScope!.requirePermission(PERMISSIONS.ORDER_BOOK);
    const draft = await ShipmentDraft.findById(
      objectId(req.body.draftId),
    ).lean();
    if (!draft) throw new AppError(404, "Draft not found");
    req.adminScope!.assertCanAccessSeller(draft.userId);
    const quotes = await draftQuotes(draft);
    res.json({ quotes });
  }),
);
router.post(
  "/orders/ship-drafts",
  asyncHandler(async (req, res) => {
    req.adminScope!.requirePermission(PERMISSIONS.ORDER_BOOK);
    if (
      !Array.isArray(req.body.selections) ||
      !req.body.selections.length ||
      req.body.selections.length > 50
    )
      throw new AppError(400, "Select 1–50 drafts with courier quotes");
    // Authorize the entire batch before initiating any external booking.
    const drafts = [];
    for (const selected of req.body.selections) {
      const draft = await ShipmentDraft.findById(objectId(selected.draftId));
      if (!draft) throw new AppError(404, "Draft not found");
      req.adminScope!.assertCanAccessSeller(draft.userId);
      if (
        !(await KycDocument.exists({
          userId: draft.userId,
          status: KycStatus.VERIFIED,
        }))
      )
        throw new AppError(403, "Seller KYC must be verified before booking");
      await assertSeller(String(draft.userId));
      if (await User.exists({ _id: draft.userId, isDemoData: true }))
        throw new AppError(
          409,
          "Sample seller accounts cannot create live shipments",
        );
      drafts.push({ draft, selected });
    }
    const results = [];
    for (const { draft, selected } of drafts) {
      try {
        if (draft.status === "booked") {
          results.push({
            draftId: draft._id,
            success: true,
            orderId: draft.orderId,
          });
          continue;
        }
        const quotes = await draftQuotes(draft),
          quote: any = quotes.find((q) => q.courierId === selected.courierId);
        if (
          !quote ||
          typeof selected.totalCharge !== "number" ||
          Math.abs(quote.rate.totalCharge - selected.totalCharge) > 0.01
        )
          throw new AppError(409, "Courier quote changed; check rates again");
        const claim = await ShipmentDraft.findOneAndUpdate(
          { _id: draft._id, status: "draft", updatedAt: draft.updatedAt },
          { $set: { status: "booking", error: "" } },
          { new: true },
        );
        if (!claim)
          throw new AppError(
            409,
            "Draft already booked, being processed or changed",
          );
        try {
          const order = await createOrder({
            ...draft.payload,
            userId: String(draft.userId),
            orderId: draft.payload.orderId || `DP-DRAFT-${draft._id}`,
            courierId: quote.courierId,
            chargeableWeight: quote.chargeableWeight,
            rate: quote.rate,
            chargesBreakdown: quote.chargesBreakdown,
          } as CreateOrderInput);
          await ShipmentDraft.updateOne(
            { _id: draft._id },
            { $set: { status: "booked", orderId: order._id } },
          );
          recordAudit(req, {
            action: "drafts.book",
            targetType: "Order",
            targetId: order._id,
            sellerId: draft.userId,
          });
          results.push({
            draftId: draft._id,
            success: true,
            orderId: order._id,
            awb: order.awb,
          });
        } catch (error) {
          const safeToRetry = error instanceof CourierRejectionError;
          await ShipmentDraft.updateOne(
            { _id: draft._id },
            {
              $set: {
                status: safeToRetry ? "failed" : "booking",
                error: safeToRetry
                  ? (error as Error).message
                  : "Booking outcome needs review. Check courier records before retrying to avoid a duplicate shipment.",
              },
            },
          );
          throw error;
        }
      } catch (error) {
        results.push({
          draftId: draft._id,
          success: false,
          error: (error as Error).message,
        });
      }
    }
    res.json({ results });
  }),
);
router.get(
  "/booking/presets",
  asyncHandler(async (_req, res) => {
    const setting = await OperationalSetting.findOne({
      kind: "dimensions",
    }).lean();
    res.json({ rows: setting?.value?.rows || [] });
  }),
);
router.post(
  "/orders/documents",
  asyncHandler(async (req, res) => {
    if (
      !Array.isArray(req.body.orderIds) ||
      !req.body.orderIds.length ||
      req.body.orderIds.length > 100
    )
      throw new AppError(400, "Select 1–100 shipments");
    if (!["labels", "invoices", "manifest"].includes(req.body.type))
      throw new AppError(400, "Unknown document type");
    const ids = [...new Set(req.body.orderIds as string[])].map((id) =>
      objectId(id),
    );
    const orders = await Order.find({ _id: { $in: ids } });
    if (orders.length !== ids.length)
      throw new AppError(404, "Shipment not found");
    for (const order of orders)
      req.adminScope!.assertCanAccessSeller(order.userId);
    if (new Set(orders.map((order) => String(order.userId))).size !== 1)
      throw new AppError(400, "Select shipments from one seller");
    let buffer: Buffer;
    if (req.body.type === "labels")
      buffer = (
        await getBulkOrderLabels(
          orders.map((order) => String(order._id)),
          String(orders[0].userId),
        )
      ).buffer;
    else if (req.body.type === "manifest")
      buffer = (
        await generateManifest(
          orders.map((order) => String(order._id)),
          String(orders[0].userId),
        )
      ).buffer;
    else {
      const merged = await PDFDocument.create();
      for (const order of orders) {
        const source = await PDFDocument.load(
          (await getOrderInvoice(order)).buffer,
        );
        for (const page of await merged.copyPages(
          source,
          source.getPageIndices(),
        ))
          merged.addPage(page);
      }
      buffer = Buffer.from(await merged.save());
    }
    res.type("pdf").attachment(`demo-panel-${req.body.type}.pdf`).send(buffer);
  }),
);
export default router;
