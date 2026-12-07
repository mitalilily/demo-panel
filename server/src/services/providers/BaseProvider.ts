import axios, { AxiosError } from "axios";
import { ServiceProvider, type IServiceProvider } from "../../models/ServiceProvider.js";
import logger from "../../config/logger.js";
import type {
  ServiceabilityParams,
  ServiceabilityResult,
  OrderCreationParams,
  OrderCreationResult,
} from "../../types/provider.js";

export type {
  ServiceabilityParams,
  ServiceabilityResult,
  OrderCreationParams,
  OrderCreationResult,
};

export interface ProviderCancellationResult {
  success: boolean;
  pending?: boolean;
  message?: string;
  error?: string;
}

/**
 * Base class for all courier service providers.
 * Handles credential loading, token caching, and common error formatting.
 * Subclasses implement provider-specific API integrations.
 */
export abstract class BaseProvider {
  /** Provider slug — must match `serviceProvider` field in DB */
  abstract readonly slug: string;

  /** Human-readable name for logging */
  abstract readonly displayName: string;

  /**
   * Which ServiceabilityParams fields this provider actually reads in
   * checkServiceability. The serviceability cache keys on exactly these, so a
   * narrower list means far more cache reuse across rows of a bulk upload.
   *
   * Defaults to every field: always correct, but caches almost nothing because
   * orderAmount varies per order. Override it ONLY after reading the provider
   * implementation end to end, including any helper it delegates to — naming a
   * field the provider really uses would serve wrong cached answers.
   */
  readonly serviceabilityCacheParams: ReadonlyArray<keyof ServiceabilityParams> = [
    "origin",
    "destination",
    "weight",
    "length",
    "breadth",
    "height",
    "paymentType",
    "orderAmount",
  ];

  // ── Token cache (shared across all instances via static) ──

  private static tokenCache: Record<string, { token: string; expiresAt: number }> = {};

  protected getCachedToken(): string | null {
    const entry = BaseProvider.tokenCache[this.slug];
    if (entry && Date.now() < entry.expiresAt) return entry.token;
    return null;
  }

  protected setCachedToken(token: string, ttlMs: number): void {
    BaseProvider.tokenCache[this.slug] = { token, expiresAt: Date.now() + ttlMs };
  }

  protected clearCachedToken(): void {
    delete BaseProvider.tokenCache[this.slug];
  }

  // ── Credentials ──

  private credsCacheMap: Record<string, { creds: Record<string, string>; expiresAt: number }> = {};
  private static CREDS_TTL_MS = 15 * 60 * 1000; // cache DB creds for 15 min

  protected async getCredentials(businessType: "b2c" | "b2b" = "b2c"): Promise<Record<string, string> | null> {
    const cacheKey = `${this.slug}_${businessType}`;
    const cached = this.credsCacheMap[cacheKey];
    if (cached && Date.now() < cached.expiresAt) {
      return cached.creds;
    }

    const sp = await ServiceProvider.findOne({
      serviceProvider: this.slug,
      isEnabled: true,
      status: "active",
    }).lean<IServiceProvider>();

    if (!sp) {
      this.log("warn", "Provider not found or disabled in DB");
      return null;
    }

    let vals: Record<string, string> | undefined;

    if (businessType === "b2b") {
      const b2bBlock = sp.credentials.b2b;
      // If sameAsB2c flag is set or B2B creds are empty, fall back to B2C
      if (b2bBlock?.sameAsB2c || !b2bBlock?.values || Object.keys(b2bBlock.values).length === 0) {
        vals = sp.credentials.b2c.values;
      } else {
        vals = b2bBlock.values;
      }
    } else {
      vals = sp.credentials.b2c.values;
    }

    if (!vals || Object.keys(vals).length === 0) {
      this.log("warn", `No ${businessType.toUpperCase()} credentials configured`);
      return null;
    }

    this.credsCacheMap[cacheKey] = { creds: vals, expiresAt: Date.now() + BaseProvider.CREDS_TTL_MS };
    return vals;
  }

  // ── Logging ──

  protected log(level: "debug" | "info" | "warn" | "error", message: string): void {
    logger[level](`[${this.displayName}] ${message}`);
  }

  // ── Error formatting ──

  protected formatError(err: unknown): string {
    if (err instanceof AxiosError) {
      const status = err.response?.status ?? "N/A";
      const data = this.parseResponseData(err.response?.data);
      // Ekart returns { description, message, severity } — prefer description for human-readable detail
      const msg = data?.description || data?.message || data?.error || err.message;
      return `HTTP ${status} — ${msg}`;
    }
    return (err as Error).message;
  }

  /**
   * Safely parse response data that may be a Buffer/ArrayBuffer (from arraybuffer responseType)
   * or a plain object (from default JSON responseType).
   */
  private parseResponseData(data: unknown): Record<string, unknown> | null {
    if (!data) return null;
    if (Buffer.isBuffer(data) || data instanceof ArrayBuffer) {
      try {
        const text = Buffer.from(data as ArrayBuffer).toString("utf-8");
        return JSON.parse(text);
      } catch {
        return null;
      }
    }
    if (typeof data === "object") return data as Record<string, unknown>;
    return null;
  }

  /** Returns true if the error is a 401 — subclasses should clear token cache on this */
  protected isUnauthorized(err: unknown): boolean {
    return err instanceof AxiosError && err.response?.status === 401;
  }

  // ── Abstract methods (each provider must implement) ──

  abstract checkServiceability(params: ServiceabilityParams): Promise<ServiceabilityResult>;

  abstract createOrder(params: OrderCreationParams): Promise<OrderCreationResult>;

  // ── Optional methods (providers override if supported) ──

  /** Cancel a shipment by AWB. Returns success/error. */
  async cancelOrder(_awb: string): Promise<ProviderCancellationResult> {
    this.log("warn", "No cancel API available");
    return { success: false, error: "Cancellation is not supported by this courier" };
  }

  /** Take an NDR action (reattempt, reschedule, RTO). Returns success/error. */
  async ndrAction(
    _awb: string,
    _params: {
      action: string;
      rescheduledDate?: string;
      updatedPhone?: string;
      updatedAddress?: string;
      instructions?: string;
      links?: string[];
    },
  ): Promise<{ success: boolean; error?: string }> {
    return { success: false, error: "This courier does not support NDR actions through the panel" };
  }

  /** Track a shipment by AWB. Returns raw tracking data or null. */
  async trackOrder(_awb: string): Promise<Record<string, unknown> | null> {
    this.log("info", "No tracking API available — skipping");
    return null;
  }

  /** Request pickup for a shipment. Returns success/error. */
  async requestPickup(
    _awb: string,
    _params: { pickupDate?: string; pickupTime?: string; pickupLocation?: string; expectedPackageCount?: number },
  ): Promise<{ success: boolean; error?: string }> {
    this.log("info", "No separate pickup API — handled via order creation");
    return { success: true };
  }
}

export { axios, AxiosError };
