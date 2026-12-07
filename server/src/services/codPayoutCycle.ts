import mongoose from "mongoose";
import { CodPayoutCycle, type ICodPayoutCycle } from "../models/CodPayoutCycle.js";
import { CodRemittance, CodRemittanceStatus } from "../models/CodRemittance.js";
import { User } from "../models/User.js";
import { confirmSettlement, type CodSettlementMode } from "./codRemittance.js";
import { AppError } from "../utils/AppError.js";

const DEFAULT_PAYOUT_DAYS = 7;

function expectedPayoutAtFromCycle(
  collectedAt?: Date | string | null,
  payoutCycle?: { daysAfterDelivery?: number | null } | null,
): Date | null {
  if (!collectedAt) return null;
  const date = new Date(collectedAt);
  if (Number.isNaN(date.getTime())) return null;
  const days = Number.isFinite(Number(payoutCycle?.daysAfterDelivery))
    ? Math.max(0, Number(payoutCycle?.daysAfterDelivery))
    : DEFAULT_PAYOUT_DAYS;
  date.setDate(date.getDate() + days);
  return date;
}

const DEFAULT_CYCLES = [
  { name: "D+1", daysAfterDelivery: 1, description: "Payout 1 day after COD collection", isCustom: false },
  { name: "D+2", daysAfterDelivery: 2, description: "Payout 2 days after COD collection", isCustom: false },
  { name: "D+7", daysAfterDelivery: 7, description: "Weekly COD payout cycle", isCustom: false },
  { name: "D+15", daysAfterDelivery: 15, description: "Fortnightly COD payout cycle", isCustom: false },
  { name: "Custom", daysAfterDelivery: 0, description: "Admin-defined manual payout cycle", isCustom: true },
];

export async function ensureDefaultPayoutCycles(): Promise<void> {
  for (const cycle of DEFAULT_CYCLES) {
    await CodPayoutCycle.findOneAndUpdate(
      { name: cycle.name },
      { $setOnInsert: { ...cycle, isActive: true } },
      { upsert: true },
    );
  }
}

export async function listPayoutCycles(opts?: { activeOnly?: boolean }): Promise<ICodPayoutCycle[]> {
  await ensureDefaultPayoutCycles();
  const filter = opts?.activeOnly ? { isActive: true } : {};
  return CodPayoutCycle.find(filter).sort({ daysAfterDelivery: 1, name: 1 }).lean() as Promise<ICodPayoutCycle[]>;
}

export async function upsertPayoutCycle(input: {
  id?: string;
  name: string;
  daysAfterDelivery: number;
  description?: string;
  isActive?: boolean;
}): Promise<ICodPayoutCycle> {
  const payload = {
    name: input.name.trim(),
    daysAfterDelivery: Math.max(0, Number(input.daysAfterDelivery)),
    description: input.description?.trim(),
    isCustom: !["D+1", "D+2", "D+7", "D+15"].includes(input.name.trim()),
    isActive: input.isActive ?? true,
  };

  const cycle = input.id
    ? await CodPayoutCycle.findByIdAndUpdate(input.id, { $set: payload }, { new: true })
    : await CodPayoutCycle.findOneAndUpdate({ name: payload.name }, { $set: payload }, { upsert: true, new: true });

  if (!cycle) throw new AppError(404, "COD payout cycle not found");
  return cycle;
}

export async function getSellerPayoutPreference(userId: string) {
  await ensureDefaultPayoutCycles();
  const user = await User.findById(userId).select("codPayoutCycleId").lean();
  if (!user) throw new AppError(404, "User not found");

  let cycle = null;
  if (user.codPayoutCycleId) {
    cycle = await CodPayoutCycle.findById(user.codPayoutCycleId).lean();
  }
  if (!cycle) {
    cycle = await CodPayoutCycle.findOne({ name: "D+7", isActive: true }).lean();
  }

  return { cycleId: cycle?._id?.toString() ?? null, cycle };
}

export async function setSellerPayoutPreference(userId: string, cycleId: string) {
  const cycle = await CodPayoutCycle.findOne({ _id: cycleId, isActive: true }).lean();
  if (!cycle) throw new AppError(400, "Selected COD payout cycle is not available");

  const user = await User.findByIdAndUpdate(
    userId,
    { $set: { codPayoutCycleId: cycle._id } },
    { new: true },
  ).select("codPayoutCycleId");
  if (!user) throw new AppError(404, "User not found");

  return { cycleId: cycle._id.toString(), cycle };
}

export async function listUserWisePendingSettlements(opts?: {
  scopeSellerIds?: mongoose.Types.ObjectId[] | string[];
}) {
  const match: Record<string, unknown> = { status: CodRemittanceStatus.PENDING };
  if (opts?.scopeSellerIds) match.userId = { $in: opts.scopeSellerIds };

  const rows = await CodRemittance.aggregate([
    { $match: match },
    {
      $group: {
        _id: "$userId",
        pendingAmount: { $sum: "$remittableAmount" },
        codAmount: { $sum: "$codAmount" },
        pendingCount: { $sum: 1 },
        oldestCollectedAt: { $min: "$collectedAt" },
        newestCollectedAt: { $max: "$collectedAt" },
        remittanceIds: { $push: "$_id" },
      },
    },
    { $sort: { pendingAmount: -1 } },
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
      $lookup: {
        from: "demo_panel_cod_payout_cycles",
        localField: "user.codPayoutCycleId",
        foreignField: "_id",
        as: "cycle",
      },
    },
    { $unwind: { path: "$cycle", preserveNullAndEmptyArrays: true } },
    {
      $project: {
        userId: "$_id",
        pendingAmount: 1,
        codAmount: 1,
        pendingCount: 1,
        oldestCollectedAt: 1,
        newestCollectedAt: 1,
        remittanceIds: 1,
        "user.email": 1,
        "user.name": 1,
        "user.businessName": 1,
        payoutCycle: {
          _id: "$cycle._id",
          name: "$cycle.name",
          daysAfterDelivery: "$cycle.daysAfterDelivery",
        },
      },
    },
  ]);

  return rows.map((row) => ({
    ...row,
    userId: row.userId.toString(),
    remittanceIds: row.remittanceIds.map((id: mongoose.Types.ObjectId) => id.toString()),
    payoutCycle: row.payoutCycle?._id ? row.payoutCycle : null,
    expectedPayoutAt: expectedPayoutAtFromCycle(
      row.oldestCollectedAt,
      row.payoutCycle?._id ? row.payoutCycle : null,
    ),
  }));
}

export async function settlePendingForUser(input: {
  userId: string;
  adminId: string;
  utrNumber?: string;
  mode?: CodSettlementMode;
}) {
  const remittances = await CodRemittance.find({
    userId: input.userId,
    status: CodRemittanceStatus.PENDING,
  }).select("_id").lean();

  if (remittances.length === 0) {
    throw new AppError(400, "No pending COD remittances found for this seller");
  }

  return confirmSettlement(
    remittances.map((r) => r._id.toString()),
    input.utrNumber,
    input.adminId,
    { mode: input.mode },
  );
}

export async function settlePendingForUsers(input: {
  userIds: string[];
  adminId: string;
  utrNumber?: string;
  mode?: CodSettlementMode;
}) {
  const userIds = [...new Set(input.userIds)];
  const mode: CodSettlementMode = input.mode ?? "wallet";
  let credited = 0;
  let settled = 0;
  let failed = 0;
  const errors: string[] = [];
  const users: Array<{
    userId: string;
    credited: number;
    settled: number;
    failed: number;
    errors: string[];
  }> = [];

  for (const userId of userIds) {
    try {
      const result = await settlePendingForUser({
        userId,
        adminId: input.adminId,
        utrNumber: input.utrNumber,
        mode: input.mode,
      });
      credited += result.credited;
      settled += result.settled;
      failed += result.failed;
      errors.push(...result.errors);
      users.push({ userId, ...result });
    } catch (err) {
      failed += 1;
      const message = `${userId}: ${(err as Error).message}`;
      errors.push(message);
      users.push({ userId, credited: 0, settled: 0, failed: 1, errors: [message] });
    }
  }

  return { credited, settled, failed, errors, mode, users };
}
