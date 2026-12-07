import type { Request, Response } from "express";
import mongoose from "mongoose";
import { createOrder, type CreateOrderInput } from "../services/orderCreation.js";
import { bulkCreateB2COrders, bulkCreateB2BOrders } from "../services/bulkOrderCreation.js";
import { createBulkOrderBatch, getBulkBatchStatus, listActiveBulkBatches, exportFailedRowsCsv } from "../services/bulkOrderBatch.js";
import { bulkManifestB2COrders } from "../services/bulkManifest.js";
import { Order, type OrderStatus } from "../models/Order.js";
import { PickupAddress } from "../models/PickupAddress.js";
import { parseSortParams } from "../utils/parseQuery.js";
import logger from "../config/logger.js";
import { randomUUID } from "node:crypto";
import { uploadDocument } from "../services/storage.js";
import { AppError } from "../utils/AppError.js";

const TAG = "[OrderController]";
const ORDER_SORT_FIELDS = ["createdAt", "orderAmount", "rate.totalCharge", "rate.freightCharge", "status"];
const DEFAULT_PICKUP_TIME = "10:00";
const RTO_STATUSES: OrderStatus[] = ["rto_initiated", "rto_in_transit", "rto_delivered"];

function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

function stringOrDefault(value: unknown, fallback: string): string {
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

function csvEscape(value: unknown): string {
  const str = value == null ? "" : String(value);
  return /[",\n\r]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
}

function statusFilter(status: unknown): Record<string, unknown> {
  if (typeof status !== "string" || !status) return {};
  if (status === "pending") return { status: "created" };
  if (status === "failed") return { status: "created", awb: { $in: [null, ""] }, cancellationError: { $type: "string", $ne: "" } };
  if (status === "rto") return { status: { $in: RTO_STATUSES } };
  if (status === "booked") return { status: { $in: ["booked", "pickup_initiated"] } };
  return { status };
}

function pickupAddressFilter(value: unknown): mongoose.Types.ObjectId | undefined {
  if (!value) return undefined;
  if (typeof value !== "string" || !mongoose.isValidObjectId(value)) {
    throw new AppError(400, "Invalid warehouse filter");
  }
  return new mongoose.Types.ObjectId(value);
}

function applySearchFilter(req: Request, filter: Record<string, unknown>) {
  const { search } = req.query;
  if (!search || typeof search !== "string") return;
  const q = search.trim();
  const searchField = typeof req.query.searchField === "string" ? req.query.searchField : "";
  if (searchField === "awb") {
    const values = q.split(",").map((v) => v.trim()).filter(Boolean);
    filter.awb = values.length > 1 ? { $in: values } : { $regex: values[0] ?? q, $options: "i" };
  } else if (searchField === "orderId") {
    const values = q.split(",").map((v) => v.trim()).filter(Boolean);
    filter.$or = values.length > 1
      ? [{ orderId: { $in: values } }, { clientOrderId: { $in: values } }]
      : [{ orderId: { $regex: values[0] ?? q, $options: "i" } }, { clientOrderId: { $regex: values[0] ?? q, $options: "i" } }];
  } else if (searchField === "customer") {
    filter.$or = [
      { "deliveryAddress.contactName": { $regex: q, $options: "i" } },
      { "deliveryAddress.email": { $regex: q, $options: "i" } },
      { "deliveryAddress.phone": { $regex: q, $options: "i" } },
    ];
  } else {
    filter.$or = [
      { orderId: { $regex: q, $options: "i" } },
      { clientOrderId: { $regex: q, $options: "i" } },
      { awb: { $regex: q, $options: "i" } },
      { "deliveryAddress.contactName": { $regex: q, $options: "i" } },
      { "deliveryAddress.city": { $regex: q, $options: "i" } },
      { "deliveryAddress.email": { $regex: q, $options: "i" } },
      { "deliveryAddress.phone": { $regex: q, $options: "i" } },
    ];
  }
}

function buildOrderListFilter(req: Request, userId: string): Record<string, unknown> {
  const { status, orderType, shipmentFlow, paymentType, pickupAddressId } = req.query;
  const filter: Record<string, unknown> = { userId, ...statusFilter(status) };
  if (orderType && typeof orderType === "string") filter.orderType = orderType;
  if (shipmentFlow && typeof shipmentFlow === "string") filter.shipmentFlow = shipmentFlow;
  if (paymentType && typeof paymentType === "string") filter.paymentType = paymentType;
  const pickupAddressObjectId = pickupAddressFilter(pickupAddressId);
  if (pickupAddressObjectId) filter.pickupAddressId = pickupAddressObjectId;
  applyOrderScope(req, filter);
  applySearchFilter(req, filter);
  return filter;
}

function applyOrderScope(req: Request, filter: Record<string, unknown>) {
  if (typeof req.query.serviceProvider === "string" && req.query.serviceProvider) filter.serviceProvider = req.query.serviceProvider;
  const bounds: Record<string, Date> = {};
  for (const [key, operator] of [["dateFrom", "$gte"], ["dateTo", "$lt"]]) {
    const value = req.query[key];
    if (!value) continue;
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new AppError(400, "Invalid date range");
    const parsed = new Date(`${value}T00:00:00+05:30`);
    if (!Number.isFinite(parsed.valueOf())) throw new AppError(400, "Invalid date range");
    if (new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) !== value) throw new AppError(400, "Invalid date range");
    bounds[operator] = new Date(parsed.valueOf() + (key === "dateTo" ? 86400000 : 0));
  }
  if (bounds.$gte && bounds.$lt && bounds.$gte >= bounds.$lt) throw new AppError(400, "Start date must not follow end date");
  if (Object.keys(bounds).length) filter.createdAt = bounds;
}

function buildStatsFilter(req: Request, userId: string): Record<string, unknown> {
  const { orderType, shipmentFlow, paymentType } = req.query;
  const filter: Record<string, unknown> = { userId: new mongoose.Types.ObjectId(userId) };
  if (orderType && typeof orderType === "string") filter.orderType = orderType;
  if (shipmentFlow && typeof shipmentFlow === "string") filter.shipmentFlow = shipmentFlow;
  if (paymentType && typeof paymentType === "string") filter.paymentType = paymentType;
  return filter;
}

export async function handleUploadInvoiceFile(req: Request, res: Response) {
  if (!req.file) throw new AppError(400, "Invoice file is required");
  const extensionByMime: Record<string, string> = {
    "application/pdf": "pdf",
    "image/png": "png",
    "image/jpeg": "jpg",
  };
  const extension = extensionByMime[req.file.mimetype];
  if (!extension) throw new AppError(400, "Invoice file must be PDF, PNG, or JPEG");

  const key = `order-invoices/${req.userId}/${Date.now()}-${randomUUID()}.${extension}`;
  await uploadDocument(key, req.file.buffer, req.file.mimetype);
  res.status(201).json({ fileUrl: key, originalName: req.file.originalname });
}

export async function handleCreateOrder(req: Request, res: Response) {
  const order = await createOrder({
    userId: req.userId!,
    orderId: req.body.orderId,
    channel: req.body.channel,
    shopDomain: req.body.shopDomain,
    channelOrderId: req.body.channelOrderId,
    channelOrderStatus: req.body.channelOrderStatus,
    orderDate: req.body.orderDate,
    orderType: req.body.orderType,
    shipmentFlow: req.body.shipmentFlow || "forward",
    paymentType: req.body.paymentType,
    buyerName: req.body.buyerName,
    buyerPhone: req.body.buyerPhone,
    buyerEmail: req.body.buyerEmail,
    address: req.body.address,
    address2: req.body.address2,
    city: req.body.city,
    state: req.body.state,
    pincode: req.body.pincode,
    weight: Number(req.body.weight),
    length: Number(req.body.length),
    breadth: Number(req.body.breadth),
    height: Number(req.body.height),
    chargeableWeight: Number(req.body.chargeableWeight),
    products: req.body.products,
    orderAmount: Number(req.body.orderAmount),
    codAmount: Number(req.body.codAmount),
    courierId: req.body.courierId,
    pickupAddressId: req.body.pickupAddressId,
    preferredPickupDate: stringOrDefault(req.body.preferredPickupDate, todayIsoDate()),
    preferredPickupTime: stringOrDefault(req.body.preferredPickupTime, DEFAULT_PICKUP_TIME),
    rate: req.body.rate,

    // B2B-specific fields
    ...(req.body.orderType === "B2B" && {
      companyName: req.body.companyName,
      companyGst: req.body.companyGst,
      packages: req.body.packages,
      invoices: req.body.invoices,
      chargesBreakdown: req.body.chargesBreakdown,
    }),
  });

  logger.info(`${TAG} Order created — ${order._id} (AWB: ${order.awb})`);
  res.status(201).json({ success: true, order });
}

// Normalise a raw request-body row into CreateOrderInput (numbers coerced).
function toCreateOrderInput(row: Record<string, unknown>): Omit<CreateOrderInput, "userId"> {
  return {
    orderId: row.orderId as string,
    channel: row.channel as string | undefined,
    shopDomain: row.shopDomain as string | undefined,
    channelOrderId: row.channelOrderId as string | undefined,
    channelOrderStatus: row.channelOrderStatus as string | undefined,
    orderDate: row.orderDate as string,
    orderType: row.orderType as "B2B" | "B2C",
    shipmentFlow: (row.shipmentFlow as "forward" | "reverse" | undefined) || "forward",
    paymentType: row.paymentType as "prepaid" | "cod",
    buyerName: row.buyerName as string,
    buyerPhone: row.buyerPhone as string,
    buyerEmail: row.buyerEmail as string | undefined,
    address: row.address as string,
    address2: row.address2 as string | undefined,
    city: row.city as string,
    state: row.state as string,
    pincode: row.pincode as string,
    weight: Number(row.weight),
    length: Number(row.length),
    breadth: Number(row.breadth),
    height: Number(row.height),
    chargeableWeight: Number(row.chargeableWeight),
    products: row.products as CreateOrderInput["products"],
    orderAmount: Number(row.orderAmount),
    codAmount: Number(row.codAmount),
    courierId: row.courierId as string,
    pickupAddressId: row.pickupAddressId as string,
    preferredPickupDate: stringOrDefault(row.preferredPickupDate, todayIsoDate()),
    preferredPickupTime: stringOrDefault(row.preferredPickupTime, DEFAULT_PICKUP_TIME),
    rate: row.rate as CreateOrderInput["rate"],
  };
}

export async function handleBulkCreateB2COrders(req: Request, res: Response) {
  const userId = req.userId!;
  const rows = (req.body.orders as Array<Record<string, unknown>>).map(toCreateOrderInput);
  logger.debug(`${TAG} Bulk B2C create — userId=${userId}, rows=${rows.length}`);
  const result = await bulkCreateB2COrders(rows, userId);
  res.status(200).json({ success: result.failedCount === 0, ...result });
}

export async function handleBulkCreateB2BOrders(req: Request, res: Response) {
  const userId = req.userId!;
  const rows = (req.body.orders as Array<Record<string, unknown>>).map((row) => {
    const base = toCreateOrderInput(row);
    // Pull B2B-only fields that toCreateOrderInput doesn't carry.
    return {
      ...base,
      companyName: row.companyName as string | undefined,
      companyGst: row.companyGst as string | undefined,
      packages: row.packages as CreateOrderInput["packages"],
      invoices: row.invoices as CreateOrderInput["invoices"],
      chargesBreakdown: row.chargesBreakdown as CreateOrderInput["chargesBreakdown"],
    };
  });
  logger.debug(`${TAG} Bulk B2B create — userId=${userId}, rows=${rows.length}`);
  const result = await bulkCreateB2BOrders(rows, userId);
  res.status(200).json({ success: result.failedCount === 0, ...result });
}

export async function handleCreateBulkOrderBatch(req: Request, res: Response) {
  const userId = req.userId!;
  const flow = req.body.flow === "B2B" ? "B2B" : "B2C";
  const fileName = req.body.fileName;
  const orders = Array.isArray(req.body.orders) ? req.body.orders : [];
  const isReferral = req.body.isReferral === true;

  if (orders.length === 0) {
    throw new AppError(400, "No orders provided for bulk batch");
  }

  const batch = await createBulkOrderBatch({
    userId,
    flow,
    fileName,
    rows: orders,
    isReferral,
  });

  res.status(202).json({
    success: true,
    message: isReferral
      ? `${batch.totalOrders} partner orders queued — they will be saved as Pending for courier assignment.`
      : `${batch.totalOrders} orders queued successfully for background AWB generation.`,
    ...batch,
  });
}

export async function handleGetBulkBatchStatus(req: Request, res: Response) {
  const userId = req.userId!;
  const batchId = req.params.batchId;
  const status = await getBulkBatchStatus(batchId, userId);
  res.status(200).json(status);
}

export async function handleDownloadBulkBatchFailures(req: Request, res: Response) {
  const { fileName, csv } = await exportFailedRowsCsv(req.params.batchId, req.userId!);
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);
  // The BOM makes Excel read the file as UTF-8, so ₹ and non-English names survive.
  res.send("﻿" + csv);
}

export async function handleListActiveBulkBatches(req: Request, res: Response) {
  const batches = await listActiveBulkBatches(req.userId!);
  res.status(200).json({ success: true, data: batches });
}

export async function handleRebookPendingOrder(req: Request, res: Response) {
  const existing = await Order.findOne({
    _id: req.params.id,
    userId: req.userId!,
    status: "created",
  }).lean();

  if (!existing) throw new AppError(404, "Pending order not found");
  if (existing.awb) throw new AppError(400, "Only pending orders without AWB can be reassigned");

    let pickupAddressId = req.body.pickupAddressId || existing.pickupAddressId?.toString();
    if (!pickupAddressId) {
      const defaultPickup = await PickupAddress.findOne({ userId: req.userId!, isActive: true })
        .sort({ isPrimary: -1, createdAt: 1 })
        .lean();
      if (!defaultPickup) throw new AppError(400, "Please add a pickup address before assigning a courier");
      pickupAddressId = defaultPickup._id.toString();
    }

    const order = await createOrder({
      existingOrderId: existing._id.toString(),
      userId: req.userId!,
      orderId: existing.clientOrderId || existing.orderId,
      channel: existing.channel,
      shopDomain: existing.shopDomain,
      channelOrderId: existing.channelOrderId,
      channelOrderStatus: existing.channelOrderStatus,
      orderDate: existing.orderDate,
      orderType: existing.orderType,
      shipmentFlow: existing.shipmentFlow,
      paymentType: existing.paymentType,
      buyerName: existing.deliveryAddress.contactName,
      buyerPhone: existing.deliveryAddress.phone,
      buyerEmail: existing.deliveryAddress.email,
      address: existing.deliveryAddress.addressLine1,
      address2: existing.deliveryAddress.addressLine2,
      city: existing.deliveryAddress.city,
      state: existing.deliveryAddress.state,
      pincode: existing.deliveryAddress.pincode,
      weight: existing.weight,
      length: existing.length,
      breadth: existing.breadth,
      height: existing.height,
      chargeableWeight: Number(req.body.chargeableWeight) || existing.chargeableWeight,
      products: existing.products,
      orderAmount: existing.orderAmount,
      codAmount: existing.codAmount,
      courierId: req.body.courierId,
      pickupAddressId,
      preferredPickupDate: existing.preferredPickupDate || todayIsoDate(),
      preferredPickupTime: existing.preferredPickupTime || DEFAULT_PICKUP_TIME,
      rate: req.body.rate,
      // B2B details carried over from the stored order — a B2B courier needs
      // the boxes and invoices. companyGstVerification is left out on purpose:
      // createOrder re-runs the live GST check from companyGst.
      companyName: existing.companyName,
      companyGst: existing.companyGst,
      packages: existing.packages,
      invoices: existing.invoices,
      chargesBreakdown: existing.chargesBreakdown,
    });

  res.json({ success: true, order });
}

export async function handleBulkRebookPendingOrders(req: Request, res: Response) {
  const userId = req.userId!;
  const assignments = req.body.assignments as Array<{
    orderId: string;
    courierId: string;
    chargeableWeight?: number;
    rate: any;
  }>;

  if (!Array.isArray(assignments) || assignments.length === 0) {
    throw new AppError(400, "No order assignments provided");
  }

  const results: Array<{
    orderId: string;
    clientOrderId?: string;
    success: boolean;
    order?: any;
    error?: string;
  }> = [];

  for (const item of assignments) {
    try {
      const existing = await Order.findOne({
        _id: item.orderId,
        userId,
        status: "created",
      }).lean();

      if (!existing) {
        results.push({
          orderId: item.orderId,
          success: false,
          error: "Pending order not found or already processed",
        });
        continue;
      }

      if (existing.awb && !existing.awb.startsWith("PENDING-")) {
        results.push({
          orderId: item.orderId,
          clientOrderId: existing.clientOrderId || existing.orderId,
          success: false,
          error: `Order already has AWB ${existing.awb}`,
        });
        continue;
      }

      const order = await createOrder({
        existingOrderId: existing._id.toString(),
        userId,
        orderId: existing.clientOrderId || existing.orderId,
        channel: existing.channel,
        shopDomain: existing.shopDomain,
        channelOrderId: existing.channelOrderId,
        channelOrderStatus: existing.channelOrderStatus,
        orderDate: existing.orderDate,
        orderType: existing.orderType,
        shipmentFlow: existing.shipmentFlow,
        paymentType: existing.paymentType,
        buyerName: existing.deliveryAddress.contactName,
        buyerPhone: existing.deliveryAddress.phone,
        buyerEmail: existing.deliveryAddress.email,
        address: existing.deliveryAddress.addressLine1,
        address2: existing.deliveryAddress.addressLine2,
        city: existing.deliveryAddress.city,
        state: existing.deliveryAddress.state,
        pincode: existing.deliveryAddress.pincode,
        weight: existing.weight,
        length: existing.length,
        breadth: existing.breadth,
        height: existing.height,
        chargeableWeight: Number(item.chargeableWeight) || existing.chargeableWeight,
        products: existing.products,
        orderAmount: existing.orderAmount,
        codAmount: existing.codAmount,
        courierId: item.courierId,
        pickupAddressId: (existing.pickupAddressId?.toString() || (await PickupAddress.findOne({ userId, isActive: true }).sort({ isPrimary: -1, createdAt: 1 }))?._id.toString())!,
        preferredPickupDate: existing.preferredPickupDate || todayIsoDate(),
        preferredPickupTime: existing.preferredPickupTime || DEFAULT_PICKUP_TIME,
        rate: item.rate,
        // B2B details carried over from the stored order — a B2B courier needs
        // the boxes and invoices. companyGstVerification is left out on purpose:
        // createOrder re-runs the live GST check from companyGst.
        companyName: existing.companyName,
        companyGst: existing.companyGst,
        packages: existing.packages,
        invoices: existing.invoices,
        chargesBreakdown: existing.chargesBreakdown,
      });

      results.push({
        orderId: item.orderId,
        clientOrderId: order.clientOrderId || order.orderId,
        success: true,
        order,
      });
    } catch (err) {
      const message = err instanceof AppError ? err.message : (err as Error).message || "Assignment failed";
      results.push({
        orderId: item.orderId,
        success: false,
        error: message,
      });
    }
  }

  const successCount = results.filter((r) => r.success).length;
  const failedCount = results.length - successCount;

  res.json({
    total: assignments.length,
    successCount,
    failedCount,
    results,
  });
}

export async function handleBulkManifest(req: Request, res: Response) {
  const userId = req.userId!;
  const orderIds = req.body.orderIds as string[];
  const result = await bulkManifestB2COrders(orderIds, userId);
  res.json(result);
}

const BULK_TEMPLATE_HEADERS = [
  "*Order Id",
  "Pickup Address Id (Optional)",
  "*Buyer's Mobile No.",
  "*Buyer's First Name",
  "Buyer's Last Name (Optional)",
  "Email (Optional)",
  "*Shipping Complete Address",
  "Shipping Address Landmark (Optional)",
  "*Shipping Address Pincode",
  "*Shipping Address City",
  "*Shipping Address State",
  "*Shipping Address Country",
  "Billing Complete Address (Optional)",
  "Billing Landmark (Optional)",
  "Billing Pincode (Optional)",
  "Billing City (Optional)",
  "Billing State (Optional)",
  "Billing Country (Optional)",
  "*Product Name",
  "*Per Unit Price in INR (Inclusive of Tax)",
  "*Product Quantity",
  "*Master SKU",
  "*Payment Method (COD/Prepaid)",
  "*Partial COD (Yes/No)",
  "Paid Amount (Rs.)",
  "*Weight Of Shipment (kg)",
  "*Length (cm)",
  "*Breadth (cm)",
  "*Height (cm)",
  "Courier ID (Optional)",
];

const BULK_TEMPLATE_EXAMPLE = [
  "456651001",
  "",
  "8630463978",
  "Vishal",
  "Vishal",
  "",
  "Village Badhpura Sharqi post Loha mile Bhamrao road rampur, Near by tarachand dhaba",
  "",
  "244901",
  "Rampur",
  "Uttar Pradesh",
  "India",
  "",
  "",
  "",
  "",
  "",
  "",
  "Premium Detox Foot Patches (Pack of 10) BUY 1 GET 1 FREE",
  "599",
  "1",
  "Health",
  "COD",
  "No",
  "",
  "0.2",
  "5",
  "5",
  "5",
  "",
];

export function handleBulkTemplate(_req: Request, res: Response) {
  const escape = (value: string) => /[",\n\r]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
  const csv = [BULK_TEMPLATE_HEADERS.map(escape).join(","), BULK_TEMPLATE_EXAMPLE.map(escape).join(",")].join("\n");
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", 'attachment; filename="demopanel-b2c-orders-sample.csv"');
  res.send(csv);
}

export async function handleGetOrders(req: Request, res: Response) {
  const userId = req.userId!;
  const { status, orderType, shipmentFlow, paymentType, pickupAddressId } = req.query;
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(500, Math.max(1, Number(req.query.limit) || 20));

  // Build filter
  const filter: Record<string, unknown> = { userId };
  Object.assign(filter, statusFilter(status));
  applyOrderScope(req, filter);
  const pickupAddressObjectId = pickupAddressFilter(pickupAddressId);
  if (orderType && typeof orderType === "string") filter.orderType = orderType;
  if (shipmentFlow && typeof shipmentFlow === "string") filter.shipmentFlow = shipmentFlow;
  if (paymentType && typeof paymentType === "string") filter.paymentType = paymentType;
  if (pickupAddressObjectId) filter.pickupAddressId = pickupAddressObjectId;
  applySearchFilter(req, filter);

  // Stats — aggregate using the same filters as the orders list
  const statsFilter: Record<string, unknown> = { userId: new mongoose.Types.ObjectId(userId) };
  applyOrderScope(req, statsFilter);
  if (orderType && typeof orderType === "string") statsFilter.orderType = orderType;
  if (shipmentFlow && typeof shipmentFlow === "string") statsFilter.shipmentFlow = shipmentFlow;
  if (paymentType && typeof paymentType === "string") statsFilter.paymentType = paymentType;
  if (pickupAddressObjectId) statsFilter.pickupAddressId = pickupAddressObjectId;

  const [statsResult] = await Order.aggregate([
    { $match: statsFilter },
    {
      $group: {
        _id: null,
        total: { $sum: 1 },
        created: { $sum: { $cond: [{ $eq: ["$status", "created"] }, 1, 0] } },
        processing: { $sum: { $cond: [{ $eq: ["$status", "processing"] }, 1, 0] } },
        booked: { $sum: { $cond: [{ $eq: ["$status", "booked"] }, 1, 0] } },
        pickup_initiated: { $sum: { $cond: [{ $eq: ["$status", "pickup_initiated"] }, 1, 0] } },
        shipped: { $sum: { $cond: [{ $eq: ["$status", "shipped"] }, 1, 0] } },
        in_transit: { $sum: { $cond: [{ $eq: ["$status", "in_transit"] }, 1, 0] } },
        out_for_delivery: { $sum: { $cond: [{ $eq: ["$status", "out_for_delivery"] }, 1, 0] } },
        delivered: { $sum: { $cond: [{ $eq: ["$status", "delivered"] }, 1, 0] } },
        ndr: { $sum: { $cond: [{ $eq: ["$status", "ndr"] }, 1, 0] } },
        rto_initiated: { $sum: { $cond: [{ $eq: ["$status", "rto_initiated"] }, 1, 0] } },
        rto_in_transit: { $sum: { $cond: [{ $eq: ["$status", "rto_in_transit"] }, 1, 0] } },
        rto_delivered: { $sum: { $cond: [{ $eq: ["$status", "rto_delivered"] }, 1, 0] } },
        cancelled: { $sum: { $cond: [{ $eq: ["$status", "cancelled"] }, 1, 0] } },
        failed: { $sum: { $cond: [{ $and: [{ $eq: ["$status", "created"] }, { $eq: [{ $ifNull: ["$awb", ""] }, ""] }, { $ne: [{ $ifNull: ["$cancellationError", ""] }, ""] }] }, 1, 0] } },
        lost: { $sum: { $cond: [{ $eq: ["$status", "lost"] }, 1, 0] } },
        totalRevenue: { $sum: "$rate.totalCharge" },
      },
    },
  ]);

  const stats = statsResult ?? {
    total: 0, created: 0, processing: 0, booked: 0, pickup_initiated: 0,
    shipped: 0, in_transit: 0, out_for_delivery: 0, delivered: 0,
    ndr: 0, rto_initiated: 0, rto_in_transit: 0, rto_delivered: 0,
    cancelled: 0, lost: 0, totalRevenue: 0,
  };

  const sort = parseSortParams(req, ORDER_SORT_FIELDS);

  const [orders, total, couriers] = await Promise.all([
    Order.find(filter).sort(sort).skip((page - 1) * limit).limit(limit).lean(),
    Order.countDocuments(filter),
    Order.distinct("serviceProvider", { userId, ...(orderType === "B2B" || orderType === "B2C" ? { orderType } : {}) }),
  ]);

  res.json({
    success: true,
    orders,
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    stats,
    couriers,
  });
}

export async function handleExportOrders(req: Request, res: Response) {
  const userId = req.userId!;
  const filter = buildOrderListFilter(req, userId);
  const sort = parseSortParams(req, ORDER_SORT_FIELDS);
  const orders = await Order.find(filter).sort(sort).limit(50_000).lean();

  const headers = [
    "Order ID",
    "Seller Order ID",
    "AWB",
    "Status",
    "Payment Type",
    "Customer Name",
    "Customer Phone",
    "Address Line 1",
    "Address Line 2",
    "City",
    "State",
    "Pincode",
    "Order Value",
    "COD Amount",
    "Freight Charge",
    "Total Shipping Charge",
    "Courier",
    "Created At",
  ];
  const rows = orders.map((order) => [
    order.orderId,
    order.clientOrderId,
    order.awb,
    order.status,
    order.paymentType,
    order.deliveryAddress?.contactName,
    order.deliveryAddress?.phone,
    order.deliveryAddress?.addressLine1,
    order.deliveryAddress?.addressLine2,
    order.deliveryAddress?.city,
    order.deliveryAddress?.state,
    order.deliveryAddress?.pincode,
    order.orderAmount,
    order.codAmount,
    order.rate?.freightCharge,
    order.rate?.totalCharge,
    order.serviceProvider,
    order.createdAt?.toISOString?.() ?? order.createdAt,
  ]);

  const csv = [headers, ...rows].map((row) => row.map(csvEscape).join(",")).join("\n");
  const suffix = typeof req.query.status === "string" && req.query.status ? `-${req.query.status}` : "";
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="orders${suffix}-${Date.now()}.csv"`);
  res.send(csv);
}

export async function handleGetOrderById(req: Request, res: Response) {
  const order = await Order.findOne({
    _id: req.params.id,
    userId: req.userId!,
  }).lean();

  if (!order) {
    res.status(404).json({ success: false, error: "Order not found" });
    return;
  }

  res.json({ success: true, order });
}

export async function handleBulkDeleteCancelledOrders(req: Request, res: Response) {
  const userId = req.userId!;
  const orderIds = req.body.orderIds as string[];

  if (!Array.isArray(orderIds) || orderIds.length === 0) {
    throw new AppError(400, "No orders provided for deletion");
  }

  const objectIds = orderIds
    .filter((id) => mongoose.isValidObjectId(id))
    .map((id) => new mongoose.Types.ObjectId(id));

  // Soft-delete: mark cancelled orders as deleted instead of removing from DB
  const result = await Order.updateMany(
    {
      userId,
      status: "cancelled",
      isDeleted: { $ne: true },
      $or: [
        { _id: { $in: objectIds } },
        { orderId: { $in: orderIds } },
        { clientOrderId: { $in: orderIds } },
      ],
    },
    { $set: { isDeleted: true, deletedAt: new Date() } },
  );

  logger.info(`${TAG} Soft-deleted ${result.modifiedCount} cancelled orders for userId=${userId}`);
  res.json({
    success: true,
    deletedCount: result.modifiedCount,
    message: `Successfully deleted ${result.modifiedCount} cancelled order(s).`,
  });
}
