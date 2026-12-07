import type { Request, Response } from "express";
import mongoose from "mongoose";
import { Order } from "../models/Order.js";
import { B2cZone } from "../models/B2cZone.js";
import { CodRemittance } from "../models/CodRemittance.js";
import logger from "../config/logger.js";
import { attemptedKpiFields } from "../services/deliveryMetrics.js";

const TAG = "[DashboardController]";
const IST_OFFSET = "+05:30";


/**
 * GET /dashboard/summary
 * Seller dashboard analytics.
 *
 * Query params:
 *   days     — preset period (7, 30, 90). Default 30.
 *   from, to — custom date range (YYYY-MM-DD).
 *   orderType — "B2B" | "B2C" filter.
 */
export async function handleSellerDashboard(req: Request, res: Response) {
  const userId = new mongoose.Types.ObjectId(req.userId!);
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  // ── Date range ──
  const { from, to, days, orderType } = req.query;
  let periodDays = 30;
  let periodStart: Date;
  let periodEnd: Date = now;

  if (from && typeof from === "string") {
    // Dates are calendar days in India time, so "today" covers 00:00–23:59 IST
    periodStart = new Date(`${from}T00:00:00.000${IST_OFFSET}`);
    periodEnd = to && typeof to === "string" ? new Date(`${to}T23:59:59.999${IST_OFFSET}`) : now;
    periodDays = Math.max(1, Math.ceil((periodEnd.getTime() - periodStart.getTime()) / 86400000));
  } else if (days && typeof days === "string") {
    periodDays = Math.min(Math.max(Number(days) || 30, 1), 365);
    periodStart = new Date(todayStart);
    periodStart.setDate(periodStart.getDate() - periodDays);
  } else {
    periodStart = new Date(todayStart);
    periodStart.setDate(periodStart.getDate() - 30);
  }

  const prevPeriodStart = new Date(periodStart);
  prevPeriodStart.setDate(prevPeriodStart.getDate() - periodDays);

  // ── Order type filter ──
  const typeFilter: Record<string, unknown> = {};
  if (orderType && typeof orderType === "string" && ["B2B", "B2C"].includes(orderType)) {
    typeFilter.orderType = orderType;
  }

  const matchUser: Record<string, unknown> = { userId, ...typeFilter };
  const matchCurrent: Record<string, unknown> = { userId, createdAt: { $gte: periodStart, $lte: periodEnd }, ...typeFilter };
  const matchPrevious: Record<string, unknown> = { userId, createdAt: { $gte: prevPeriodStart, $lt: periodStart }, ...typeFilter };

  try {
    // Fetch zone lookup in parallel with main queries
    const [
      zoneList,
      currentKpis,
      previousKpis,
      pipeline,
      dailyTrend,
      courierScorecard,
      zonePerformance,
      paymentSplit,
      topCities,
      codPending,
      rawTopProductsByZone,
    ] = await Promise.all([
      // Zone code → name mapping
      B2cZone.find({ isActive: true }).select("code name").lean(),

      // 1. Current period KPIs
      Order.aggregate([
        { $match: matchCurrent },
        {
          $group: {
            _id: null,
            totalOrders: { $sum: 1 },
            delivered: { $sum: { $cond: [{ $eq: ["$status", "delivered"] }, 1, 0] } },
            rto: {
              $sum: { $cond: [{ $in: ["$status", ["rto_initiated", "rto_in_transit", "rto_delivered"]] }, 1, 0] },
            },
            ...attemptedKpiFields,
            totalCost: { $sum: "$rate.totalCharge" },
            avgDeliveryDays: {
              $avg: {
                $cond: [
                  { $and: [{ $ne: ["$deliveredAt", null] }, { $ne: ["$shippedAt", null] }] },
                  { $divide: [{ $subtract: ["$deliveredAt", "$shippedAt"] }, 86400000] },
                  null,
                ],
              },
            },
          },
        },
      ]),

      // 2. Previous period KPIs
      Order.aggregate([
        { $match: matchPrevious },
        {
          $group: {
            _id: null,
            totalOrders: { $sum: 1 },
            delivered: { $sum: { $cond: [{ $eq: ["$status", "delivered"] }, 1, 0] } },
            rto: {
              $sum: { $cond: [{ $in: ["$status", ["rto_initiated", "rto_in_transit", "rto_delivered"]] }, 1, 0] },
            },
            ...attemptedKpiFields,
            avgDeliveryDays: {
              $avg: {
                $cond: [
                  { $and: [{ $ne: ["$deliveredAt", null] }, { $ne: ["$shippedAt", null] }] },
                  { $divide: [{ $subtract: ["$deliveredAt", "$shippedAt"] }, 86400000] },
                  null,
                ],
              },
            },
          },
        },
      ]),

      // 3. Live pipeline (no date filter, only active statuses)
      Order.aggregate([
        { $match: { ...matchUser, status: { $in: ["created", "processing", "booked", "pickup_initiated", "shipped", "in_transit", "out_for_delivery", "ndr", "rto_initiated", "rto_in_transit"] } } },
        { $group: { _id: "$status", count: { $sum: 1 } } },
      ]),

      // 4. Daily trend
      Order.aggregate([
        { $match: matchCurrent },
        {
          $group: {
            _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt", timezone: "Asia/Kolkata" } },
            orders: { $sum: { $cond: [{ $ne: ["$status", "cancelled"] }, 1, 0] } },
            delivered: { $sum: { $cond: [{ $eq: ["$status", "delivered"] }, 1, 0] } },
            rto: { $sum: { $cond: [{ $in: ["$status", ["rto_initiated", "rto_in_transit", "rto_delivered"]] }, 1, 0] } },
          },
        },
        { $sort: { _id: 1 } },
      ]),

      // 5. Courier scorecard
      Order.aggregate([
        { $match: matchCurrent },
        {
          $group: {
            _id: "$serviceProvider",
            totalOrders: { $sum: 1 },
            delivered: { $sum: { $cond: [{ $eq: ["$status", "delivered"] }, 1, 0] } },
            attempted: attemptedKpiFields.attempted,
            rto: { $sum: { $cond: [{ $in: ["$status", ["rto_initiated", "rto_in_transit", "rto_delivered"]] }, 1, 0] } },
            totalCost: { $sum: "$rate.totalCharge" },
            avgDeliveryDays: {
              $avg: {
                $cond: [
                  { $and: [{ $ne: ["$deliveredAt", null] }, { $ne: ["$shippedAt", null] }] },
                  { $divide: [{ $subtract: ["$deliveredAt", "$shippedAt"] }, 86400000] },
                  null,
                ],
              },
            },
          },
        },
        { $sort: { totalOrders: -1 } },
      ]),

      // 6. Zone performance
      Order.aggregate([
        { $match: matchCurrent },
        {
          $group: {
            _id: "$rate.zone",
            totalOrders: { $sum: 1 },
            delivered: { $sum: { $cond: [{ $eq: ["$status", "delivered"] }, 1, 0] } },
            attempted: attemptedKpiFields.attempted,
            rto: { $sum: { $cond: [{ $in: ["$status", ["rto_initiated", "rto_in_transit", "rto_delivered"]] }, 1, 0] } },
            avgCost: { $avg: "$rate.totalCharge" },
            avgDeliveryDays: {
              $avg: {
                $cond: [
                  { $and: [{ $ne: ["$deliveredAt", null] }, { $ne: ["$shippedAt", null] }] },
                  { $divide: [{ $subtract: ["$deliveredAt", "$shippedAt"] }, 86400000] },
                  null,
                ],
              },
            },
          },
        },
        { $sort: { totalOrders: -1 } },
      ]),

      // 7. Payment split
      Order.aggregate([
        { $match: matchCurrent },
        {
          $group: {
            _id: "$paymentType",
            totalOrders: { $sum: 1 },
            delivered: { $sum: { $cond: [{ $eq: ["$status", "delivered"] }, 1, 0] } },
            totalAmount: { $sum: "$orderAmount" },
            codAmount: { $sum: "$codAmount" },
          },
        },
      ]),

      // 8. Top cities
      Order.aggregate([
        { $match: matchCurrent },
        {
          $group: {
            _id: "$deliveryAddress.city",
            orders: { $sum: 1 },
            delivered: { $sum: { $cond: [{ $eq: ["$status", "delivered"] }, 1, 0] } },
          },
        },
        { $sort: { orders: -1 } },
        { $limit: 10 },
      ]),

      // 9. COD pending
      CodRemittance.aggregate([
        { $match: { userId, status: "pending" } },
        { $group: { _id: null, pendingAmount: { $sum: "$remittableAmount" }, pendingCount: { $sum: 1 } } },
      ]),

      // 10. Top 3 products by zone
      Order.aggregate([
        { $match: { ...matchCurrent, "products.0": { $exists: true } } },
        { $unwind: "$products" },
        {
          $group: {
            _id: {
              zone: { $ifNull: ["$rate.zone", "other"] },
              name: { $ifNull: ["$products.name", "Item"] },
            },
            sku: { $first: "$products.sku" },
            orders: { $sum: 1 },
            quantity: { $sum: { $ifNull: ["$products.quantity", 1] } },
            revenue: {
              $sum: {
                $multiply: [
                  { $ifNull: ["$products.quantity", 1] },
                  { $ifNull: ["$products.unitPrice", 0] },
                ],
              },
            },
            delivered: { $sum: { $cond: [{ $eq: ["$status", "delivered"] }, 1, 0] } },
            rto: {
              $sum: {
                $cond: [
                  { $in: ["$status", ["rto_initiated", "rto_in_transit", "rto_delivered", "rto", "rto_completed"]] },
                  1,
                  0,
                ],
              },
            },
          },
        },
        { $sort: { quantity: -1, orders: -1, revenue: -1, "_id.name": 1 } },
        {
          $group: {
            _id: "$_id.zone",
            products: {
              $push: {
                name: "$_id.name",
                sku: "$sku",
                orders: "$orders",
                quantity: "$quantity",
                revenue: "$revenue",
                delivered: "$delivered",
                rto: "$rto",
              },
            },
          },
        },
        {
          $project: {
            _id: 1,
            topProducts: { $slice: ["$products", 10] },
          },
        },
      ]),
    ]);

    const round1 = (n: number) => Math.round(n * 10) / 10;
    const round2 = (n: number) => Math.round(n * 100) / 100;

    // ── Zone code → name map ──
    const zoneNameMap: Record<string, string> = {};
    zoneList.forEach((z: any) => { zoneNameMap[z.code] = z.name; });

    // ── KPIs ──
    const curr = currentKpis[0] ?? { totalOrders: 0, delivered: 0, rto: 0, attempted: 0, ndr: 0, totalCost: 0, avgDeliveryDays: null };
    const prev = previousKpis[0] ?? { totalOrders: 0, delivered: 0, rto: 0, attempted: 0, ndr: 0, avgDeliveryDays: null };
    const currDeliveryRate = curr.attempted ? (curr.delivered / curr.attempted) * 100 : 0;
    const prevDeliveryRate = prev.attempted ? (prev.delivered / prev.attempted) * 100 : 0;
    const currNdrRate = curr.attempted ? (curr.ndr / curr.attempted) * 100 : 0;
    const prevNdrRate = prev.attempted ? (prev.ndr / prev.attempted) * 100 : 0;
    const currRtoRate = curr.totalOrders ? (curr.rto / curr.totalOrders) * 100 : 0;
    const prevRtoRate = prev.totalOrders ? (prev.rto / prev.totalOrders) * 100 : 0;

    // ── Pipeline ──
    const pipelineMap: Record<string, number> = {};
    pipeline.forEach((p: any) => { pipelineMap[p._id] = p.count; });

    // ── Couriers ──
    const couriers = courierScorecard.map((c: any) => ({
      courier: c._id as string,
      totalOrders: c.totalOrders as number,
      delivered: c.delivered as number,
      attempted: c.attempted as number,
      successRate: round1(c.attempted ? (c.delivered / c.attempted) * 100 : 0),
      rtoRate: round1(c.totalOrders ? (c.rto / c.totalOrders) * 100 : 0),
      avgDeliveryDays: c.avgDeliveryDays ? round1(c.avgDeliveryDays) : null,
      avgCost: round2(c.totalOrders ? c.totalCost / c.totalOrders : 0),
    }));

    // ── Zones (with readable names) ──
    const zones = zonePerformance.map((z: any) => ({
      zone: z._id as string,
      zoneName: zoneNameMap[z._id] ?? z._id,
      totalOrders: z.totalOrders as number,
      delivered: z.delivered as number,
      attempted: z.attempted as number,
      successRate: round1(z.attempted ? (z.delivered / z.attempted) * 100 : 0),
      rtoRate: round1(z.totalOrders ? (z.rto / z.totalOrders) * 100 : 0),
      avgCost: round2(z.avgCost),
      avgDeliveryDays: z.avgDeliveryDays ? round1(z.avgDeliveryDays) : null,
    }));

    // ── Payment ──
    const paymentData: Record<string, { orders: number; delivered: number; totalAmount: number; codAmount: number }> = {};
    paymentSplit.forEach((p: any) => {
      paymentData[p._id] = { orders: p.totalOrders, delivered: p.delivered, totalAmount: round2(p.totalAmount), codAmount: round2(p.codAmount) };
    });

    const codPend = codPending[0] ?? { pendingAmount: 0, pendingCount: 0 };

    // ── Cities ──
    const cities = topCities.map((c: any) => ({
      city: c._id as string,
      orders: c.orders as number,
      deliveryRate: round1(c.orders ? (c.delivered / c.orders) * 100 : 0),

  }));

    // ── Top 3 Products by Zone ──
    const zoneTopProducts = (rawTopProductsByZone || []).map((item: any) => {
      const zoneCode = String(item._id || "other");
      const totalOrdersInZone = (item.topProducts || []).reduce((sum: number, p: any) => sum + (p.orders || 0), 0);
      return {
        zone: zoneCode,
        zoneName: zoneNameMap[zoneCode] ?? (zoneCode.toLowerCase() === "other" ? "Other Zones" : `Zone ${zoneCode.toUpperCase()}`),
        totalOrders: totalOrdersInZone,
        products: (item.topProducts || []).map((p: any) => ({
          name: p.name || "Product",
          sku: p.sku || "",
          orders: p.orders || 0,
          quantity: p.quantity || 0,
          revenue: round2(p.revenue || 0),
          delivered: p.delivered || 0,
          rto: p.rto || 0,
          deliveryRate: round1(p.orders ? (p.delivered / p.orders) * 100 : 0),
          rtoRate: round1(p.orders ? (p.rto / p.orders) * 100 : 0),
        })),
      };
    });

    res.json({
      success: true,
      kpis: {
        deliveryRate: { current: round1(currDeliveryRate), previous: round1(prevDeliveryRate) },
        ndrRate: { current: round1(currNdrRate), previous: round1(prevNdrRate) },
        attemptedOrders: { current: curr.attempted, previous: prev.attempted },
        delivered: { current: curr.delivered, previous: prev.delivered },
        ndr: { current: curr.ndr, previous: prev.ndr },
        avgDeliveryDays: {
          current: curr.avgDeliveryDays ? round1(curr.avgDeliveryDays) : null,
          previous: prev.avgDeliveryDays ? round1(prev.avgDeliveryDays) : null,
        },
        rtoRate: { current: round1(currRtoRate), previous: round1(prevRtoRate) },
        totalOrders: { current: curr.totalOrders, previous: prev.totalOrders },
        totalCost: round2(curr.totalCost),
      },
      pipeline: {
        created: pipelineMap["created"] ?? 0,
        processing: (pipelineMap["processing"] ?? 0) + (pipelineMap["booked"] ?? 0) + (pipelineMap["pickup_initiated"] ?? 0),
        inTransit: (pipelineMap["shipped"] ?? 0) + (pipelineMap["in_transit"] ?? 0),
        outForDelivery: pipelineMap["out_for_delivery"] ?? 0,
        ndr: pipelineMap["ndr"] ?? 0,
        rto: (pipelineMap["rto_initiated"] ?? 0) + (pipelineMap["rto_in_transit"] ?? 0),
      },
      trends: dailyTrend.map((d: any) => ({ date: d._id, orders: d.orders, delivered: d.delivered, rto: d.rto })),
      courierScorecard: couriers,
      zonePerformance: zones,
      paymentSplit: {
        prepaid: paymentData["prepaid"] ?? { orders: 0, delivered: 0, totalAmount: 0, codAmount: 0 },
        cod: paymentData["cod"] ?? { orders: 0, delivered: 0, totalAmount: 0, codAmount: 0 },
      },
      codPending: { amount: round2(codPend.pendingAmount), count: codPend.pendingCount },
      topCities: cities,
      topProductsByZone: zoneTopProducts,
    });
  } catch (err) {
    logger.error(`${TAG} Seller dashboard failed`, err);
    res.status(500).json({ success: false, error: "Failed to load dashboard" });
  }
}
