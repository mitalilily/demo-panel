import { BaseProvider, axios } from "./BaseProvider.js";
import type { ServiceabilityParams, ServiceabilityResult, OrderCreationParams, OrderCreationResult } from "../../types/provider.js";
import { externalUrls } from "../../config/externalUrls.js";
import { HTTP_TIMEOUT_SHORT, HTTP_TIMEOUT_MEDIUM } from "../../config/constants.js";

/** Ekart auth tokens are generally valid for 24 hours; cache slightly below response TTL. */
const DEFAULT_TOKEN_TTL_MS = 23 * 60 * 60 * 1000;
const EKART_WEBHOOK_TOPICS = ["track_updated", "shipment_created", "shipment_recreated"] as const;
type EkartWebhookTopic = (typeof EKART_WEBHOOK_TOPICS)[number];

function cleanPhone(phone: unknown): string {
  return String(phone || "").replace(/\D/g, "").slice(-10);
}

function validPhone(phone: string): boolean {
  return /^[1-9]\d{9}$/.test(phone);
}

function distinctAlternatePhone(primaryPhone: unknown, candidates: unknown[]): string {
  const primary = cleanPhone(primaryPhone);
  for (const candidate of candidates) {
    const phone = cleanPhone(candidate);
    if (validPhone(phone) && phone !== primary) return phone;
  }
  return primary === "9999999999" ? "8888888888" : "9999999999";
}

export class EkartProvider extends BaseProvider {
  readonly slug: string;
  readonly displayName: string;

  constructor(slug = "ekart", displayName = "Ekart") {
    super();
    this.slug = slug;
    this.displayName = displayName;
  }

  // Serviceability is a GET on the destination pincode; paymentType only gates the COD result.
  readonly serviceabilityCacheParams = ["destination", "paymentType"] as const;
  private tokenType = "Bearer";

  private async getAccessToken(): Promise<string | null> {
    const cached = this.getCachedToken();
    if (cached) return cached;

    const creds = await this.getCredentials();
    const clientId = creds?.clientId || creds?.accessToken || process.env.EKART_CLIENT_ID;
    const username = creds?.username || process.env.EKART_USERNAME;
    const password = creds?.password || process.env.EKART_PASSWORD;
    if (!clientId) {
      this.log("warn", "No client ID found in DB or EKART_CLIENT_ID env var");
      return null;
    }
    if (!username || !password) {
      this.log("warn", "No username/password found in DB or env vars");
      return null;
    }

    try {
      this.log("info", `Fetching auth token for client ${clientId}`);
      const { data } = await axios.post(
        `${externalUrls.ekart.authUrl}/${clientId}`,
        { username, password },
        {
          headers: { "Content-Type": "application/json" },
          timeout: HTTP_TIMEOUT_SHORT,
        },
      );

      const token = data?.token || data?.data?.token || data?.access_token;
      if (!token) {
        this.log("warn", `Auth response has no token — ${JSON.stringify(data)}`);
        return null;
      }

      this.tokenType = data?.token_type || data?.data?.token_type || "Bearer";
      const expiresInSeconds = Number(data?.expires_in || data?.data?.expires_in);
      const ttlMs = Number.isFinite(expiresInSeconds) && expiresInSeconds > 60
        ? Math.max(60, expiresInSeconds - 300) * 1000
        : DEFAULT_TOKEN_TTL_MS;
      this.setCachedToken(token, ttlMs);
      this.log("info", "Auth token obtained and cached");
      return token;
    } catch (err) {
      this.log("error", `Auth token fetch FAILED — ${this.formatError(err)}`);
      return null;
    }
  }

  private async authHeaders(): Promise<Record<string, string> | null> {
    const token = await this.getAccessToken();
    if (!token) return null;
    return { Authorization: `${this.tokenType} ${token}` };
  }

  async trackOrder(awb: string): Promise<Record<string, unknown> | null> {
    try {
      const { data } = await axios.get(`${externalUrls.ekart.tracking}/${awb}`, {
        timeout: HTTP_TIMEOUT_MEDIUM,
      });
      return data ?? null;
    } catch (err) {
      if (this.isUnauthorized(err)) this.clearCachedToken();
      this.log("error", `Track FAILED for AWB=${awb} — ${this.formatError(err)}`);
      return null;
    }
  }

  async trackRawElite(wbn: string): Promise<{ success: boolean; rawResponse?: unknown; error?: string }> {
    try {
      const headers = await this.authHeaders();
      if (!headers) return { success: false, error: "No token available" };

      const id = wbn.trim();
      if (!id) return { success: false, error: "WBN is required" };

      const { data } = await axios.get(
        `${externalUrls.ekart.rawTracking}/${encodeURIComponent(id)}`,
        {
          headers,
          timeout: HTTP_TIMEOUT_MEDIUM,
        },
      );

      return { success: true, rawResponse: data };
    } catch (err) {
      if (this.isUnauthorized(err)) this.clearCachedToken();
      this.log("error", `Raw Elite track FAILED for WBN=${wbn} - ${this.formatError(err)}`);
      return { success: false, error: this.formatError(err) };
    }
  }

  async downloadPackingLabel(params: {
    ids: string[];
    jsonOnly?: boolean;
  }): Promise<{ success: boolean; data?: unknown; contentType?: string; error?: string }> {
    try {
      const headers = await this.authHeaders();
      if (!headers) return { success: false, error: "No token available" };

      const ids = Array.from(new Set(params.ids.map((id) => id.trim()).filter(Boolean)));
      if (ids.length === 0 || ids.length > 100) {
        return { success: false, error: "Ekart label download requires 1 to 100 unique waybill ids" };
      }

      const jsonOnly = params.jsonOnly ?? false;
      const { data, headers: responseHeaders } = await axios.post(
        externalUrls.ekart.label,
        { ids },
        {
          params: { json_only: jsonOnly },
          headers: {
            ...headers,
            "Content-Type": "application/json",
          },
          responseType: jsonOnly ? "json" : "arraybuffer",
          timeout: HTTP_TIMEOUT_MEDIUM,
        },
      );

      if (jsonOnly && (data?.statusCode >= 400 || data?.status === false)) {
        const errorMsg = data?.description ?? data?.message ?? "Label download rejected by Ekart";
        return { success: false, error: errorMsg, data };
      }

      return {
        success: true,
        data,
        contentType: typeof responseHeaders["content-type"] === "string" ? responseHeaders["content-type"] : undefined,
      };
    } catch (err) {
      if (this.isUnauthorized(err)) this.clearCachedToken();
      this.log("error", `Packing label download FAILED - ${this.formatError(err)}`);
      return { success: false, error: this.formatError(err) };
    }
  }

  async downloadManifest(params: {
    ids: string[];
  }): Promise<{ success: boolean; manifestNumber?: number; manifestDownloadUrl?: string; rawResponse?: unknown; error?: string }> {
    try {
      const headers = await this.authHeaders();
      if (!headers) return { success: false, error: "No token available" };

      const ids = Array.from(new Set(params.ids.map((id) => id.trim()).filter(Boolean)));
      if (ids.length === 0 || ids.length > 100) {
        return { success: false, error: "Ekart manifest download requires 1 to 100 unique waybill ids" };
      }

      const { data } = await axios.post(
        externalUrls.ekart.manifest,
        { ids },
        {
          headers: {
            ...headers,
            "Content-Type": "application/json",
          },
          timeout: HTTP_TIMEOUT_MEDIUM,
        },
      );

      if (data?.statusCode >= 400) {
        const errorMsg = data?.description ?? data?.message ?? "Manifest download rejected by Ekart";
        return { success: false, error: errorMsg, rawResponse: data };
      }

      return {
        success: true,
        manifestNumber: data?.manifestNumber,
        manifestDownloadUrl: data?.manifestDownloadUrl,
        rawResponse: data,
      };
    } catch (err) {
      if (this.isUnauthorized(err)) this.clearCachedToken();
      this.log("error", `Manifest download FAILED - ${this.formatError(err)}`);
      return { success: false, error: this.formatError(err) };
    }
  }

  async listWebhooks(): Promise<{
    success: boolean;
    webhooks?: Array<{
      url?: string;
      secret?: string;
      topics?: unknown[];
      active?: boolean;
      id?: string;
    }>;
    rawResponse?: unknown;
    error?: string;
  }> {
    try {
      const headers = await this.authHeaders();
      if (!headers) return { success: false, error: "No token available" };

      const { data } = await axios.get(externalUrls.ekart.webhooks, {
        headers: { ...headers, Accept: "application/json" },
        timeout: HTTP_TIMEOUT_MEDIUM,
      });

      if (data?.statusCode >= 400) {
        const errorMsg = data?.description ?? data?.message ?? "Webhook list rejected by Ekart";
        return { success: false, error: errorMsg, rawResponse: data };
      }

      return {
        success: true,
        webhooks: Array.isArray(data) ? data : [],
        rawResponse: data,
      };
    } catch (err) {
      if (this.isUnauthorized(err)) this.clearCachedToken();
      this.log("error", `Webhook list FAILED - ${this.formatError(err)}`);
      return { success: false, error: this.formatError(err) };
    }
  }

  async addWebhook(params: {
    url: string;
    secret: string;
    topics: string[];
    active?: boolean;
  }): Promise<{
    success: boolean;
    webhook?: {
      url?: string;
      secret?: string;
      topics?: EkartWebhookTopic[];
      active?: boolean;
      id?: string;
    };
    rawResponse?: unknown;
    error?: string;
  }> {
    try {
      const headers = await this.authHeaders();
      if (!headers) return { success: false, error: "No token available" };

      const url = params.url.trim();
      try {
        new URL(url);
      } catch {
        return { success: false, error: "Webhook URL must be a valid URI" };
      }

      const secret = params.secret.trim();
      if (secret.length < 6 || secret.length > 30) {
        return { success: false, error: "Webhook secret must be 6 to 30 characters" };
      }

      const topics = Array.from(new Set(params.topics)) as EkartWebhookTopic[];
      const invalidTopics = topics.filter((topic) => !EKART_WEBHOOK_TOPICS.includes(topic));
      if (topics.length === 0 || invalidTopics.length > 0) {
        return {
          success: false,
          error: `Webhook topics must include only: ${EKART_WEBHOOK_TOPICS.join(", ")}`,
        };
      }

      const payload = {
        url,
        secret,
        topics,
        active: params.active ?? true,
      };

      const { data } = await axios.post(externalUrls.ekart.webhooks, payload, {
        headers: { ...headers, Accept: "application/json", "Content-Type": "application/json" },
        timeout: HTTP_TIMEOUT_MEDIUM,
      });

      if (data?.statusCode >= 400) {
        const errorMsg = data?.description ?? data?.message ?? "Webhook creation rejected by Ekart";
        return { success: false, error: errorMsg, rawResponse: data };
      }

      return {
        success: true,
        webhook: data,
        rawResponse: data,
      };
    } catch (err) {
      if (this.isUnauthorized(err)) this.clearCachedToken();
      this.log("error", `Webhook creation FAILED - ${this.formatError(err)}`);
      return { success: false, error: this.formatError(err) };
    }
  }

  async updateWebhook(
    webhookId: string,
    params: {
      url?: string;
      secret?: string;
      topics?: string[];
      active?: boolean;
    },
  ): Promise<{
    success: boolean;
    webhook?: {
      url?: string;
      secret?: string;
      topics?: EkartWebhookTopic[];
      active?: boolean;
      id?: string;
    };
    rawResponse?: unknown;
    error?: string;
  }> {
    try {
      const headers = await this.authHeaders();
      if (!headers) return { success: false, error: "No token available" };

      const id = webhookId.trim();
      if (!id) return { success: false, error: "Webhook ID is required" };

      const payload: Record<string, unknown> = {};

      if (params.url !== undefined) {
        const url = params.url.trim();
        try {
          new URL(url);
        } catch {
          return { success: false, error: "Webhook URL must be a valid URI" };
        }
        payload.url = url;
      }

      if (params.secret !== undefined) {
        const secret = params.secret.trim();
        if (secret.length < 6 || secret.length > 30) {
          return { success: false, error: "Webhook secret must be 6 to 30 characters" };
        }
        payload.secret = secret;
      }

      if (params.topics !== undefined) {
        const topics = Array.from(new Set(params.topics)) as EkartWebhookTopic[];
        const invalidTopics = topics.filter((topic) => !EKART_WEBHOOK_TOPICS.includes(topic));
        if (topics.length === 0 || invalidTopics.length > 0) {
          return {
            success: false,
            error: `Webhook topics must include only: ${EKART_WEBHOOK_TOPICS.join(", ")}`,
          };
        }
        payload.topics = topics;
      }

      if (params.active !== undefined) {
        payload.active = params.active;
      }

      if (Object.keys(payload).length === 0) {
        return { success: false, error: "At least one webhook field must be provided" };
      }

      const { data } = await axios.put(
        `${externalUrls.ekart.webhooks}/${encodeURIComponent(id)}`,
        payload,
        {
          headers: { ...headers, Accept: "application/json", "Content-Type": "application/json" },
          timeout: HTTP_TIMEOUT_MEDIUM,
        },
      );

      if (data?.statusCode >= 400) {
        const errorMsg = data?.description ?? data?.message ?? "Webhook update rejected by Ekart";
        return { success: false, error: errorMsg, rawResponse: data };
      }

      return {
        success: true,
        webhook: data,
        rawResponse: data,
      };
    } catch (err) {
      if (this.isUnauthorized(err)) this.clearCachedToken();
      this.log("error", `Webhook update FAILED - ${this.formatError(err)}`);
      return { success: false, error: this.formatError(err) };
    }
  }

  /**
   * Cancel an Ekart shipment via Elite API (DELETE /api/v1/package/cancel).
   */
  async cancelOrder(awb: string): Promise<{ success: boolean; error?: string }> {
    try {
      const headers = await this.authHeaders();
      if (!headers) return { success: false, error: "No token available" };

      const { data } = await axios.delete(externalUrls.ekart.cancelOrder, {
        headers: { ...headers, "Content-Type": "application/json" },
        params: { tracking_id: awb },
        timeout: HTTP_TIMEOUT_MEDIUM,
      });

      if (data?.status === false || data?.statusCode >= 400) {
        const errorMsg = data?.description ?? data?.remark ?? data?.message ?? "Cancellation rejected by Ekart";
        this.log("warn", `Ekart rejected cancel for AWB=${awb} — ${errorMsg}`);
        return { success: false, error: errorMsg };
      }

      this.log("info", `Order cancelled on Ekart — AWB: ${awb}`);
      return { success: true };
    } catch (err) {
      if (this.isUnauthorized(err)) this.clearCachedToken();
      this.log("error", `Cancel FAILED for AWB=${awb} — ${this.formatError(err)}`);
      return { success: false, error: this.formatError(err) };
    }
  }

  async setPreferredDispatchDate(params: {
    ids: string[];
    dispatchDate: string;
  }): Promise<{ success: boolean; rawResponse?: unknown; error?: string }> {
    try {
      const headers = await this.authHeaders();
      if (!headers) return { success: false, error: "No token available" };

      const ids = Array.from(new Set(params.ids.map((id) => id.trim()).filter(Boolean)));
      if (ids.length === 0 || ids.length > 100) {
        return { success: false, error: "Ekart dispatch date update requires 1 to 100 unique shipment ids" };
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(params.dispatchDate)) {
        return { success: false, error: "dispatchDate must be in YYYY-MM-DD format" };
      }

      const { data } = await axios.post(
        externalUrls.ekart.dispatchDate,
        {
          ids,
          dispatchDate: params.dispatchDate,
        },
        {
          headers: {
            ...headers,
            "Content-Type": "application/json",
          },
          timeout: HTTP_TIMEOUT_MEDIUM,
        },
      );

      if (data?.statusCode >= 400) {
        const errorMsg = data?.description ?? data?.message ?? "Dispatch date update rejected by Ekart";
        return { success: false, error: errorMsg, rawResponse: data };
      }

      return { success: true, rawResponse: data };
    } catch (err) {
      if (this.isUnauthorized(err)) this.clearCachedToken();
      this.log("error", `Dispatch date update FAILED - ${this.formatError(err)}`);
      return { success: false, error: this.formatError(err) };
    }
  }

  async updateEwbn(params: {
    id: string;
    ewbn: string;
  }): Promise<{ success: boolean; trackingId?: string; rawResponse?: unknown; error?: string }> {
    try {
      const headers = await this.authHeaders();
      if (!headers) return { success: false, error: "No token available" };

      const id = params.id.trim();
      const ewbn = params.ewbn.trim();
      if (!id) return { success: false, error: "Shipment id is required" };
      if (!/^\d{12}$/.test(ewbn)) {
        return { success: false, error: "EWBN must be a 12-digit numeric string" };
      }

      const { data } = await axios.post(
        externalUrls.ekart.ewbn,
        { id, ewbn },
        {
          headers: {
            ...headers,
            "Content-Type": "application/json",
          },
          timeout: HTTP_TIMEOUT_MEDIUM,
        },
      );

      if (data?.status === false || data?.statusCode >= 400) {
        const errorMsg = data?.description ?? data?.remark ?? data?.message ?? "EWBN update rejected by Ekart";
        return { success: false, error: errorMsg, rawResponse: data };
      }

      return { success: true, trackingId: data?.tracking_id, rawResponse: data };
    } catch (err) {
      if (this.isUnauthorized(err)) this.clearCachedToken();
      this.log("error", `EWBN update FAILED - ${this.formatError(err)}`);
      return { success: false, error: this.formatError(err) };
    }
  }

  async estimateShippingRates(params: {
    pickupPincode: number | string;
    dropPincode: number | string;
    invoiceAmount?: number;
    weight: number;
    length: number;
    height: number;
    width: number;
    serviceType: "SURFACE" | "EXPRESS";
    codAmount?: number;
    packages?: Array<Record<string, unknown>>;
  }): Promise<{ success: boolean; rawResponse?: unknown; error?: string }> {
    try {
      const headers = await this.authHeaders();
      if (!headers) return { success: false, error: "No token available" };

      if (!["SURFACE", "EXPRESS"].includes(params.serviceType)) {
        return { success: false, error: "serviceType must be SURFACE or EXPRESS" };
      }

      const payload = {
        pickupPincode: Number(params.pickupPincode),
        dropPincode: Number(params.dropPincode),
        invoiceAmount: params.invoiceAmount ?? 0,
        weight: Math.max(1, Math.round(params.weight)),
        length: Math.max(1, Math.round(params.length)),
        height: Math.max(1, Math.round(params.height)),
        width: Math.max(1, Math.round(params.width)),
        serviceType: params.serviceType,
        codAmount: params.codAmount ?? 0,
        ...(params.packages ? { packages: params.packages } : {}),
      };

      if (!payload.pickupPincode || !payload.dropPincode) {
        return { success: false, error: "pickupPincode and dropPincode are required" };
      }

      const { data } = await axios.post(externalUrls.ekart.pricingEstimate, payload, {
        headers: {
          ...headers,
          "Content-Type": "application/json",
        },
        timeout: HTTP_TIMEOUT_MEDIUM,
      });

      if (data?.statusCode >= 400) {
        const errorMsg = data?.description ?? data?.message ?? "Pricing estimate rejected by Ekart";
        return { success: false, error: errorMsg, rawResponse: data };
      }

      return { success: true, rawResponse: data };
    } catch (err) {
      if (this.isUnauthorized(err)) this.clearCachedToken();
      this.log("error", `Pricing estimate FAILED - ${this.formatError(err)}`);
      return { success: false, error: this.formatError(err) };
    }
  }

  /**
   * Take NDR action via Elite API (POST /api/v2/package/ndr).
   */
  async ndrAction(
    awb: string,
    params: {
      action: string;
      rescheduledDate?: string;
      updatedPhone?: string;
      updatedAddress?: string;
      instructions?: string;
      links?: string[];
    },
  ): Promise<{ success: boolean; trackingId?: string; rawResponse?: unknown; error?: string }> {
    try {
      const headers = await this.authHeaders();
      if (!headers) return { success: false, error: "No token available" };

      const actionMap: Record<string, "Re-Attempt" | "RTO"> = {
        reattempt: "Re-Attempt",
        reschedule: "Re-Attempt",
        "Re-Attempt": "Re-Attempt",
        "RE-ATTEMPT": "Re-Attempt",
        rto: "RTO",
        RTO: "RTO",
      };
      const action = actionMap[params.action];
      if (!action) {
        return { success: false, error: "Ekart NDR action must be Re-Attempt or RTO" };
      }

      const payload: Record<string, unknown> = {
        action,
        wbn: awb,
      };
      if (params.rescheduledDate) {
        const timestamp = /^\d+$/.test(params.rescheduledDate)
          ? Number(params.rescheduledDate)
          : new Date(params.rescheduledDate).getTime();
        if (!Number.isFinite(timestamp)) {
          return { success: false, error: "Invalid re-attempt date" };
        }
        payload.date = timestamp;
      }
      if (params.updatedPhone) {
        const phone = params.updatedPhone.replace(/\D/g, "").slice(-10);
        if (!/^[1-9]\d{9}$/.test(phone)) {
          return { success: false, error: "NDR phone must be a valid 10-digit number" };
        }
        payload.phone = phone;
      }
      if (params.updatedAddress) payload.address = params.updatedAddress;
      if (params.instructions) payload.instructions = params.instructions;
      if (params.links) payload.links = params.links;

      const { data } = await axios.post(externalUrls.ekart.ndrAction, payload, {
        headers: { ...headers, Accept: "application/json", "Content-Type": "application/json" },
        timeout: HTTP_TIMEOUT_MEDIUM,
      });

      if (data?.status === false || data?.statusCode >= 400) {
        const errorMsg = data?.description ?? data?.remark ?? data?.message ?? "NDR action failed";
        this.log("warn", `Ekart NDR action failed for AWB=${awb} — ${errorMsg}`);
        return { success: false, error: errorMsg, rawResponse: data };
      }

      this.log("info", `NDR action "${action}" taken for AWB=${awb}`);
      return { success: true, trackingId: data?.tracking_id, rawResponse: data };
    } catch (err) {
      if (this.isUnauthorized(err)) this.clearCachedToken();
      this.log("error", `NDR action FAILED for AWB=${awb} — ${this.formatError(err)}`);
      return { success: false, error: this.formatError(err) };
    }
  }

  async checkServiceability(params: ServiceabilityParams): Promise<ServiceabilityResult> {
    const start = Date.now();

    try {
      const headers = await this.authHeaders();
      if (!headers) {
        this.log("warn", "No token available — marking not serviceable");
        return { provider: this.slug, serviceable: false };
      }

      this.log("debug", `Checking pincode serviceability for ${params.destination}`);

      const { data } = await axios.get(`${externalUrls.ekart.serviceability}/${params.destination}`, {
        headers: { ...headers, Accept: "application/json" },
        timeout: HTTP_TIMEOUT_SHORT,
      });

      const details = data?.details ?? {};
      const forwardDrop = details.forward_drop !== false;
      const serviceable = data?.status === true && forwardDrop;
      const codSupported = details.cod === true;
      const city = details.city || "unknown";

      if (serviceable && params.paymentType === "cod" && !codSupported) {
        this.log("debug", `Pincode ${params.destination} serviceable but COD NOT supported — marking not serviceable (${Date.now() - start}ms)`);
        return { provider: this.slug, serviceable: false };
      }

      this.log("debug", `Pincode ${params.destination} → ${serviceable ? "SERVICEABLE" : "NOT SERVICEABLE"} (city: ${city}, cod: ${codSupported}) (${Date.now() - start}ms)`);
      return {
        provider: this.slug,
        serviceable,
        codSupported,
        maxCodAmount: details.max_cod_amount,
        forwardPickup: details.forward_pickup,
        forwardDrop: details.forward_drop,
        reversePickup: details.reverse_pickup,
        reverseDrop: details.reverse_drop,
        city: details.city,
        state: details.state,
        rawResponse: data,
      };
    } catch (err) {
      if (this.isUnauthorized(err)) {
        this.clearCachedToken();
        this.log("warn", "401 — cleared cached token");
      }
      this.log("error", `Serviceability check FAILED — ${this.formatError(err)} (${Date.now() - start}ms)`);
      return { provider: this.slug, serviceable: false };
    }
  }

  async getBulkServiceability(params: {
    type: "NON_LARGE" | "LARGE";
    format?: "JSON" | "EXCEL";
  }): Promise<{ success: boolean; serviceability?: unknown[]; data?: unknown; contentType?: string; rawResponse?: unknown; error?: string }> {
    try {
      const headers = await this.authHeaders();
      if (!headers) return { success: false, error: "No token available" };

      const type = params.type;
      if (!["NON_LARGE", "LARGE"].includes(type)) {
        return { success: false, error: "Serviceability type must be NON_LARGE or LARGE" };
      }

      const format = params.format ?? "JSON";
      if (!["JSON", "EXCEL"].includes(format)) {
        return { success: false, error: "Serviceability format must be JSON or EXCEL" };
      }

      const { data, headers: responseHeaders } = await axios.get(
        `${externalUrls.ekart.bulkServiceability}/${type}`,
        {
          params: { format },
          headers: { ...headers, Accept: format === "EXCEL" ? "*/*" : "application/json" },
          responseType: format === "EXCEL" ? "arraybuffer" : "json",
          timeout: HTTP_TIMEOUT_MEDIUM,
        },
      );

      if (format === "JSON" && data?.statusCode >= 400) {
        const errorMsg = data?.description ?? data?.message ?? "Bulk serviceability rejected by Ekart";
        return { success: false, error: errorMsg, rawResponse: data };
      }

      return {
        success: true,
        serviceability: format === "JSON" && Array.isArray(data?.serviceability) ? data.serviceability : undefined,
        data,
        contentType: typeof responseHeaders["content-type"] === "string" ? responseHeaders["content-type"] : undefined,
        rawResponse: data,
      };
    } catch (err) {
      if (this.isUnauthorized(err)) this.clearCachedToken();
      this.log("error", `Bulk serviceability FAILED - ${this.formatError(err)}`);
      return { success: false, error: this.formatError(err) };
    }
  }

  async checkLaneServiceability(params: {
    pickupPincode: string;
    dropPincode: string;
    length: string | number;
    height: string | number;
    width: string | number;
    weight: string | number;
    paymentType: "COD" | "Prepaid" | "cod" | "prepaid";
    serviceType?: "SURFACE" | "EXPRESS";
    codAmount?: string | number;
    invoiceAmount: string | number;
  }): Promise<{ success: boolean; partners?: unknown[]; rawResponse?: unknown; error?: string }> {
    try {
      const headers = await this.authHeaders();
      if (!headers) return { success: false, error: "No token available" };

      const paymentType = params.paymentType.toLowerCase() === "cod" ? "COD" : "Prepaid";
      const payload: Record<string, string> = {
        pickupPincode: String(params.pickupPincode).trim(),
        dropPincode: String(params.dropPincode).trim(),
        length: String(params.length).trim(),
        height: String(params.height).trim(),
        width: String(params.width).trim(),
        weight: String(params.weight).trim(),
        paymentType,
        invoiceAmount: String(params.invoiceAmount).trim(),
      };

      if (!/^\d{6}$/.test(payload.pickupPincode) || !/^\d{6}$/.test(payload.dropPincode)) {
        return { success: false, error: "Pickup and drop pincodes must be valid 6-digit pincodes" };
      }

      for (const key of ["length", "height", "width", "weight"] as const) {
        if (!payload[key] || Number(payload[key]) < 1) {
          return { success: false, error: `${key} must be at least 1` };
        }
      }

      if (!payload.invoiceAmount || Number(payload.invoiceAmount) < 0) {
        return { success: false, error: "invoiceAmount is required" };
      }

      if (params.serviceType) {
        payload.serviceType = params.serviceType;
      }

      if (paymentType === "COD") {
        if (params.codAmount === undefined || Number(params.codAmount) < 0 || Number(params.codAmount) > 49999) {
          return { success: false, error: "codAmount is required for COD and must be between 0 and 49999" };
        }
        payload.codAmount = String(params.codAmount).trim();
      } else if (params.codAmount !== undefined) {
        payload.codAmount = String(params.codAmount).trim();
      }

      const { data } = await axios.post(externalUrls.ekart.laneServiceability, payload, {
        headers: { ...headers, Accept: "application/json", "Content-Type": "application/json" },
        timeout: HTTP_TIMEOUT_MEDIUM,
      });

      if (data?.statusCode >= 400) {
        const errorMsg = data?.description ?? data?.message ?? "Lane serviceability rejected by Ekart";
        return { success: false, error: errorMsg, rawResponse: data };
      }

      return {
        success: true,
        partners: Array.isArray(data) ? data : undefined,
        rawResponse: data,
      };
    } catch (err) {
      if (this.isUnauthorized(err)) this.clearCachedToken();
      this.log("error", `Lane serviceability FAILED - ${this.formatError(err)}`);
      return { success: false, error: this.formatError(err) };
    }
  }

  async registerPickupAddress(params: {
    alias: string;
    phone: string;
    addressLine1: string;
    addressLine2?: string;
    pincode: string;
    city: string;
    state: string;
    country?: string;
    latitude?: number;
    longitude?: number;
  }): Promise<{ success: boolean; alias?: string; error?: string }> {
    const headers = await this.authHeaders();
    if (!headers) return { success: false, error: "No token available" };

    const phone = params.phone.replace(/\D/g, "").slice(-10);
    const country = params.country === "IN" ? "IN" : "India";
    if (!params.alias.trim()) return { success: false, error: "Address alias is required" };
    if (!/^[1-9]\d{9}$/.test(phone)) {
      return { success: false, error: "Ekart address phone must be a valid 10-digit number" };
    }

    const payload = {
      alias: params.alias.trim(),
      phone: parseInt(phone, 10),
      address_line1: params.addressLine1,
      address_line2: params.addressLine2 || null,
      pincode: parseInt(params.pincode, 10) || 0,
      city: params.city || null,
      state: params.state,
      country,
      geo: {
        lat: params.latitude ?? 0,
        lon: params.longitude ?? 0,
      },
    };

    try {
      const { data } = await axios.post(externalUrls.ekart.createPickupAddress, payload, {
        headers: { ...headers, Accept: "application/json", "Content-Type": "application/json" },
        timeout: HTTP_TIMEOUT_MEDIUM,
      });

      if (data?.status === true) {
        return { success: true, alias: data.alias };
      }

      const errorMsg = data?.remark ?? data?.message ?? "Registration failed";
      this.log("warn", `Pickup address registration failed — ${errorMsg}`);
      return { success: false, error: errorMsg };
    } catch (err) {
      if (this.isUnauthorized(err)) this.clearCachedToken();
      this.log("error", `registerPickupAddress FAILED — ${this.formatError(err)}`);
      return { success: false, error: this.formatError(err) };
    }
  }

  async listAddresses(): Promise<{ success: boolean; addresses?: unknown[]; rawResponse?: unknown; error?: string }> {
    try {
      const headers = await this.authHeaders();
      if (!headers) return { success: false, error: "No token available" };

      const { data } = await axios.get(externalUrls.ekart.listPickupAddresses, {
        headers: { ...headers, Accept: "application/json" },
        timeout: HTTP_TIMEOUT_MEDIUM,
      });

      const addresses = Array.isArray(data) ? data : data?.data || data?.addresses;
      return {
        success: true,
        addresses: Array.isArray(addresses) ? addresses : [],
        rawResponse: data,
      };
    } catch (err) {
      if (this.isUnauthorized(err)) this.clearCachedToken();
      this.log("error", `Address list fetch FAILED - ${this.formatError(err)}`);
      return { success: false, error: this.formatError(err) };
    }
  }

  private getAddressAlias(address: unknown): string {
    if (!address || typeof address !== "object") return "";
    const obj = address as Record<string, unknown>;
    return String(obj.alias ?? obj.name ?? obj.location_name ?? "").trim();
  }

  private async ensurePickupAddressRegistered(params: {
    alias: string;
    phone: string;
    addressLine1: string;
    addressLine2?: string;
    pincode: string;
    city: string;
    state: string;
    country?: string;
    latitude?: number;
    longitude?: number;
  }): Promise<{ success: boolean; alias?: string; error?: string }> {
    const alias = params.alias.trim();
    if (!alias) return { success: false, error: "Ekart pickup address alias is required" };

    const existing = await this.listAddresses();
    if (existing.success) {
      const found = (existing.addresses || []).some(
        (address) => this.getAddressAlias(address).toLowerCase() === alias.toLowerCase(),
      );
      if (found) return { success: true, alias };
    } else {
      this.log("warn", `Could not check registered Ekart addresses before booking - ${existing.error}`);
    }

    const registered = await this.registerPickupAddress(params);
    if (registered.success) return { success: true, alias: registered.alias || alias };

    const message = registered.error || "";
    if (/already|exist|duplicate/i.test(message)) return { success: true, alias };
    return registered;
  }

  async createOrder(params: OrderCreationParams): Promise<OrderCreationResult> {
    const start = Date.now();

    try {
      const headers = await this.authHeaders();
      if (!headers) {
        return { success: false, provider: this.slug, error: "No token available" };
      }

      const creds = await this.getCredentials();
      const sellerName = creds?.sellerName ?? creds?.seller_name ?? "";
      const sellerAddress = (creds?.sellerAddress ?? creds?.seller_address ?? [params.pickup.addressLine1, params.pickup.addressLine2].filter(Boolean).join(", ")) || "";
      const sellerGstTin = creds?.sellerGstTin ?? creds?.seller_gst_tin ?? "";
      const templateName = creds?.templateName ?? creds?.template_name ?? process.env.EKART_TEMPLATE_NAME ?? "";

      const meta = params.metaData || {};
      const isCod = params.paymentType === "cod";
      const isB2b = params.orderType === "B2B";
      const paymentMode =
        String(meta.ekartPaymentMode || meta.paymentMode || "") ||
        (isCod ? "COD" : "Prepaid");
      const isReversePickup = paymentMode === "Pickup";

      const weightGrams = isB2b && params.packages && params.packages.length > 0
        ? Math.max(1, Math.round(params.packages.reduce((sum, p) => sum + p.weight, 0) * 1000))
        : Math.max(1, Math.round(params.weight));
      const weightKg = weightGrams / 1000;
      const totalQty = params.products.reduce((sum, p) => sum + p.quantity, 0);

      // Ekart: use either templateName (pre-defined packaging in dashboard) OR length/width/height, not both
      const useTemplate = Boolean(templateName);

      const dropLocation = {
        location_type: "Office" as const,
        address: [params.delivery.addressLine1, params.delivery.addressLine2].filter(Boolean).join(", ") || " ",
        city: params.delivery.city,
        state: params.delivery.state,
        country: params.delivery.country || "India",
        name: params.delivery.name,
        phone: parseInt(params.delivery.phone.replace(/\D/g, "").slice(-10) || "0", 10) || 1000000000,
        pin: parseInt(params.delivery.pincode, 10) || 0,
      };

      const pickupLocation = {
        location_type: "Office" as const,
        address: [params.pickup.addressLine1, params.pickup.addressLine2].filter(Boolean).join(", ") || " ",
        city: params.pickup.city,
        state: params.pickup.state,
        country: params.pickup.country || "India",
        name: params.pickup.contactName,
        phone: parseInt(params.pickup.phone.replace(/\D/g, "").slice(-10) || "0", 10) || 1000000000,
        pin: parseInt(params.pickup.pincode, 10) || 0,
      };

      const returnLocation = params.rtoAddress
        ? {
          location_type: "Office" as const,
          address: [params.rtoAddress.addressLine1, params.rtoAddress.addressLine2].filter(Boolean).join(", ") || " ",
          city: params.rtoAddress.city,
          state: params.rtoAddress.state,
          country: params.rtoAddress.country || "India",
          name: params.rtoAddress.contactName,
          phone: parseInt(params.rtoAddress.phone.replace(/\D/g, "").slice(-10) || "0", 10) || 1000000000,
          pin: parseInt(params.rtoAddress.pincode, 10) || 0,
        }
        : pickupLocation;

      const pickupAlias = String(
        meta.ekartPickupAlias || meta.pickupLocationName || meta.warehouseName || params.pickup.contactName,
      ).trim();
      const registeredPickup = await this.ensurePickupAddressRegistered({
        alias: pickupAlias,
        phone: params.pickup.phone,
        addressLine1: params.pickup.addressLine1,
        addressLine2: params.pickup.addressLine2,
        pincode: params.pickup.pincode,
        city: params.pickup.city,
        state: params.pickup.state,
        country: params.pickup.country,
      });
      if (!registeredPickup.success || !registeredPickup.alias) {
        return {
          success: false,
          provider: this.slug,
          error: `Ekart pickup address registration failed: ${registeredPickup.error || "Unknown error"}`,
        };
      }

      const returnAlias = String(meta.ekartReturnAlias || meta.rtoLocationName || pickupAlias).trim();
      let registeredReturnAlias = registeredPickup.alias;
      if (returnAlias && returnAlias.toLowerCase() !== pickupAlias.toLowerCase() && params.rtoAddress) {
        const registeredReturn = await this.ensurePickupAddressRegistered({
          alias: returnAlias,
          phone: params.rtoAddress.phone,
          addressLine1: params.rtoAddress.addressLine1,
          addressLine2: params.rtoAddress.addressLine2,
          pincode: params.rtoAddress.pincode,
          city: params.rtoAddress.city,
          state: params.rtoAddress.state,
          country: params.rtoAddress.country,
        });
        if (!registeredReturn.success || !registeredReturn.alias) {
          return {
            success: false,
            provider: this.slug,
            error: `Ekart return address registration failed: ${registeredReturn.error || "Unknown error"}`,
          };
        }
        registeredReturnAlias = registeredReturn.alias;
      }

      // ── B2B-specific fields ──
      // Ekart Elite uses the SAME create endpoint for B2C and B2B (large
      // shipments are auto-routed by weight + mps flag). For B2B we:
      //   - set mps: true when the order has > 1 package
      //   - use real invoice_number from params.invoices[0] (not orderId fallback)
      //   - distribute package dimensions across items
      //   - use buyer's GSTIN as consignee_gst_tin
      const primaryInvoice = isB2b ? params.invoices?.[0] : undefined;
      const invoiceNumber = primaryInvoice?.invoiceNumber || params.orderId;
      const invoiceDate = primaryInvoice?.invoiceDate || params.orderDate;
      const ewbn = primaryInvoice?.ebn || "";
      const useMps = Boolean(meta.mps) || ((params.packages?.length ?? 0) > 1 && !isReversePickup);

      // For B2B with multiple packages, weight at top-level is ignored; per-item
      // weights are used. Distribute total weight evenly across items if no
      // per-package mapping is available.
      const buildItems = () => {
        if (useMps && params.packages && params.packages.length > 0) {
          // One item per package (treats each box as a self-contained shipment unit).
          const productNamesJoined = params.products.map((p) => p.name).join(", ") || "Goods";
          return params.packages.map((pkg, i) => ({
            product_name: productNamesJoined.slice(0, 50),
            sku: pkg.boxId || `BOX-${i + 1}`,
            taxable_value: Math.round(params.orderAmount / params.packages!.length),
            description: productNamesJoined,
            quantity: 1,
            length: pkg.length,
            height: pkg.height,
            breadth: pkg.breadth,
            weight: Math.round(pkg.weight * 1000), // grams per item
            hsn_code: params.products[0]?.hsn || "",
            cgst_tax_value: 0,
            sgst_tax_value: 0,
            igst_tax_value: 0,
          }));
        }
        return params.products.map((p, i) => ({
          product_name: p.name,
          sku: `SKU-${i + 1}`,
          taxable_value: p.unitPrice * p.quantity,
          description: p.name,
          quantity: p.quantity,
          length: 0,
          height: 0,
          breadth: 0,
          weight: 0,
          hsn_code: p.hsn,
          cgst_tax_value: 0,
          sgst_tax_value: 0,
          igst_tax_value: 0,
        }));
      };

      const payload = {
        seller_name: sellerName,
        seller_address: sellerAddress,
        seller_gst_tin: sellerGstTin,
        seller_gst_amount: 0,
        consignee_gst_amount: 0,
        integrated_gst_amount: 0,
        ...(ewbn ? { ewbn } : {}),
        order_number: params.orderId,
        invoice_number: invoiceNumber,
        invoice_date: invoiceDate,
        document_number: String(meta.documentNumber || ""),
        document_date: String(meta.documentDate || ""),
        consignee_gst_tin: isB2b ? (params.companyGst || "") : "",
        consignee_name: params.delivery.name,
        consignee_alternate_phone: distinctAlternatePhone(params.delivery.phone, [
          meta.consigneeAlternatePhone,
          meta.alternatePhone,
          params.pickup.phone,
        ]),
        products_desc: params.products.map((p) => p.name).join(", ") || "Product",
        payment_mode: paymentMode,
        category_of_goods: String(meta.categoryOfGoods || "General"),
        hsn_code: params.products[0]?.hsn,
        total_amount: params.orderAmount,
        tax_value: 0,
        taxable_amount: params.orderAmount,
        commodity_value: String(params.orderAmount),
        cod_amount: paymentMode === "COD" ? params.codAmount : 0,
        quantity: totalQty,
        // For MPS B2B, top-level LWH is ignored — per-item dims are used instead.
        ...(useMps ? {} : (useTemplate ? { templateName } : { length: params.length, height: params.height, width: params.breadth })),
        weight: weightGrams,
        ...(isReversePickup ? { return_reason: String(meta.returnReason || "Reverse pickup") } : {}),
        drop_location: dropLocation,
        pickup_location: { name: registeredPickup.alias },
        return_location: isReversePickup ? returnLocation : { name: registeredReturnAlias },
        preferred_dispatch_date: "",
        delayed_dispatch: Boolean(meta.delayedDispatch),
        obd_shipment: Boolean(meta.obdShipment),
        mps: useMps,
        ...(useMps && params.packages ? {
          packages: params.packages.map((pkg, i) => ({
            package_number: pkg.boxId || `BOX-${i + 1}`,
            length: pkg.length,
            height: pkg.height,
            width: pkg.breadth,
            weight: Math.max(1, Math.round(pkg.weight * 1000)),
          })),
        } : {}),
        items: buildItems(),
        ...(meta.qcDetails && typeof meta.qcDetails === "object" ? { qc_details: meta.qcDetails } : {}),
        what3words_address: String(meta.what3wordsAddress || ""),
      };

      if (isB2b) {
        this.log("info", `Creating B2B shipment ${params.orderId} — mps=${useMps} boxes=${params.packages?.length || 1} weight=${weightKg}kg`);
      }

      const { data } = await axios.put(externalUrls.ekart.createOrder, payload, {
        headers: {
          ...headers,
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        timeout: HTTP_TIMEOUT_MEDIUM,
      });

      // Response: { status: true, remark, tracking_id, vendor, barcodes: { wbn, order, cod } }
      const isSuccess = data?.status === true;
      const awb = data?.tracking_id ?? data?.barcodes?.wbn;
      const providerOrderId = data?.barcodes?.order ?? data?.tracking_id ?? params.orderId;

      if (!isSuccess) {
        const errorMsg = data?.description ?? data?.remark ?? data?.message ?? data?.error ?? "Order creation failed";
        this.log("warn", `Order creation failed for ${params.orderId} — ${errorMsg} (${Date.now() - start}ms)`);
        return { success: false, provider: this.slug, error: errorMsg, rawResponse: data };
      }

      this.log("info", `Order ${params.orderId} created — AWB: ${awb ?? providerOrderId} (${Date.now() - start}ms)`);
      return {
        success: true,
        provider: this.slug,
        ...(awb && { awb }),
        providerOrderId: String(providerOrderId),
        rawResponse: data,
      };
    } catch (err) {
      if (this.isUnauthorized(err)) {
        this.clearCachedToken();
        this.log("warn", "401 — cleared cached token during order creation");
      }
      this.log("error", `Order creation FAILED — ${this.formatError(err)} (${Date.now() - start}ms)`);
      return { success: false, provider: this.slug, error: this.formatError(err) };
    }
  }

}
