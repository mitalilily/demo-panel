import { Router } from "express";
import multer from "multer";
import { randomUUID } from "node:crypto";
import { requireAdminAuth } from "../middleware/auth.js";
import { attachAdminScope } from "../middleware/adminScope.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import { PERMISSIONS } from "../config/permissions.js";
import { AppError } from "../utils/AppError.js";
import { recordAudit } from "../utils/auditLog.js";
import {
  objectId,
  assertSeller,
  cleanText,
  positiveNumber,
} from "../services/adminOperations.js";
import {
  WeightFreeze,
  OperationDocument,
  InternationalAccount,
} from "../models/AdminOperations.js";
import { WeightDiscrepancy } from "../models/WeightDiscrepancy.js";
import { Order } from "../models/Order.js";
import { User, UserRole } from "../models/User.js";
import { uploadDocument, downloadDocument } from "../services/storage.js";
import { pagination, scopedFilter, literalSearch } from "./adminOperations.js";
import type { Model } from "mongoose";

const router = Router();
router.use((req, _res, next) =>
  next(
    [
      "/weight-management/",
      "/operation-documents/",
      "/operation-document-files/",
      "/international",
    ].some((path) => req.path.startsWith(path))
      ? undefined
      : "router",
  ),
);
router.use(requireAdminAuth, attachAdminScope);
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 1 },
});
router.get(
  "/weight-management/freezes",
  asyncHandler(async (req, res) => {
    req.adminScope!.requirePermission(PERMISSIONS.WEIGHT_DISCREPANCY_MANAGE);
    const { page, limit } = pagination(req),
      filter = scopedFilter(req),
      search = literalSearch(req.query.search);
    if (search)
      filter.$or = [
        { sku: new RegExp(search, "i") },
        { productName: new RegExp(search, "i") },
      ];
    const [rows, total] = await Promise.all([
      WeightFreeze.find(filter)
        .populate("userId", "firstName lastName name businessName email")
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      WeightFreeze.countDocuments(filter),
    ]);
    res.json({ rows, pagination: { page, limit, total } });
  }),
);
router.post(
  "/weight-management/freezes",
  asyncHandler(async (req, res) => {
    req.adminScope!.requirePermission(PERMISSIONS.WEIGHT_DISCREPANCY_MANAGE);
    const userId = await assertSeller(req.body.userId);
    req.adminScope!.assertCanAccessSeller(userId);
    const row = await WeightFreeze.create({
      userId,
      sku: cleanText(req.body.sku, "SKU", true, 150),
      productName: cleanText(req.body.productName, "Product", true),
      weightKg: positiveNumber(req.body.weightKg, "Weight in kg", 0.001, 10000),
      length: positiveNumber(req.body.length, "Length", 0.1, 1000),
      breadth: positiveNumber(req.body.breadth, "Breadth", 0.1, 1000),
      height: positiveNumber(req.body.height, "Height", 0.1, 1000),
      reason: cleanText(req.body.reason, "Reason", true, 2000),
    });
    recordAudit(req, {
      action: "freezes.request",
      targetType: "WeightFreeze",
      targetId: row._id,
      sellerId: userId,
    });
    res.status(201).json({ row });
  }),
);
router.post(
  "/weight-management/freezes/:id/action",
  asyncHandler(async (req, res) => {
    req.adminScope!.requirePermission(PERMISSIONS.WEIGHT_DISCREPANCY_MANAGE);
    const row = await WeightFreeze.findById(objectId(req.params.id));
    if (!row) throw new AppError(404, "Weight freeze not found");
    req.adminScope!.assertCanAccessSeller(row.userId);
    const transitions: Record<string, Record<string, string>> = {
      requested: { accept: "accepted", reject: "rejected" },
      accepted: { defreeze: "defrozen" },
      rejected: { request: "requested" },
      defrozen: { request: "requested" },
    };
    const next = transitions[row.status]?.[req.body.action];
    if (!next)
      throw new AppError(409, "This weight freeze cannot take that action");
    const note = cleanText(req.body.note, "Review note", true, 2000);
    const updated = await WeightFreeze.findOneAndUpdate(
      { _id: row._id, revision: req.body.revision, status: row.status },
      {
        $set: {
          status: next,
          reviewNote: note,
          reviewedBy: req.userId,
          reviewedAt: new Date(),
        },
        $inc: { revision: 1 },
      },
      { new: true },
    );
    if (!updated)
      throw new AppError(
        409,
        "Weight freeze changed; refresh before reviewing",
      );
    recordAudit(req, {
      action: `freezes.${req.body.action}`,
      targetType: "WeightFreeze",
      targetId: row._id,
      sellerId: row.userId,
      metadata: { from: row.status, to: next, note },
    });
    res.json({ row: updated });
  }),
);

async function evidenceRecord(req: any) {
  const kind = req.params.kind;
  if (!["discrepancies", "freezes", "international"].includes(kind))
    throw new AppError(404, "Unknown evidence type");
  req.adminScope.requirePermission(
    kind === "international"
      ? PERMISSIONS.INTERNATIONAL_MANAGE
      : PERMISSIONS.WEIGHT_DISCREPANCY_MANAGE,
  );
  const model: Model<any> =
    kind === "discrepancies"
      ? WeightDiscrepancy
      : kind === "freezes"
        ? WeightFreeze
        : InternationalAccount;
  const row = await model.findById(objectId(req.params.id)).lean();
  if (!row) throw new AppError(404, "Record not found");
  req.adminScope.assertCanAccessSeller(row.userId);
  return row;
}
router.get(
  "/operation-documents/:kind/:id",
  asyncHandler(async (req, res) => {
    await evidenceRecord(req);
    res.json({
      rows: await OperationDocument.find({
        kind: req.params.kind,
        recordId: req.params.id,
      })
        .sort({ createdAt: -1 })
        .lean(),
    });
  }),
);
router.post(
  "/operation-documents/:kind/:id",
  upload.single("file"),
  asyncHandler(async (req, res) => {
    const record = await evidenceRecord(req),
      file = req.file;
    if (!file) throw new AppError(400, "An evidence file is required");
    const types: Record<string, { extension: string; valid: boolean }> = {
      "application/pdf": {
        extension: "pdf",
        valid: file.buffer.subarray(0, 5).toString() === "%PDF-",
      },
      "image/png": {
        extension: "png",
        valid: file.buffer
          .subarray(0, 8)
          .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
      },
      "image/jpeg": {
        extension: "jpg",
        valid:
          file.buffer[0] === 255 &&
          file.buffer[1] === 216 &&
          file.buffer[2] === 255,
      },
    };
    const type = types[file.mimetype];
    if (!type?.valid)
      throw new AppError(400, "Upload a valid PDF, PNG or JPEG file");
    const note = cleanText(req.body.note, "Evidence note", false, 2000),
      key = `operations/${record.userId}/${req.params.kind}/${record._id}/${randomUUID()}.${type.extension}`;
    await uploadDocument(key, file.buffer, file.mimetype);
    const row = await OperationDocument.create({
      userId: record.userId,
      kind: req.params.kind,
      recordId: record._id,
      key,
      originalName: file.originalname.replace(/[^\w .()-]/g, "_").slice(0, 200),
      contentType: file.mimetype,
      size: file.size,
      note,
      uploadedBy: req.userId,
    });
    recordAudit(req, {
      action: "evidence.upload",
      targetType: "OperationDocument",
      targetId: row._id,
      sellerId: record.userId,
    });
    res.status(201).json({ row });
  }),
);
router.get(
  "/operation-document-files/:id",
  asyncHandler(async (req, res) => {
    const doc = await OperationDocument.findById(objectId(req.params.id));
    if (!doc) throw new AppError(404, "Document not found");
    req.adminScope!.requirePermission(
      doc.kind === "international"
        ? PERMISSIONS.INTERNATIONAL_MANAGE
        : PERMISSIONS.WEIGHT_DISCREPANCY_MANAGE,
    );
    req.adminScope!.assertCanAccessSeller(doc.userId);
    const file = await downloadDocument(doc.key);
    res
      .set("Cache-Control", "no-store")
      .type(file.contentType)
      .attachment(doc.originalName)
      .send(file.buffer);
  }),
);

router.get(
  "/international",
  asyncHandler(async (req, res) => {
    req.adminScope!.requirePermission(PERMISSIONS.INTERNATIONAL_MANAGE);
    const { page, limit } = pagination(req),
      filter = scopedFilter(req);
    const [rows, total] = await Promise.all([
      InternationalAccount.find(filter)
        .populate("userId", "firstName lastName name businessName email")
        .sort({ updatedAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      InternationalAccount.countDocuments(filter),
    ]);
    res.json({ rows, pagination: { page, limit, total } });
  }),
);
router.get(
  "/international/sellers/:id",
  asyncHandler(async (req, res) => {
    req.adminScope!.requirePermission(PERMISSIONS.INTERNATIONAL_MANAGE);
    const userId = objectId(req.params.id, "Seller");
    req.adminScope!.assertCanAccessSeller(userId);
    const seller = await User.findOne({ _id: userId, role: UserRole.USER })
      .select("firstName lastName name businessName email")
      .lean();
    if (!seller) throw new AppError(404, "Seller not found");
    const account = await InternationalAccount.findOne({ userId }).lean();
    res.json({
      seller,
      account,
      orders: await Order.find({
        userId,
        "deliveryAddress.country": { $nin: ["India", "IN", null, ""] },
      })
        .select("orderId awb status courierId createdAt")
        .sort({ createdAt: -1 })
        .limit(100)
        .lean(),
    });
  }),
);
router.put(
  "/international/sellers/:id/carriers",
  asyncHandler(async (req, res) => {
    req.adminScope!.requirePermission(PERMISSIONS.INTERNATIONAL_MANAGE);
    const userId = await assertSeller(req.params.id);
    req.adminScope!.assertCanAccessSeller(userId);
    if (!Array.isArray(req.body.carriers) || req.body.carriers.length > 30)
      throw new AppError(400, "Invalid carrier list");
    const carriers = [
      ...new Set(
        req.body.carriers.map((value: unknown) =>
          cleanText(value, "Carrier", true, 100),
        ),
      ),
    ];
    const row = await InternationalAccount.findOneAndUpdate(
      { userId },
      { $set: { carriers }, $inc: { revision: 1 } },
      { upsert: true, new: true, runValidators: true },
    );
    recordAudit(req, {
      action: "international.carriers",
      targetType: "InternationalAccount",
      targetId: row._id,
      sellerId: userId,
    });
    res.json({ row });
  }),
);
router.put(
  "/international/sellers/:id/profile/:section",
  asyncHandler(async (req, res) => {
    req.adminScope!.requirePermission(PERMISSIONS.INTERNATIONAL_MANAGE);
    const userId = await assertSeller(req.params.id);
    req.adminScope!.assertCanAccessSeller(userId);
    const section = req.params.section;
    if (!["kyc", "bank"].includes(section))
      throw new AppError(404, "Unknown profile section");
    const keys =
      section === "kyc"
        ? ["legalName", "iec", "gstin", "pan", "address", "countryISO"]
        : [
            "accountName",
            "bankName",
            "accountNumber",
            "ifsc",
            "swift",
            "currency",
          ];
    const data = Object.fromEntries(
      keys.map((key) => [
        key,
        cleanText(
          req.body.data?.[key],
          key,
          key === "legalName" || key === "accountName",
          key === "address" ? 2000 : 200,
        ),
      ]),
    );
    const existing = await InternationalAccount.findOne({ userId });
    if (!existing || existing.revision !== req.body.revision)
      throw new AppError(
        409,
        "Configure carriers and reload the account before submitting",
      );
    const current = (existing as any)[section];
    const row = await InternationalAccount.findOneAndUpdate(
      { _id: existing._id, revision: existing.revision },
      {
        $set: {
          [section]: {
            data,
            status: "pending",
            revision: (current?.revision || 0) + 1,
          },
        },
        $inc: { revision: 1 },
      },
      { new: true },
    );
    if (!row)
      throw new AppError(409, "Profile changed; reload before submitting");
    recordAudit(req, {
      action: `international.${section}.submit`,
      targetType: "InternationalAccount",
      targetId: row._id,
      sellerId: userId,
    });
    res.json({ row });
  }),
);
router.put(
  "/international/sellers/:id/review/:section",
  asyncHandler(async (req, res) => {
    req.adminScope!.requirePermission(PERMISSIONS.INTERNATIONAL_MANAGE);
    const userId = objectId(req.params.id, "Seller");
    req.adminScope!.assertCanAccessSeller(userId);
    const section = req.params.section;
    if (
      !["kyc", "bank"].includes(section) ||
      !["approved", "rejected"].includes(req.body.status)
    )
      throw new AppError(400, "Invalid profile review");
    const note = cleanText(
      req.body.note,
      "Review note",
      req.body.status === "rejected",
      2000,
    );
    const row = await InternationalAccount.findOneAndUpdate(
      {
        userId,
        [`${section}.status`]: "pending",
        [`${section}.revision`]: req.body.revision,
      },
      {
        $set: {
          [`${section}.status`]: req.body.status,
          [`${section}.note`]: note,
          [`${section}.reviewedBy`]: req.userId,
          [`${section}.reviewedAt`]: new Date(),
        },
        $inc: { revision: 1 },
      },
      { new: true },
    );
    if (!row)
      throw new AppError(409, "Profile changed or is not pending review");
    recordAudit(req, {
      action: `international.${section}.${req.body.status}`,
      targetType: "InternationalAccount",
      targetId: row._id,
      sellerId: userId,
    });
    res.json({ row });
  }),
);
router.post(
  "/international/sellers/:id/rates",
  asyncHandler(async (req, res) => {
    req.adminScope!.requirePermission(PERMISSIONS.INTERNATIONAL_MANAGE);
    const userId = objectId(req.params.id, "Seller");
    req.adminScope!.assertCanAccessSeller(userId);
    const account = await InternationalAccount.findOne({ userId });
    if (!account)
      throw new AppError(400, "Configure the international account first");
    const carrier = cleanText(req.body.carrier, "Carrier", true, 100),
      countryISO = cleanText(
        req.body.countryISO,
        "Country ISO",
        true,
        2,
      ).toUpperCase();
    if (!account.carriers.includes(carrier) || !/^[A-Z]{2}$/.test(countryISO))
      throw new AppError(
        400,
        "Choose an assigned carrier and a two letter country code",
      );
    const rate: any = {
      carrier,
      countryISO,
      service: cleanText(req.body.service, "Service", true),
      transitDays: cleanText(req.body.transitDays, "Transit time", false, 100),
    };
    for (const key of [
      "baseWeight",
      "basePrice",
      "stepWeight",
      "stepPrice",
      "maxWeight",
    ])
      rate[key] = positiveNumber(
        req.body[key],
        key,
        key.endsWith("Weight") ? 0.001 : 0,
        10000000,
      );
    if (rate.maxWeight < rate.baseWeight)
      throw new AppError(400, "Maximum weight must cover the base weight");
    const row = await InternationalAccount.findOneAndUpdate(
      {
        _id: account._id,
        revision: req.body.revision,
        "rates.99": { $exists: false },
      },
      { $push: { rates: rate }, $inc: { revision: 1 } },
      { new: true, runValidators: true },
    );
    if (!row)
      throw new AppError(
        409,
        "Account changed or rate limit reached; reload before saving",
      );
    recordAudit(req, {
      action: "international.rates.add",
      targetType: "InternationalAccount",
      targetId: row._id,
      sellerId: userId,
    });
    res.json({ row });
  }),
);
router.delete(
  "/international/sellers/:id/rates/:rateId",
  asyncHandler(async (req, res) => {
    req.adminScope!.requirePermission(PERMISSIONS.INTERNATIONAL_MANAGE);
    const userId = objectId(req.params.id);
    req.adminScope!.assertCanAccessSeller(userId);
    const row = await InternationalAccount.findOneAndUpdate(
      { userId },
      {
        $pull: { rates: { _id: objectId(req.params.rateId) } },
        $inc: { revision: 1 },
      },
      { new: true },
    );
    if (!row) throw new AppError(404, "Account not found");
    recordAudit(req, {
      action: "international.rates.delete",
      targetType: "InternationalAccount",
      targetId: row._id,
      sellerId: userId,
    });
    res.json({ row });
  }),
);
export default router;
