import axios from "axios";
import { Location, type ILocation, type LocationTag } from "../models/Location.js";
import type { Pagination } from "../types/index.js";
import { externalUrls } from "../config/externalUrls.js";
import { AppError } from "../utils/AppError.js";

export class LocationError extends AppError {
  constructor(status: number, message: string) {
    super(status, message);
    this.name = "LocationError";
  }
}

export interface LocationListItem {
  id: string;
  pincode: string;
  city: string;
  state: string;
  tags: string[];
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

function toListItem(doc: ILocation): LocationListItem {
  return {
    id: doc._id.toString(),
    pincode: doc.pincode,
    city: doc.city,
    state: doc.state,
    tags: doc.tags,
    isActive: doc.isActive,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

export interface ListLocationsResult {
  locations: LocationListItem[];
  pagination: Pagination;
  stats: {
    total: number;
    active: number;
    inactive: number;
  };
}

export async function listLocations(opts?: {
  search?: string;
  state?: string;
  tag?: string;
  isActive?: boolean;
  page?: number;
  limit?: number;
}): Promise<ListLocationsResult> {
  const page = opts?.page ?? 1;
  const limit = opts?.limit ?? 50;
  const skip = (page - 1) * limit;

  const filter: Record<string, unknown> = {};

  if (opts?.search) {
    const regex = { $regex: opts.search, $options: "i" };
    filter.$or = [{ pincode: regex }, { city: regex }, { state: regex }];
  }

  if (opts?.state) {
    filter.state = { $regex: `^${opts.state}$`, $options: "i" };
  }

  if (opts?.tag) {
    filter.tags = opts.tag;
  }

  if (opts?.isActive !== undefined) {
    filter.isActive = opts.isActive;
  }

  const [total, docs, totalAll, activeCount, inactiveCount] = await Promise.all(
    [
      Location.countDocuments(filter),
      Location.find(filter)
        .sort({ state: 1, city: 1, pincode: 1 })
        .skip(skip)
        .limit(limit)
        .select("-__v"),
      Location.countDocuments(),
      Location.countDocuments({ isActive: true }),
      Location.countDocuments({ isActive: false }),
    ],
  );

  return {
    locations: docs.map(toListItem),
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

export async function createLocation(data: {
  pincode: string;
  city: string;
  state: string;
  tags?: LocationTag[];
  isActive?: boolean;
}): Promise<ILocation> {
  try {
    const doc = await Location.create({
      pincode: data.pincode,
      city: data.city,
      state: data.state,
      tags: data.tags ?? [],
      isActive: data.isActive ?? true,
    });
    return doc;
  } catch (err: unknown) {
    if (
      err &&
      typeof err === "object" &&
      "code" in err &&
      (err as { code: number }).code === 11000
    ) {
      throw new LocationError(409, "Pincode already exists");
    }
    throw err;
  }
}

export interface BulkCreateResult {
  inserted: number;
  duplicates: number;
}

export async function bulkCreateLocations(
  data: { pincode: string; city: string; state: string; tags?: string[] }[],
): Promise<BulkCreateResult> {
  try {
    const result = await Location.insertMany(
      data.map((d) => ({
        pincode: d.pincode,
        city: d.city,
        state: d.state,
        tags: d.tags ?? [],
        isActive: true,
      })),
      { ordered: false },
    );
    return { inserted: result.length, duplicates: 0 };
  } catch (err: unknown) {
    if (
      err &&
      typeof err === "object" &&
      "code" in err &&
      (err as { code: number }).code === 11000
    ) {
      const bulkErr = err as {
        insertedDocs?: unknown[];
        writeErrors?: unknown[];
      };
      const inserted = bulkErr.insertedDocs?.length ?? 0;
      const duplicates = bulkErr.writeErrors?.length ?? 0;
      return { inserted, duplicates };
    }
    throw err;
  }
}

export async function deleteLocation(id: string): Promise<void> {
  const doc = await Location.findByIdAndDelete(id);
  if (!doc) throw new LocationError(404, "Location not found");
}

export async function bulkDeleteLocations(
  ids: string[],
): Promise<{ deletedCount: number }> {
  const result = await Location.deleteMany({ _id: { $in: ids } });
  return { deletedCount: result.deletedCount };
}

export async function toggleLocation(id: string): Promise<ILocation> {
  const doc = await Location.findById(id);
  if (!doc) throw new LocationError(404, "Location not found");

  doc.isActive = !doc.isActive;
  await doc.save();
  return doc;
}

const PINCODE_API_BASE_URL = externalUrls.pincode.lookupApi;

export async function getDistinctStates() {
  const states = await Location.distinct("state", { isActive: true });
  return states.sort();
}

export async function getCitiesByState(state: string) {
  const cities = await Location.distinct("city", { state, isActive: true });
  return cities.sort();
}

export async function lookupPincode(
  pincode: string,
): Promise<{ city: string; state: string }> {
  try {
    const { data } = await axios.get(
      `${PINCODE_API_BASE_URL}/pincode/${pincode}`,
    );

    if (!data?.[0]?.PostOffice?.length) {
      throw new LocationError(404, "Invalid pincode");
    }

    const info = data[0].PostOffice[0];
    return { city: info.District, state: info.State };
  } catch (err) {
    if (err instanceof LocationError) throw err;
    throw new LocationError(502, "Pincode lookup service unavailable");
  }
}
