import mongoose from "mongoose";
import { ServiceProvider, type IServiceProvider } from "../models/ServiceProvider.js";
import { Courier } from "../models/Courier.js";
import type { Pagination } from "../types/index.js";
import { AppError } from "../utils/AppError.js";
import { syncFshipCouriers } from "./fshipCourierSync.js";
import logger from "../config/logger.js";

// Any slug present in the service_providers collection is allowed.
// This set is populated at first use and is used only for the credential-save guard.
const allowedB2cProviderSet = new Set<string>();
async function ensureAllowedSlugsLoaded(): Promise<void> {
  if (allowedB2cProviderSet.size > 0) return;
  const docs = await ServiceProvider.find({}, { serviceProvider: 1 }).lean();
  for (const d of docs) allowedB2cProviderSet.add(d.serviceProvider);
}

// ── Custom Error ──

export class ServiceProviderError extends AppError {
  constructor(status: number, message: string) {
    super(status, message);
    this.name = "ServiceProviderError";
  }
}

// ── Types ──

interface CredentialStatus {
  configured: boolean;
  sameAsB2c?: boolean;
}

export interface ProviderListItem {
  id: string;
  serviceProvider: string;
  displayName: string;
  logoUrl: string;
  totalCouriers: number;
  enabledCouriers: number;
  isEnabled: boolean;
  b2c: CredentialStatus;
  b2b: CredentialStatus;
  status: "active" | "inactive";
  updatedAt: Date;
}

// ── Helpers ──

interface CourierCounts {
  total: number;
  enabled: number;
}

async function getCourierCountsMap(): Promise<Record<string, CourierCounts>> {
  const pipeline = await Courier.aggregate<{
    _id: string;
    total: number;
    enabled: number;
  }>([
    {
      $group: {
        _id: "$serviceProvider",
        total: { $sum: 1 },
        enabled: { $sum: { $cond: ["$isEnabled", 1, 0] } },
      },
    },
  ]);

  const map: Record<string, CourierCounts> = {};
  for (const row of pipeline) {
    map[row._id] = { total: row.total, enabled: row.enabled };
  }
  return map;
}

function hasValues(values: Record<string, string> | undefined): boolean {
  if (!values) return false;
  return Object.keys(values).length > 0 && Object.values(values).some((v) => v !== "");
}

interface ProviderDocWithConfigured {
  _id: mongoose.Types.ObjectId;
  serviceProvider: string;
  displayName: string;
  logoUrl: string;
  isEnabled: boolean;
  status: "active" | "inactive";
  b2cConfigured: boolean;
  b2bConfigured: boolean;
  sameAsB2c: boolean;
  updatedAt: Date;
}

function toListItem(
  doc: ProviderDocWithConfigured,
  counts: CourierCounts,
): ProviderListItem {
  const b2bConfigured = doc.sameAsB2c ? doc.b2cConfigured : doc.b2bConfigured;

  return {
    id: doc._id.toString(),
    serviceProvider: doc.serviceProvider,
    displayName: doc.displayName,
    logoUrl: doc.logoUrl,
    totalCouriers: counts.total,
    enabledCouriers: counts.enabled,
    isEnabled: doc.isEnabled,
    b2c: { configured: doc.b2cConfigured },
    b2b: { configured: b2bConfigured, sameAsB2c: doc.sameAsB2c },
    status: doc.status,
    updatedAt: doc.updatedAt,
  };
}

// ── Result Types ──

export interface ListProvidersResult {
  providers: ProviderListItem[];
  stats: {
    total: number;
    active: number;
    b2cConfigured: number;
  };
  pagination: Pagination;
}

// ── Public API ──

/** Check if a credential values object has at least one non-empty entry (MongoDB expression) */
const $hasValues = (field: string) => ({
  $and: [
    { $gt: [{ $size: { $objectToArray: { $ifNull: [field, {}] } } }, 0] },
    {
      $gt: [
        {
          $size: {
            $filter: {
              input: { $objectToArray: { $ifNull: [field, {}] } },
              cond: { $ne: ["$$this.v", ""] },
            },
          },
        },
        0,
      ],
    },
  ],
});

export async function listProviders(opts?: {
  page?: number;
  limit?: number;
  configured?: boolean;
}): Promise<ListProvidersResult> {
  const page = opts?.page ?? 1;
  const limit = opts?.limit ?? 50;
  const skip = (page - 1) * limit;

  const [allDocs, countsMap] = await Promise.all([
    ServiceProvider.aggregate<ProviderDocWithConfigured>([
      // Compute configured flags from credential values
      {
        $addFields: {
          b2cConfigured: $hasValues("$credentials.b2c.values"),
          b2bConfigured: $hasValues("$credentials.b2b.values"),
          sameAsB2c: { $ifNull: ["$credentials.b2b.sameAsB2c", false] },
        },
      },
      // Drop raw credential values — never send secrets to the client
      {
        $project: {
          credentials: 0,
        },
      },
      { $sort: { serviceProvider: 1 } },
    ]),
    getCourierCountsMap(),
  ]);

  // Apply configured filter if provided
  const filteredDocs = opts?.configured !== undefined
    ? allDocs.filter((doc) => {
        return opts.configured ? doc.b2cConfigured : !doc.b2cConfigured;
      })
    : allDocs;

  // Stats computed from full dataset
  const stats = {
    total: allDocs.length,
    active: allDocs.filter((d) => d.status === "active").length,
    b2cConfigured: allDocs.filter((d) => d.b2cConfigured).length,
  };

  // Paginate
  const paginatedDocs = filteredDocs.slice(skip, skip + limit);
  const providers = paginatedDocs.map((doc) => {
    const counts = countsMap[doc.serviceProvider] ?? { total: 0, enabled: 0 };
    return toListItem(doc, counts);
  });

  return {
    providers,
    stats,
    pagination: {
      page,
      limit,
      total: filteredDocs.length,
      totalPages: Math.ceil(filteredDocs.length / limit),
    },
  };
}

export async function getProviderById(id: string): Promise<ProviderListItem> {
  const doc = await ServiceProvider.findById(id);
  if (!doc) throw new ServiceProviderError(404, "Service provider not found");

  const counts = await Courier.aggregate<{ total: number; enabled: number }>([
    { $match: { serviceProvider: doc.serviceProvider } },
    {
      $group: {
        _id: null,
        total: { $sum: 1 },
        enabled: { $sum: { $cond: ["$isEnabled", 1, 0] } },
      },
    },
  ]).then((r) => r[0] ?? { total: 0, enabled: 0 });

  const mapped: ProviderDocWithConfigured = {
    _id: doc._id,
    serviceProvider: doc.serviceProvider,
    displayName: doc.displayName,
    logoUrl: doc.logoUrl,
    isEnabled: doc.isEnabled,
    status: doc.status,
    b2cConfigured: hasValues(doc.credentials.b2c.values),
    b2bConfigured: hasValues(doc.credentials.b2b.values),
    sameAsB2c: doc.credentials.b2b.sameAsB2c,
    updatedAt: doc.updatedAt,
  };

  return toListItem(mapped, counts);
}

export async function updateProvider(
  id: string,
  data: {
    status?: "active" | "inactive";
    isEnabled?: boolean;
    b2bSameAsB2c?: boolean;
  },
): Promise<IServiceProvider> {
  const doc = await ServiceProvider.findById(id);
  if (!doc) throw new ServiceProviderError(404, "Service provider not found");

  if (data.status !== undefined) doc.status = data.status;
  if (data.isEnabled !== undefined) doc.isEnabled = data.isEnabled;
  if (data.b2bSameAsB2c !== undefined) {
    doc.credentials.b2b.sameAsB2c = data.b2bSameAsB2c;
    if (data.b2bSameAsB2c) doc.credentials.b2b.values = {};
  }

  doc.markModified("credentials");
  await doc.save();
  return doc;
}

export async function updateCredentials(
  id: string,
  type: "b2c" | "b2b",
  credentials: Record<string, string>,
): Promise<void> {
  const doc = await ServiceProvider.findById(id);
  if (!doc) throw new ServiceProviderError(404, "Service provider not found");

  const block = type === "b2c" ? doc.credentials.b2c : doc.credentials.b2b;

  if (type === "b2b" && doc.credentials.b2b.sameAsB2c) {
    throw new ServiceProviderError(400, "B2B is set to use B2C credentials. Unlink first.");
  }

  block.values = credentials;

  // Ensure every saved key has a matching field definition so the UI can render it
  const existingKeys = new Set((block.fields ?? []).map((f: { key: string }) => f.key));
  for (const key of Object.keys(credentials)) {
    if (!existingKeys.has(key)) {
      const isSecret = /password|secret|token|key/i.test(key);
      const label = key
        .replace(/([A-Z])/g, " $1")
        .replace(/[_-]/g, " ")
        .replace(/\b\w/g, (c) => c.toUpperCase())
        .trim();
      block.fields.push({ key, label, type: isSecret ? "password" : "text", required: false });
    }
  }

  doc.markModified("credentials");
  await doc.save();

  if (type === "b2c" && doc.serviceProvider === "fship") {
    try {
      await syncFshipCouriers();
    } catch (err) {
      logger.warn(`[ServiceProvider] Fship courier sync after credential save failed: ${(err as Error).message}`);
    }
  }
}

export async function getCredentials(id: string) {
  const doc = await ServiceProvider.findById(id);
  if (!doc) throw new ServiceProviderError(404, "Service provider not found");

  const b2cValues = doc.credentials.b2c.values ?? {};
  const sameAsB2c = doc.credentials.b2b.sameAsB2c;
  const b2bValues = sameAsB2c ? b2cValues : (doc.credentials.b2b.values ?? {});

  return {
    b2c: {
      fields: doc.credentials.b2c.fields,
      description: doc.credentials.b2c.description,
      values: b2cValues,
    },
    b2b: {
      fields: doc.credentials.b2b.fields,
      description: doc.credentials.b2b.description,
      values: b2bValues,
      sameAsB2c,
    },
  };
}

export async function getProviderCredentials(
  slug: string,
  type: "b2c" | "b2b",
): Promise<Record<string, string>> {
  await ensureAllowedSlugsLoaded();
  if (!allowedB2cProviderSet.has(slug)) {
    throw new ServiceProviderError(404, `Provider "${slug}" is not available`);
  }

  const doc = await ServiceProvider.findOne({ serviceProvider: slug });
  if (!doc) throw new ServiceProviderError(404, `Provider "${slug}" not configured`);
  if (doc.status !== "active") throw new ServiceProviderError(400, `Provider "${slug}" is inactive`);

  const resolvedType = type === "b2b" && doc.credentials.b2b.sameAsB2c ? "b2c" : type;
  const values = resolvedType === "b2c" ? doc.credentials.b2c.values : doc.credentials.b2b.values;

  if (!values || !hasValues(values)) {
    throw new ServiceProviderError(400, `No ${type.toUpperCase()} credentials configured for "${slug}"`);
  }

  return values;
}
