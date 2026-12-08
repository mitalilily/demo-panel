import type { Request, Response, NextFunction } from "express";
import mongoose from "mongoose";
import { Order, type IOrder } from "../models/Order.js";
import { ShopifyStore, type IShopifyStore } from "../models/ShopifyStore.js";
import { PickupAddress } from "../models/PickupAddress.js";
import { TrackingEvent } from "../models/TrackingEvent.js";
import { User } from "../models/User.js";
import { generateOrderId } from "../services/idGenerator.js";
import { normalizeShopDomain } from "../services/shopify.js";
import { cancelOrder } from "../services/orderCancellation.js";
import { AppError } from "../utils/AppError.js";
import logger from "../config/logger.js";

const TAG = "[ShopifyAppController]";

// Extend Request to include shopifyStore & userId
export interface ShopifyAppRequest extends Request {
  shopifyStore?: IShopifyStore;
  userId?: string;
}

/**
 * Normalizes phone numbers to standard 10-digit Indian mobile.
 * Strips '+91', spaces, dashes, parentheses, or leading zeros.
 */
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

function calculateChargeableWeight(weightG: number, length: number, breadth: number, height: number): number {
  const volumetricG = (length * breadth * height) / 5;
  return Math.ceil(Math.max(weightG, volumetricG));
}

/**
 * True when SearchCraft booked the shipment (createOrder sets the AWB and the charged rate).
 * Orders fulfilled outside SearchCraft come in with a zero rate, even when they carry an AWB.
 */
function isBookedBySearchCraft(order: IOrder): boolean {
  return !!order.awb && (order.rate?.totalCharge ?? 0) > 0;
}

/**
 * Applies a cancellation that came from Shopify. A shipment SearchCraft booked goes through
 * cancelOrder() so the courier is cancelled and the wallet refunded; any other order is
 * only marked cancelled here. Returns the latest copy of the order.
 */
async function applyShopifyCancellation(order: IOrder, userId: string, reason: string): Promise<IOrder> {
  if (order.status === "cancelled") return order;

  if (!isBookedBySearchCraft(order)) {
    order.status = "cancelled";
    order.cancelledAt = new Date();
    order.cancellationReason = reason;
    await order.save();
    logger.info(`${TAG} Order '${order.orderId}' marked cancelled via Shopify`);
    return order;
  }

  // Persist the Shopify status fields first — cancelOrder reloads the order from the DB.
  await order.save();
  try {
    const result = await cancelOrder(order._id.toString(), userId, reason);
    logger.info(`${TAG} Order '${order.orderId}' cancelled in Shopify — shipment ${result.outcome} (AWB ${order.awb})`);
    return result.order;
  } catch (err) {
    logger.warn(
      `${TAG} Order '${order.orderId}' was cancelled in Shopify but its shipment could not be cancelled — ${(err as Error).message}`,
    );
    return order;
  }
}

/**
 * Middleware: Authenticates incoming requests from the Shopify App
 * via `x-store-token` header, `Authorization: Bearer <token>`, or body `storeToken`.
 */
export async function requireShopifyStoreAuth(req: ShopifyAppRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const rawToken = (
      req.headers["x-store-token"] ||
      req.headers["store-token"] ||
      (req.headers.authorization?.startsWith("Bearer ") ? req.headers.authorization.slice(7) : undefined) ||
      req.body?.storeToken ||
      req.query?.storeToken
    )?.toString().trim();

    const rawShop = (req.body?.shopDomain || req.query?.shopDomain || req.body?.shop || req.query?.shop)?.toString();
    const cleanShop = rawShop ? normalizeShopDomain(rawShop) : undefined;

    if (!rawToken && !cleanShop) {
      res.status(401).json({
        success: false,
        error: "Authentication required: 'x-store-token' header or storeToken is missing",
      });
      return;
    }

    let store: IShopifyStore | null = null;

    if (rawToken) {
      store = await ShopifyStore.findOne({
        $or: [
          { storeToken: rawToken },
          ...(mongoose.Types.ObjectId.isValid(rawToken) ? [{ _id: rawToken }] : []),
        ],
        isActive: true,
      });
    }

    // Fallback: If token not directly matched but shopDomain is provided, check store
    if (!store && cleanShop) {
      store = await ShopifyStore.findOne({ shopDomain: cleanShop, isActive: true });
    }

    // Fallback: Check User model if merchantId or shopifyStoreToken matches
    if (!store && rawToken) {
      const user = await User.findOne({
        $or: [
          { merchantId: rawToken },
          ...(mongoose.Types.ObjectId.isValid(rawToken) ? [{ _id: rawToken }] : []),
        ],
        isActive: true,
      }).lean();

      if (user) {
        req.userId = user._id.toString();
        return next();
      }
    }

    if (!store) {
      logger.warn(`${TAG} Store authentication failed for invalid token='${rawToken || "none"}' (path=${req.path})`);
      res.status(401).json({
        success: false,
        error: "Invalid or unrecognized SearchCraft storeToken. Please check your token in SearchCraft settings.",
      });
      return;
    }

    req.shopifyStore = store;
    req.userId = store.userId.toString();
    next();
  } catch (err: any) {
    logger.error(`${TAG} Unexpected error in requireShopifyStoreAuth:`, err);
    res.status(500).json({
      success: false,
      error: "Authentication processing error",
    });
  }
}

/**
 * POST /api/v1/shopify-app/verify-token
 * Also accessible via /api/v1/channels/shopify/embedded/verify-token
 */
export async function handleShopifyVerifyToken(req: Request, res: Response) {
  const token = (req.body.storeToken || req.body.token || req.body.uuid || "").toString().trim();
  const rawShop = req.body.shopDomain || req.body.shop || req.body.storeUrl;

  if (!token) {
    throw new AppError(400, "storeToken is required");
  }

  const store = await ShopifyStore.findOne({
    $or: [
      { storeToken: token },
      { _id: mongoose.Types.ObjectId.isValid(token) ? token : undefined },
    ],
    isActive: true,
  });

  if (!store) {
    throw new AppError(404, "Invalid SearchCraft storeToken");
  }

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
    storeName: store.storeName || (store.shopDomain ? store.shopDomain.split(".")[0] : "Shopify Store"),
  });
}

/**
 * POST /api/v1/shopify-app/orders
 * Creates or synchronizes an order from the Shopify App into SearchCraft.
 * Supports both flat payloads and nested Shopify payloads (customer, shipping_address, package).
 */
export async function handleShopifyCreateOrder(req: ShopifyAppRequest, res: Response) {
  const userId = req.userId!;
  const store = req.shopifyStore;
  const body = req.body;
  const clientOrderId = (
    body.channelOrderId ||
    body.shopify_order_id ||
    body.shopifyOrderId ||
    body.orderId ||
    body.clientOrderId ||
    body.orderNumber ||
    body.name ||
    body.id ||
    ""
  ).toString().trim();

  if (!clientOrderId) {
    throw new AppError(400, "Order identifier ('channelOrderId' or 'shopify_order_id') is required");
  }

  const channelOrderId = (
    body.channelOrderId ||
    body.shopify_order_id ||
    body.shopifyOrderId ||
    body.id ||
    clientOrderId
  ).toString().trim();

  const channelOrderName = (
    body.shopify_order_name ||
    body.shopifyOrderName ||
    body.name ||
    body.order_name ||
    ""
  ).toString().trim() || undefined;

  // ── 1. Check for duplicate order (Idempotency) ──
  const idempotencyQuery: any[] = [
    { channelOrderId },
    { clientOrderId },
    { orderId: clientOrderId },
  ];

  if (body.demopanel_order_id && mongoose.Types.ObjectId.isValid(body.demopanel_order_id)) {
    idempotencyQuery.push({ _id: body.demopanel_order_id });
  }

  const demoPanelNote = (body.note_attributes || []).find((n: any) => n.name === 'demopanel_order_id');
  if (demoPanelNote && mongoose.Types.ObjectId.isValid(demoPanelNote.value)) {
    idempotencyQuery.push({ _id: demoPanelNote.value });
  }

  const existingOrder = await Order.findOne({
    userId,
    $or: idempotencyQuery,
  });

  if (existingOrder) {
    // If we matched via demopanel_order_id but it lacked a channelOrderId, link them now!
    if (!existingOrder.channelOrderId && channelOrderId) {
      existingOrder.channelOrderId = channelOrderId;
    }

    // If order already exists, update status sync & return existing
    if (body.channelOrderStatus) existingOrder.channelOrderStatus = body.channelOrderStatus;
    if (body.financialStatus) existingOrder.financialStatus = body.financialStatus;
    if (body.fulfillmentStatus) existingOrder.fulfillmentStatus = body.fulfillmentStatus;

    let syncedOrder: IOrder = existingOrder;
    if (body.channelOrderStatus?.toLowerCase() === "cancelled" || body.status === "cancelled" || body.financialStatus === "refunded") {
      syncedOrder = await applyShopifyCancellation(existingOrder, userId, body.cancelReason || "Cancelled in Shopify");
    } else {
      await existingOrder.save();
    }

    logger.info(`${TAG} Order '${clientOrderId}' already exists for user ${userId}. Updated Shopify status.`);
    return res.status(200).json({
      success: true,
      message: "Order already synced in SearchCraft (status updated)",
      order: syncedOrder,
      isExisting: true,
    });
  }

  // ── 2. Skip orders already fulfilled outside SearchCraft ──
  // If the order arrives already fulfilled it was booked by another platform (e.g. Add2Ship).
  // Creating it in SearchCraft would surface it as a pending shipment — skip it instead.
  const incomingFulfillmentStatus = (body.fulfillmentStatus || body.fulfillment_status || "").toString().toLowerCase();
  const incomingChannelStatus = (body.channelOrderStatus || "").toString().toLowerCase();
  if (incomingFulfillmentStatus === "fulfilled" || incomingChannelStatus === "fulfilled") {
    logger.info(`${TAG} Order '${clientOrderId}' skipped — already fulfilled outside SearchCraft`);
    return res.status(200).json({
      success: true,
      message: "Order skipped — already fulfilled outside SearchCraft",
      skipped: true,
    });
  }

  // ── 3. Validate & format delivery address ──
  // Supports flat buyerName or nested customer.name / shipping_address.name
  const buyerName = (
    body.buyerName ||
    body.customer?.name ||
    (body.customer?.first_name ? `${body.customer.first_name} ${body.customer.last_name || ""}`.trim() : "") ||
    body.shippingAddress?.name ||
    body.shipping_address?.name ||
    ""
  ).toString().trim();

  if (!buyerName || buyerName.length < 2) {
    throw new AppError(400, "Valid buyerName (at least 2 letters) is required");
  }

  const rawPhone =
    body.buyerPhone ||
    body.customer?.phone ||
    body.shippingAddress?.phone ||
    body.shipping_address?.phone ||
    body.phone;

  const buyerPhone = cleanPhone(rawPhone);
  if (!/^[6-9]\d{9}$/.test(buyerPhone)) {
    throw new AppError(400, `Valid 10-digit Indian phone number required (received: '${rawPhone || ""}')`);
  }

  const address = (
    body.address ||
    body.shippingAddress?.address1 ||
    body.shipping_address?.address_line_1 ||
    body.shipping_address?.address1 ||
    ""
  ).toString().trim();

  if (address.length < 5) {
    throw new AppError(400, "Shipping address must be at least 5 characters");
  }

  const address2 =
    body.address2 ||
    body.shippingAddress?.address2 ||
    body.shipping_address?.address_line_2 ||
    body.shipping_address?.address2 ||
    undefined;

  const city = (body.city || body.shippingAddress?.city || body.shipping_address?.city || "").toString().trim();
  const state = (body.state || body.shippingAddress?.province || body.shipping_address?.state || "").toString().trim();
  const pincode = (body.pincode || body.shippingAddress?.zip || body.shipping_address?.postal_code || "").toString().trim();

  if (!city) throw new AppError(400, "City is required");
  if (!state) throw new AppError(400, "State is required");
  if (!/^[1-9][0-9]{5}$/.test(pincode)) {
    throw new AppError(400, "Valid 6-digit Indian pincode required");
  }

  // ── 3. Products & Amounts ──
  const rawProducts = Array.isArray(body.products) ? body.products : (Array.isArray(body.line_items) ? body.line_items : []);
  const products = rawProducts.length > 0
    ? rawProducts.map((p: any) => ({
      name: (p.name || p.title || "Shopify Item").toString().trim(),
      unitPrice: Math.max(0, Number(p.unitPrice ?? p.price ?? 0)),
      quantity: Math.max(1, Number(p.quantity ?? 1)),
    }))
    : [
      {
        name: "Shopify Item",
        unitPrice: Math.max(0, Number(body.orderAmount || 0)),
        quantity: 1,
      },
    ];

  const orderAmount = Number(body.orderAmount ?? body.total_price ?? 0);
  const paymentMode = (body.paymentType || body.payment_mode || body.gateway || "").toString().toLowerCase();
  const financialStatus = (body.financialStatus || body.financial_status || "").toString().toLowerCase();
  const paymentType: "prepaid" | "cod" = (paymentMode === "cod" || paymentMode === "cash_on_delivery" || financialStatus === "pending")
    ? "cod"
    : "prepaid";
  const codAmount = paymentType === "cod" ? Number(body.codAmount ?? orderAmount) : 0;

  // ── 4. Dimensions & Weight ──
  // Package weight in grams (Shopify sends grams or kg)
  let weight = Number(body.weight ?? body.package?.weight ?? 500);
  if (weight <= 0) weight = 500;
  // If weight looks like kg (e.g. 0.5), convert to grams
  if (weight < 10) weight = Math.round(weight * 1000);

  const length = Math.max(1, Number(body.length ?? body.package?.length ?? 10));
  const breadth = Math.max(1, Number(body.breadth ?? body.package?.breadth ?? 10));
  const height = Math.max(1, Number(body.height ?? body.package?.height ?? 10));
  const chargeableWeight = calculateChargeableWeight(weight, length, breadth, height);

  // ── 5. Pickup Address (Auto-pick Primary address from Manage Pickup Addresses) ──
  let pickupAddressId = body.pickupAddressId || store?.defaultPickupAddressId;
  if (!pickupAddressId) {
    const primaryPickup = await PickupAddress.findOne({ userId, isActive: true })
      .sort({ isPrimary: -1, createdAt: 1 })
      .lean();
    if (primaryPickup) {
      pickupAddressId = primaryPickup._id;
    }
  }

  if (!pickupAddressId) {
    throw new AppError(400, "No active pickup address found. Please add a pickup address in SearchCraft under Manage Pickup Addresses before syncing orders.");
  }

  // ── 6. Generate SearchCraft Order ID ──
  const orderDate = body.orderDate || new Date().toISOString().slice(0, 10);
  const orderId = await generateOrderId(new Date(`${orderDate}T00:00:00`));

  const channelOrderStatus = body.channelOrderStatus || (body.cancelled_at || body.status === "cancelled" ? "Cancelled" : "Unfulfilled");
  const shopDomain = body.shopDomain || store?.shopDomain;

  const newOrder = await Order.create({
    userId,
    orderId,
    clientOrderId,
    orderDate,
    orderType: "B2C",
    shipmentFlow: "forward",
    paymentType,
    status:
      channelOrderStatus.toLowerCase() === "cancelled" || body.status === "cancelled"
        ? "cancelled"
        : (body.fulfillmentStatus === "fulfilled" || channelOrderStatus.toLowerCase() === "fulfilled"
          ? "booked"
          : "created"),

    // Channel metadata
    channel: "shopify",
    shopDomain,
    channelOrderId,
    channelOrderName,
    channelOrderStatus,
    financialStatus: body.financialStatus || body.financial_status || (paymentType === "cod" ? "pending" : "paid"),
    fulfillmentStatus: body.fulfillmentStatus || (channelOrderStatus.toLowerCase() === "fulfilled" ? "fulfilled" : "unfulfilled"),
    customerNotes: body.customerNotes || body.note,

    // Courier details (pending until seller ships in SearchCraft or fulfilled externally)
    awb: body.awb || body.trackingNumber || undefined,
    courierId: body.courierId || undefined,
    serviceProvider: body.serviceProvider || body.courierName || "unassigned",
    pickupAddressId: pickupAddressId || undefined,

    // Delivery address
    deliveryAddress: {
      contactName: buyerName,
      phone: buyerPhone,
      email: body.buyerEmail || body.customer?.email || body.email || undefined,
      addressLine1: address,
      addressLine2: address2,
      city,
      state,
      country: body.country || body.shippingAddress?.country || "India",
      pincode,
    },

    // Package & Products
    weight,
    length,
    breadth,
    height,
    chargeableWeight,
    products,
    orderAmount,
    codAmount,

    rate: {
      forward: 0,
      rto: 0,
      codCharges: 0,
      otherCharges: 0,
      freightCharge: 0,
      totalCharge: 0,
      zone: "",
    },
  });

  if (store) {
    store.lastOrderSyncedAt = new Date();
    await store.save().catch(() => { });
  }

  logger.info(`${TAG} Shopify order created — ${newOrder.orderId} (Shopify #${clientOrderId}, store: ${shopDomain || "unknown"})`);

  res.status(201).json({
    success: true,
    message: "Shopify order created successfully in SearchCraft",
    order: newOrder,
  });
}

/**
 * PATCH /api/v1/shopify-app/orders/:orderId
 * POST /api/v1/shopify-app/orders/update
 * Updates status, fulfillment, financial status, or address of an existing Shopify order.
 */
export async function handleShopifyUpdateOrder(req: ShopifyAppRequest, res: Response) {
  const userId = req.userId!;
  const body = req.body;
  const orderRef = (
    body.channelOrderId ||
    body.shopify_order_id ||
    body.shopifyOrderId ||
    req.params.shopifyOrderId ||
    req.params.orderId ||
    body.orderId ||
    body.clientOrderId ||
    body.orderNumber ||
    body.name ||
    ""
  ).toString().trim();

  if (!orderRef) {
    throw new AppError(400, "Order identifier ('channelOrderId' or 'shopify_order_id') is required to update order");
  }

  const order = await Order.findOne({
    userId,
    $or: [
      { channelOrderId: orderRef },
      { clientOrderId: orderRef },
      { orderId: orderRef },
      ...(mongoose.Types.ObjectId.isValid(orderRef) ? [{ _id: orderRef }] : []),
    ],
  });

  if (!order) {
    throw new AppError(404, `Order '${orderRef}' not found for this store in SearchCraft`);
  }

  // Update Shopify-specific statuses
  if (body.channelOrderStatus) {
    order.channelOrderStatus = body.channelOrderStatus;
  }
  if (body.financialStatus || body.financial_status) {
    order.financialStatus = body.financialStatus || body.financial_status;
  }
  if (body.fulfillmentStatus || body.fulfillment_status) {
    order.fulfillmentStatus = body.fulfillmentStatus || body.fulfillment_status;
  }

  // If status is cancelled, reflect cancellation in SearchCraft
  const isCancelled =
    body.channelOrderStatus?.toLowerCase() === "cancelled" ||
    body.status === "cancelled" ||
    body.cancelled_at;

  if (isCancelled && order.status !== "cancelled") {
    const cancelledOrder = await applyShopifyCancellation(order, userId, body.cancelReason || "Cancelled in Shopify");
    return res.json({
      success: true,
      message: "Order updated successfully in SearchCraft",
      order: cancelledOrder,
    });
  }

  // If order is fulfilled in Shopify, move it from "created" (Pending) to "booked" (Booked tab)
  const isFulfilled =
    body.fulfillmentStatus === "fulfilled" ||
    body.channelOrderStatus?.toLowerCase() === "fulfilled";

  if (isFulfilled && isBookedBySearchCraft(order)) {
    // Echo of the fulfillment SearchCraft sent after booking; the courier flow already owns this order's status.
    logger.debug(`${TAG} Order '${order.orderId}' fulfilled in Shopify by SearchCraft booking — status left as '${order.status}'`);
  } else if (isFulfilled) {
    // Order was fulfilled by another platform (e.g. Add2Ship). If it hasn't been processed by SearchCraft
    // (status "created" means never booked here), soft-delete it so it doesn't appear as a pending shipment.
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
    // For any other status the order has already been partially processed here; just log and leave it.
    logger.info(`${TAG} Order '${order.orderId}' externally fulfilled — no status change (current: '${order.status}')`);
  }

  // Allow address correction if order has not yet been shipped
  if (order.status === "created" || order.status === "booked") {
    const shipping = body.shipping_address || body.shippingAddress || {};

    if (body.buyerName || shipping.name) {
      order.deliveryAddress.contactName = (body.buyerName || shipping.name).trim();
    }
    if (body.buyerPhone || shipping.phone) {
      const clean = cleanPhone(body.buyerPhone || shipping.phone);
      if (/^[6-9]\d{9}$/.test(clean)) order.deliveryAddress.phone = clean;
    }
    if (body.address || shipping.address1 || shipping.address_line_1) {
      order.deliveryAddress.addressLine1 = (body.address || shipping.address1 || shipping.address_line_1).trim();
    }
    if (body.address2 !== undefined || shipping.address2 || shipping.address_line_2) {
      order.deliveryAddress.addressLine2 = (body.address2 || shipping.address2 || shipping.address_line_2 || "").trim();
    }
    if (body.city || shipping.city) {
      order.deliveryAddress.city = (body.city || shipping.city).trim();
    }
    if (body.state || shipping.state || shipping.province) {
      order.deliveryAddress.state = (body.state || shipping.state || shipping.province).trim();
    }
    const pin = body.pincode || shipping.pincode || shipping.postal_code || shipping.zip;
    if (pin && /^[1-9][0-9]{5}$/.test(String(pin).trim())) {
      order.deliveryAddress.pincode = String(pin).trim();
    }
    if (body.pickupAddressId) {
      order.pickupAddressId = body.pickupAddressId;
    }
  }

  await order.save();
  logger.info(`${TAG} Order '${order.orderId}' updated via Shopify app (channelOrderStatus: ${order.channelOrderStatus}, status: ${order.status})`);

  res.json({
    success: true,
    message: "Order updated successfully in SearchCraft",
    order,
  });
}

/**
 * POST /api/v1/shopify-app/orders/:shopifyOrderId/shipment
 * Logs a tracking event/milestone (e.g. in_transit, out_for_delivery, delivered) for an order.
 */
export async function handleShopifyShipmentEvent(req: ShopifyAppRequest, res: Response) {
  const userId = req.userId!;
  const orderRef = (
    req.params.shopifyOrderId ||
    req.params.orderId ||
    req.body.shopify_order_id ||
    req.body.orderId ||
    ""
  ).toString().trim();

  const { status, location, description, awb, courier } = req.body;

  if (!orderRef) {
    throw new AppError(400, "shopifyOrderId is required");
  }

  const order = await Order.findOne({
    userId,
    $or: [
      { clientOrderId: orderRef },
      { orderId: orderRef },
      { channelOrderId: orderRef },
      ...(mongoose.Types.ObjectId.isValid(orderRef) ? [{ _id: orderRef }] : []),
    ],
  });

  if (!order) {
    throw new AppError(404, `Order '${orderRef}' not found for this store in SearchCraft`);
  }

  if (status) {
    if (status === "in_transit" || status === "out_for_delivery" || status === "delivered" || status === "shipped") {
      order.status = status as any;
    }
    order.channelOrderStatus = status;
  }
  if (awb && !order.awb) order.awb = String(awb).trim();
  if (courier && order.serviceProvider === "unassigned") order.serviceProvider = String(courier).trim().toLowerCase();

  await order.save();

  // Create tracking event
  const event = await TrackingEvent.create({
    orderId: order._id,
    userId: order.userId,
    awb: order.awb || "PENDING",
    statusCode: status || "in_transit",
    statusText: description || `Shipment ${status || "update"}`,
    location: location || "",
    source: "system",
  });

  logger.info(`${TAG} Shipment tracking event logged for order '${order.orderId}' (status: ${status})`);

  res.json({
    success: true,
    message: "Shipment tracking event recorded",
    orderId: order.orderId,
    clientOrderId: order.clientOrderId,
    status: order.status,
    event,
  });
}

/**
 * GET /api/v1/shopify-app/shipments/:awbNumber
 * Looks up live tracking status and event history by AWB number.
 */
export async function handleShopifyTrackingLookup(req: ShopifyAppRequest, res: Response) {
  const userId = req.userId!;
  const awb = (req.params.awbNumber || "").trim();

  if (!awb) {
    throw new AppError(400, "awbNumber is required");
  }

  const order = await Order.findOne({
    userId,
    $or: [
      { awb },
      { clientOrderId: awb },
      { orderId: awb },
      { channelOrderId: awb },
    ],
  });

  if (!order) {
    throw new AppError(404, `Shipment with AWB / Reference '${awb}' not found for this store`);
  }

  const events = await TrackingEvent.find({ orderId: order._id }).sort({ createdAt: 1 }).lean();

  res.json({
    success: true,
    awb: order.awb,
    orderId: order.orderId,
    clientOrderId: order.clientOrderId,
    courier: order.serviceProvider,
    currentStatus: order.status,
    channelOrderStatus: order.channelOrderStatus,
    events: events.map((e) => ({
      statusCode: e.statusCode,
      statusText: e.statusText,
      location: e.location || "",
      remarks: e.remarks || "",
      time: e.createdAt,
    })),
  });
}

/**
 * GET /api/v1/shopify-app/orders
 * Returns list of recent Shopify orders for the authenticated store.
 */
export async function handleShopifyListOrders(req: ShopifyAppRequest, res: Response) {
  const userId = req.userId!;
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20));

  const filter: any = { userId, channel: "shopify" };
  if (req.shopifyStore?.shopDomain) {
    filter.shopDomain = req.shopifyStore.shopDomain;
  }

  const [orders, total] = await Promise.all([
    Order.find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    Order.countDocuments(filter),
  ]);

  res.json({
    success: true,
    orders,
    pagination: {
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    },
  });
}
