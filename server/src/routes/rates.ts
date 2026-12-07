import { Router, type Request, type Response } from "express";
import { validate } from "../middleware/validate.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import { delhiveryRateValidation } from "../validators/rates.validator.js";
import { handleGetDelhiveryRate } from "../controllers/rates.controller.js";
import { availableCouriersValidation, bulkAvailableCouriersValidation } from "../validators/courierAvailability.validator.js";
import { handleFetchAvailableCouriers, handleFetchBulkAvailableCouriers } from "../controllers/courierAvailability.controller.js";
import { b2bAvailableCouriersValidation } from "../validators/b2bRateAvailability.validator.js";
import { handleFetchB2bAvailableCouriers } from "../controllers/b2bRateAvailability.controller.js";
import { requireAuth, requireAnyAuth } from "../middleware/auth.js";
import { Courier } from "../models/Courier.js";
import { B2cPricing } from "../models/B2cPricing.js";
import { SellerB2cPricing } from "../models/SellerB2cPricing.js";
import { resolveSellerPricingSource } from "../services/sellerPricing.js";
import { getDisabledCourierIds } from "../services/courierPriority.js";
import { ServiceProvider, type IServiceProvider } from "../models/ServiceProvider.js";

const router = Router();

function hasConnectedB2cCredentials(sp: IServiceProvider): boolean {
  const values = sp.credentials?.b2c?.values ?? {};
  const slug = sp.serviceProvider;
  if (slug.startsWith("delhivery")) return !!values.accessToken;
  if (slug.startsWith("ekart")) return !!values.clientId && !!values.username && !!values.password;
  if (slug.startsWith("shadowfax")) return !!(values.token || values.accessToken);
  if (slug.startsWith("xpressbees")) return !!values.email && !!values.password;
  if (slug.startsWith("amazon")) return !!values.lwaClientId && !!values.lwaClientSecret;
  if (slug.startsWith("fship")) return !!(values.signature || values.securityToken);
  if (slug.startsWith("nimbuspost")) return !!values.apiKey && !!values.apiSecret;
  return false;
}

router.get("/delhivery", delhiveryRateValidation, validate, asyncHandler(handleGetDelhiveryRate));
router.post("/available", requireAnyAuth, availableCouriersValidation, validate, asyncHandler(handleFetchAvailableCouriers));
router.post("/available/bulk", requireAnyAuth, bulkAvailableCouriersValidation, validate, asyncHandler(handleFetchBulkAvailableCouriers));
router.post("/b2b/available", requireAnyAuth, b2bAvailableCouriersValidation, validate, asyncHandler(handleFetchB2bAvailableCouriers));

/**
 * GET /rates/rate-card — Return B2C pricing for the logged-in user (enabled couriers only):
 * their own custom pricing when they are on the custom plan, otherwise their plan's pricing.
 */
router.get(
  "/rate-card",
  requireAuth,
  asyncHandler(async (req: Request, res: Response) => {
    const { custom, plan } = await resolveSellerPricingSource(req.userId!);

    const connectedProviders = (await ServiceProvider.find({
      isEnabled: true,
      status: "active",
    })
      .select("serviceProvider credentials.b2c.values")
      .lean<IServiceProvider[]>())
      .filter(hasConnectedB2cCredentials)
      .map((sp) => sp.serviceProvider);

    const sellerDisabledIds = await getDisabledCourierIds(req.userId);
    const enabledCourierIds = connectedProviders.length > 0
      ? await Courier.find({
          isEnabled: true,
          serviceProvider: { $in: connectedProviders },
          ...(sellerDisabledIds.length > 0 ? { _id: { $nin: sellerDisabledIds } } : {}),
        }, { _id: 1 }).lean()
      : [];
    const idList = enabledCourierIds.map((c) => c._id);

    const pricingFilter = { isActive: { $ne: false }, courier: { $in: idList } };
    const rawPricing = custom
      ? await SellerB2cPricing.find({ ...pricingFilter, user: req.userId! })
          .populate("courier", "name serviceProvider logo")
          .populate("zoneRates.zone", "name code")
          .sort({ updatedAt: -1 })
          .select("-__v")
          .lean()
      : await B2cPricing.find({ ...pricingFilter, plan })
          .populate("courier", "name serviceProvider logo")
          .populate("zoneRates.zone", "name code")
          .sort({ updatedAt: -1 })
          .select("-__v")
          .lean();

    // Filter out entries where every zone's slab rates are all zero (unconfigured pricing).
    // Also drops rows whose populated courier was deleted, and zone-rates with missing
    // slabRates / zone — older B2cPricing docs predate the `default: []` on slabRates.
    const pricing = rawPricing
      .filter((p) => p.courier)
      .map((p) => ({
        ...p,
        zoneRates: (p.zoneRates ?? []).filter((zr) => zr.zone && Array.isArray(zr.slabRates)),
      }))
      .filter((p) =>
        p.zoneRates.some((zr) =>
          zr.slabRates.some((sr) => (sr?.forward ?? 0) > 0 || (sr?.rto ?? 0) > 0),
        ),
      );

    res.json({ plan, pricing });
  }),
);

export default router;
