import { BaseProvider, axios } from "./BaseProvider.js";
import type { ServiceabilityParams, ServiceabilityResult, OrderCreationParams, OrderCreationResult } from "../../types/provider.js";
import { externalUrls } from "../../config/externalUrls.js";
import { HTTP_TIMEOUT_SHORT, HTTP_TIMEOUT_MEDIUM } from "../../config/constants.js";

const TOKEN_TTL_MS = 2.5 * 60 * 60 * 1000;

type XpressbeesCourier = {
  id: string | number;
  name: string;
  freight_charges?: string | number;
  cod_charges?: string | number;
  total_charges?: string | number;
};

const XPRESSBEES_COURIER_NAMES_BY_ID: Record<string, string> = {
  "1": "XB-0.5 KG Surface",
  "6": "XB-0.5 KG Air",
  "12298": "XB-1 KG",
  "2": "XB-2 KG",
  "3": "XB-5 KG",
  "4": "XB-10 KG",
  "12938": "XB-Same Day Delivery",
  "12939": "XB-Next Day Delivery",
  "8": "XB-Reverse Pickup",
};

export class XpressbeesProvider extends BaseProvider {
  readonly slug: string;
  readonly displayName: string;

  constructor(slug = "xpressbees", displayName = "Xpressbees") {
    super();
    this.slug = slug;
    this.displayName = displayName;
  }

  private authHeaders(token: string): Record<string, string> {
    return {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
      "Content-Type": "application/json",
    };
  }

  private async getToken(): Promise<string | null> {
    const cached = this.getCachedToken();
    if (cached) return cached;

    const creds = await this.getCredentials();
    if (!creds?.email || !creds?.password) {
      this.log("warn", "No email/password configured - cannot authenticate");
      return null;
    }

    try {
      const { data } = await axios.post(
        externalUrls.xpressbees.franchiseLogin,
        { email: creds.email, password: creds.password },
        { headers: { Accept: "application/json", "Content-Type": "application/json" }, timeout: HTTP_TIMEOUT_SHORT },
      );

      if (data?.status !== true || !data?.data) {
        this.log("warn", `Login failed: ${data?.message || "Unknown error"}`);
        return null;
      }

      const token = String(data.data);
      this.setCachedToken(token, TOKEN_TTL_MS);
      this.log("info", "JWT token obtained and cached");
      return token;
    } catch (err) {
      this.log("error", `Login request failed - ${this.formatError(err)}`);
      return null;
    }
  }

  async listCouriers(): Promise<XpressbeesCourier[]> {
    const token = await this.getToken();
    if (!token) return [];

    const { data } = await axios.get(externalUrls.xpressbees.couriers, {
      headers: this.authHeaders(token),
      timeout: HTTP_TIMEOUT_SHORT,
    });

    if (data?.status !== true || !Array.isArray(data?.data)) {
      if (data?.message === "Missing or invalid Token in request") this.clearCachedToken();
      throw new Error(data?.message || "Failed to fetch Xpressbees couriers");
    }

    return data.data as XpressbeesCourier[];
  }

  async checkServiceability(params: ServiceabilityParams): Promise<ServiceabilityResult> {
    const start = Date.now();

    try {
      const token = await this.getToken();
      if (!token) {
        this.log("warn", "No token available - marking not serviceable");
        return { provider: this.slug, serviceable: false };
      }

      const isCod = params.paymentType === "cod";
      const body = {
        origin: params.origin,
        destination: params.destination,
        payment_type: isCod ? "cod" : "prepaid",
        order_amount: String(params.orderAmount || 0),
        weight: String(params.weight),
        length: String(params.length || 10),
        breadth: String(params.breadth || 10),
        height: String(params.height || 10),
      };

      const { data } = await axios.post(externalUrls.xpressbees.calculatePricing, body, {
        headers: this.authHeaders(token),
        timeout: HTTP_TIMEOUT_SHORT,
      });

      if (data?.message === "Missing or invalid Token in request") {
        this.clearCachedToken();
        return { provider: this.slug, serviceable: false, rawResponse: data };
      }

      const apiCouriers = Array.isArray(data?.data) ? (data.data as XpressbeesCourier[]) : [];
      const serviceable = data?.status === true && apiCouriers.length > 0;
      const serviceableCouriers = apiCouriers
        .flatMap((c) => {
          const apiName = String(c.name || "").trim();
          const localName = XPRESSBEES_COURIER_NAMES_BY_ID[String(c.id)];
          return [apiName, localName].filter(Boolean);
        })
        .filter(Boolean);

      this.log(
        "debug",
        `${params.origin} -> ${params.destination} -> ${serviceable ? "SERVICEABLE" : "NOT SERVICEABLE"} (${serviceableCouriers.length} couriers, ${Date.now() - start}ms)`,
      );

      return {
        provider: this.slug,
        serviceable,
        serviceableCouriers,
        codSupported: isCod ? serviceable : undefined,
        rawResponse: data,
      };
    } catch (err) {
      if (this.isUnauthorized(err)) this.clearCachedToken();
      this.log("error", `Serviceability check FAILED - ${this.formatError(err)} (${Date.now() - start}ms)`);
      return { provider: this.slug, serviceable: false };
    }
  }

  async createOrder(params: OrderCreationParams): Promise<OrderCreationResult> {
    if (params.shipmentFlow === "reverse") {
      return this.createReverseOrder(params);
    }
    return this.createForwardOrder(params);
  }

  private async createForwardOrder(params: OrderCreationParams): Promise<OrderCreationResult> {
    const start = Date.now();

    try {
      const token = await this.getToken();
      if (!token) return { success: false, provider: this.slug, error: "No token available" };

      const isCod = params.paymentType === "cod";
      const pickupWarehouseName = this.asString(params.metaData?.warehouseName) || params.pickup.contactName;
      const rto = params.rtoAddress || params.pickup;

      const payload = {
        order_number: params.orderId,
        unique_order_number: "yes",

        shipping_charges: String(params.shippingCharges ?? 0),
        discount: String(params.discount ?? 0),
        cod_charges: String(params.codCharges ?? 0),
        payment_type: isCod ? "cod" : "prepaid",
        order_amount: String(params.orderAmount),
        package_weight: String(params.weight),
        package_length: String(params.length || 10),
        package_breadth: String(params.breadth || 10),
        package_height: String(params.height || 10),
        request_auto_pickup: this.asString(params.metaData?.requestAutoPickup) || "yes",
        consignee: {
          name: params.delivery.name,
          address: params.delivery.addressLine1,
          address_2: params.delivery.addressLine2 || "",
          city: params.delivery.city,
          state: params.delivery.state,
          pincode: params.delivery.pincode,
          phone: params.delivery.phone,
        },
        pickup: {
          warehouse_name: pickupWarehouseName,
          name: params.pickup.contactName,
          address: params.pickup.addressLine1,
          address_2: params.pickup.addressLine2 || "",
          city: params.pickup.city,
          state: params.pickup.state,
          pincode: params.pickup.pincode,
          phone: params.pickup.phone,
        },
        is_rto_different: params.rtoAddress ? "yes" : "no",
        rto: {
          warehouse_name: pickupWarehouseName,
          name: rto.contactName,
          address: rto.addressLine1,
          address_2: rto.addressLine2 || "",
          city: rto.city,
          state: rto.state,
          pincode: rto.pincode,
          phone: rto.phone,
        },
        order_items: params.products.map((p) => ({
          name: p.name,
          qty: String(p.quantity),
          price: String(p.unitPrice),
          sku: p.hsn || p.name,
        })),
        courier_id: this.resolveCourierId(params),
        collectable_amount: String(isCod ? params.codAmount || params.orderAmount : 0),
      };

      const { data } = await axios.post(externalUrls.xpressbees.createOrder, payload, {
        headers: this.authHeaders(token),
        timeout: HTTP_TIMEOUT_MEDIUM,
      });

      const result = this.parseBookingResponse(data, params.orderId);
      if (!result.success && data?.message === "Missing or invalid Token in request") this.clearCachedToken();
      if (result.success) {
        this.log("info", `Forward order ${params.orderId} created - AWB: ${result.awb} (${Date.now() - start}ms)`);
      }
      return result;
    } catch (err) {
      if (this.isUnauthorized(err)) this.clearCachedToken();
      this.log("error", `[createForwardOrder] ${this.formatError(err)}`);
      return { success: false, provider: this.slug, error: this.formatError(err) };
    }
  }

  private async createReverseOrder(params: OrderCreationParams): Promise<OrderCreationResult> {
    const start = Date.now();

    try {
      const token = await this.getToken();
      if (!token) return { success: false, provider: this.slug, error: "No token available" };

      const firstProduct = params.products[0];
      const pickupWarehouseName = this.asString(params.metaData?.warehouseName) || params.pickup.contactName;

      const payload = {
        order_id: params.orderId,
        request_auto_pickup: this.asString(params.metaData?.requestAutoPickup) || "yes",
        consignee: {
          name: params.delivery.name,
          address: params.delivery.addressLine1,
          address_2: params.delivery.addressLine2 || "",
          city: params.delivery.city,
          state: params.delivery.state,
          pincode: params.delivery.pincode,
          phone: params.delivery.phone,
        },
        pickup: {
          warehouse_name: pickupWarehouseName,
          name: params.pickup.contactName,
          address: params.pickup.addressLine1,
          address_2: params.pickup.addressLine2 || "",
          city: params.pickup.city,
          state: params.pickup.state,
          pincode: params.pickup.pincode,
          phone: params.pickup.phone,
        },
        categories: this.asString(params.metaData?.categories) || "General",
        product_name: firstProduct?.name || "Product",
        product_qty: String(firstProduct?.quantity || 1),
        product_amount: String(params.orderAmount),
        package_weight: String(params.weight),
        package_length: String(params.length || 10),
        package_breadth: String(params.breadth || 10),
        package_height: String(params.height || 10),
        qccheck: this.asString(params.metaData?.qccheck) || "0",
        images: Array.isArray(params.metaData?.images) ? params.metaData?.images : [],
        product_image: this.asString(params.metaData?.productImage),
        product_sku: firstProduct?.hsn || firstProduct?.name || params.orderId,
        product_color: this.asString(params.metaData?.productColor),
        product_size: this.asString(params.metaData?.productSize),
        product_brand: this.asString(params.metaData?.productBrand),
        qc_color: this.asString(params.metaData?.qcColor) || "0",
        qc_brand: this.asString(params.metaData?.qcBrand) || "0",
        qc_serial_no: this.asString(params.metaData?.qcSerialNo) || "0",
        qc_ean_barcode: this.asString(params.metaData?.qcEanBarcode) || "0",
        qc_size: this.asString(params.metaData?.qcSize) || "0",
        qc_product_name: this.asString(params.metaData?.qcProductName) || "0",
        qc_product_image: this.asString(params.metaData?.qcProductImage) || "0",
        courier_id: this.resolveCourierId(params, "8"),
      };

      const { data } = await axios.post(externalUrls.xpressbees.reverseOrder, payload, {
        headers: this.authHeaders(token),
        timeout: HTTP_TIMEOUT_MEDIUM,
      });

      const result = this.parseBookingResponse(data, params.orderId);
      if (!result.success && data?.message === "Missing or invalid Token in request") this.clearCachedToken();
      if (result.success) {
        this.log("info", `Reverse order ${params.orderId} created - AWB: ${result.awb} (${Date.now() - start}ms)`);
      }
      return result;
    } catch (err) {
      if (this.isUnauthorized(err)) this.clearCachedToken();
      this.log("error", `[createReverseOrder] ${this.formatError(err)}`);
      return { success: false, provider: this.slug, error: this.formatError(err) };
    }
  }

  async trackOrder(awb: string): Promise<Record<string, unknown> | null> {
    try {
      const token = await this.getToken();
      if (!token) return null;

      const { data } = await axios.get(
        `${externalUrls.xpressbees.tracking}/${encodeURIComponent(awb)}`,
        { headers: this.authHeaders(token), timeout: HTTP_TIMEOUT_MEDIUM },
      );
      return (data ?? null) as Record<string, unknown> | null;
    } catch (err) {
      if (this.isUnauthorized(err)) this.clearCachedToken();
      this.log("error", `Track FAILED for AWB=${awb} - ${this.formatError(err)}`);
      return null;
    }
  }

  async requestPickup(
    awb: string,
    _params: { pickupDate?: string; pickupTime?: string },
  ): Promise<{ success: boolean; error?: string }> {
    try {
      const result = await this.generateManifest([awb]);
      return result.success ? { success: true } : { success: false, error: result.error };
    } catch (err) {
      return { success: false, error: this.formatError(err) };
    }
  }

  async generateManifest(awbs: string[]): Promise<{ success: boolean; manifestUrl?: string; error?: string; rawResponse?: unknown }> {
    try {
      const token = await this.getToken();
      if (!token) return { success: false, error: "No token available" };

      const { data } = await axios.post(
        externalUrls.xpressbees.pickupRequest,
        { awbs },
        { headers: this.authHeaders(token), timeout: HTTP_TIMEOUT_MEDIUM },
      );

      if (data?.status !== true) {
        if (data?.message === "Missing or invalid Token in request") this.clearCachedToken();
        return { success: false, error: data?.message || "Manifest generation failed", rawResponse: data };
      }

      return { success: true, manifestUrl: typeof data?.data === "string" ? data.data : undefined, rawResponse: data };
    } catch (err) {
      if (this.isUnauthorized(err)) this.clearCachedToken();
      this.log("error", `Manifest generation FAILED - ${this.formatError(err)}`);
      return { success: false, error: this.formatError(err) };
    }
  }

  async cancelOrder(awb: string): Promise<{ success: boolean; error?: string }> {
    try {
      const token = await this.getToken();
      if (!token) return { success: false, error: "No token available" };

      const { data } = await axios.post(
        externalUrls.xpressbees.cancel,
        { awb },
        { headers: this.authHeaders(token), timeout: HTTP_TIMEOUT_MEDIUM },
      );

      if (data?.status !== true) {
        if (data?.message === "Missing or invalid Token in request") this.clearCachedToken();
        return { success: false, error: data?.message || "Cancel shipment failed" };
      }

      this.log("info", `Order cancelled - AWB: ${awb}`);
      return { success: true };
    } catch (err) {
      if (this.isUnauthorized(err)) this.clearCachedToken();
      this.log("error", `Cancel FAILED for AWB=${awb} - ${this.formatError(err)}`);
      return { success: false, error: this.formatError(err) };
    }
  }

  async listNdrExceptions(): Promise<Record<string, unknown>[]> {
    const token = await this.getToken();
    if (!token) return [];

    const { data } = await axios.get(externalUrls.xpressbees.ndr, {
      headers: this.authHeaders(token),
      timeout: HTTP_TIMEOUT_MEDIUM,
    });

    if (data?.status !== true || !Array.isArray(data?.data)) {
      if (data?.message === "Missing or invalid Token in request") this.clearCachedToken();
      throw new Error(data?.message || "Failed to fetch Xpressbees NDR list");
    }

    return data.data as Record<string, unknown>[];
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
    try {
      const token = await this.getToken();
      if (!token) return { success: false, error: "No token available" };

      const action = this.resolveNdrAction(params);
      const { data } = await axios.post(
        externalUrls.xpressbees.ndrCreate,
        [{ awb, action: action.name, action_data: action.data }],
        { headers: this.authHeaders(token), timeout: HTTP_TIMEOUT_MEDIUM },
      );

      if (data?.status === false) {
        return { success: false, error: data?.message || "NDR action failed" };
      }

      if (Array.isArray(data?.data) && data.data[0]?.status === false) {
        return { success: false, error: data.data[0]?.message || data.data[0]?.remark || "NDR action failed" };
      }

      this.log("info", `NDR action "${action.name}" taken for AWB=${awb}`);
      return { success: true };
    } catch (err) {
      if (this.isUnauthorized(err)) this.clearCachedToken();
      this.log("error", `NDR action FAILED for AWB=${awb} - ${this.formatError(err)}`);
      return { success: false, error: this.formatError(err) };
    }
  }

  private parseBookingResponse(data: any, fallbackOrderId: string): OrderCreationResult {
    const payload = data?.data && typeof data.data === "object" ? data.data : data;
    const awb = payload?.awb_number || payload?.awb || payload?.waybill;
    const isSuccess = data?.status === true && Boolean(awb);

    if (!isSuccess) {
      return {
        success: false,
        provider: this.slug,
        error: data?.message || data?.error || payload?.message || "Order creation failed",
        rawResponse: data,
      };
    }

    return {
      success: true,
      provider: this.slug,
      awb: String(awb),
      providerOrderId: String(payload?.shipment_id || payload?.order_id || fallbackOrderId),
      rawResponse: data,
    };
  }

  private resolveCourierId(params: OrderCreationParams, fallback = "1"): string {
    return (
      this.asString(params.metaData?.franchiseCourierId) ||
      this.asString(params.metaData?.xpressbeesId) ||
      this.asString(params.metaData?.xpressbeesCourierId) ||
      this.asString(params.metaData?.courierId) ||
      fallback
    );
  }

  private resolveNdrAction(params: {
    action: string;
    rescheduledDate?: string;
    updatedPhone?: string;
    updatedAddress?: string;
    instructions?: string;
    links?: string[];
  }): { name: string; data: Record<string, unknown> } {
    const requested = params.action.toLowerCase();
    if (params.updatedAddress || params.updatedPhone || requested.includes("address")) {
      return {
        name: "change_address",
        data: {
          address: params.updatedAddress,
          phone: params.updatedPhone,
          remarks: params.instructions,
          links: params.links,
        },
      };
    }

    if (requested.includes("rto")) {
      return { name: "rto", data: { remarks: params.instructions } };
    }

    return {
      name: "re-attempt",
      data: {
        re_attempt_date: params.rescheduledDate,
        remarks: params.instructions,
        links: params.links,
      },
    };
  }

  private asString(value: unknown): string {
    if (value === null || value === undefined) return "";
    return String(value).trim();
  }
}
