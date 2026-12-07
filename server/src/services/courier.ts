import { Courier, type ICourier } from "../models/Courier.js";
import { ServiceProvider } from "../models/ServiceProvider.js";
import type { Pagination } from "../types/index.js";
import { AppError } from "../utils/AppError.js";

// Populated lazily from the DB — no hardcoded slug list needed.
const allowedB2cProviderSet = new Set<string>();
async function ensureAllowedSlugsLoaded(): Promise<void> {
  if (allowedB2cProviderSet.size > 0) return;
  const docs = await ServiceProvider.find({}, { serviceProvider: 1 }).lean();
  for (const d of docs) allowedB2cProviderSet.add(d.serviceProvider);
}

export class CourierError extends AppError {
  constructor(status: number, message: string) {
    super(status, message);
    this.name = "CourierError";
  }
}

export interface CourierListItem {
  id: string;
  name: string;
  serviceProvider: string;
  serviceProviderDisplayName: string;
  courierType: "manual" | "delivery";
  businessType: string[];
  isEnabled: boolean;
  logo: string | null;
  createdAt: Date;
  updatedAt: Date;
}

function toListItem(doc: ICourier, displayNameMap: Record<string, string>): CourierListItem {
  return {
    id: doc._id.toString(),
    name: doc.name,
    serviceProvider: doc.serviceProvider,
    serviceProviderDisplayName: displayNameMap[doc.serviceProvider] ?? doc.serviceProvider,
    courierType: doc.courierType,
    businessType: doc.businessType,
    isEnabled: doc.isEnabled,
    logo: doc.logo,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

export interface CourierStats {
  total: number;
  enabled: number;
  disabled: number;
  delivery: number;
  manual: number;
}

export interface ListCouriersResult {
  couriers: CourierListItem[];
  pagination: Pagination;
  stats: CourierStats;
}

export async function listCouriers(opts?: {
  serviceProvider?: string;
  courierType?: string;
  businessType?: string;
  isEnabled?: boolean;
  page?: number;
  limit?: number;
}): Promise<ListCouriersResult> {
  const page = opts?.page ?? 1;
  const limit = opts?.limit ?? 50;
  const skip = (page - 1) * limit;

  await ensureAllowedSlugsLoaded();

  const filter: Record<string, unknown> = {};
  if (opts?.serviceProvider) {
    filter.serviceProvider = allowedB2cProviderSet.has(opts.serviceProvider)
      ? opts.serviceProvider
      : "__not_available__";
  }
  if (opts?.courierType) filter.courierType = opts.courierType;
  if (opts?.businessType) filter.businessType = opts.businessType;
  if (opts?.isEnabled !== undefined) filter.isEnabled = opts.isEnabled;

  const [total, docs, spDocs, enabledCount, deliveryCount, manualCount] = await Promise.all([
    Courier.countDocuments(filter),
    Courier.find(filter).sort({ serviceProvider: 1, name: 1 }).skip(skip).limit(limit),
    ServiceProvider.find({}).select("serviceProvider displayName").lean(),
    Courier.countDocuments({ ...filter, isEnabled: true }),
    Courier.countDocuments({ ...filter, courierType: "delivery" }),
    Courier.countDocuments({ ...filter, courierType: "manual" }),
  ]);

  const displayNameMap: Record<string, string> = {};
  for (const sp of spDocs) {
    displayNameMap[sp.serviceProvider] = sp.displayName;
  }

  return {
    couriers: docs.map((doc) => toListItem(doc, displayNameMap)),
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
    stats: {
      total,
      enabled: enabledCount,
      disabled: total - enabledCount,
      delivery: deliveryCount,
      manual: manualCount,
    },
  };
}

export async function createCourier(data: {
  name: string;
  serviceProvider: string;
  courierType: "manual" | "delivery";
  businessType?: string[];
  isEnabled?: boolean;
  logo?: string | null;
}): Promise<ICourier> {
  await ensureAllowedSlugsLoaded();
  if (!allowedB2cProviderSet.has(data.serviceProvider)) {
    throw new CourierError(400, `Courier provider "${data.serviceProvider}" is not available`);
  }

  // Manual couriers don't need a service provider record
  if (data.courierType === "delivery") {
    const sp = await ServiceProvider.findOne({ serviceProvider: data.serviceProvider });
    if (!sp) throw new CourierError(400, `Service provider "${data.serviceProvider}" does not exist`);
  }

  const doc = await Courier.create({
    name: data.name,
    serviceProvider: data.serviceProvider,
    courierType: data.courierType,
    businessType: data.businessType ?? ["b2c"],
    isEnabled: data.isEnabled ?? true,
    logo: data.logo ?? null,
  });

  return doc;
}

export async function deleteCourier(id: string): Promise<void> {
  const doc = await Courier.findByIdAndDelete(id);
  if (!doc) throw new CourierError(404, "Courier not found");
}

export async function toggleCourier(id: string): Promise<ICourier> {
  const doc = await Courier.findById(id);
  if (!doc) throw new CourierError(404, "Courier not found");

  doc.isEnabled = !doc.isEnabled;
  await doc.save();
  return doc;
}
