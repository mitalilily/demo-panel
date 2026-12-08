import { Router } from "express";
import { requireAdminAuth } from "../middleware/auth.js";
import { attachAdminScope } from "../middleware/adminScope.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import { AppError } from "../utils/AppError.js";
import { recordAudit } from "../utils/auditLog.js";
import { CourierBrand, OperationalSetting } from "../models/AdminOperations.js";
import { Courier } from "../models/Courier.js";
import {
  readSetting,
  validateSetting,
  loadStatusOverrides,
} from "../services/operationalSettings.js";
import { objectId, cleanText, bool } from "../services/adminOperations.js";

const router = Router();
router.use((req, _res, next) =>
  next(
    req.path.startsWith("/couriers/") ||
      req.path.startsWith("/operational-settings/")
      ? undefined
      : "router",
  ),
);
router.use(requireAdminAuth, attachAdminScope);
router.get(
  "/couriers/brands",
  asyncHandler(async (_req, res) => {
    const rows = await CourierBrand.find().sort({ name: 1 }).lean();
    const counts = await Courier.aggregate([
      { $group: { _id: "$brandId", count: { $sum: 1 } } },
    ]);
    res.json({
      rows: rows.map((row) => ({
        ...row,
        courierCount:
          counts.find((c) => String(c._id) === String(row._id))?.count || 0,
      })),
    });
  }),
);
function superadmin(req: any) {
  if (!req.adminScope.isSuperadmin)
    throw new AppError(403, "Superadmin access required");
}
function brandPayload(body: any) {
  const name = cleanText(body.name, "Brand name", true, 120),
    slug = cleanText(
      body.slug || name.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
      "Slug",
      true,
      120,
    );
  if (!/^[a-z0-9][a-z0-9-]*$/.test(slug))
    throw new AppError(400, "Use letters, numbers and hyphens for the slug");
  const logoUrl = cleanText(body.logoUrl, "Logo URL", false, 2048);
  if (
    logoUrl &&
    !/^https:\/\/[^\s]+$/.test(logoUrl) &&
    !/^\/assets\/[a-zA-Z0-9/_.-]+$/.test(logoUrl)
  )
    throw new AppError(400, "Use an HTTPS logo URL or an asset path");
  return { name, slug, logoUrl, isActive: bool(body.isActive) };
}
router.post(
  "/couriers/brands",
  asyncHandler(async (req, res) => {
    superadmin(req);
    const row = await CourierBrand.create(brandPayload(req.body));
    recordAudit(req, {
      action: "brands.create",
      targetType: "CourierBrand",
      targetId: row._id,
    });
    res.status(201).json({ row });
  }),
);
router.patch(
  "/couriers/brands/:id",
  asyncHandler(async (req, res) => {
    superadmin(req);
    const row = await CourierBrand.findByIdAndUpdate(
      objectId(req.params.id),
      { $set: brandPayload(req.body) },
      { new: true, runValidators: true },
    );
    if (!row) throw new AppError(404, "Brand not found");
    recordAudit(req, {
      action: "brands.update",
      targetType: "CourierBrand",
      targetId: row._id,
    });
    res.json({ row });
  }),
);
router.delete(
  "/couriers/brands/:id",
  asyncHandler(async (req, res) => {
    superadmin(req);
    const id = objectId(req.params.id);
    if (await Courier.exists({ brandId: id }))
      throw new AppError(
        409,
        "Reassign this brand's couriers before deleting it",
      );
    const row = await CourierBrand.findByIdAndDelete(id);
    if (!row) throw new AppError(404, "Brand not found");
    recordAudit(req, {
      action: "brands.delete",
      targetType: "CourierBrand",
      targetId: id,
    });
    res.json({ success: true });
  }),
);
router.patch(
  "/couriers/:id/brand",
  asyncHandler(async (req, res) => {
    superadmin(req);
    const brandId = req.body.brandId
      ? objectId(req.body.brandId, "Brand")
      : null;
    if (
      brandId &&
      !(await CourierBrand.exists({ _id: brandId, isActive: true }))
    )
      throw new AppError(400, "Select an active brand");
    const row = await Courier.findByIdAndUpdate(
      objectId(req.params.id),
      { $set: { brandId } },
      { new: true },
    );
    if (!row) throw new AppError(404, "Courier not found");
    recordAudit(req, {
      action: "couriers.brand",
      targetType: "Courier",
      targetId: row._id,
    });
    res.json({ row });
  }),
);
router.get(
  "/operational-settings/:kind",
  asyncHandler(async (req, res) => {
    superadmin(req);
    res.json(await readSetting(req.params.kind));
  }),
);
router.put(
  "/operational-settings/:kind",
  asyncHandler(async (req, res) => {
    superadmin(req);
    const kind = req.params.kind,
      value = await validateSetting(kind, req.body.value);
    if (!Number.isInteger(req.body.revision) || req.body.revision < 0)
      throw new AppError(400, "Settings revision is required");
    let row;
    if (req.body.revision === 0) {
      try {
        row = await OperationalSetting.create({
          kind,
          value,
          revision: 1,
          updatedBy: req.userId,
        });
      } catch (error: any) {
        if (error.code === 11000)
          throw new AppError(409, "Settings changed; reload before saving");
        throw error;
      }
    } else
      row = await OperationalSetting.findOneAndUpdate(
        { kind, revision: req.body.revision },
        { $set: { value, updatedBy: req.userId }, $inc: { revision: 1 } },
        { new: true, runValidators: true },
      );
    if (!row) throw new AppError(409, "Settings changed; reload before saving");
    if (kind === "status_mapping") await loadStatusOverrides();
    recordAudit(req, {
      action: `settings.${kind}`,
      targetType: "OperationalSetting",
      targetId: row._id,
      metadata: { revision: row.revision },
    });
    res.json(await readSetting(kind));
  }),
);
export default router;
