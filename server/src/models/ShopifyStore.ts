import crypto from "crypto";
import mongoose, { Schema, type Document } from "mongoose";

export interface IShopifyStore extends Document {
  userId: mongoose.Types.ObjectId;
  shopDomain: string;
  storeName?: string;
  isActive: boolean;
  defaultPickupAddressId?: mongoose.Types.ObjectId;
  storeToken?: string;
  lastOrderSyncedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const shopifyStoreSchema = new Schema<IShopifyStore>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    shopDomain: { type: String, required: true, trim: true, lowercase: true },
    storeName: { type: String, trim: true },
    isActive: { type: Boolean, default: true },
    defaultPickupAddressId: { type: Schema.Types.ObjectId, ref: "PickupAddress" },
    storeToken: { type: String, default: () => crypto.randomUUID(), index: true },
    lastOrderSyncedAt: { type: Date },
  },
  { timestamps: true }
);

shopifyStoreSchema.index({ userId: 1, shopDomain: 1 }, { unique: true });

export const ShopifyStore = mongoose.model<IShopifyStore>(
  "ShopifyStore",
  shopifyStoreSchema, "demo_panel_shopify_stores"
);
