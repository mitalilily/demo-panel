import mongoose from "mongoose";
import { Order } from "../models/Order.js";
import { AppError } from "../utils/AppError.js";

export const reasonPatterns = {
  contact:
    "not.?contact|unreachable|not.?reachable|no.?response|phone|switched.?off",
  unavailable: "not.?available|unavailable|absent|not.?home|closed",
  address: "address|pincode|landmark|location",
  refused: "refus|reject|not.?accept|not.?want",
};

export async function listSellerNdr(
  userId: string,
  query: Record<string, unknown>,
) {
  const page = Number(query.page || 1),
    limit = Number(query.limit || 10);
  if (
    !Number.isInteger(page) ||
    page < 1 ||
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > 100
  )
    throw new AppError(400, "Invalid pagination");
  // RTO statuses yahin se bahar: skip/limit se pehle hi hat jaate hain,
  // isliye har page par poore `limit` non-RTO orders aate hain
  const filter: Record<string, unknown> = {
    userId: new mongoose.Types.ObjectId(userId),
    status: "ndr",
  };
  const match: Record<string, unknown> = {};
  const computedMatch: Record<string, unknown> = {};
  if (query.search) {
    const regex = String(query.search)
      .slice(0, 120)
      .replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    match.$or = [
      "orderId",
      "clientOrderId",
      "awb",
      "deliveryAddress.contactName",
      "deliveryAddress.phone",
    ].map((key) => ({ [key]: { $regex: regex, $options: "i" } }));
  }
  if (query.courier) match.serviceProvider = String(query.courier);
  if (query.payment) {
    if (!["cod", "prepaid"].includes(String(query.payment)))
      throw new AppError(400, "Invalid payment filter");
    match.paymentType = String(query.payment);
  }
  const dates: Record<string, Date> = {};
  for (const key of ["dateFrom", "dateTo"])
    if (query[key]) {
      const value = String(query[key]);
      if (
        !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
        Number.isNaN(Date.parse(value)) ||
        new Date(value).toISOString().slice(0, 10) !== value
      )
        throw new AppError(400, "Invalid date");
      dates[key === "dateFrom" ? "$gte" : "$lte"] = new Date(
        `${value}T${key === "dateFrom" ? "00:00:00.000" : "23:59:59.999"}+05:30`,
      );
    }
  if (dates.$gte && dates.$lte && dates.$gte > dates.$lte)
    throw new AppError(400, "Start date must precede end date");
  if (Object.keys(dates).length) computedMatch.ndrLastUpdate = dates;
  if (query.pending === "true") computedMatch.ndrPending = true;
  const category = String(query.category || "all");
  if (
    ![
      "all",
      "contact",
      "unavailable",
      "address",
      "refused",
      "rto",
      "other",
    ].includes(category)
  )
    throw new AppError(400, "Invalid reason category");
  const sortFields = [
    "createdAt",
    "ndrAttemptedAt",
    "orderAmount",
    "ndrAttemptCount",
  ];
  const sort = {
    [sortFields.includes(String(query.sortField))
      ? String(query.sortField)
      : "ndrLastUpdate"]: query.sortOrder === "asc" ? 1 : -1,
    _id: -1,
  };
  const resultMatch = {
    ...computedMatch,
    ...(category !== "all" ? { ndrCategory: category } : {}),
  };
  const hasResultMatch = Object.keys(resultMatch).length > 0;
  const preComputedMatch = Object.keys(match).length
    ? { $and: [filter, match] }
    : filter;
  const pipeline: any[] = [
    { $match: preComputedMatch },
    {
      $lookup: {
        from: "demo_panel_ndr_events",
        localField: "_id",
        foreignField: "orderId",
        pipeline: [{ $sort: { createdAt: -1 } }, { $limit: 1 }],
        as: "latestNdr",
      },
    },
    { $set: { latestNdr: { $arrayElemAt: ["$latestNdr", 0] } } },
    {
      $set: {
        ndrAttemptCount: "$latestNdr.attemptCount",
        ndrLastUpdate: { $ifNull: ["$ndrAttemptedAt", "$updatedAt"] },
        ndrPending: {
          $and: [
            { $eq: ["$status", "ndr"] },
            { $eq: [{ $ifNull: ["$latestNdr.actionTakenAt", null] }, null] },
          ],
        },
        ndrCategory: {
          $switch: {
            branches: [
              { case: { $ne: ["$status", "ndr"] }, then: "rto" },
              ...Object.entries(reasonPatterns).map(([key, regex]) => ({
                case: {
                  $regexMatch: {
                    input: { $ifNull: ["$ndrReason", ""] },
                    regex,
                    options: "i",
                  },
                },
                then: key,
              })),
            ],
            default: "other",
          },
        },
      },
    },
    {
      $facet: {
        couriers: [
          { $group: { _id: "$serviceProvider" } },
          { $sort: { _id: 1 } },
        ],
        counts: [
          ...(Object.keys(computedMatch).length
            ? [{ $match: computedMatch }]
            : []),
          { $group: { _id: "$ndrCategory", count: { $sum: 1 } } },
        ],
        orders: [
          ...(hasResultMatch ? [{ $match: resultMatch }] : []),
          { $sort: sort },
          { $skip: (page - 1) * limit },
          { $limit: limit },
          { $unset: "latestNdr" },
        ],
        total: [
          ...(hasResultMatch ? [{ $match: resultMatch }] : []),
          { $count: "count" },
        ],
      },
    },
  ];
  const [data] = await Order.aggregate(pipeline);
  const counts = Object.fromEntries(
    data.counts.map((item: any) => [item._id, item.count]),
  );
  counts.all = data.counts.reduce(
    (sum: number, item: any) => sum + item.count,
    0,
  );
  return {
    orders: data.orders,
    total: data.total[0]?.count || 0,
    counts,
    couriers: data.couriers.map((item: any) => item._id).filter(Boolean),
  };
}
