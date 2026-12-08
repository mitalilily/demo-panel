import { Router, type Request, type Response } from "express";
import { requireAuth } from "../middleware/auth.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import crypto from "crypto";
import mongoose from "mongoose";
import { ShopifyStore } from "../models/ShopifyStore.js";
import { normalizeShopDomain } from "../services/shopify.js";
import { AppError } from "../utils/AppError.js";

const router = Router();

/**
 * GET /api/v1/channels/shopify/stores
 * Get list of connected Shopify stores for the logged-in seller.
 */
router.get(
  "/stores",
  requireAuth,
  asyncHandler(async (req: Request, res: Response) => {
    const stores = await ShopifyStore.find({ userId: req.userId, isActive: true })
      .sort({ createdAt: -1 });

    for (const s of stores) {
      if (!s.storeToken) {
        s.storeToken = crypto.randomUUID();
        await s.save();
      }
    }

    res.json({ success: true, stores });
  })
);

/**
 * POST /api/v1/channels/shopify/stores
 * Save / connect a Shopify store for the current seller.
 */
router.post(
  "/stores",
  requireAuth,
  asyncHandler(async (req: Request, res: Response) => {
    const { shopDomain, storeName, defaultPickupAddressId, storeToken: customToken } = req.body;
    if (!shopDomain) {
      throw new AppError(400, "Shopify store domain / URL is required");
    }

    const cleanShop = normalizeShopDomain(shopDomain);
    const existing = await ShopifyStore.findOne({ userId: req.userId, shopDomain: cleanShop });

    const storeToken = customToken || existing?.storeToken || crypto.randomUUID();
    const store = await ShopifyStore.findOneAndUpdate(
      { userId: req.userId, shopDomain: cleanShop },
      {
        $set: {
          storeToken,
          storeName: storeName || cleanShop.split(".")[0],
          isActive: true,
          ...(defaultPickupAddressId ? { defaultPickupAddressId } : {}),
        },
      },
      { upsert: true, returnDocument: "after" }
    );

    res.status(201).json({
      success: true,
      message: "Shopify store saved successfully",
      store,
      storeToken: store.storeToken,
      shopDomain: store.shopDomain,
    });
  })
);

/**
 * POST /api/v1/channels/shopify/token/generate
 * Generates a fresh unique SearchCraft Store Token (UUID) for the logged-in seller.
 */
router.post(
  "/token/generate",
  requireAuth,
  asyncHandler(async (req: Request, res: Response) => {
    const { shopDomain, storeName, defaultPickupAddressId } = req.body;
    const storeToken = crypto.randomUUID();

    if (shopDomain) {
      const cleanShop = normalizeShopDomain(shopDomain);
      const store = await ShopifyStore.findOneAndUpdate(
        { userId: req.userId, shopDomain: cleanShop },
        {
          $set: {
            storeToken,
            storeName: storeName || cleanShop.split(".")[0],
            isActive: true,
            ...(defaultPickupAddressId ? { defaultPickupAddressId } : {}),
          },
        },
        { upsert: true, returnDocument: "after" }
      );

      res.json({
        success: true,
        message: "SearchCraft Store Token (UUID) generated successfully",
        storeToken,
        shopDomain: cleanShop,
        store,
      });
      return;
    }

    // If no shopDomain provided yet, update first store or return generated UUID
    const existingStore = await ShopifyStore.findOne({ userId: req.userId, isActive: true }).sort({ createdAt: -1 });
    if (existingStore) {
      existingStore.storeToken = storeToken;
      await existingStore.save();
    }

    res.json({
      success: true,
      message: "SearchCraft Store Token (UUID) generated successfully",
      storeToken,
      shopDomain: existingStore?.shopDomain,
    });
  })
);

/**
 * GET /api/v1/channels/shopify/token
 * Returns the current active SearchCraft Store Token (UUID) for the seller.
 */
router.get(
  "/token",
  requireAuth,
  asyncHandler(async (req: Request, res: Response) => {
    const rawShop = req.query.shop as string;
    let query: any = { userId: req.userId, isActive: true };
    if (rawShop) {
      query.shopDomain = normalizeShopDomain(rawShop);
    }

    let store = await ShopifyStore.findOne(query).sort({ createdAt: -1 });
    if (!store) {
      const storeToken = crypto.randomUUID();
      res.json({ success: true, storeToken, isNew: true });
      return;
    }

    if (!store.storeToken) {
      store.storeToken = crypto.randomUUID();
      await store.save();
    }

    res.json({
      success: true,
      storeToken: store.storeToken,
      shopDomain: store.shopDomain,
      storeName: store.storeName,
    });
  })
);


/**
 * POST /api/v1/channels/shopify/embedded/verify-token
 * Validates the Store Token when entered in the Shopify embedded app.
 * Optionally verifies that the shopDomain matches the token.
 */
router.post(
  "/embedded/verify-token",
  asyncHandler(async (req: Request, res: Response) => {
    const token = (req.body.storeToken || req.body.token || req.body.uuid || "").trim();
    const rawShop = req.body.shopDomain || req.body.shop || req.body.storeUrl;

    if (!token) {
      throw new AppError(400, "Store Token is required");
    }

    const store = await ShopifyStore.findOne({
      $or: [
        { storeToken: token },
        { _id: mongoose.Types.ObjectId.isValid(token) ? token : undefined },
      ],
      isActive: true,
    });

    if (!store) {
      throw new AppError(404, "Invalid SearchCraft Store Token");
    }

    // Verify shopDomain if provided by the Shopify app
    if (rawShop) {
      const cleanShop = normalizeShopDomain(rawShop);
      if (store.shopDomain && store.shopDomain !== cleanShop) {
        throw new AppError(
          400,
          `Token belongs to store '${store.shopDomain}', but received verification request from '${cleanShop}'`
        );
      }
      if (!store.shopDomain) {
        store.shopDomain = cleanShop;
        await store.save();
      }
    }

    res.json({
      success: true,
      message: "SearchCraft integration active",
      shopDomain: store.shopDomain,
      storeName: store.storeName,
    });
  })
);



/**
 * PATCH /api/v1/channels/shopify/stores/:id
 * Update store settings (autoSync, autoFulfill, defaultPickupAddressId).
 */
router.patch(
  "/stores/:id",
  requireAuth,
  asyncHandler(async (req: Request, res: Response) => {
    const { defaultPickupAddressId, storeName } = req.body;

    const store = await ShopifyStore.findOneAndUpdate(
      { _id: req.params.id, userId: req.userId },
      {
        $set: {
          ...(defaultPickupAddressId ? { defaultPickupAddressId } : {}),
          ...(storeName ? { storeName } : {}),
        },
      },
      { new: true }
    );

    if (!store) {
      throw new AppError(404, "Store not found");
    }

    res.json({ success: true, store });
  })
);

/**
 * DELETE /api/v1/channels/shopify/stores/:id
 * Disconnect a Shopify store.
 */
router.delete(
  "/stores/:id",
  requireAuth,
  asyncHandler(async (req: Request, res: Response) => {
    const store = await ShopifyStore.findOneAndUpdate(
      { _id: req.params.id, userId: req.userId },
      { $set: { isActive: false } }
    );

    if (!store) {
      throw new AppError(404, "Store not found");
    }

    res.json({ success: true, message: "Store disconnected successfully" });
  })
);

export default router;
