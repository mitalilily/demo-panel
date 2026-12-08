import type { Request, Response } from "express";
import { objectId } from "../services/adminOperations.js";
import type { QueryFilter } from "mongoose";
import { Order } from "../models/Order.js";
import { User, type IUser } from "../models/User.js";
import { KycDocument, KycStatus } from "../models/KycDocument.js";
import { BankAccount, BankAccountStatus } from "../models/BankAccount.js";
import { CodRemittance, CodRemittanceStatus } from "../models/CodRemittance.js";
import { SupportTicket } from "../models/SupportTicket.js";
import logger from "../config/logger.js";
import { attemptedKpiFields, percentOf, hadAttemptCond } from "../services/deliveryMetrics.js";

const TAG = "[AdminDashboardController]";
const IST_OFFSET = "+05:30";

const round1 = (n: number) => Math.round(n * 10) / 10;
const round2 = (n: number) => Math.round(n * 100) / 100;

/** Title-case a state/city string: "rajasthan" → "Rajasthan", "uttar pradesh" → "Uttar Pradesh". */
function titleCase(s: string): string {
  if (!s) return s;
  return s
    .toLowerCase()
    .split(/\s+/)
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : w))
    .join(" ");
}

/**
 * GET /admin/dashboard
 * Admin dashboard — platform KPIs, courier health, revenue, seller insights,
 * pending actions, geographic distribution, and alerts.
 */
export async function handleAdminDashboard(req: Request, res: Response) {
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  // Parse filter params
  const { from, to } = req.query;
  const serviceProvider = typeof req.query.serviceProvider === "string" ? req.query.serviceProvider : undefined;
  const paymentType = typeof req.query.paymentType === "string" ? req.query.paymentType : undefined;

  // Period: explicit calendar range (India time, so "today" = 00:00–23:59 IST) or the legacy `days` window
  let periodStart: Date;
  let periodEnd: Date = now;
  if (typeof from === "string" && from) {
    periodStart = new Date(`${from}T00:00:00.000${IST_OFFSET}`);
    if (typeof to === "string" && to) periodEnd = new Date(`${to}T23:59:59.999${IST_OFFSET}`);
  } else {
    const days = Math.min(365, Math.max(1, Number(req.query.days) || 30));
    periodStart = new Date(todayStart);
    periodStart.setDate(periodStart.getDate() - days);
  }
  // Previous period = same length immediately before, for trend comparison
  const previousStart = new Date(periodStart.getTime() - (periodEnd.getTime() - periodStart.getTime()));
  const sevenDaysAgo = new Date(todayStart);
  sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);

  // Build dynamic match with optional filters
  const scope = req.adminScope!;
  const baseFilter: Record<string, unknown> = scope.scopeFilter("userId");
  if (req.query.userId) { const userId = objectId(req.query.userId, "Seller"); scope.assertCanAccessSeller(userId); baseFilter.userId = userId; }
  if (serviceProvider) baseFilter.serviceProvider = serviceProvider;
  if (paymentType) baseFilter.paymentType = paymentType;

  const matchCurrent = { createdAt: { $gte: periodStart, $lte: periodEnd }, ...baseFilter };
  const matchPrevious = { createdAt: { $gte: previousStart, $lt: periodStart }, ...baseFilter };

  try {
    const [
      platformKpis,
      previousKpis,
      ordersToday,
      activeSellers,
      courierInsights,
      dailyTrend,
      dailyDelivered,
      revenueData,
      sellerInsights,
      alertsData,
      pendingActions,
      topStates,
      paymentSplit,
      statusDistribution,
    ] = await Promise.all([
      // 1. Platform KPIs (last 30 days)
      Order.aggregate([
        { $match: matchCurrent },
        {
          $group: {
            _id: null,
            totalOrders: { $sum: 1 },
            delivered: { $sum: { $cond: [{ $eq: ["$status", "delivered"] }, 1, 0] } },
            ...attemptedKpiFields,
            failed: {
              $sum: {
                $cond: [{ $in: ["$status", ["ndr", "rto_initiated", "rto_in_transit", "rto_delivered", "lost"]] }, 1, 0],
              },
            },
            totalRevenue: { $sum: "$rate.totalCharge" },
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

      // 2. Previous period KPIs (for trend)
      Order.aggregate([
        { $match: matchPrevious },
        {
          $group: {
            _id: null,
            totalOrders: { $sum: 1 },
            delivered: { $sum: { $cond: [{ $eq: ["$status", "delivered"] }, 1, 0] } },
            ...attemptedKpiFields,
            totalRevenue: { $sum: "$rate.totalCharge" },
          },
        },
      ]),

      // 3. Orders today
      Order.countDocuments({ createdAt: { $gte: todayStart }, ...baseFilter }),

      // 4. Active sellers
      User.countDocuments({
        isActive: true,
        role: "user",
        teamRole: "owner",
        ...(scope.canAccessAllSellers ? {} : { _id: { $in: scope.assignedSellerIds } }),
      } as QueryFilter<IUser>),

      // 5. Courier insights (last 30 days)
      Order.aggregate([
        { $match: matchCurrent },
        {
          $group: {
            _id: "$serviceProvider",
            totalOrders: { $sum: 1 },
            delivered: { $sum: { $cond: [{ $eq: ["$status", "delivered"] }, 1, 0] } },
            attempted: attemptedKpiFields.attempted,
            // Attempted orders that failed (NDR / RTO); "lost" never reached the door so it is outside the base
            failed: {
              $sum: {
                $cond: [{ $in: ["$status", ["ndr", "rto_initiated", "rto_in_transit", "rto_delivered"]] }, 1, 0],
              },
            },
            revenue: { $sum: "$rate.totalCharge" },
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

      // 6. Daily trend (last 30 days) — orders & RTO by the day the order was *created*; see
      // "6b" below for delivered, which is intentionally on a different date field.
      Order.aggregate([
        { $match: matchCurrent },
        {
          $group: {
            _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt", timezone: "Asia/Kolkata" } },
            orders: { $sum: { $cond: [{ $ne: ["$status", "cancelled"] }, 1, 0] } },
            rto: {
              $sum: {
                $cond: [{ $in: ["$status", ["rto_initiated", "rto_in_transit", "rto_delivered"]] }, 1, 0],
              },
            },
            revenue: { $sum: "$rate.totalCharge" },
          },
        },
        { $sort: { _id: 1 } },
      ]),

      // 6b. Daily delivered — by the day delivery actually happened (deliveredAt), not the day
      // the order was created. Orders created near "today" haven't had time to be delivered yet,
      // so grouping delivered counts by *creation* day makes every recent day read as ~0
      // delivered even on a normal day — an artifact of shipping lag, not of anything going
      // wrong. Grouping by the real delivery event date gives a trend that reflects what
      // actually happened on each day.
      Order.aggregate([
        { $match: { ...baseFilter, deliveredAt: { $gte: periodStart, $lte: periodEnd } } },
        {
          $group: {
            _id: { $dateToString: { format: "%Y-%m-%d", date: "$deliveredAt", timezone: "Asia/Kolkata" } },
            delivered: { $sum: 1 },
          },
        },
      ]),

      // 7. Revenue & margins (last 30 days by courier)
      Order.aggregate([
        { $match: matchCurrent },
        {
          $group: {
            _id: "$serviceProvider",
            revenue: { $sum: "$rate.totalCharge" },
            forwardCost: { $sum: "$rate.forward" },
            rtoCost: { $sum: "$rate.rto" },
            codCharges: { $sum: "$rate.codCharges" },
            otherCharges: { $sum: "$rate.otherCharges" },
            orderCount: { $sum: 1 },
          },
        },
        { $sort: { revenue: -1 } },
      ]),

      // 8. Seller insights (last 30 days, top 20 by volume)
      Order.aggregate([
        { $match: matchCurrent },
        {
          $group: {
            _id: "$userId",
            totalOrders: { $sum: 1 },
            delivered: { $sum: { $cond: [{ $eq: ["$status", "delivered"] }, 1, 0] } },
            rto: {
              $sum: {
                $cond: [{ $in: ["$status", ["rto_initiated", "rto_in_transit", "rto_delivered"]] }, 1, 0],
              },
            },
            revenue: { $sum: "$rate.totalCharge" },
          },
        },
        { $sort: { totalOrders: -1 } },
        { $limit: 20 },
        {
          $lookup: {
            from: "demo_panel_users",
            localField: "_id",
            foreignField: "_id",
            as: "user",
          },
        },
        { $unwind: "$user" },
        {
          $project: {
            totalOrders: 1,
            delivered: 1,
            rto: 1,
            revenue: 1,
            "user.name": 1,
            "user.firstName": 1,
            "user.lastName": 1,
            "user.email": 1,
            "user.businessName": 1,
          },
        },
      ]),

      // 9. Alerts
      Promise.all([
        // Courier failure spikes (>20% failure rate this week, min 5 orders)
        Order.aggregate([
          { $match: { createdAt: { $gte: sevenDaysAgo }, ...baseFilter } },
          {
            $group: {
              _id: "$serviceProvider",
              total: { $sum: 1 },
              failed: {
                $sum: {
                  $cond: [{ $in: ["$status", ["ndr", "rto_initiated", "rto_in_transit", "rto_delivered", "lost"]] }, 1, 0],
                },
              },
            },
          },
          { $addFields: { failureRate: { $multiply: [{ $divide: ["$failed", "$total"] }, 100] } } },
          { $match: { failureRate: { $gt: 20 }, total: { $gte: 5 } } },
          { $sort: { failureRate: -1 } },
        ]),
        // Delayed shipments (>5 days in transit)
        Order.countDocuments({
          status: { $in: ["shipped", "in_transit"] },
          shippedAt: { $lte: new Date(now.getTime() - 5 * 86400000) },
          ...baseFilter,
        }),
        // Pending NDR
        Order.countDocuments({ status: "ndr", ...baseFilter }),
      ]),

      // 10. Pending admin actions
      Promise.all([
        KycDocument.countDocuments({ status: KycStatus.PENDING, ...scope.scopeFilter("userId") }),
        BankAccount.countDocuments({ status: BankAccountStatus.PENDING, ...scope.scopeFilter("userId") }),
        SupportTicket.countDocuments({ status: "pending", ...scope.scopeFilter("userId") }),
        // Count distinct settlementIds that are still pending — one settlement ID may span many orders
        CodRemittance.aggregate([
          { $match: { status: CodRemittanceStatus.PENDING, settlementId: { $exists: true, $ne: "" }, ...scope.scopeFilter("userId") } },
          { $group: { _id: "$settlementId", userId: { $first: "$userId" } } },
          { $group: { _id: "$userId", settlementCount: { $sum: 1 } } },
          { $group: { _id: null, count: { $sum: "$settlementCount" }, sellerCount: { $sum: 1 } } },
        ]),
      ]),

      // 11. Top states (last 30 days, top 10)
      // Normalise state names so "Rajasthan", "rajasthan", " RAJASTHAN " all collapse
      // into a single bucket. We group by lower+trim, then title-case for display.
      Order.aggregate([
        { $match: matchCurrent },
        {
          $group: {
            _id: {
              $toLower: {
                $trim: { input: { $ifNull: ["$deliveryAddress.state", ""] } },
              },
            },
            orders: { $sum: 1 },
            delivered: { $sum: { $cond: [{ $eq: ["$status", "delivered"] }, 1, 0] } },
            attempted: attemptedKpiFields.attempted,
            // Open NDRs: awaiting action, or back in transit/out_for_delivery for a re-attempt
            ndr: { $sum: { $cond: [{ $or: [{ $eq: ["$status", "ndr"] }, { $and: [{ $in: ["$status", ["in_transit", "out_for_delivery"]] }, hadAttemptCond] }] }, 1, 0] } },
            rto: {
              $sum: {
                $cond: [{ $in: ["$status", ["rto_initiated", "rto_in_transit", "rto_delivered"]] }, 1, 0],
              },
            },
            revenue: { $sum: "$rate.totalCharge" },
          },
        },
        { $match: { _id: { $ne: "" } } },
        { $sort: { orders: -1 } },
        { $limit: 10 },
      ]),

      // 12. Payment type split (last 30 days)
      Order.aggregate([
        { $match: matchCurrent },
        {
          $group: {
            _id: "$paymentType",
            orders: { $sum: 1 },
            delivered: { $sum: { $cond: [{ $eq: ["$status", "delivered"] }, 1, 0] } },
            revenue: { $sum: "$rate.totalCharge" },
            codAmount: { $sum: "$codAmount" },
          },
        },
      ]),

      // 13. Order status distribution (current period)
      Order.aggregate([
        { $match: matchCurrent },
        { $group: { _id: "$status", count: { $sum: 1 } } },
        { $sort: { count: -1 } },
      ]),
    ]);

    // ── Process platform KPIs ──
    const curr = platformKpis[0] ?? { totalOrders: 0, delivered: 0, attempted: 0, ndr: 0, failed: 0, totalRevenue: 0, avgDeliveryDays: null };
    const prev = previousKpis[0] ?? { totalOrders: 0, delivered: 0, attempted: 0, ndr: 0, totalRevenue: 0 };
    // Delivered ÷ orders that reached the customer's door (not ÷ all orders, which counts unshipped ones)
    const currDeliveryRate = percentOf(curr.delivered, curr.attempted);
    const prevDeliveryRate = percentOf(prev.delivered, prev.attempted);

    // ── Process courier insights ──
    // Same base as the Delivery Rate KPI: ÷ orders that reached the customer's door
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const couriers = courierInsights.map((c: any) => ({
      courier: c._id as string,
      totalOrders: c.totalOrders as number,
      delivered: c.delivered as number,
      attempted: c.attempted as number,
      failed: c.failed as number,
      successRate: round1(percentOf(c.delivered, c.attempted)),
      failureRate: round1(percentOf(c.failed, c.attempted)),
      revenue: round2(c.revenue),
      avgDeliveryDays: c.avgDeliveryDays ? round1(c.avgDeliveryDays) : null,
    }));

    // ── Revenue & margins ──
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const margins = revenueData.map((r: any) => {
      const totalCost = r.forwardCost + r.rtoCost + r.codCharges + r.otherCharges;
      //!the revenue calculation is wrong man
      const margin = r.revenue - totalCost;
      return {
        courier: r._id as string,
        revenue: round2(r.revenue),
        cost: round2(totalCost),
        margin: round2(margin),
        marginPercent: r.revenue ? round1((margin / r.revenue) * 100) : 0,
        orderCount: r.orderCount as number,
        revenuePerOrder: r.orderCount ? round2(r.revenue / r.orderCount) : 0,
      };
    });

    // ── Seller insights ──
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const formatSeller = (s: any) => {
      const user = s.user;
      return {
        id: s._id,
        name: user.businessName || user.name || `${user.firstName || ""} ${user.lastName || ""}`.trim(),
        email: user.email,
        totalOrders: s.totalOrders,
        delivered: s.delivered,
        rto: s.rto,
        revenue: round2(s.revenue),
        rtoRate: s.totalOrders ? round1((s.rto / s.totalOrders) * 100) : 0,
      };
    };

    const topSellers = sellerInsights.slice(0, 10).map(formatSeller);
    const highRtoSellers = [...sellerInsights]
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      .filter((s: any) => s.totalOrders >= 5)
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      .sort((a: any, b: any) => (b.rto / b.totalOrders) - (a.rto / a.totalOrders))
      .slice(0, 10)
      .map(formatSeller);

    // ── Alerts ──
    const [failureSpikes, delayedCount, ndrPending] = alertsData;
    const [kycPending, bankPending, supportTicketsPending, codAgg] = pendingActions;
    const codRow = (codAgg as { count: number; sellerCount: number }[])[0];
    const codPendingCount = codRow?.count ?? 0;
    const codPendingSellerCount = codRow?.sellerCount ?? 0;

    // ── Payment split ──
    const paymentMap: Record<string, { orders: number; delivered: number; revenue: number; codAmount: number }> = {};
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    paymentSplit.forEach((p: any) => {
      paymentMap[p._id] = { orders: p.orders, delivered: p.delivered, revenue: round2(p.revenue), codAmount: round2(p.codAmount) };
    });

    // ── Top states ──
    // Same base as the Delivery Rate KPI: delivered ÷ orders that reached the customer's door
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const states = topStates.map((s: any) => ({
      state: titleCase(s._id as string),
      orders: s.orders as number,
      delivered: s.delivered as number,
      attempted: s.attempted as number,
      ndr: s.ndr as number,
      rto: s.rto as number,
      // Delivered + NDR + RTO partition the attempted base, so the three rates add up to 100%
      deliveryRate: round1(percentOf(s.delivered, s.attempted)),
      ndrRate: round1(percentOf(s.ndr, s.attempted)),
      rtoRate: round1(percentOf(s.rto, s.attempted)),
      revenue: round2(s.revenue),
    }));

    res.json({
      success: true,
      overview: {
        totalOrders: curr.totalOrders,
        previousOrders: prev.totalOrders,
        ordersToday,
        activeSellers,
        revenue: round2(curr.totalRevenue),
        previousRevenue: round2(prev.totalRevenue),
        deliveryRate: round1(currDeliveryRate),
        previousDeliveryRate: round1(prevDeliveryRate),
        delivered: curr.delivered,
        attemptedOrders: curr.attempted,
        avgDeliveryDays: curr.avgDeliveryDays ? round1(curr.avgDeliveryDays) : null,
      },
      courierInsights: couriers,
      trends: (() => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const deliveredByDate = new Map((dailyDelivered as any[]).map((d) => [d._id as string, d.delivered as number]));
        // Union of both date sets: a day can have deliveries from orders created earlier even
        // when it created few or no new orders of its own (e.g. a quiet weekend for bookings).
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const dates = new Set<string>((dailyTrend as any[]).map((d) => d._id as string));
        for (const date of deliveredByDate.keys()) dates.add(date);
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const byDate = new Map((dailyTrend as any[]).map((d) => [d._id as string, d]));
        return [...dates].sort().map((date) => {
          const d = byDate.get(date);
          return {
            date,
            orders: d?.orders ?? 0,
            delivered: deliveredByDate.get(date) ?? 0,
            rto: d?.rto ?? 0,
            revenue: round2(d?.revenue ?? 0),
          };
        });
      })(),
      revenue: {
        margins,
        totalRevenue: margins.reduce((sum: number, m: { revenue: number }) => sum + m.revenue, 0),
        totalCost: margins.reduce((sum: number, m: { cost: number }) => sum + m.cost, 0),
        totalMargin: margins.reduce((sum: number, m: { margin: number }) => sum + m.margin, 0),
      },
      sellers: {
        topSellers,
        highRtoSellers,
      },
      alerts: {
        failureSpikes: failureSpikes.map((s: any) => ({
          courier: s._id,
          total: s.total,
          failed: s.failed,
          failureRate: round1(s.failureRate),
        })),
        delayedShipments: delayedCount,
        ndrPending,
        totalAlerts: failureSpikes.length + (delayedCount > 0 ? 1 : 0) + (ndrPending > 0 ? 1 : 0),
      },
      pendingActions: {
        kycPending,
        bankApprovalsPending: bankPending,
        codRemittancesPending: codPendingCount,
        codRemittancesPendingSellerCount: codPendingSellerCount,
        supportTicketsPending: supportTicketsPending ?? 0,
      },
      paymentSplit: {
        prepaid: paymentMap["prepaid"] ?? { orders: 0, delivered: 0, revenue: 0, codAmount: 0 },
        cod: paymentMap["cod"] ?? { orders: 0, delivered: 0, revenue: 0, codAmount: 0 },
      },
      topStates: states,
      statusDistribution: statusDistribution.map((s: any) => ({
        status: s._id as string,
        count: s.count as number,
      })),
    });
  } catch (err) {
    logger.error(`${TAG} Admin dashboard failed`, err);
    res.status(500).json({ success: false, error: "Failed to load dashboard" });
  }
}
