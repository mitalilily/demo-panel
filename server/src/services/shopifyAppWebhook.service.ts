import axios from "axios";
import { Order, type IOrder } from "../models/Order.js";
import { ShopifyStore, type IShopifyStore } from "../models/ShopifyStore.js";
import logger from "../config/logger.js";

const TAG = "[ShopifyAppWebhookService]";

const DEFAULT_WEBHOOK_URL =
  process.env.SHOPIFY_APP_WEBHOOK_URL ||
  "https://acrylic-vatican-barrier-alpha.trycloudflare.com";

function getBaseUrl(store?: IShopifyStore | null): string {
  const url = process.env.SHOPIFY_APP_WEBHOOK_URL || DEFAULT_WEBHOOK_URL;
  return url.replace(/\/+$/, "");
}

/**
 * Only orders that came from Shopify are synced back to the Shopify app.
 * Orders created in SearchCraft are never pushed to Shopify.
 */
function isShopifyOrder(order: IOrder): boolean {
  return order.channel === "shopify";
}

/**
 * 1. Order Sync:
 * Checks whether a booked order should be synced back to the merchant's Shopify app.
 * Orders created in SearchCraft are skipped, so no order-create call is made for them.
 */
export async function syncOrderToShopify(
  order: IOrder
): Promise<{ shopifyOrderId?: string; success: boolean }> {
  try {
    if (!isShopifyOrder(order)) {
      logger.debug(`${TAG} Order ${order.orderId} was created in SearchCraft — skipping Shopify sync`);
      return { success: false };
    }

    const store = await ShopifyStore.findOne({
      userId: order.userId,
      isActive: true,
      ...(order.shopDomain ? { shopDomain: order.shopDomain.toLowerCase() } : {}),
    });

    if (!store) {
      logger.debug(`${TAG} No active ShopifyStore found for user ${order.userId} — skipping Shopify sync`);
      return { success: false };
    }

    return { success: true, shopifyOrderId: order.channelOrderId };
  } catch (err: any) {
    logger.error(`${TAG} Error checking Shopify sync for ${order.orderId}: ${err.message}`);
    return { success: false };
  }
}

/**
 * 2. Fulfillment Create Webhook:
 * Notifies Shopify app when fulfillment is created in SearchCraft.
 */
export async function notifyShopifyFulfillment(
  order: IOrder,
  storeDoc?: IShopifyStore | null
): Promise<boolean> {
  try {
    if (!isShopifyOrder(order)) return false;

    const store =
      storeDoc ||
      (await ShopifyStore.findOne({
        userId: order.userId,
        isActive: true,
        ...(order.shopDomain ? { shopDomain: order.shopDomain.toLowerCase() } : {}),
      }));

    const baseUrl = getBaseUrl(store);
    const domain = order.shopDomain || store?.shopDomain || "demopanel-demo-store.myshopify.com";

    const payload = {
      domain,
      demopanel_order_id: order._id,
      shopify_order_id: order.channelOrderId,
      status: "fulfilled",
      tracking_number: order.awb || "PENDING",
      courier_partner: order.serviceProvider || "courier",
    };

    logger.info(
      `${TAG} Calling ${baseUrl}/api/webhooks/demopanel/fulfillment-create for ${order.orderId}`
    );
    const res = await axios.post(`${baseUrl}/api/webhooks/demopanel/fulfillment-create`, payload, {
      headers: { "Content-Type": "application/json" },
      timeout: 15000,
    });
    logger.info(`${TAG} fulfillment-create response:`, res.data);
    return true;
  } catch (err: any) {
    logger.error(`${TAG} Error calling fulfillment-create: ${err.message}`, err.response?.data || "");
    return false;
  }
}

/**
 * 3. Shipment Create Webhook:
 * Notifies Shopify app with full courier tracking details.
 */
export async function notifyShopifyShipment(
  order: IOrder,
  storeDoc?: IShopifyStore | null
): Promise<boolean> {
  try {
    if (!isShopifyOrder(order) || !order.awb) return false;

    const store =
      storeDoc ||
      (await ShopifyStore.findOne({
        userId: order.userId,
        isActive: true,
        ...(order.shopDomain ? { shopDomain: order.shopDomain.toLowerCase() } : {}),
      }));

    const baseUrl = getBaseUrl(store);
    const domain = order.shopDomain || store?.shopDomain || "demopanel-demo-store.myshopify.com";

    const payload = {
      domain,
      demopanel_order_id: order._id,
      shopify_order_id: order.channelOrderId,
      awb_number: order.awb,
      tracking_number: order.awb,
      tracking_url: `${process.env.CLIENT_URL ?? "http://localhost:5111"}/track?awb=${order.awb}`,
      courier_name: order.serviceProvider || "courier",
    };

    logger.info(`${TAG} Calling ${baseUrl}/api/webhooks/demopanel/shipment for ${order.orderId}`);
    const res = await axios.post(`${baseUrl}/api/webhooks/demopanel/shipment`, payload, {
      headers: { "Content-Type": "application/json" },
      timeout: 15000,
    });
    logger.info(`${TAG} shipment response:`, res.data);
    return true;
  } catch (err: any) {
    logger.error(`${TAG} Error calling shipment webhook: ${err.message}`, err.response?.data || "");
    return false;
  }
}

/**
 * 4. Order Status Update Webhook:
 * Notifies Shopify app when status updates (e.g. in_transit, out_for_delivery, delivered, cancelled).
 */
export async function notifyShopifyOrderStatus(
  order: IOrder,
  status?: string,
  storeDoc?: IShopifyStore | null
): Promise<boolean> {
  try {
    if (!isShopifyOrder(order)) return false;

    const store =
      storeDoc ||
      (await ShopifyStore.findOne({
        userId: order.userId,
        isActive: true,
        ...(order.shopDomain ? { shopDomain: order.shopDomain.toLowerCase() } : {}),
      }));

    const baseUrl = getBaseUrl(store);
    const domain = order.shopDomain || store?.shopDomain || "demopanel-demo-store.myshopify.com";

    const rawStatus = status || order.status;
    let shopifyStatus = rawStatus;

    if (rawStatus === "shipped") {
      shopifyStatus = "fulfilled";
    }

    const allowedShopifyStatuses = [
      "fulfilled",
      "in_transit",
      "out_for_delivery",
      "delivered",
      "cancelled",
    ];

    if (!allowedShopifyStatuses.includes(shopifyStatus)) {
      logger.info(
        `${TAG} Skipping order-status webhook for ${order.orderId} because status '${rawStatus}' is not natively supported by Shopify.`
      );
      return true;
    }

    const payload = {
      domain,
      demopanel_order_id: order._id,
      shopify_order_id: order.channelOrderId,
      status: shopifyStatus,
    };

    logger.info(
      `${TAG} Calling ${baseUrl}/api/webhooks/demopanel/order-status for ${order.orderId} (status: ${payload.status})`
    );
    const res = await axios.post(`${baseUrl}/api/webhooks/demopanel/order-status`, payload, {
      headers: { "Content-Type": "application/json" },
      timeout: 15000,
    });
    logger.info(`${TAG} order-status response:`, res.data);
    return true;
  } catch (err: any) {
    logger.error(`${TAG} Error calling order-status webhook: ${err.message}`, err.response?.data || "");
    return false;
  }
}
