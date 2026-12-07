import type { Request, Response } from "express";
import mongoose from "mongoose";
import { Order } from "../models/Order.js";
import { Wallet } from "../models/Wallet.js";
import { CodRemittance } from "../models/CodRemittance.js";
import logger from "../config/logger.js";

const TAG = "[HomeController]";

/**
 * GET /dashboard/home
 * Lightweight seller home — quick counts, wallet, pending actions.
 * Designed to load fast (simple indexed queries, no heavy aggregations).
 */
export async function handleSellerHome(req: Request, res: Response) {
  const userId = new mongoose.Types.ObjectId(req.userId!);
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  try {
    const [
      ordersToday,
      inTransit,
      ndrPending,
      rtoPending,
      walletData,
      codPending,
      recentOrders,
      statusDistribution,
    ] = await Promise.all([
      // Quick counts — all hit indexed fields (userId + status or createdAt)
      Order.countDocuments({ userId, createdAt: { $gte: todayStart } }),
      Order.countDocuments({ userId, status: { $in: ["shipped", "in_transit", "out_for_delivery"] } }),
      Order.countDocuments({ userId, status: "ndr" }),
      Order.countDocuments({ userId, status: { $in: ["rto_initiated", "rto_in_transit"] } }),

      // Wallet balance
      Wallet.findOne({ userId }).select("balance").lean(),

      // COD pending
      CodRemittance.aggregate([
        { $match: { userId, status: "pending" } },
        { $group: { _id: null, amount: { $sum: "$remittableAmount" }, count: { $sum: 1 } } },
      ]),

      // Last 5 orders for quick glance
      Order.find({ userId })
        .select("orderId awb status serviceProvider deliveryAddress.city deliveryAddress.contactName createdAt")
        .sort({ createdAt: -1 })
        .limit(5)
        .lean(),

      // Order status distribution (all active orders)
      Order.aggregate([
        { $match: { userId } },
        { $group: { _id: "$status", count: { $sum: 1 } } },
        { $sort: { count: -1 } },
      ]),
    ]);

    const cod = codPending[0] ?? { amount: 0, count: 0 };

    res.json({
      success: true,
      quickStats: {
        ordersToday,
        inTransit,
        ndrPending,
        rtoPending,
      },
      wallet: {
        balance: walletData?.balance ?? 0,
      },
      codPending: {
        amount: Math.round(cod.amount * 100) / 100,
        count: cod.count,
      },
      statusDistribution: statusDistribution.map((s: any) => ({
        status: s._id as string,
        count: s.count as number,
      })),
      recentOrders: recentOrders.map((o: any) => ({
        _id: o._id,
        orderId: o.orderId,
        awb: o.awb,
        status: o.status,
        serviceProvider: o.serviceProvider,
        city: o.deliveryAddress?.city ?? "—",
        contactName: o.deliveryAddress?.contactName ?? "—",
        createdAt: o.createdAt,
      })),
    });
  } catch (err) {
    logger.error(`${TAG} Seller home failed`, err);
    res.status(500).json({ success: false, error: "Failed to load home data" });
  }
}
