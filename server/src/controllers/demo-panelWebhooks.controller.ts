import type { Request, Response } from "express";
import mongoose from "mongoose";
import { Order } from "../models/Order.js";
import { ShopifyStore } from "../models/ShopifyStore.js";
import { TrackingEvent } from "../models/TrackingEvent.js";
import { PickupAddress } from "../models/PickupAddress.js";
import { generateOrderId } from "../services/idGenerator.js";
import { normalizeShopDomain } from "../services/shopify.js";
import { AppError } from "../utils/AppError.js";
import logger from "../config/logger.js";

const TAG = "[SearchCraftWebhooksController]";

function cleanPhone(rawPhone: unknown): string {
  if (!rawPhone) return "";
  let digits = String(rawPhone).replace(/\D/g, "");
  if (digits.length === 12 && digits.startsWith("91")) {
    digits = digits.slice(2);
  } else if (digits.length === 11 && digits.startsWith("0")) {
    digits = digits.slice(1);
  }
  return digits;
}

/**
 * Helper to resolve store from request domain or header
 */
async function resolveStore(domain?: string) {
  if (!domain) return null;
  const cleanDomain = normalizeShopDomain(domain);
  return await ShopifyStore.findOne({ shopDomain: cleanDomain, isActive: true });
}

/**
 * POST /api/webhooks/demopanel/order-create
 * Incoming webhook when an order is created.
 * Accepts: domain, payment_mode, customer, shipping_address, items, shopify_order_id
 */
export async function handleIncomingOrderCreate(req: Request, res: Response) {
  const body = req.body || {};
  const domain = body.domain || body.shop || body.shopDomain;

  if (!domain) {
    throw new AppError(400, "Store 'domain' is required");
  }

  const store = await resolveStore(domain);
  if (!store) {
    throw new AppError(404, `No active SearchCraft store found for domain '${domain}'`);
  }

  const shopifyOrderId = (
    body.shopify_order_id ||
    body.shopifyOrderId ||
    body.order_id ||
    body.orderId ||
    body.id ||
    ""
  ).toString().trim();

  // If shopifyOrderId is provided, check for idempotency/duplicates
  const idempotencyQuery: any[] = [];
  if (shopifyOrderId) {
    idempotencyQuery.push(
      { channelOrderId: shopifyOrderId },
      { clientOrderId: shopifyOrderId },
      { orderId: shopifyOrderId }
    );
  }

  if (body.demopanel_order_id && mongoose.Types.ObjectId.isValid(body.demopanel_order_id)) {
    idempotencyQuery.push({ _id: body.demopanel_order_id });
  }

  const demoPanelNote = (body.note_attributes || []).find((n: any) => n.name === 'demopanel_order_id');
  if (demoPanelNote && mongoose.Types.ObjectId.isValid(demoPanelNote.value)) {
    idempotencyQuery.push({ _id: demoPanelNote.value });
  }

  if (idempotencyQuery.length > 0) {
    const existing = await Order.findOne({
      userId: store.userId,
      $or: idempotencyQuery,
    });

    if (existing) {
      return res.status(200).json({
        success: true,
        message: "Order already exists in SearchCraft",
        shopify_order_id: shopifyOrderId,
        orderId: existing.orderId,
        order: existing,
      });
    }
  }

  const customer = body.customer || {};
  const shipping = body.shipping_address || body.shippingAddress || {};
  const buyerName = (
    `${customer.first_name || ""} ${customer.last_name || ""}`.trim() ||
    customer.name ||
    shipping.name ||
    "Customer"
  );
  const buyerPhone = cleanPhone(customer.phone || shipping.phone || body.phone);
  const pincode = String(shipping.postal_code || shipping.pincode || shipping.zip || "400001").trim();

  const products = (body.items || body.line_items || []).map((item: any) => ({
    name: item.name || item.title || "Item",
    sku: item.sku || item.name || "SKU-001",
    quantity: Number(item.quantity) || 1,
    unitPrice: Number(item.price) || 0,
  }));

  const orderAmount = products.reduce(
    (sum: number, p: any) => sum + (p.unitPrice * p.quantity),
    0
  );

  const paymentType = (body.payment_mode || body.paymentType || "prepaid").toString().toLowerCase() === "cod" ? "cod" : "prepaid";

  // Resolve default pickup address
  let pickupAddressId = store.defaultPickupAddressId;
  if (!pickupAddressId) {
    const defaultAddr = await PickupAddress.findOne({ userId: store.userId, isDefault: true, isActive: true }) ||
      await PickupAddress.findOne({ userId: store.userId, isActive: true });
    if (defaultAddr) {
      pickupAddressId = defaultAddr._id;
    }
  }

  const orderId = await generateOrderId(new Date());

  const order = new Order({
    userId: store.userId,
    orderId,
    clientOrderId: shopifyOrderId || orderId,
    orderDate: new Date().toISOString().split("T")[0],
    orderType: "B2C",
    shipmentFlow: "forward",
    paymentType,
    status: "created",
    channel: "shopify",
    shopDomain: store.shopDomain,
    channelOrderId: shopifyOrderId || undefined,
    serviceProvider: "unassigned",
    pickupAddressId,
    deliveryAddress: {
      contactName: buyerName,
      phone: buyerPhone || "9999999999",
      addressLine1: shipping.address_line_1 || shipping.address1 || "Delivery Address",
      addressLine2: shipping.address_line_2 || shipping.address2 || "",
      city: shipping.city || "City",
      state: shipping.state || "State",
      country: "India",
      pincode: pincode.length === 6 ? pincode : "400001",
    },
    weight: Number(body.weight) || 500,
    length: Number(body.length) || 10,
    breadth: Number(body.breadth) || 10,
    height: Number(body.height) || 10,
    chargeableWeight: Number(body.weight) || 500,
    products: products.length > 0 ? products : [{ name: "Product", quantity: 1, unitPrice: orderAmount }],
    orderAmount,
    codAmount: paymentType === "cod" ? orderAmount : 0,
  });

  await order.save();
  logger.info(`${TAG} Order '${order.orderId}' created via incoming webhook (shopify_order_id: ${shopifyOrderId})`);

  res.status(201).json({
    success: true,
    message: "Order created successfully in SearchCraft",
    shopify_order_id: shopifyOrderId || order.channelOrderId,
    order_id: order.orderId,
    order,
  });
}

/**
 * POST /api/webhooks/demopanel/fulfillment-create
 * Incoming fulfillment event.
 * Accepts: domain, shopify_order_id, status, tracking_number, courier_partner
 */
export async function handleIncomingFulfillmentCreate(req: Request, res: Response) {
  const { domain, shopify_order_id, status, tracking_number, courier_partner } = req.body;

  if (!shopify_order_id) {
    throw new AppError(400, "'shopify_order_id' is required");
  }

  const order = await Order.findOne({
    $or: [
      { channelOrderId: String(shopify_order_id) },
      { clientOrderId: String(shopify_order_id) },
      { orderId: String(shopify_order_id) },
    ],
  });

  if (!order) {
    throw new AppError(404, `Order with shopify_order_id '${shopify_order_id}' not found in SearchCraft`);
  }

  const isBookedBySearchCraft = !!order.awb && (order.rate?.totalCharge ?? 0) > 0;

  if (isBookedBySearchCraft) {
    // This is an echo of the fulfillment SearchCraft itself triggered; ignore it.
    logger.debug(`${TAG} Ignoring fulfillment echo for SearchCraft-booked order '${order.orderId}'`);
    return res.json({
      success: true,
      message: "Order already managed by SearchCraft",
      demopanel_order_id: order._id,
      status: order.status,
      awb: order.awb,
    });
  }

  // Order fulfilled by another platform — soft-delete it so it doesn't surface as pending.
  if (order.status === "created") {
    order.isDeleted = true;
    order.deletedAt = new Date();
    await order.save();
    logger.info(`${TAG} Order '${order.orderId}' fulfilled externally — soft-deleted from SearchCraft`);
    return res.json({
      success: true,
      message: "Order fulfilled externally and removed from SearchCraft",
    });
  }

  // Order is in a state beyond "created" but not booked by SearchCraft — unusual; just log.
  logger.info(`${TAG} Order '${order.orderId}' externally fulfilled — no status change (current: '${order.status}')`);

  order.fulfillmentStatus = status || "fulfilled";
  if (tracking_number) order.awb = String(tracking_number).trim();
  if (courier_partner) order.serviceProvider = String(courier_partner).trim().toLowerCase();

  await order.save();
  logger.info(`${TAG} Order '${order.orderId}' fulfillment updated (status: ${order.status}, awb: ${order.awb})`);

  res.json({
    success: true,
    message: "Fulfillment recorded successfully in SearchCraft",
    demopanel_order_id: order._id,
    status: order.status,
    awb: order.awb,
  });
}

/**
 * POST /api/webhooks/demopanel/shipment
 * Incoming shipment tracking details.
 * Accepts: domain, shopify_order_id, awb_number, tracking_number, tracking_url, courier_name
 */
export async function handleIncomingShipmentCreate(req: Request, res: Response) {
  const { domain, shopify_order_id, awb_number, tracking_number, tracking_url, courier_name } = req.body;

  if (!shopify_order_id) {
    throw new AppError(400, "'shopify_order_id' is required");
  }

  const order = await Order.findOne({
    $or: [
      { channelOrderId: String(shopify_order_id) },
      { clientOrderId: String(shopify_order_id) },
      { orderId: String(shopify_order_id) },
    ],
  });

  if (!order) {
    throw new AppError(404, `Order with shopify_order_id '${shopify_order_id}' not found in SearchCraft`);
  }

  const awb = awb_number || tracking_number;
  if (awb) order.awb = String(awb).trim();
  if (courier_name) order.serviceProvider = String(courier_name).trim().toLowerCase();
  if (order.status === "created") order.status = "booked";

  await order.save();

  // Create tracking milestone
  await TrackingEvent.create({
    orderId: order._id,
    userId: order.userId,
    awb: order.awb || "PENDING",
    statusCode: "shipped",
    statusText: `Shipment created with ${courier_name || order.serviceProvider}`,
    remarks: tracking_url || "",
    source: "system",
  });

  logger.info(`${TAG} Order '${order.orderId}' shipment recorded with AWB=${order.awb}`);

  res.json({
    success: true,
    message: "Shipment recorded successfully in SearchCraft",
    shopify_order_id,
    order_id: order.orderId,
    awb: order.awb,
  });
}

/**
 * POST /api/webhooks/demopanel/order-status
 * Incoming order status update.
 * Accepts: domain, shopify_order_id, status
 */
export async function handleIncomingOrderStatus(req: Request, res: Response) {
  const { domain, shopify_order_id, status } = req.body;

  if (!shopify_order_id) {
    throw new AppError(400, "'shopify_order_id' is required");
  }
  if (!status) {
    throw new AppError(400, "'status' is required");
  }

  const order = await Order.findOne({
    $or: [
      { channelOrderId: String(shopify_order_id) },
      { clientOrderId: String(shopify_order_id) },
      { orderId: String(shopify_order_id) },
    ],
  });

  if (!order) {
    throw new AppError(404, `Order with shopify_order_id '${shopify_order_id}' not found in SearchCraft`);
  }

  const normalizedStatus = String(status).trim().toLowerCase();
  order.channelOrderStatus = status;

  if (["created", "booked", "in_transit", "out_for_delivery", "delivered", "rto", "cancelled"].includes(normalizedStatus)) {
    order.status = normalizedStatus as any;
  }

  if (normalizedStatus === "delivered" && !order.deliveredAt) {
    order.deliveredAt = new Date();
  }
  if (normalizedStatus === "cancelled" && !order.cancelledAt) {
    order.cancelledAt = new Date();
    order.cancellationReason = "Cancelled via status update";
  }

  await order.save();

  await TrackingEvent.create({
    orderId: order._id,
    userId: order.userId,
    awb: order.awb || "PENDING",
    statusCode: normalizedStatus,
    statusText: `Status updated to ${status}`,
    source: "system",
  });

  logger.info(`${TAG} Order '${order.orderId}' status updated to '${normalizedStatus}' via incoming webhook`);

  res.json({
    success: true,
    message: `Order status updated to ${status}`,
    shopify_order_id,
    order_id: order.orderId,
    status: order.status,
  });
}
