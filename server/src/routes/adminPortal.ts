import { Router } from "express";
import { requireAdminAuth } from "../middleware/auth.js";
import { attachAdminScope } from "../middleware/adminScope.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import { PERMISSIONS } from "../config/permissions.js";
import { Order, ORDER_STATUSES } from "../models/Order.js";
import { User } from "../models/User.js";
import { Wallet } from "../models/Wallet.js";
import {
  WalletTransaction,
  TransactionType,
} from "../models/WalletTransaction.js";
import { BillingInvoice } from "../models/BillingInvoice.js";
import {
  PickupRequest,
  RechargeRequest,
  WeightFreeze,
} from "../models/AdminOperations.js";
import { scopedFilter, pagination } from "./adminOperations.js";
import { AppError } from "../utils/AppError.js";
import ExcelJS from "exceljs";
import { CreditStatement } from "../models/CreditBilling.js";
import { CodRemittance } from "../models/CodRemittance.js";
import { SupportTicket } from "../models/SupportTicket.js";
import { AdminAuditLog } from "../models/AdminAuditLog.js";

const router = Router();
router.use(requireAdminAuth, attachAdminScope);
router.get("/shipments/export", asyncHandler(async (req, res) => {
  const filter = scopedFilter(req);
  if (req.query.status) { const statuses = String(req.query.status).split(","); if (statuses.some(status => !ORDER_STATUSES.includes(status as any))) throw new AppError(400, "Invalid shipment status"); filter.status = { $in: statuses }; }
  if (req.query.serviceProvider) filter.serviceProvider = String(req.query.serviceProvider).slice(0,100);
  if (await Order.countDocuments(filter) > 100000) throw new AppError(400, "Narrow the date range to fewer than 100,000 shipments");
  const orders = await Order.find(filter).select("orderId clientOrderId awb userId status serviceProvider orderType paymentType deliveryAddress.city deliveryAddress.pincode createdAt").populate("userId", "businessName name email").sort({ createdAt: -1 }).lean();
  const workbook = new ExcelJS.Workbook(), sheet = workbook.addWorksheet("Shipments");
  sheet.columns = ["orderId","reference","awb","seller","status","courier","type","payment","city","pincode","createdAt"].map(key => ({key,header:key,width:24}));
  for (const order of orders) { const seller = order.userId as any; sheet.addRow({orderId:order.orderId,reference:order.clientOrderId,awb:order.awb,seller:seller?.businessName || seller?.name || seller?.email,status:order.status,courier:order.serviceProvider,type:order.orderType,payment:order.paymentType,city:order.deliveryAddress?.city,pincode:order.deliveryAddress?.pincode,createdAt:order.createdAt}); }
  sheet.getRow(1).font={bold:true};res.type("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet").attachment("searchcraft-shipments.xlsx").send(Buffer.from(await workbook.xlsx.writeBuffer()));
}));
router.get(
  "/sample-data",
  asyncHandler(async (req, res) => {
    res.json({
      included: Boolean(
        await User.exists({
          ...req.adminScope!.scopeFilter("_id"),
          isDemoData: true,
        }),
      ),
    });
  }),
);
router.get(
  "/billing",
  asyncHandler(async (req, res) => {
    const scope = req.adminScope!,
      filter = scope.scopeFilter();
    const [invoices, statements, wallet, recent] = await Promise.all([
      scope.has(PERMISSIONS.INVOICE_VIEW)
        ? BillingInvoice.aggregate([
            { $match: { ...filter, status: { $ne: "void" } } },
            {
              $group: {
                _id: null,
                count: { $sum: 1 },
                amount: { $sum: "$totalAmount" },
              },
            },
          ])
        : Promise.resolve([]),
      scope.has(PERMISSIONS.CREDIT_BILLING_VIEW)
        ? CreditStatement.aggregate([
            { $match: { ...filter, status: { $ne: "settled" } } },
            {
              $group: {
                _id: null,
                count: { $sum: 1 },
                amount: { $sum: "$pendingBalance" },
              },
            },
          ])
        : Promise.resolve([]),
      scope.has(PERMISSIONS.WALLET_VIEW)
        ? Wallet.aggregate([
            { $match: filter },
            { $group: { _id: null, amount: { $sum: "$balance" } } },
          ])
        : Promise.resolve([]),
      scope.has(PERMISSIONS.INVOICE_VIEW)
        ? BillingInvoice.find(filter)
            .populate("userId", "businessName name firstName email")
            .sort({ createdAt: -1 })
            .limit(10)
            .lean()
        : Promise.resolve([]),
    ]);
    res.json({
      invoices: scope.has(PERMISSIONS.INVOICE_VIEW)
        ? invoices[0] || { count: 0, amount: 0 }
        : null,
      statements: scope.has(PERMISSIONS.CREDIT_BILLING_VIEW)
        ? statements[0] || { count: 0, amount: 0 }
        : null,
      wallet: scope.has(PERMISSIONS.WALLET_VIEW)
        ? wallet[0]?.amount || 0
        : null,
      recent,
    });
  }),
);
const pipeline = [
  {
    $group: {
      _id: "$userId",
      total: { $sum: 1 },
      ready: {
        $sum: {
          $cond: [
            { $in: ["$status", ["created", "processing", "booked"]] },
            1,
            0,
          ],
        },
      },
      pickup: {
        $sum: { $cond: [{ $eq: ["$status", "pickup_initiated"] }, 1, 0] },
      },
      transit: {
        $sum: {
          $cond: [{ $in: ["$status", ["shipped", "in_transit"]] }, 1, 0],
        },
      },
      out: {
        $sum: { $cond: [{ $eq: ["$status", "out_for_delivery"] }, 1, 0] },
      },
      delivered: { $sum: { $cond: [{ $eq: ["$status", "delivered"] }, 1, 0] } },
      rto: {
        $sum: {
          $cond: [
            {
              $in: [
                "$status",
                ["rto_initiated", "rto_in_transit", "rto_delivered"],
              ],
            },
            1,
            0,
          ],
        },
      },
    },
  },
  {
    $lookup: {
      from: "demo_panel_users",
      localField: "_id",
      foreignField: "_id",
      as: "seller",
    },
  },
  {
    $set: {
      seller: {
        $ifNull: [
          { $arrayElemAt: ["$seller.businessName", 0] },
          { $arrayElemAt: ["$seller.email", 0] },
        ],
      },
    },
  },
  { $sort: { total: -1 as const } },
];
router.get(
  "/dashboard",
  asyncHandler(async (req, res) => {
    const filter = scopedFilter(req);
    if (req.query.serviceProvider) filter.serviceProvider = String(req.query.serviceProvider).slice(0,100);
    const [riskZones, topClients, pickups, freezes, recharges] =
      await Promise.all([
        Order.aggregate([
          { $match: filter },
          {
            $group: {
              _id: "$deliveryAddress.pincode",
              orders: { $sum: 1 },
              rto: {
                $sum: {
                  $cond: [
                    {
                      $in: [
                        "$status",
                        ["rto_initiated", "rto_in_transit", "rto_delivered"],
                      ],
                    },
                    1,
                    0,
                  ],
                },
              },
            },
          },
          { $match: { _id: { $nin: [null, ""] }, rto: { $gt: 0 } } },
          {
            $set: {
              rtoPercent: {
                $round: [
                  { $multiply: [{ $divide: ["$rto", "$orders"] }, 100] },
                  1,
                ],
              },
            },
          },
          { $sort: { rtoPercent: -1, orders: -1 } },
          { $limit: 20 },
        ]),
        Order.aggregate([{ $match: filter }, ...pipeline, { $limit: 20 }]),
        PickupRequest.countDocuments({
          ...req.adminScope!.scopeFilter(),
          status: { $in: ["open", "partial", "failed", "dispatching"] },
        }),
        WeightFreeze.countDocuments({
          ...req.adminScope!.scopeFilter(),
          status: "requested",
        }),
        req.adminScope!.has(PERMISSIONS.WALLET_VIEW)
          ? RechargeRequest.countDocuments({
              ...req.adminScope!.scopeFilter(),
              status: { $in: ["pending", "approving"] },
            })
          : Promise.resolve(null),
      ]);
    const sellerScope = {
      ...req.adminScope!.scopeFilter(),
      ...(filter.userId ? { userId: filter.userId } : {}),
    };
    const scope = req.adminScope!,
      canWallet = scope.has(PERMISSIONS.WALLET_VIEW),
      canCod = scope.has(PERMISSIONS.COD_REMITTANCE_VIEW);
    const start = new Date(
      new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }) +
        "T00:00:00+05:30",
    );
    const wallets = canWallet
      ? await Wallet.find(sellerScope).select("_id balance").lean()
      : [];
    const [rechargeTotals, codTotals, tickets, pendingClients, activity] =
      await Promise.all([
        canWallet
          ? WalletTransaction.aggregate([
              {
                $match: {
                  walletId: { $in: wallets.map((wallet) => wallet._id) },
                  type: "credit",
                  createdAt: { $gte: start },
                },
              },
              {
                $group: {
                  _id: null,
                  amount: { $sum: "$amount" },
                  count: { $sum: 1 },
                },
              },
            ])
          : Promise.resolve([]),
        canCod
          ? CodRemittance.aggregate([
              { $match: sellerScope },
              {
                $group: {
                  _id: null,
                  amount: { $sum: "$codAmount" },
                  pending: {
                    $sum: {
                      $cond: [
                        { $eq: ["$status", "pending"] },
                        "$remittableAmount",
                        0,
                      ],
                    },
                  },
                  lastPayout: { $max: "$bankSettledAt" },
                },
              },
            ])
          : Promise.resolve([]),
        SupportTicket.aggregate([
          { $match: sellerScope },
          { $group: { _id: "$status", count: { $sum: 1 } } },
        ]),
        User.countDocuments({
          ...scope.scopeFilter("_id"),
          ...(filter.userId ? { _id: filter.userId } : {}),
          role: "user",
          onboardingComplete: false,
        }),
        scope.isSuperadmin
          ? AdminAuditLog.find({
              ...(filter.userId ? { sellerId: filter.userId } : {}),
            })
              .select("actorName action sellerName createdAt")
              .sort({ createdAt: -1 })
              .limit(5)
              .lean()
          : Promise.resolve([]),
      ]);
    res.json({
      riskZones,
      topClients,
      queue: { pickups, freezes, recharges },
      walletBalance: canWallet
        ? wallets.reduce((sum, wallet) => sum + wallet.balance, 0)
        : null,
      todayRecharge: canWallet ? rechargeTotals[0]?.amount || 0 : null,
      todayRechargeCount: canWallet ? rechargeTotals[0]?.count || 0 : 0,
      codTotal: canCod ? codTotals[0]?.amount || 0 : null,
      codPending: canCod ? codTotals[0]?.pending || 0 : null,
      lastPayout: canCod ? codTotals[0]?.lastPayout : null,
      tickets: {
        total: tickets.reduce((sum, row) => sum + row.count, 0),
        open: tickets
          .filter((row) => ["open", "pending"].includes(row._id))
          .reduce((sum, row) => sum + row.count, 0),
        closed: tickets
          .filter((row) => ["resolved", "closed"].includes(row._id))
          .reduce((sum, row) => sum + row.count, 0),
      },
      pendingClients,
      activity,
    });
  }),
);
router.get(
  "/reports/:kind",
  asyncHandler(async (req, res) => {
    req.adminScope!.requirePermission(
      req.query.download
        ? PERMISSIONS.REPORT_GENERATE
        : PERMISSIONS.REPORT_PREVIEW,
    );
    const kind = req.params.kind,
      filter = scopedFilter(req);
    if (
      ![
        "user_wise",
        "shipping_summary",
        "recharge_history",
        "shipping_charges",
        "billing_invoices",
      ].includes(kind)
    )
      throw new AppError(404, "Unknown report");
    let rows: any[];
    if (kind === "user_wise")
      rows = await Order.aggregate([
        { $match: filter },
        ...pipeline,
        {
          $project: {
            _id: 0,
            sellerId: "$_id",
            seller: 1,
            total: 1,
            ready: 1,
            pickup: 1,
            transit: 1,
            out: 1,
            delivered: 1,
            rto: 1,
          },
        },
      ]);
    else if (kind === "shipping_summary")
      rows = await Order.aggregate([
        { $match: filter },
        {
          $group: {
            _id: {
              courier: "$serviceProvider",
              status: "$status",
              type: "$orderType",
            },
            shipments: { $sum: 1 },
            weightGrams: { $sum: "$chargeableWeight" },
          },
        },
        {
          $project: {
            _id: 0,
            courier: "$_id.courier",
            status: "$_id.status",
            type: "$_id.type",
            shipments: 1,
            weightGrams: 1,
          },
        },
      ]);
    else if (kind === "shipping_charges") {
      req.adminScope!.requirePermission(PERMISSIONS.DASHBOARD_VIEW_FINANCIALS);
      if ((await Order.countDocuments(filter)) > 100000)
        throw new AppError(
          400,
          "Narrow the date range to fewer than 100,000 shipments",
        );
      rows = await Order.find(filter)
        .select(
          "orderId clientOrderId awb userId serviceProvider status rate paymentType orderAmount codAmount createdAt",
        )
        .sort({ createdAt: -1 })
        .lean();
      const sellers = await User.find({
        _id: { $in: rows.map((row) => row.userId) },
      })
        .select("businessName email")
        .lean();
      rows = rows.map((row) => ({
        orderId: row.orderId,
        reference: row.clientOrderId,
        awb: row.awb,
        seller:
          sellers.find((seller) => String(seller._id) === String(row.userId))
            ?.businessName || String(row.userId),
        courier: row.serviceProvider,
        status: row.status,
        freight: row.rate?.freightCharge,
        codCharges: row.rate?.codCharges,
        otherCharges: row.rate?.otherCharges,
        tax: row.rate?.taxCharges,
        total: row.rate?.totalCharge,
        paymentType: row.paymentType,
        orderAmount: row.orderAmount,
        codAmount: row.codAmount,
        createdAt: row.createdAt,
      }));
    } else if (kind === "recharge_history") {
      req.adminScope!.requirePermission(PERMISSIONS.WALLET_VIEW_TRANSACTIONS);
      const wallets = await Wallet.find({
        ...req.adminScope!.scopeFilter(),
        ...(filter.userId ? { userId: filter.userId } : {}),
      })
        .select("_id userId")
        .lean();
      const transactionFilter = {
        walletId: { $in: wallets.map((wallet) => wallet._id) },
        type: TransactionType.CREDIT,
        ...(filter.createdAt ? { createdAt: filter.createdAt } : {}),
      };
      if ((await WalletTransaction.countDocuments(transactionFilter)) > 100000)
        throw new AppError(
          400,
          "Narrow the date range to fewer than 100,000 transactions",
        );
      rows = (
        await WalletTransaction.find(transactionFilter)
          .sort({ createdAt: -1 })
          .lean()
      ).map((row) => ({
        transactionId: row.transactionId || row._id,
        sellerId: wallets.find(
          (wallet) => String(wallet._id) === String(row.walletId),
        )?.userId,
        amount: row.amount,
        currency: row.currency,
        reason: row.reason,
        reference: row.ref,
        createdAt: row.createdAt,
      }));
    } else {
      req.adminScope!.requirePermission(PERMISSIONS.INVOICE_VIEW);
      if ((await BillingInvoice.countDocuments(filter)) > 100000)
        throw new AppError(
          400,
          "Narrow the date range to fewer than 100,000 invoices",
        );
      rows = (
        await BillingInvoice.find(filter).sort({ createdAt: -1 }).lean()
      ).map((row: any) => ({
        invoiceId: row.invoiceNumber || row.invoiceId || row._id,
        sellerId: row.userId,
        status: row.status,
        periodStart: row.periodStart,
        periodEnd: row.periodEnd,
        amount: row.totalAmount ?? row.grandTotal,
        createdAt: row.createdAt,
      }));
    }
    if (req.query.download) {
      const workbook = new ExcelJS.Workbook(),
        sheet = workbook.addWorksheet("SearchCraft");
      const columns = rows.length ? Object.keys(rows[0]) : ["No records"];
      sheet.columns = columns.map((key) => ({ header: key, key, width: 22 }));
      for (const row of rows)
        sheet.addRow(
          Object.fromEntries(
            Object.entries(row).map(([key, value]) => [
              key,
              value instanceof Date
                ? value
                : typeof value === "object" && value !== null
                  ? String(value)
                  : value,
            ]),
          ),
        );
      sheet.getRow(1).font = { bold: true };
      sheet.views = [{ state: "frozen", ySplit: 1 }];
      res
        .type(
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        )
        .attachment(`demo-panel-${kind}.xlsx`)
        .send(Buffer.from(await workbook.xlsx.writeBuffer()));
    } else {
      const { page, limit } = pagination(req);
      res.json({
        rows: rows.slice((page - 1) * limit, page * limit),
        columns: rows.length ? Object.keys(rows[0]) : [],
        pagination: { page, limit, total: rows.length },
      });
    }
  }),
);
export default router;
