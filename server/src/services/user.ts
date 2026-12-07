import mongoose from "mongoose";
import { User, UserRole, TeamRole, type IUser } from "../models/User.js";
import { KycDocument, KycStatus } from "../models/KycDocument.js";
import { Order, ORDER_STATUSES } from "../models/Order.js";
import { CodRemittance } from "../models/CodRemittance.js";
import { CodPayoutCycle } from "../models/CodPayoutCycle.js";
import { Wallet } from "../models/Wallet.js";
import { Plan } from "../models/Plan.js";
import type { Pagination } from "../types/index.js";
import { AppError } from "../utils/AppError.js";

export class UserError extends AppError {
  constructor(status: number, message: string) {
    super(status, message);
    this.name = "UserError";
  }
}

export interface UserListItem {
  id: string;
  name: string | null;
  firstName: string | null;
  lastName: string | null;
  email: string | null;
  phone: string | null;
  merchantId: string | null;
  businessName: string | null;
  brandName: string | null;
  pincode: string | null;
  sellsOn: string[];
  monthlyShipmentVolume: string | null;
  lastLogin: Date | null;
  isActive: boolean;
  onboardingComplete: boolean;
  isVerified: boolean;
  kycStatus: string;
  plan: string;
  codPayoutCycle?: {
    _id: string;
    name: string;
    daysAfterDelivery: number;
    description?: string;
  } | null;
  createdAt: Date;
  updatedAt: Date;
}

function toListItem(doc: IUser & { kycStatus?: string; codPayoutCycle?: any }): UserListItem {
  return {
    id: doc._id.toString(),
    name: doc.name ?? null,
    firstName: doc.firstName ?? null,
    lastName: doc.lastName ?? null,
    email: doc.email ?? null,
    phone: doc.phone ?? null,
    merchantId: doc.merchantId ?? null,
    businessName: doc.businessName ?? null,
    brandName: doc.brandName ?? null,
    pincode: doc.pincode ?? null,
    sellsOn: doc.sellsOn ?? [],
    monthlyShipmentVolume: doc.monthlyShipmentVolume ?? null,
    lastLogin: doc.lastLogin ?? null,
    isActive: doc.isActive ?? true,
    onboardingComplete: doc.onboardingComplete,
    isVerified: doc.isVerified,
    kycStatus: doc.kycStatus ?? "not_started",
    plan: doc.plan ?? "basic",
    codPayoutCycle: doc.codPayoutCycle?._id
      ? {
          _id: doc.codPayoutCycle._id.toString(),
          name: doc.codPayoutCycle.name,
          daysAfterDelivery: doc.codPayoutCycle.daysAfterDelivery,
          description: doc.codPayoutCycle.description,
        }
      : null,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

export interface ListUsersResult {
  users: UserListItem[];
  pagination: Pagination;
  stats: {
    total: number;
    verified: number;
    onboarded: number;
    active: number;
    kycPending: number;
    kycVerified: number;
    inactive: number;
    notOnboarded: number;
    kycNotStarted: number;
  };
}

const SORTABLE_FIELDS = new Set(["createdAt", "lastLogin"]);

export async function listUsers(opts?: {
  search?: string;
  onboardingComplete?: boolean;
  isVerified?: boolean;
  isActive?: boolean;
  plan?: string;
  kycStatus?: string;
  page?: number;
  limit?: number;
  sortField?: string;
  sortOrder?: "asc" | "desc";
  scopeSellerIds?: mongoose.Types.ObjectId[] | string[];
}): Promise<ListUsersResult> {
  const page = opts?.page ?? 1;
  const limit = opts?.limit ?? 20;
  const skip = (page - 1) * limit;

  const sortField = opts?.sortField && SORTABLE_FIELDS.has(opts.sortField) ? opts.sortField : "createdAt";
  const sortDir: 1 | -1 = opts?.sortOrder === "asc" ? 1 : -1;

  // Only show top-level sellers (owners) — team members are visible on the
  // owner's detail page and don't have their own KYC/wallet/etc.
  // Exclude affiliate-only accounts; they appear on the Referrals page instead.
  const filter: Record<string, unknown> = { role: "user", teamRole: "owner", isReferralOnly: { $ne: true } };

  // Admin scoping — staff admin only sees sellers assigned to them
  if (opts?.scopeSellerIds) {
    filter._id = { $in: opts.scopeSellerIds };
  }

  if (opts?.search) {
    const regex = { $regex: opts.search, $options: "i" };
    filter.$or = [
      { name: regex },
      { firstName: regex },
      { lastName: regex },
      { email: regex },
      { phone: regex },
      { merchantId: regex },
      { businessName: regex },
    ];
  }

  if (opts?.onboardingComplete !== undefined) {
    filter.onboardingComplete = opts.onboardingComplete;
  }

  if (opts?.isVerified !== undefined) {
    filter.isVerified = opts.isVerified;
  }

  if (opts?.isActive !== undefined) {
    filter.isActive = opts.isActive;
  }

  if (opts?.plan) {
    filter.plan = opts.plan;
  }

  // ── Build aggregation pipeline (always used now for KYC lookup) ──
  const pipeline: mongoose.PipelineStage[] = [
    { $match: filter },
    // Join kyc_documents to get kycStatus per user
    {
      $lookup: {
        from: "demo_panel_kyc_documents",
        localField: "_id",
        foreignField: "userId",
        as: "_kyc",
      },
    },
    {
      $addFields: {
        kycStatus: {
          $ifNull: [{ $arrayElemAt: ["$_kyc.status", 0] }, "not_started"],
        },
      },
    },
    {
      $lookup: {
        from: "demo_panel_cod_payout_cycles",
        localField: "codPayoutCycleId",
        foreignField: "_id",
        as: "codPayoutCycle",
      },
    },
    { $unwind: { path: "$codPayoutCycle", preserveNullAndEmptyArrays: true } },
    { $project: { _kyc: 0, __v: 0 } },
  ];

  // Filter by KYC status after the lookup (supports comma-separated values)
  if (opts?.kycStatus) {
    const statuses = opts.kycStatus.split(",");
    pipeline.push({
      $match: { kycStatus: statuses.length === 1 ? statuses[0] : { $in: statuses } },
    });
  }

  // For lastLogin, push nulls to the end
  if (sortField === "lastLogin") {
    pipeline.push({
      $addFields: {
        _lastLoginMissing: { $cond: [{ $ifNull: ["$lastLogin", false] }, 0, 1] },
      },
    });
    pipeline.push({ $sort: { _lastLoginMissing: 1, lastLogin: sortDir, _id: sortDir } });
    pipeline.push({ $project: { _lastLoginMissing: 0 } });
  } else {
    pipeline.push({ $sort: { [sortField]: sortDir } });
  }

  // Count total before pagination (use $facet for efficiency)
  const facetPipeline: mongoose.PipelineStage[] = [
    ...pipeline,
    {
      $facet: {
        data: [{ $skip: skip }, { $limit: limit }],
        count: [{ $count: "total" }],
      },
    },
  ];

  const ownerFilter: Record<string, unknown> = { role: UserRole.USER, teamRole: TeamRole.OWNER };
  if (opts?.scopeSellerIds) {
    ownerFilter._id = { $in: opts.scopeSellerIds };
  }
  // KYC counts need userId scoping instead of _id scoping
  const kycScope: Record<string, unknown> = opts?.scopeSellerIds
    ? { userId: { $in: opts.scopeSellerIds } }
    : {};

  const [facetResult, totalUsers, verifiedCount, onboardedCount, activeCount, kycPendingCount, kycVerifiedCount, inactiveCount, notOnboardedResult, kycNotStartedResult] =
    await Promise.all([
      User.aggregate(facetPipeline),
      User.countDocuments(ownerFilter),
      User.countDocuments({ ...ownerFilter, isVerified: true }),
      User.countDocuments({ ...ownerFilter, onboardingComplete: true }),
      User.countDocuments({ ...ownerFilter, isActive: { $ne: false } }),
      KycDocument.countDocuments({ ...kycScope, status: { $in: [KycStatus.PENDING, KycStatus.VERIFICATION_IN_PROGRESS] } }),
      KycDocument.countDocuments({ ...kycScope, status: KycStatus.VERIFIED }),
      User.countDocuments({ ...ownerFilter, isActive: false }),
      // Users who haven't completed onboarding AND have no KYC submission
      User.aggregate([
        { $match: { ...ownerFilter, onboardingComplete: false } },
        { $lookup: { from: "demo_panel_kyc_documents", localField: "_id", foreignField: "userId", as: "_kyc" } },
        { $match: { _kyc: { $size: 0 } } },
        { $count: "total" },
      ]).then((r) => r[0]?.total ?? 0),
      // Users whose KYC status is "not_started" — mirrors the listing's $ifNull
      // logic so the tab badge matches what's shown when filtering by this tab.
      // Counts users with no kyc_document AND users whose kyc_document has no
      // status / status === "not_started".
      User.aggregate([
        { $match: ownerFilter },
        { $lookup: { from: "demo_panel_kyc_documents", localField: "_id", foreignField: "userId", as: "_kyc" } },
        {
          $addFields: {
            kycStatus: {
              $ifNull: [{ $arrayElemAt: ["$_kyc.status", 0] }, "not_started"],
            },
          },
        },
        { $match: { kycStatus: "not_started" } },
        { $count: "total" },
      ]).then((r) => r[0]?.total ?? 0),
    ]);

  const docs = facetResult[0]?.data ?? [];
  const total = facetResult[0]?.count[0]?.total ?? 0;

  return {
    users: docs.map(toListItem),
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
    stats: {
      total: totalUsers,
      verified: verifiedCount,
      onboarded: onboardedCount,
      active: activeCount,
      kycPending: kycPendingCount,
      kycVerified: kycVerifiedCount,
      inactive: inactiveCount,
      notOnboarded: notOnboardedResult,
      kycNotStarted: kycNotStartedResult,
    },
  };
}

export async function getUserById(id: string): Promise<UserListItem> {
  const doc = await User.findById(id).select("-__v");
  if (!doc) throw new UserError(404, "User not found");

  const [kyc, cycle] = await Promise.all([
    KycDocument.findOne({ userId: doc._id }).select("status").lean(),
    doc.codPayoutCycleId
      ? CodPayoutCycle.findById(doc.codPayoutCycleId).select("name daysAfterDelivery description").lean()
      : Promise.resolve(null),
  ]);
  const enriched = Object.assign(doc, { kycStatus: kyc?.status ?? "not_started", codPayoutCycle: cycle });
  return toListItem(enriched);
}

export async function toggleUserActive(id: string): Promise<IUser> {
  const doc = await User.findById(id);
  if (!doc) throw new UserError(404, "User not found");

  doc.isActive = !(doc.isActive ?? true);
  await doc.save();
  return doc;
}

export async function updateUserPlan(
  userId: string,
  planSlug: string,
): Promise<IUser> {
  const plan = await Plan.findOne({ slug: planSlug, isActive: true });
  if (!plan) throw new UserError(400, `Plan "${planSlug}" not found or inactive`);

  const user = await User.findById(userId);
  if (!user) throw new UserError(404, "User not found");

  user.plan = plan.slug;
  await user.save();
  return user;
}

export async function updateUserCodPayoutCycle(
  userId: string,
  cycleId: string,
): Promise<IUser> {
  const cycle = await CodPayoutCycle.findOne({ _id: cycleId, isActive: true }).select("_id").lean();
  if (!cycle) throw new UserError(400, "COD payout cycle not found or inactive");

  const user = await User.findById(userId);
  if (!user) throw new UserError(404, "User not found");

  user.codPayoutCycleId = cycle._id;
  await user.save();
  return user;
}

export interface UserSummary {
  orders: {
    total: number;
    byStatus: Record<string, number>;
    byType: { B2B: number; B2C: number };
    byPayment: { prepaid: number; cod: number };
  };
  revenue: {
    total: number;
    freight: number;
    cod: number;
  };
  remittance: {
    totalCodCollected: number;
    totalRemitted: number;
    pendingRemittance: number;
    pendingCount: number;
    creditedCount: number;
    totalBankSettled: number;
    bankSettledCount: number;
  };
  wallet: {
    balance: number;
    totalCredits: number;
    totalDebits: number;
  };
  topProviders: { provider: string; count: number; revenue: number }[];
}

export async function getUserSummary(userId: string): Promise<UserSummary> {
  const user = await User.findById(userId);
  if (!user) throw new UserError(404, "User not found");

  const userFilter = { userId: user._id };

  const [orderStats, typeStats, paymentStats, providerStats, remittanceStats, wallet, walletTxStats] =
    await Promise.all([
      // Order counts by status + total revenue
      Order.aggregate([
        { $match: userFilter },
        {
          $group: {
            _id: null,
            total: { $sum: 1 },
            ...Object.fromEntries(
              ORDER_STATUSES.map((s) => [s, { $sum: { $cond: [{ $eq: ["$status", s] }, 1, 0] } }]),
            ),
            totalRevenue: { $sum: { $ifNull: ["$rate.totalCharge", 0] } },
            freightRevenue: { $sum: { $ifNull: ["$rate.freightCharge", 0] } },
            codCharges: { $sum: { $ifNull: ["$rate.codCharges", 0] } },
          },
        },
      ]).then((r) => r[0]),

      // By order type
      Order.aggregate([
        { $match: userFilter },
        { $group: { _id: "$orderType", count: { $sum: 1 } } },
      ]),

      // By payment type
      Order.aggregate([
        { $match: userFilter },
        { $group: { _id: "$paymentType", count: { $sum: 1 } } },
      ]),

      // Top providers
      Order.aggregate([
        { $match: userFilter },
        {
          $group: {
            _id: "$serviceProvider",
            count: { $sum: 1 },
            revenue: { $sum: { $ifNull: ["$rate.totalCharge", 0] } },
          },
        },
        { $sort: { count: -1 } },
        { $limit: 5 },
      ]),

      // COD remittance
      CodRemittance.aggregate([
        { $match: { userId: user._id } },
        {
          $group: {
            _id: null,
            totalCodCollected: { $sum: "$codAmount" },
            totalRemitted: {
              $sum: { $cond: [{ $eq: ["$status", "credited"] }, "$remittableAmount", 0] },
            },
            pendingRemittance: {
              $sum: { $cond: [{ $eq: ["$status", "pending"] }, "$remittableAmount", 0] },
            },
            pendingCount: { $sum: { $cond: [{ $eq: ["$status", "pending"] }, 1, 0] } },
            creditedCount: { $sum: { $cond: [{ $eq: ["$status", "credited"] }, 1, 0] } },
            totalBankSettled: {
              $sum: {
                $cond: [
                  { $eq: ["$status", "settled_bank"] },
                  { $ifNull: ["$bankSettledAmount", "$remittableAmount"] },
                  0,
                ],
              },
            },
            bankSettledCount: { $sum: { $cond: [{ $eq: ["$status", "settled_bank"] }, 1, 0] } },
          },
        },
      ]).then((r) => r[0]),

      // Wallet balance
      Wallet.findOne({ userId: user._id }).lean(),

      // Wallet transaction totals
      Wallet.findOne({ userId: user._id }).lean().then(async (w) => {
        if (!w) return { totalCredits: 0, totalDebits: 0 };
        const { WalletTransaction } = await import("../models/WalletTransaction.js");
        const txStats = await WalletTransaction.aggregate([
          { $match: { walletId: w._id } },
          {
            $group: {
              _id: "$type",
              total: { $sum: "$amount" },
            },
          },
        ]);
        const credits = txStats.find((t) => t._id === "credit")?.total ?? 0;
        const debits = txStats.find((t) => t._id === "debit")?.total ?? 0;
        return { totalCredits: credits, totalDebits: debits };
      }),
    ]);

  const byType: Record<string, number> = {};
  for (const t of typeStats) byType[t._id] = t.count;

  const byPayment: Record<string, number> = {};
  for (const p of paymentStats) byPayment[p._id] = p.count;

  const byStatus: Record<string, number> = {};
  if (orderStats) {
    for (const s of ORDER_STATUSES) {
      byStatus[s] = orderStats[s] ?? 0;
    }
  }

  return {
    orders: {
      total: orderStats?.total ?? 0,
      byStatus,
      byType: { B2B: byType.B2B ?? 0, B2C: byType.B2C ?? 0 },
      byPayment: { prepaid: byPayment.prepaid ?? 0, cod: byPayment.cod ?? 0 },
    },
    revenue: {
      total: orderStats?.totalRevenue ?? 0,
      freight: orderStats?.freightRevenue ?? 0,
      cod: orderStats?.codCharges ?? 0,
    },
    remittance: {
      totalCodCollected: remittanceStats?.totalCodCollected ?? 0,
      totalRemitted: remittanceStats?.totalRemitted ?? 0,
      pendingRemittance: remittanceStats?.pendingRemittance ?? 0,
      pendingCount: remittanceStats?.pendingCount ?? 0,
      creditedCount: remittanceStats?.creditedCount ?? 0,
      totalBankSettled: remittanceStats?.totalBankSettled ?? 0,
      bankSettledCount: remittanceStats?.bankSettledCount ?? 0,
    },
    wallet: {
      balance: wallet?.balance ?? 0,
      totalCredits: walletTxStats.totalCredits,
      totalDebits: walletTxStats.totalDebits,
    },
    topProviders: providerStats.map((p) => ({
      provider: p._id,
      count: p.count,
      revenue: p.revenue,
    })),
  };
}
