import { B2cZone, type IB2cZone } from "../models/B2cZone.js";
import type { Pagination } from "../types/index.js";
import { AppError } from "../utils/AppError.js";

export class B2cZoneError extends AppError {
  constructor(status: number, message: string) {
    super(status, message);
    this.name = "B2cZoneError";
  }
}

export interface ZoneListItem {
  id: string;
  name: string;
  description: string;
  code: string;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

function toListItem(doc: IB2cZone): ZoneListItem {
  return {
    id: doc._id.toString(),
    name: doc.name,
    description: doc.description,
    code: doc.code,
    isActive: doc.isActive,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

export interface ListZonesResult {
  zones: ZoneListItem[];
  pagination: Pagination;
  stats: {
    total: number;
    active: number;
    inactive: number;
  };
}

export async function listZones(opts?: {
  search?: string;
  page?: number;
  limit?: number;
}): Promise<ListZonesResult> {
  const page = opts?.page ?? 1;
  const limit = opts?.limit ?? 50;
  const skip = (page - 1) * limit;

  const filter: Record<string, unknown> = {};

  if (opts?.search) {
    const regex = { $regex: opts.search, $options: "i" };
    filter.$or = [{ name: regex }, { code: regex }, { description: regex }];
  }

  const [total, docs, totalAll, activeCount, inactiveCount] =
    await Promise.all([
      B2cZone.countDocuments(filter),
      B2cZone.find(filter)
        // Names start with their letter ("Zone A - …"), so this lists zones A → E.
        .sort({ name: 1 })
        .skip(skip)
        .limit(limit)
        .select("-__v"),
      B2cZone.countDocuments(),
      B2cZone.countDocuments({ isActive: true }),
      B2cZone.countDocuments({ isActive: false }),
    ]);

  return {
    zones: docs.map(toListItem),
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit) || 1,
    },
    stats: {
      total: totalAll,
      active: activeCount,
      inactive: inactiveCount,
    },
  };
}

export async function createZone(data: {
  name: string;
  description?: string;
  code: string;
}): Promise<IB2cZone> {
  try {
    const doc = await B2cZone.create({
      name: data.name,
      description: data.description ?? "",
      code: data.code,
    });
    return doc;
  } catch (err: unknown) {
    if (
      err &&
      typeof err === "object" &&
      "code" in err &&
      (err as { code: number }).code === 11000
    ) {
      throw new B2cZoneError(409, "Zone code already exists");
    }
    throw err;
  }
}

export async function updateZone(
  id: string,
  data: { name?: string; description?: string; code?: string },
): Promise<IB2cZone> {
  const doc = await B2cZone.findById(id);
  if (!doc) throw new B2cZoneError(404, "Zone not found");

  if (data.name !== undefined) doc.name = data.name;
  if (data.description !== undefined) doc.description = data.description;
  if (data.code !== undefined) doc.code = data.code;

  try {
    await doc.save();
  } catch (err: unknown) {
    if (
      err &&
      typeof err === "object" &&
      "code" in err &&
      (err as { code: number }).code === 11000
    ) {
      throw new B2cZoneError(409, "Zone code already exists");
    }
    throw err;
  }

  return doc;
}

export async function deleteZone(id: string): Promise<void> {
  const doc = await B2cZone.findByIdAndDelete(id);
  if (!doc) throw new B2cZoneError(404, "Zone not found");
}

export async function toggleZone(id: string): Promise<IB2cZone> {
  const doc = await B2cZone.findById(id);
  if (!doc) throw new B2cZoneError(404, "Zone not found");

  doc.isActive = !doc.isActive;
  await doc.save();
  return doc;
}
