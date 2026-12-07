import crypto from "node:crypto";
import { BaseProvider, axios } from "./BaseProvider.js";
import { externalUrls } from "../../config/externalUrls.js";
import { HTTP_TIMEOUT_MEDIUM, HTTP_TIMEOUT_SHORT } from "../../config/constants.js";
import type {
  OrderCreationParams,
  OrderCreationResult,
  ServiceabilityParams,
  ServiceabilityResult,
} from "../../types/provider.js";

type AmazonCredentials = Record<string, string>;

type AmazonRate = {
  rateId?: string;
  serviceId?: string;
  serviceName?: string;
  carrierId?: string;
  carrierName?: string;
  totalCharge?: { value?: number | string; unit?: string };
  supportedDocumentSpecifications?: Array<Record<string, unknown>>;
  requiresAdditionalInputs?: boolean;
};

type AmazonShipmentPackageDocument = {
  trackingId?: string;
  packageClientReferenceId?: string;
  labelFormat?: string;
  documentDetails?: Array<{ url?: string; encodedLabelStream?: string; format?: string }>;
};

const DEFAULT_LWA_TTL_MS = 55 * 60 * 1000;

function hmac(key: Buffer | string, value: string): Buffer {
  return crypto.createHmac("sha256", key).update(value, "utf8").digest();
}

function sha256Hex(value: string): string {
  return crypto.createHash("sha256").update(value, "utf8").digest("hex");
}

function encodeRfc3986(value: string): string {
  return encodeURIComponent(value).replace(/[!'()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
}

function normalizeCountry(country?: string): string {
  const value = (country || "IN").trim().toUpperCase();
  if (value === "INDIA") return "IN";
  return value || "IN";
}

function cleanPhone(phone?: string): string {
  return String(phone || "").replace(/\D/g, "").slice(-10);
}

function asNumber(value: unknown, fallback = 0): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function getCredential(creds: AmazonCredentials, ...keys: string[]): string {
  for (const key of keys) {
    const value = creds[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return "";
}

function configuredAmazonGstin(): string {
  return (
    process.env.AMAZON_SHIPPING_GSTIN ||
    process.env.INVOICE_PLATFORM_GSTIN ||
    ""
  ).trim().toUpperCase();
}

function pickFirstDocument(specs?: Array<Record<string, unknown>>): Record<string, unknown> {
  const fallback = { format: "PDF", size: { width: 4, length: 6, unit: "INCH" }, dpi: 203 };
  if (!Array.isArray(specs) || specs.length === 0) return fallback;
  return specs[0] ?? fallback;
}

export class AmazonProvider extends BaseProvider {
  readonly slug: string;
  readonly displayName: string;

  constructor(slug = "amazon", displayName = "Amazon Shipping") {
    super();
    this.slug = slug;
    this.displayName = displayName;
  }

  private async amazonCredentials(): Promise<AmazonCredentials> {
    const db = (await this.getCredentials()) || {};
    return {
      ...db,
      lwaClientId: db.lwaClientId || process.env.AMAZON_SHIPPING_LWA_CLIENT_ID || "",
      lwaClientSecret: db.lwaClientSecret || process.env.AMAZON_SHIPPING_LWA_CLIENT_SECRET || "",
      refreshToken: db.refreshToken || process.env.AMAZON_SHIPPING_REFRESH_TOKEN || "",
      awsAccessKeyId: db.awsAccessKeyId || process.env.AMAZON_SHIPPING_AWS_ACCESS_KEY_ID || "",
      awsSecretAccessKey: db.awsSecretAccessKey || process.env.AMAZON_SHIPPING_AWS_SECRET_ACCESS_KEY || "",
      awsSessionToken: db.awsSessionToken || process.env.AMAZON_SHIPPING_AWS_SESSION_TOKEN || "",
      awsRegion: db.awsRegion || process.env.AMAZON_SHIPPING_REGION || "eu-west-1",
      shippingBusinessId: db.shippingBusinessId || process.env.AMAZON_SHIPPING_BUSINESS_ID || "AmazonShipping_IN",
      carrierId: db.carrierId || process.env.AMAZON_SHIPPING_CARRIER_ID || "AMZN",
    };
  }

  private async getLwaAccessToken(): Promise<string | null> {
    const cached = this.getCachedToken();
    if (cached) return cached;

    const creds = await this.amazonCredentials();

    const clientId = getCredential(creds, "lwaClientId", "clientId");
    const clientSecret = getCredential(creds, "lwaClientSecret", "clientSecret");
    const refreshToken = getCredential(creds, "refreshToken");

    if (!clientId || !clientSecret || !refreshToken) {
      this.log("debug", "Missing LWA client ID, client secret, or refresh token");
      return null;
    }

    try {
      const form = new URLSearchParams({
        grant_type: "refresh_token",
        refresh_token: refreshToken,
        client_id: clientId,
        client_secret: clientSecret,
      });
      const { data } = await axios.post(externalUrls.amazon.token, form.toString(), {
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        timeout: HTTP_TIMEOUT_SHORT,
      });

      const token = String(data?.access_token || "");
      if (!token) {
        this.log("warn", `LWA token response did not include access_token: ${JSON.stringify(data)}`);
        return null;
      }

      const expiresIn = asNumber(data?.expires_in, 3600);
      this.setCachedToken(token, Math.max(60, expiresIn - 300) * 1000 || DEFAULT_LWA_TTL_MS);
      return token;
    } catch (err) {
      this.log("error", `LWA token fetch FAILED - ${this.formatError(err)}`);
      return null;
    }
  }

  private async signedHeaders(
    method: "GET" | "POST" | "PUT",
    url: string,
    body?: unknown,
    query?: Record<string, string | number | boolean | undefined>,
    extraHeaders?: Record<string, string>,
  ): Promise<Record<string, string> | null> {
    const creds = await this.amazonCredentials();

    const lwaToken = await this.getLwaAccessToken();
    if (!lwaToken) return null;

    const awsSessionToken = getCredential(creds, "awsSessionToken", "sessionToken");
    const region = getCredential(creds, "awsRegion", "region") || "eu-west-1";
    const shippingBusinessId = getCredential(creds, "shippingBusinessId") || "AmazonShipping_IN";

    const parsed = new URL(url);
    for (const [key, value] of Object.entries(query || {})) {
      if (value !== undefined) parsed.searchParams.set(key, String(value));
    }

    const payload = body === undefined ? "" : JSON.stringify(body);
    const amzDate = new Date().toISOString().replace(/[:-]|\.\d{3}/g, "");
    const dateStamp = amzDate.slice(0, 8);
    const canonicalQuery = [...parsed.searchParams.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, value]) => `${encodeRfc3986(key)}=${encodeRfc3986(value)}`)
      .join("&");

    const baseHeaders: Record<string, string> = {
      host: parsed.host,
      "content-type": "application/json",
      "x-amz-access-token": lwaToken,
      "x-amz-date": amzDate,
      "x-amzn-shipping-business-id": shippingBusinessId,
    };
    if (awsSessionToken) baseHeaders["x-amz-security-token"] = awsSessionToken;
    Object.assign(baseHeaders, extraHeaders || {});

    // Amazon Shipping authenticates these operations with the LWA access token
    // and shipping business header. AWS IAM keys are not required by this API.
    return { ...baseHeaders };
  }

  private buildAddress(address: OrderCreationParams["pickup"] | OrderCreationParams["delivery"]) {
    const contactName = "contactName" in address ? address.contactName : address.name;
    return {
      name: contactName,
      addressLine1: address.addressLine1,
      ...(address.addressLine2 ? { addressLine2: address.addressLine2 } : {}),
      city: address.city,
      stateOrRegion: address.state,
      postalCode: address.pincode,
      countryCode: normalizeCountry(address.country),
      phoneNumber: cleanPhone(address.phone),
    };
  }

  private buildPackage(params: OrderCreationParams) {
    const productValue = params.products.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0) || params.orderAmount;
    return {
      packageClientReferenceId: params.orderId,
      dimensions: {
        length: Math.max(1, params.length),
        width: Math.max(1, params.breadth),
        height: Math.max(1, params.height),
        unit: "CENTIMETER",
      },
      weight: {
        value: Math.max(1, params.weight),
        unit: "GRAM",
      },
      insuredValue: {
        value: productValue,
        unit: "INR",
      },
      isHazmat: false,
      items: params.products.map((product, index) => ({
        itemValue: { value: product.unitPrice * product.quantity, unit: "INR" },
        description: product.name,
        itemIdentifier: product.hsn || `ITEM-${index + 1}`,
        quantity: product.quantity,
        weight: {
          value: Math.max(1, Math.round(params.weight / Math.max(1, params.products.length))),
          unit: "GRAM",
        },
        isHazmat: false,
      })),
    };
  }

  buildRatesPayload(params: OrderCreationParams | ServiceabilityParams) {
    const gstin = configuredAmazonGstin();
    if ("pickup" in params) {
      const isCod = params.paymentType === "cod";
      return {
        shipTo: this.buildAddress(params.delivery),
        shipFrom: this.buildAddress(params.pickup),
        returnTo: this.buildAddress(params.rtoAddress || params.pickup),
        shipDate: new Date().toISOString().replace(/\.\d{3}Z$/, "Z"),
        packages: [this.buildPackage(params)],
        channelDetails: {
          channelType: "EXTERNAL",
        },
        ...(isCod
          ? { valueAddedServices: { collectOnDelivery: { amount: { value: params.codAmount || params.orderAmount, unit: "INR" } } } }
          : {}),
        ...(gstin
          ? { taxDetails: [{ taxType: "GST", taxRegistrationNumber: gstin }] }
          : {}),
        clientReferenceDetails: [
          { clientReferenceType: "IntegratorShipperId", clientReferenceId: params.orderId },
        ],
      };
    }

    return {
      shipTo: {
        postalCode: params.destination,
        countryCode: "IN",
      },
      shipFrom: {
        postalCode: params.origin,
        countryCode: "IN",
      },
      shipDate: new Date().toISOString().replace(/\.\d{3}Z$/, "Z"),
      packages: [
        {
          packageClientReferenceId: `RATE-${Date.now()}`,
          dimensions: {
            length: Math.max(1, params.length || 10),
            width: Math.max(1, params.breadth || 10),
            height: Math.max(1, params.height || 10),
            unit: "CENTIMETER",
          },
          weight: { value: Math.max(1, params.weight), unit: "GRAM" },
          insuredValue: { value: params.orderAmount || 1, unit: "INR" },
        },
      ],
      channelDetails: { channelType: "EXTERNAL" },
      ...(gstin
        ? { taxDetails: [{ taxType: "GST", taxRegistrationNumber: gstin }] }
        : {}),
    };
  }

  async getRates(payload: Record<string, unknown>): Promise<{ success: boolean; requestToken?: string; rates?: AmazonRate[]; rawResponse?: unknown; error?: string }> {
    try {
      const headers = await this.signedHeaders("POST", externalUrls.amazon.rates, payload);
      if (!headers) return { success: false, error: "Amazon credentials are incomplete" };

      const { data } = await axios.post(externalUrls.amazon.rates, payload, {
        headers,
        timeout: HTTP_TIMEOUT_MEDIUM,
      });

      return {
        success: true,
        requestToken: data?.payload?.requestToken,
        rates: Array.isArray(data?.payload?.rates) ? data.payload.rates : [],
        rawResponse: data,
      };
    } catch (err) {
      if (this.isUnauthorized(err)) this.clearCachedToken();
      this.log("error", `Rates FAILED - ${this.formatError(err)}`);
      return { success: false, error: this.formatError(err) };
    }
  }

  async purchaseShipment(payload: Record<string, unknown>, idempotencyKey?: string): Promise<{ success: boolean; shipmentId?: string; trackingId?: string; rawResponse?: unknown; error?: string }> {
    try {
      const headers = await this.signedHeaders(
        "POST", externalUrls.amazon.purchaseShipment, payload, undefined,
        idempotencyKey ? { "x-amzn-idempotencykey": idempotencyKey } : undefined,
      );
      if (!headers) return { success: false, error: "Amazon credentials are incomplete" };

      const { data } = await axios.post(externalUrls.amazon.purchaseShipment, payload, {
        headers,
        timeout: HTTP_TIMEOUT_MEDIUM,
      });
      const result = this.parseShipmentResponse(data);
      return { ...result, rawResponse: data };
    } catch (err) {
      if (this.isUnauthorized(err)) this.clearCachedToken();
      this.log("error", `Purchase shipment FAILED - ${this.formatError(err)}`);
      return { success: false, error: this.formatError(err) };
    }
  }

  async oneClickShipment(payload: Record<string, unknown>): Promise<{ success: boolean; shipmentId?: string; trackingId?: string; rawResponse?: unknown; error?: string }> {
    try {
      const headers = await this.signedHeaders("POST", externalUrls.amazon.oneClickShipment, payload);
      if (!headers) return { success: false, error: "Amazon credentials are incomplete" };

      const { data } = await axios.post(externalUrls.amazon.oneClickShipment, payload, {
        headers,
        timeout: HTTP_TIMEOUT_MEDIUM,
      });
      const result = this.parseShipmentResponse(data);
      return { ...result, rawResponse: data };
    } catch (err) {
      if (this.isUnauthorized(err)) this.clearCachedToken();
      this.log("error", `One-click shipment FAILED - ${this.formatError(err)}`);
      return { success: false, error: this.formatError(err) };
    }
  }

  async checkServiceability(params: ServiceabilityParams): Promise<ServiceabilityResult> {
    const rates = await this.getRates(this.buildRatesPayload(params));
    return {
      provider: this.slug,
      serviceable: rates.success && Boolean(rates.rates?.length),
      codSupported: params.paymentType === "cod" ? Boolean(rates.rates?.length) : undefined,
      rawResponse: rates.rawResponse,
    };
  }

  async createOrder(params: OrderCreationParams): Promise<OrderCreationResult> {
    const ratesResult = await this.getRates(this.buildRatesPayload(params));
    if (!ratesResult.success || !ratesResult.requestToken) {
      return {
        success: false,
        provider: this.slug,
        error: ratesResult.error || "Amazon rates request failed",
        rawResponse: ratesResult.rawResponse,
      };
    }

    const selectedRate = (ratesResult.rates || []).find((rate) => !rate.requiresAdditionalInputs) || ratesResult.rates?.[0];
    const rateId = selectedRate?.rateId;
    if (!selectedRate || !rateId) {
      return {
        success: false,
        provider: this.slug,
        error: "Amazon did not return an eligible rate",
        rawResponse: ratesResult.rawResponse,
      };
    }

    if (selectedRate.requiresAdditionalInputs) {
      return {
        success: false,
        provider: this.slug,
        error: "Amazon rate requires additional inputs before purchase",
        rawResponse: ratesResult.rawResponse,
      };
    }

    const purchaseResult = await this.purchaseShipment({
      requestToken: ratesResult.requestToken,
      rateId,
      requestedDocumentSpecification: pickFirstDocument(selectedRate.supportedDocumentSpecifications),
      ...(params.paymentType === "cod"
        ? { requestedValueAddedServices: [{ id: "CollectOnDelivery" }] }
        : {}),
    }, params.orderId);

    return {
      success: purchaseResult.success,
      provider: this.slug,
      ...(purchaseResult.trackingId ? { awb: purchaseResult.trackingId } : {}),
      ...(purchaseResult.shipmentId ? { providerOrderId: purchaseResult.shipmentId } : {}),
      ...(purchaseResult.error ? { error: purchaseResult.error } : {}),
      rawResponse: purchaseResult.rawResponse,
    };
  }

  async trackOrder(awb: string): Promise<Record<string, unknown> | null> {
    try {
      const creds = await this.amazonCredentials();
      const carrierId = getCredential(creds || {}, "carrierId") || "AMZN";
      const query = { trackingId: awb, carrierId };
      const headers = await this.signedHeaders("GET", externalUrls.amazon.tracking, undefined, query);
      if (!headers) return null;

      const { data } = await axios.get(externalUrls.amazon.tracking, {
        params: query,
        headers,
        timeout: HTTP_TIMEOUT_MEDIUM,
      });
      return data ?? null;
    } catch (err) {
      if (this.isUnauthorized(err)) this.clearCachedToken();
      this.log("error", `Tracking FAILED for ${awb} - ${this.formatError(err)}`);
      return null;
    }
  }

  async getShipmentDocuments(params: {
    shipmentId: string;
    packageClientReferenceId: string;
    format?: string;
    dpi?: number;
  }): Promise<{ success: boolean; rawResponse?: unknown; error?: string }> {
    try {
      const url = `${externalUrls.amazon.documents}/${encodeURIComponent(params.shipmentId)}/documents`;
      const query = {
        packageClientReferenceId: params.packageClientReferenceId,
        format: params.format,
        dpi: params.dpi,
      };
      const headers = await this.signedHeaders("GET", url, undefined, query);
      if (!headers) return { success: false, error: "Amazon credentials are incomplete" };

      const { data } = await axios.get(url, { params: query, headers, timeout: HTTP_TIMEOUT_MEDIUM });
      return { success: true, rawResponse: data };
    } catch (err) {
      if (this.isUnauthorized(err)) this.clearCachedToken();
      this.log("error", `Document fetch FAILED - ${this.formatError(err)}`);
      return { success: false, error: this.formatError(err) };
    }
  }

  async cancelOrder(shipmentIdOrAwb: string): Promise<{ success: boolean; error?: string }> {
    try {
      const url = `${externalUrls.amazon.cancelShipment}/${encodeURIComponent(shipmentIdOrAwb)}/cancel`;
      const headers = await this.signedHeaders("PUT", url, {});
      if (!headers) return { success: false, error: "Amazon credentials are incomplete" };

      await axios.put(url, {}, { headers, timeout: HTTP_TIMEOUT_MEDIUM });
      return { success: true };
    } catch (err) {
      if (this.isUnauthorized(err)) this.clearCachedToken();
      this.log("error", `Cancel FAILED for ${shipmentIdOrAwb} - ${this.formatError(err)}`);
      return { success: false, error: this.formatError(err) };
    }
  }

  async getAccessPoints(params: {
    accessPointTypes: string[];
    countryCode: string;
    postalCode: string;
  }): Promise<{ success: boolean; rawResponse?: unknown; error?: string }> {
    try {
      const query = {
        accessPointTypes: params.accessPointTypes.join(","),
        countryCode: params.countryCode,
        postalCode: params.postalCode,
      };
      const headers = await this.signedHeaders("GET", externalUrls.amazon.accessPoints, undefined, query);
      if (!headers) return { success: false, error: "Amazon credentials are incomplete" };

      const { data } = await axios.get(externalUrls.amazon.accessPoints, { params: query, headers, timeout: HTTP_TIMEOUT_MEDIUM });
      return { success: true, rawResponse: data };
    } catch (err) {
      if (this.isUnauthorized(err)) this.clearCachedToken();
      this.log("error", `Access-point lookup FAILED - ${this.formatError(err)}`);
      return { success: false, error: this.formatError(err) };
    }
  }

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
  ): Promise<{ success: boolean; error?: string }> {
    const requested = params.action.toLowerCase();
    const ndrAction = requested.includes("rto")
      ? "RTO"
      : requested.includes("reschedule")
        ? "RESCHEDULE"
        : "REATTEMPT";
    const ndrRequestData: Record<string, string> = {};
    if (ndrAction === "RESCHEDULE" && params.rescheduledDate) {
      ndrRequestData.rescheduleDate = new Date(`${params.rescheduledDate}T10:00:00+05:30`).toISOString();
    }
    if (params.instructions || params.updatedAddress) {
      ndrRequestData.additionalAddressNotes = [params.updatedAddress, params.instructions].filter(Boolean).join(" ");
    }

    try {
      const payload = { trackingId: awb, ndrAction, ...(Object.keys(ndrRequestData).length ? { ndrRequestData } : {}) };
      const headers = await this.signedHeaders("POST", externalUrls.amazon.ndrFeedback, payload);
      if (!headers) return { success: false, error: "Amazon credentials are incomplete" };

      await axios.post(externalUrls.amazon.ndrFeedback, payload, { headers, timeout: HTTP_TIMEOUT_MEDIUM });
      return { success: true };
    } catch (err) {
      if (this.isUnauthorized(err)) this.clearCachedToken();
      this.log("error", `NDR action FAILED for ${awb} - ${this.formatError(err)}`);
      return { success: false, error: this.formatError(err) };
    }
  }

  async getAdditionalInputs(params: {
    requestToken: string;
    rateId: string;
  }): Promise<{ success: boolean; rawResponse?: unknown; error?: string }> {
    try {
      const query = { requestToken: params.requestToken, rateId: params.rateId };
      const headers = await this.signedHeaders("GET", externalUrls.amazon.additionalInputs, undefined, query);
      if (!headers) return { success: false, error: "Amazon credentials are incomplete" };

      const { data } = await axios.get(externalUrls.amazon.additionalInputs, { params: query, headers, timeout: HTTP_TIMEOUT_MEDIUM });
      return { success: true, rawResponse: data };
    } catch (err) {
      if (this.isUnauthorized(err)) this.clearCachedToken();
      this.log("error", `Additional inputs schema FAILED - ${this.formatError(err)}`);
      return { success: false, error: this.formatError(err) };
    }
  }

  private parseShipmentResponse(data: unknown): { success: boolean; shipmentId?: string; trackingId?: string; error?: string } {
    const payload = data && typeof data === "object" ? (data as Record<string, any>).payload : undefined;
    const packages = payload?.packages || payload?.packageDocumentDetails || payload?.packageDocumentDetail;
    const firstPackage: AmazonShipmentPackageDocument | undefined = Array.isArray(packages) ? packages[0] : packages;
    const trackingId = firstPackage?.trackingId || payload?.trackingId;
    const shipmentId = payload?.shipmentId;
    if (!shipmentId && !trackingId) {
      const message = (data as Record<string, any>)?.errors?.[0]?.message || "Amazon shipment purchase failed";
      return { success: false, error: message };
    }
    return {
      success: true,
      ...(shipmentId ? { shipmentId: String(shipmentId) } : {}),
      ...(trackingId ? { trackingId: String(trackingId) } : {}),
    };
  }
}
