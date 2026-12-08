import { Router, type Request } from "express";
import type { Model } from "mongoose";
import { requireAdminAuth } from "../middleware/auth.js";
import { attachAdminScope } from "../middleware/adminScope.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import { PERMISSIONS } from "../config/permissions.js";
import { AppError } from "../utils/AppError.js";
import { recordAudit } from "../utils/auditLog.js";
import {
  operationModels,
  operationPayload,
  objectId,
  assertSeller,
  cleanText,
  reviewRecharge,
  dispatchPickup,
  type OperationResource,
} from "../services/adminOperations.js";
import { User } from "../models/User.js";
import { Courier } from "../models/Courier.js";
import { Order } from "../models/Order.js";
import { PickupAddress } from "../models/PickupAddress.js";
import { Recipient } from "../models/AdminOperations.js";
import { createAddress } from "../services/pickupAddress.js";

export function pagination(req: Request) {
  const page = Math.max(1, Math.min(100000, Number(req.query.page) || 1));
  const limit = Math.max(1, Math.min(100, Number(req.query.limit) || 25));
  return { page: Math.floor(page), limit: Math.floor(limit) };
}
export function scopedFilter(req: Request): Record<string, any> {
  const filter: Record<string, any> = { ...req.adminScope!.scopeFilter() };
  if (req.query.userId) {
    const userId = objectId(req.query.userId, "Seller");
    req.adminScope!.assertCanAccessSeller(userId);
    filter.userId = userId;
  }
  if (req.query.status)
    filter.status = cleanText(req.query.status, "Status", true, 40);
  if (req.query.from || req.query.to) {
    const dates: Record<string, Date> = {};
    for (const key of ["from", "to"] as const)
      if (req.query[key]) {
        const value = cleanText(req.query[key], "Date", true, 10);
        if (
          !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
          !Number.isFinite(Date.parse(value)) ||
          new Date(value).toISOString().slice(0, 10) !== value
        )
          throw new AppError(400, "Invalid date filter");
        dates[key === "from" ? "$gte" : "$lt"] = new Date(
          Date.parse(`${value}T00:00:00+05:30`) + (key === "to" ? 86400000 : 0),
        );
      }
    if (dates.$gte && dates.$lt && dates.$gte >= dates.$lt)
      throw new AppError(400, "Invalid date range");
    filter.createdAt = dates;
  }
  return filter;
}
export function literalSearch(value: unknown) {
  return cleanText(value, "Search", false, 100).replace(
    /[.*+?^${}()|[\]\\]/g,
    "\\$&",
  );
}

const router = Router();
router.use((req, _res, next) =>
  next(
    req.path.startsWith("/operations/") ||
      req.path === "/portal/booking-options"
      ? undefined
      : "router",
  ),
);
router.use(requireAdminAuth, attachAdminScope);
router.get(
  "/operations/options",
  asyncHandler(async (req, res) => {
    const sellerFilter = {
      role: "user",
      isActive: true,
      ...req.adminScope!.scopeFilter("_id"),
    };
    const search = literalSearch(req.query.search);
    const sellers = await User.find({
      ...sellerFilter,
      ...(search
        ? {
            $or: [
              { email: new RegExp(search, "i") },
              { firstName: new RegExp(search, "i") },
              { businessName: new RegExp(search, "i") },
            ],
          }
        : {}),
    })
      .select("firstName lastName name businessName email")
      .sort({ createdAt: -1 })
      .limit(100)
      .lean();
    res.json({
      sellers,
      couriers: await Courier.find({ isEnabled: true })
        .select("name serviceProvider")
        .sort({ name: 1 })
        .lean(),
    });
  }),
);
router.get(
  "/operations/pickups/options",
  asyncHandler(async (req, res) => {
    const userId = objectId(req.query.userId, "Seller");
    req.adminScope!.assertCanAccessSeller(userId);
    const warehouses = await PickupAddress.find({
      userId,
      isActive: true,
    }).lean();
    const orders = await Order.find({
      userId,
      status: "booked",
      awb: { $type: "string", $ne: "" },
    })
      .select("orderId awb courierId pickupAddressId")
      .sort({ createdAt: -1 })
      .limit(500)
      .lean();
    res.json({ warehouses, orders });
  }),
);
router.get(
  "/portal/booking-options",
  asyncHandler(async (req, res) => {
    const userId = objectId(req.query.userId, "Seller");
    req.adminScope!.assertCanAccessSeller(userId);
    res.json({
      warehouses: await PickupAddress.find({ userId, isActive: true }).lean(),
      recipients: await Recipient.find({ userId, isActive: true })
        .sort({ firstName: 1 })
        .limit(100)
        .lean(),
    });
  }),
);
router.use("/operations/:resource", (req, res, next) => {
  try {
    const resource = req.params.resource as OperationResource;
    if (!Object.hasOwn(operationModels, resource))
      throw new AppError(404, "Unknown operations resource");
    if (resource === "enquiries" && !req.adminScope!.isSuperadmin)
      throw new AppError(403, "Superadmin access required");
    if (resource === "recharges")
      req.adminScope!.requirePermission(
        req.method === "GET"
          ? PERMISSIONS.WALLET_VIEW
          : PERMISSIONS.WALLET_ADJUST,
      );
    else if (req.method !== "GET")
      req.adminScope!.requirePermission(PERMISSIONS.OPERATION_MANAGE);
    next();
  } catch (error) {
    if (error instanceof AppError)
      res.status(error.status).json({ error: error.message });
    else next(error);
  }
});
router.get(
  "/operations/:resource",
  asyncHandler(async (req, res) => {
    const resource = req.params.resource as OperationResource,
      model = operationModels[resource] as Model<any>;
    const { page, limit } = pagination(req),
      filter = scopedFilter(req);
    if (resource === "enquiries") delete filter.userId;
    if (resource === "warehouses" || resource === "recipients") {
      if (filter.status) {
        filter.isActive = filter.status === "active";
        delete filter.status;
      }
    }
    const search = literalSearch(req.query.search);
    if (search) {
      const keys =
        resource === "recipients"
          ? ["firstName", "lastName", "phone", "email"]
          : resource === "warehouses"
            ? ["nickname", "contactName", "city", "pincode"]
            : resource === "recharges"
              ? ["reference", "notes"]
              : resource === "enquiries"
                ? ["name", "email", "company", "subject"]
                : ["reviewNote", "pickupDate"];
      filter.$or = keys.map((key) => ({ [key]: new RegExp(search, "i") }));
    }
    const listQuery = model.find(filter);
    if (resource !== "enquiries")
      listQuery.populate(
        "userId",
        "firstName lastName name businessName email",
      );
    const [rows, total] = await Promise.all([
      listQuery
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      model.countDocuments(filter),
    ]);
    res.json({ rows, pagination: { page, limit, total } });
  }),
);
router.post(
  "/operations/:resource",
  asyncHandler(async (req, res) => {
    const resource = req.params.resource as OperationResource,
      model = operationModels[resource] as Model<any>;
    const userId =
      resource === "enquiries"
        ? undefined
        : await assertSeller(req.body.userId);
    if (userId) req.adminScope!.assertCanAccessSeller(userId);
    const payload = await operationPayload(resource, req.body, userId);
    let row;
    if (resource === "warehouses") {
      const address = await createAddress(String(userId), payload as any);
      row = await model.findById(address.id);
    } else row = await model.create(payload);
    if (!row) throw new AppError(500, "Record could not be saved");
    recordAudit(req, {
      action: `${resource}.create`,
      targetType: model.modelName as any,
      targetId: row._id,
      sellerId: userId,
    });
    res.status(201).json({ row });
  }),
);
router.get(
  "/operations/:resource/:id",
  asyncHandler(async (req, res) => {
    const model = operationModels[
      req.params.resource as OperationResource
    ] as Model<any>;
    const row = await model.findById(objectId(req.params.id)).lean();
    if (!row) throw new AppError(404, "Record not found");
    if (row.userId) req.adminScope!.assertCanAccessSeller(row.userId);
    res.json({ row });
  }),
);
router.put(
  "/operations/:resource/:id",
  asyncHandler(async (req, res) => {
    const resource = req.params.resource as OperationResource,
      model = operationModels[resource] as Model<any>;
    const row = await model.findById(objectId(req.params.id));
    if (!row) throw new AppError(404, "Record not found");
    if (row.userId) req.adminScope!.assertCanAccessSeller(row.userId);
    let updated;
    const note = cleanText(req.body.reviewNote, "Review note", false, 2000);
    if (resource === "recharges") {
      updated = await reviewRecharge(
        String(row._id),
        req.body.status,
        req.userId!,
        note,
      );
    } else if (resource === "enquiries") {
      if (
        !["new", "in_progress", "resolved", "closed"].includes(req.body.status)
      )
        throw new AppError(400, "Invalid enquiry status");
      updated = await model.findOneAndUpdate(
        { _id: row._id, updatedAt: row.updatedAt },
        { $set: { status: req.body.status, reviewNote: note } },
        { new: true, runValidators: true },
      );
    } else if (resource === "pickups") {
      const transitions: Record<string, string[]> = {
        open: ["cancelled"],
        failed: ["cancelled"],
        requested: ["completed"],
        dispatching: ["completed", "cancelled"],
        partial: ["completed", "cancelled"],
      };
      if (!transitions[row.status]?.includes(req.body.status))
        throw new AppError(409, "Pickup status transition is not allowed");
      if (["partial", "dispatching"].includes(row.status) && !note)
        throw new AppError(400, "Explain how the partial pickup was resolved");
      updated = await model.findOneAndUpdate(
        { _id: row._id, status: row.status },
        { $set: { status: req.body.status, reviewNote: note } },
        { new: true },
      );
    } else {
      const payload = await operationPayload(resource, req.body, row.userId);
      updated = await model.findOneAndUpdate(
        { _id: row._id, updatedAt: row.updatedAt },
        { $set: payload },
        { new: true, runValidators: true },
      );
    }
    if (!updated)
      throw new AppError(409, "The record changed; refresh and try again");
    recordAudit(req, {
      action: `${resource}.update`,
      targetType: model.modelName as any,
      targetId: row._id,
      sellerId: row.userId,
      metadata: { from: row.status, to: updated.status },
    });
    res.json({ row: updated });
  }),
);
router.delete(
  "/operations/recipients/:id",
  asyncHandler(async (req, res) => {
    req.adminScope!.requirePermission(PERMISSIONS.OPERATION_MANAGE);
    const row = await Recipient.findById(objectId(req.params.id));
    if (!row) throw new AppError(404, "Recipient not found");
    req.adminScope!.assertCanAccessSeller(row.userId);
    row.isActive = false;
    await row.save();
    recordAudit(req, {
      action: "recipients.archive",
      targetType: "Recipient",
      targetId: row._id,
      sellerId: row.userId,
    });
    res.json({ success: true });
  }),
);
router.post(
  "/operations/pickups/:id/dispatch",
  asyncHandler(async (req, res) => {
    req.adminScope!.requirePermission(PERMISSIONS.OPERATION_MANAGE);
    const row = await operationModels.pickups.findById(objectId(req.params.id));
    if (!row) throw new AppError(404, "Pickup request not found");
    req.adminScope!.assertCanAccessSeller(row.userId);
    const result = await dispatchPickup(String(row._id));
    recordAudit(req, {
      action: "pickups.dispatch",
      targetType: "PickupRequest",
      targetId: row._id,
      sellerId: row.userId,
    });
    res.json({ row: result });
  }),
);
export default router;
