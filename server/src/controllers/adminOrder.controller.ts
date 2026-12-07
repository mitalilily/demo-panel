import type { Request, Response } from "express";
import { Order, ORDER_STATUSES } from "../models/Order.js";
import { PickupAddress } from "../models/PickupAddress.js";
import { User, UserRole } from "../models/User.js";
import { parseQuery, QType, parseSortParams } from "../utils/parseQuery.js";

const ORDER_SORT_FIELDS = ["createdAt", "orderAmount", "rate.totalCharge", "status"];

export async function handleAdminListOrders(req: Request, res: Response) {
  const { search, status, orderType, shipmentFlow, paymentType, serviceProvider, userId, dateFrom, dateTo, page, limit } = parseQuery(req, {
    search: QType.STRING,
    status: QType.STRING,
    orderType: QType.STRING,
    shipmentFlow: QType.STRING,
    paymentType: QType.STRING,
    serviceProvider: QType.STRING,
    userId: QType.STRING,
    dateFrom: QType.STRING,
    dateTo: QType.STRING,
    page: QType.NUMBER,
    limit: QType.NUMBER,
  });

  const currentPage = page ?? 1;
  const perPage = limit ?? 20;
  const scope = req.adminScope!;

  // Reject explicit out-of-scope userId filter
  if (userId) scope.assertCanAccessSeller(userId);

  // Build filter — always merge scope filter so staff admins see only their sellers
  const filter: Record<string, unknown> = { ...scope.scopeFilter("userId") };
  if (userId) filter.userId = userId;
  if (status) filter.status = status;
  if (orderType) filter.orderType = orderType;
  if (shipmentFlow) filter.shipmentFlow = shipmentFlow;
  if (paymentType) filter.paymentType = paymentType;
  if (serviceProvider) filter.serviceProvider = serviceProvider;
  // Calendar days in India time, so a single day covers 00:00–23:59 IST
  if (dateFrom || dateTo) {
    filter.createdAt = {
      ...(dateFrom ? { $gte: new Date(`${dateFrom}T00:00:00.000+05:30`) } : {}),
      ...(dateTo ? { $lte: new Date(`${dateTo}T23:59:59.999+05:30`) } : {}),
    };
  }
  if (search) {
    const sellerIds = await User.find({
      role: UserRole.USER,
      $or: [
        { merchantId: { $regex: search, $options: "i" } },
        { name: { $regex: search, $options: "i" } },
        { email: { $regex: search, $options: "i" } },
        { phone: { $regex: search, $options: "i" } },
        { businessName: { $regex: search, $options: "i" } },
      ],
    })
      .select("_id")
      .lean();

    filter.$or = [
      { orderId: { $regex: search, $options: "i" } },
      { clientOrderId: { $regex: search, $options: "i" } },
      { awb: { $regex: search, $options: "i" } },
      { "deliveryAddress.contactName": { $regex: search, $options: "i" } },
      { "deliveryAddress.city": { $regex: search, $options: "i" } },
      { "deliveryAddress.email": { $regex: search, $options: "i" } },
      { "deliveryAddress.phone": { $regex: search, $options: "i" } },
      ...(sellerIds.length ? [{ userId: { $in: sellerIds.map((seller) => seller._id) } }] : []),
    ];
  }

  const sort = parseSortParams(req, ORDER_SORT_FIELDS);

  const [orders, total, stats] = await Promise.all([
    Order.find(filter)
      .sort(sort)
      .skip((currentPage - 1) * perPage)
      .limit(perPage)
      .populate("userId", "name email phone merchantId businessName")
      .lean(),
    Order.countDocuments(filter),
    Order.aggregate([
      { $match: filter },
      {
        $group: {
          _id: null,
          total: { $sum: 1 },
          ...Object.fromEntries(
            ORDER_STATUSES.map((s) => [s, { $sum: { $cond: [{ $eq: ["$status", s] }, 1, 0] } }]),
          ),
          totalRevenue: { $sum: "$rate.totalCharge" },
        },
      },
    ]).then((r) => r[0] ?? { total: 0, totalRevenue: 0 }),
  ]);

  res.json({
    orders,
    pagination: {
      page: currentPage,
      limit: perPage,
      total,
      totalPages: Math.ceil(total / perPage),
    },
    stats: {
      total: stats.total,
      created: stats.created ?? 0,
      processing: stats.processing ?? 0,
      shipped: stats.shipped ?? 0,
      in_transit: stats.in_transit ?? 0,
      out_for_delivery: stats.out_for_delivery ?? 0,
      delivered: stats.delivered ?? 0,
      rto_initiated: stats.rto_initiated ?? 0,
      rto_delivered: stats.rto_delivered ?? 0,
      cancelled: stats.cancelled ?? 0,
      totalRevenue: stats.totalRevenue ?? 0,
    },
  });
}

export async function handleAdminGetOrderById(req: Request, res: Response) {
  const order = await Order.findById(req.params.id)
    .populate("userId", "name email phone merchantId businessName")
    .lean();

  if (!order) {
    res.status(404).json({ error: "Order not found" });
    return;
  }

  // Scope check — staff admin can only see orders for assigned sellers
  const ownerId =
    typeof order.userId === "object" && order.userId !== null && "_id" in order.userId
      ? (order.userId as { _id: unknown })._id
      : order.userId;
  req.adminScope!.assertCanAccessSeller(ownerId as string);

  // Fetch pickup address
  const pickupAddress = order.pickupAddressId
    ? await PickupAddress.findById(order.pickupAddressId)
        .select("nickname contactName phone addressLine1 addressLine2 city state pincode")
        .lean()
    : null;

  res.json({ order, pickupAddress });
}
