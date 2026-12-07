import { ServiceProvider, type IServiceProvider } from "../models/ServiceProvider.js";
import { getProvider, type ServiceabilityParams, type ServiceabilityResult } from "./providers/index.js";
import logger from "../config/logger.js";

// Re-export types so existing consumers don't break
export type { ServiceabilityParams, ServiceabilityResult };

export interface ServiceProviderInfo {
  slug: string;
  displayName: string;
  logoUrl: string | null;
}

export interface ServiceabilityCheckResult {
  serviceability: Map<string, ServiceabilityResult>;
  /** All active service providers (display info) — avoids a second DB query */
  providers: ServiceProviderInfo[];
}

const TAG = "[Serviceability]";

/** Max time (ms) to wait for ALL serviceability checks before returning partial results */
const SERVICEABILITY_TIMEOUT_MS = 10_000;

function hasB2cCredentials(sp: IServiceProvider): boolean {
  const values = sp.credentials?.b2c?.values ?? {};
  const slug = sp.serviceProvider;
  if (slug.startsWith("delhivery")) return !!values.accessToken;
  if (slug.startsWith("ekart")) return !!values.clientId && !!values.username && !!values.password;
  if (slug.startsWith("shadowfax")) return !!(values.token || values.accessToken);
  if (slug.startsWith("xpressbees")) return !!values.email && !!values.password;
  if (slug.startsWith("amazon")) return !!values.lwaClientId && !!values.lwaClientSecret;
  if (slug.startsWith("fship")) return !!(values.signature || values.securityToken);
  if (slug.startsWith("nimbuspost")) return !!values.apiKey && !!values.apiSecret;
  return false;
}

/** Stands in for a result when a provider times out or rejects. */
const UNAVAILABLE = Symbol("serviceabilityUnavailable");

/**
 * Resolves to UNAVAILABLE on timeout or rejection rather than to a fallback
 * value, so the caller can tell a real answer from an assumed one. That
 * distinction is what keeps a transient courier outage out of the cache.
 */
function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T | typeof UNAVAILABLE> {
  return new Promise<T | typeof UNAVAILABLE>((resolve) => {
    const timer = setTimeout(() => {
      logger.warn(`${TAG} [${label}] Timed out after ${ms}ms — using fallback`);
      resolve(UNAVAILABLE);
    }, ms);

    promise.then(
      (val) => { clearTimeout(timer); resolve(val); },
      (err) => { clearTimeout(timer); logger.error(`${TAG} [${label}] Rejected — ${err}`); resolve(UNAVAILABLE); },
    );
  });
}

// ── Serviceability cache ──
// A route's serviceability changes rarely, but a bulk upload asks for it once
// per row and every ask fans out to each connected courier API. Caching the
// per-provider answer collapses that to one call per distinct route.
//
// The key covers only the params a given provider actually reads (see
// BaseProvider.serviceabilityCacheParams), which is what makes reuse possible:
// most providers ignore orderAmount, and that is the field that varies per row.
//
// Set SERVICEABILITY_CACHE_TTL_MS=0 to disable caching entirely.
const CACHE_TTL_MS = envNonNegativeInt("SERVICEABILITY_CACHE_TTL_MS", 15 * 60 * 1000);
const CACHE_MAX_ENTRIES = envNonNegativeInt("SERVICEABILITY_CACHE_MAX", 50_000);

/**
 * 0 is a deliberate "off", so it is honoured. Anything unparseable falls back
 * to the default: NaN compares false against everything, which would leave
 * entries that never expire and a cache that never evicts.
 */
function envNonNegativeInt(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === "") return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0) {
    logger.warn(`${TAG} Ignoring invalid ${name}="${raw}" — using ${fallback}`);
    return fallback;
  }
  return Math.floor(value);
}

interface CacheEntry {
  result: ServiceabilityResult;
  expiresAt: number;
}

const cache = new Map<string, CacheEntry>();

/** Checks already running, so concurrent rows on one route share a single call. */
const inFlight = new Map<string, Promise<ServiceabilityResult | typeof UNAVAILABLE>>();

function cacheKey(
  slug: string,
  params: ServiceabilityParams,
  fields: ReadonlyArray<keyof ServiceabilityParams>,
): string {
  return [slug, ...fields.map((field) => `${field}=${params[field] ?? ""}`)].join("|");
}

function readCache(key: string): ServiceabilityResult | undefined {
  const hit = cache.get(key);
  if (!hit) return undefined;
  if (hit.expiresAt <= Date.now()) {
    cache.delete(key);
    return undefined;
  }
  // Re-insert so Map iteration order stays least-recently-used first.
  cache.delete(key);
  cache.set(key, hit);
  return hit.result;
}

function writeCache(key: string, result: ServiceabilityResult): void {
  if (CACHE_TTL_MS <= 0 || CACHE_MAX_ENTRIES <= 0) return;
  if (cache.size >= CACHE_MAX_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, { result, expiresAt: Date.now() + CACHE_TTL_MS });
}

/** Drops every cached answer. For tests, and for an admin-triggered refresh. */
export function clearServiceabilityCache(): void {
  cache.clear();
}

export async function checkServiceability(
  params: ServiceabilityParams,
): Promise<ServiceabilityCheckResult> {
  const start = Date.now();
  logger.debug(
    `${TAG} Starting serviceability checks — ${params.origin} → ${params.destination} (${params.weight}g, ${params.paymentType})`,
  );

  const spDocs = (await ServiceProvider.find({
    isEnabled: true,
    status: "active",
  })
    .select("serviceProvider displayName logoUrl credentials.b2c.values")
    .lean<IServiceProvider[]>()).filter(hasB2cCredentials);

  const providers: ServiceProviderInfo[] = spDocs.map((sp) => ({
    slug: sp.serviceProvider,
    displayName: sp.displayName,
    logoUrl: sp.logoUrl ?? null,
  }));

  const checks: Promise<ServiceabilityResult>[] = [];
  let cacheHits = 0;
  let shared = 0;

  for (const sp of spDocs) {
    const slug = sp.serviceProvider;
    const fallback: ServiceabilityResult = { provider: slug, serviceable: true };
    const provider = getProvider(slug);

    if (!provider) {
      checks.push(Promise.resolve({ provider: slug, serviceable: true }));
      continue;
    }

    const key = cacheKey(slug, params, provider.serviceabilityCacheParams);

    const cached = readCache(key);
    if (cached) {
      cacheHits++;
      checks.push(Promise.resolve(cached));
      continue;
    }

    // A bulk upload fires rows concurrently, so the same route is usually asked
    // for again before the first answer lands. Those asks share one call.
    let pending = inFlight.get(key);
    if (pending) {
      shared++;
    } else {
      pending = withTimeout(provider.checkServiceability(params), SERVICEABILITY_TIMEOUT_MS, slug)
        .then((outcome) => {
          // Never cache the assumed-serviceable fallback: a single courier
          // timeout would otherwise mark the route serviceable for the whole TTL.
          if (outcome !== UNAVAILABLE) writeCache(key, outcome);
          return outcome;
        })
        .finally(() => {
          inFlight.delete(key);
        });
      inFlight.set(key, pending);
    }

    checks.push(pending.then((outcome) => (outcome === UNAVAILABLE ? fallback : outcome)));
  }

  const results = await Promise.all(checks);
  const serviceability = new Map<string, ServiceabilityResult>();

  for (const result of results) {
    serviceability.set(result.provider, result);
  }

  const summary = [...serviceability.entries()]
    .map(([name, r]) => `${name}: ${r.serviceable ? "YES" : "NO"}`)
    .join(" | ");
  logger.debug(
    `${TAG} All checks complete — ${summary} ` +
      `(total: ${Date.now() - start}ms, cached: ${cacheHits}/${spDocs.length}, shared: ${shared})`,
  );

  return { serviceability, providers };
}
