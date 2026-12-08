import { externalUrls } from "../../config/externalUrls.js";
import { HTTP_TIMEOUT_MEDIUM, HTTP_TIMEOUT_SHORT } from "../../config/constants.js";
import type {
  OrderCreationParams,
  OrderCreationResult,
  ServiceabilityParams,
  ServiceabilityResult,
} from "../../types/provider.js";
import { BaseProvider, axios } from "./BaseProvider.js";

type ShadowfaxService =
  | "seller_pickup"
  | "customer_delivery"
  | "customer_pickup"
  | "seller_delivery"
  | "warehouse_pickup"
  | "warehouse_return";

type ShadowfaxOrderType = "marketplace" | "warehouse";

function cleanPhone(phone: string): string {
  return phone.replace(/\D/g, "").slice(-10) || "1000000000";
}

function volumetricWeightGrams(length: number, breadth: number, height: number): number {
  return Math.max(0, Math.round((length * breadth * height) / 5000));
}

function asNumber(value: string | number): number {
  return typeof value === "number" ? value : Number(value);
}

function providerMessage(data: unknown, fallback: string): string {
  if (!data || typeof data !== "object") return fallback;
  const obj = data as Record<string, unknown>;
  const parts = [
    obj.message,
    obj.responseMsg,
    obj.error,
    obj.errors,
    obj.detail,
    obj.data,
  ]
    .filter((value) => value !== undefined && value !== null && value !== "")
    .map((value) => (typeof value === "string" ? value : JSON.stringify(value)));
  return parts.length ? parts.join(" - ") : fallback;
}

export class ShadowfaxProvider extends BaseProvider {
  readonly slug: string;
  readonly displayName: string;

  constructor(slug = "shadowfax", displayName = "Shadowfax") {
    super();
    this.slug = slug;
    this.displayName = displayName;
  }

  // Two pincode lookups — customer_delivery for destination, warehouse_pickup for origin.
  readonly serviceabilityCacheParams = ["origin", "destination"] as const;

  private async getToken(): Promise<string | null> {
    const creds = await this.getCredentials();
    return creds?.token || creds?.accessToken || process.env.SHADOWFAX_TOKEN || null;
  }

  private async authHeaders(): Promise<Record<string, string> | null> {
    const token = await this.getToken();
    if (!token) return null;
    return {
      Authorization: `Token ${token}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    };
  }

  async checkServiceability(params: ServiceabilityParams): Promise<ServiceabilityResult> {
    const destination = await this.listServiceability({
      service: "customer_delivery",
      pincodes: [params.destination],
      count: 10,
    });
    const origin = await this.listServiceability({
      service: "warehouse_pickup",
      pincodes: [params.origin],
      count: 10,
    });

    const destinationServiceable = Array.isArray(destination.data) && destination.data.length > 0;
    const originServiceable = Array.isArray(origin.data) && origin.data.length > 0;
    const serviceable = destination.success && origin.success && destinationServiceable && originServiceable;

    return {
      provider: this.slug,
      serviceable,
      codSupported: serviceable,
      forwardPickup: originServiceable,
      forwardDrop: destinationServiceable,
      rawResponse: { origin: origin.rawResponse, destination: destination.rawResponse },
    };
  }

  async listServiceability(params: {
    service: ShadowfaxService;
    page?: number;
    count?: number;
    pincodes?: Array<string | number>;
  }): Promise<{ success: boolean; data?: unknown[]; rawResponse?: unknown; error?: string }> {
    try {
      const headers = await this.authHeaders();
      if (!headers) return { success: false, error: "No Shadowfax token configured" };

      const { data } = await axios.get(externalUrls.shadowfax.serviceability, {
        params: {
          service: params.service,
          page: params.page ?? 1,
          count: params.count ?? 25,
          ...(params.pincodes?.length ? { pincodes: params.pincodes.join(",") } : {}),
        },
        headers,
        timeout: HTTP_TIMEOUT_SHORT,
      });

      return {
        success: true,
        data: Array.isArray(data) ? data : data?.data,
        rawResponse: data,
      };
    } catch (err) {
      this.log("error", `Serviceability FAILED - ${this.formatError(err)}`);
      return { success: false, error: this.formatError(err) };
    }
  }

  async generateAwbs(count: number): Promise<{ success: boolean; awbNumbers?: string[]; rawResponse?: unknown; error?: string }> {
    try {
      const headers = await this.authHeaders();
      if (!headers) return { success: false, error: "No Shadowfax token configured" };

      const safeCount = Math.max(1, Math.min(100000, Math.floor(count)));
      const { data } = await axios.post(
        externalUrls.shadowfax.generateAwb,
        { count: safeCount },
        { headers, timeout: HTTP_TIMEOUT_MEDIUM },
      );

      const awbNumbers = Array.isArray(data?.awb_numbers) ? data.awb_numbers.map(String) : [];
      return { success: data?.message === "Success" || awbNumbers.length > 0, awbNumbers, rawResponse: data };
    } catch (err) {
      this.log("error", `AWB generation FAILED - ${this.formatError(err)}`);
      return { success: false, error: this.formatError(err) };
    }
  }

  async generateReverseAwbs(count: number): Promise<{ success: boolean; awbNumbers?: string[]; rawResponse?: unknown; error?: string }> {
    try {
      const headers = await this.authHeaders();
      if (!headers) return { success: false, error: "No Shadowfax token configured" };

      const safeCount = Math.max(1, Math.floor(count));
      const { data } = await axios.post(
        externalUrls.shadowfax.reverseGenerateAwb,
        { count: safeCount },
        { headers, timeout: HTTP_TIMEOUT_MEDIUM },
      );

      const awbNumbers = Array.isArray(data?.awb_numbers) ? data.awb_numbers.map(String) : [];
      return { success: String(data?.message).toLowerCase() === "success" || awbNumbers.length > 0, awbNumbers, rawResponse: data };
    } catch (err) {
      this.log("error", `Reverse AWB generation FAILED - ${this.formatError(err)}`);
      return { success: false, error: this.formatError(err) };
    }
  }

  private buildAddress(address: OrderCreationParams["pickup"], uniqueCode?: string) {
    return {
      name: address.contactName,
      contact: cleanPhone(address.phone),
      address_line_1: address.addressLine1,
      address_line_2: address.addressLine2 || "",
      city: address.city,
      state: address.state,
      pincode: Number(address.pincode),
      latitude: "",
      longitude: "",
      ...(uniqueCode ? { unique_code: uniqueCode } : {}),
    };
  }

  private buildDeliveryAddress(address: OrderCreationParams["delivery"], locationType?: string) {
    return {
      name: address.name,
      contact: cleanPhone(address.phone),
      address_line_1: address.addressLine1,
      address_line_2: address.addressLine2 || "",
      city: address.city,
      state: address.state,
      pincode: Number(address.pincode),
      alternate_contact: "",
      latitude: "",
      longitude: "",
      ...(locationType ? { location_type: locationType } : {}),
    };
  }

  private buildReturnAddress(params: OrderCreationParams, uniqueCode?: string) {
    const rto = params.rtoAddress;
    return {
      name: rto?.contactName || params.pickup.contactName,
      contact: cleanPhone(rto?.phone || params.pickup.phone),
      address_line_1: rto?.addressLine1 || params.pickup.addressLine1,
      address_line_2: rto?.addressLine2 || params.pickup.addressLine2 || "",
      city: rto?.city || params.pickup.city,
      state: rto?.state || params.pickup.state,
      pincode: Number(rto?.pincode || params.pickup.pincode),
      email: params.delivery.email || "",
      latitude: "",
      longitude: "",
      ...(uniqueCode ? { unique_code: uniqueCode } : {}),
    };
  }

  buildOrderPayload(params: OrderCreationParams, orderType: ShadowfaxOrderType = "marketplace") {
    const meta = params.metaData || {};
    const sellerGstin = String(meta.sellerGstin || meta.seller_gstin || params.companyGst || "");
    const pickupCode = String(meta.shadowfaxPickupCode || meta.pickupLocationName || meta.warehouseName || "");
    const rtoCode = String(meta.shadowfaxRtoCode || pickupCode || "");
    const invoice = params.invoices?.[0];
    const paymentMode = params.paymentType === "cod" ? "COD" : "Prepaid";
    const volumetricWeight = volumetricWeightGrams(params.length, params.breadth, params.height);

    return {
      order_type: orderType,
      order_details: {
        client_order_id: params.orderId,
        ...(meta.awbNumber ? { awb_number: String(meta.awbNumber) } : {}),
        actual_weight: Math.max(1, Math.round(params.weight)),
        volumetric_weight: volumetricWeight,
        product_value: params.products.reduce((sum, p) => sum + p.unitPrice * p.quantity, 0) || params.orderAmount,
        payment_mode: paymentMode,
        cod_amount: params.paymentType === "cod" ? params.codAmount : 0,
        promised_delivery_date: meta.promisedDeliveryDate || null,
        total_amount: params.orderAmount,
        eway_bill: invoice?.ebn || meta.ewayBill || "",
        gstin_number: sellerGstin,
        order_service: String(meta.shadowfaxOrderService || "regular"),
      },
      customer_details: this.buildDeliveryAddress(
        params.delivery,
        orderType === "warehouse" ? String(meta.shadowfaxLocationType || "residential") : undefined,
      ),
      pickup_details: this.buildAddress(params.pickup, pickupCode),
      [orderType === "marketplace" ? "rts_details" : "rto_details"]: this.buildReturnAddress(params, rtoCode),
      product_details: params.products.map((product, index) => ({
        hsn_code: product.hsn || "",
        invoice_no: invoice?.invoiceNumber || params.orderId,
        sku_name: product.name,
        sku_id: String(meta[`skuId${index + 1}`] || `SKU-${index + 1}`),
        category: String(meta.category || "General"),
        price: product.unitPrice,
        seller_details: {
          seller_name: params.pickup.contactName,
          seller_address: [params.pickup.addressLine1, params.pickup.addressLine2].filter(Boolean).join(", "),
          seller_state: params.pickup.state,
          gstin_number: sellerGstin,
        },
        taxes: {
          cgst: 0,
          sgst: 0,
          igst: 0,
          total_tax: 0,
        },
        additional_details: {
          requires_extra_care: String(meta.requiresExtraCare || "False"),
          type_extra_care: String(meta.typeExtraCare || ""),
          quantity: product.quantity,
        },
      })),
    };
  }

  buildReversePickupPayload(params: OrderCreationParams) {
    const meta = params.metaData || {};
    const invoice = params.invoices?.[0];
    const returnAddress = this.buildReturnAddress(params, String(meta.shadowfaxRtoCode || meta.pickupLocationName || meta.warehouseName || ""));
    const pickupAddress = params.delivery;
    const sellerGstin = String(meta.sellerGstin || meta.seller_gstin || params.companyGst || "");
    const volumetricWeight = volumetricWeightGrams(params.length, params.breadth, params.height);

    return {
      ...(meta.shadowfaxClientRequestId ? { client_request_id: String(meta.shadowfaxClientRequestId) } : {}),
      client_order_number: params.orderId,
      warehouse_name: String(meta.warehouseName || meta.pickupLocationName || returnAddress.name || "SearchCraft Warehouse"),
      warehouse_address: [returnAddress.address_line_1, returnAddress.address_line_2].filter(Boolean).join(", "),
      destination_pincode: returnAddress.pincode,
      ...(returnAddress.unique_code ? { unique_code: returnAddress.unique_code } : {}),
      total_amount: params.orderAmount,
      price: params.products.reduce((sum, p) => sum + p.unitPrice * p.quantity, 0) || params.orderAmount,
      eway_bill: invoice?.ebn || meta.ewayBill || "",
      pickup_type: String(meta.shadowfaxPickupType || meta.pickupType || "regular").toLowerCase(),
      address_attributes: {
        address_line: [pickupAddress.addressLine1, pickupAddress.addressLine2].filter(Boolean).join(", "),
        city: pickupAddress.city,
        state: pickupAddress.state,
        country: pickupAddress.country || "India",
        pincode: Number(pickupAddress.pincode),
        name: pickupAddress.name,
        phone_number: cleanPhone(pickupAddress.phone),
        alternate_contact: cleanPhone(String(meta.alternateContact || pickupAddress.phone)),
        sms_contact: cleanPhone(String(meta.smsContact || pickupAddress.phone)),
        latitude: String(meta.pickupLatitude || ""),
        longitude: String(meta.pickupLongitude || ""),
        location_accuracy: String(meta.locationAccuracy || "L"),
        location_type: String(meta.shadowfaxLocationType || "residential"),
      },
      weight_details: {
        actual_weight: Math.max(1, Math.round(params.weight)),
        volumetric_weight: volumetricWeight,
      },
      skus_attributes: params.products.map((product, index) => ({
        name: product.name,
        client_sku_id: String(meta[`skuId${index + 1}`] || `SKU-${index + 1}`),
        price: product.unitPrice,
        brand: String(meta[`brand${index + 1}`] || meta.brand || ""),
        category: String(meta.category || "General"),
        return_reason: String(meta.returnReason || "Reverse pickup"),
        qc_required: String(meta.qcRequired ?? "false"),
        qc_rules: Array.isArray(meta.qcRules) ? meta.qcRules : [],
        seller_details: {
          regd_name: params.pickup.contactName,
          regd_address: [params.pickup.addressLine1, params.pickup.addressLine2].filter(Boolean).join(", "),
          state: params.pickup.state,
          gstin: sellerGstin,
        },
        taxes: {
          cgst_amount: 0,
          sgst_amount: 0,
          igst_amount: product.taxRate ? (product.unitPrice * product.quantity * product.taxRate) / 100 : 0,
          total_tax_amount: product.taxRate ? (product.unitPrice * product.quantity * product.taxRate) / 100 : 0,
        },
        hsn_code: product.hsn || "",
        invoice_id: invoice?.invoiceNumber || params.orderId,
        additional_details: {
          quantity: product.quantity,
          quantity_value: product.quantity,
          quantity_unit: String(meta.quantityUnit || "EA"),
        },
      })),
    };
  }

  async createShadowfaxOrder(
    payload: Record<string, unknown>,
  ): Promise<{ success: boolean; awb?: string; providerOrderId?: string; rawResponse?: unknown; error?: string }> {
    try {
      const headers = await this.authHeaders();
      if (!headers) return { success: false, error: "No Shadowfax token configured" };

      const { data } = await axios.post(externalUrls.shadowfax.createOrder, payload, {
        params: { format: "json" },
        headers,
        timeout: HTTP_TIMEOUT_MEDIUM,
      });

      const responseData = data?.data ?? data;
      const awb = responseData?.awb_number || data?.awb_number;
      const providerOrderId = responseData?.id || responseData?.client_order_id || awb;
      const success = data?.message === "Success" || Boolean(awb);
      return {
        success,
        ...(awb ? { awb: String(awb) } : {}),
        ...(providerOrderId ? { providerOrderId: String(providerOrderId) } : {}),
        rawResponse: data,
        ...(success ? {} : { error: providerMessage(data, "Shadowfax order creation failed") }),
      };
    } catch (err) {
      this.log("error", `Order creation FAILED - ${this.formatError(err)}`);
      return { success: false, error: this.formatError(err) };
    }
  }

  async createReversePickup(
    payload: Record<string, unknown>,
  ): Promise<{ success: boolean; awb?: string; providerOrderId?: string; rawResponse?: unknown; error?: string }> {
    try {
      const headers = await this.authHeaders();
      if (!headers) return { success: false, error: "No Shadowfax token configured" };

      const { data } = await axios.post(externalUrls.shadowfax.createReversePickup, payload, {
        headers,
        timeout: HTTP_TIMEOUT_MEDIUM,
      });

      const awb = data?.client_request_id || data?.AWB || data?.awb_number;
      const providerOrderId = data?.client_order_number || awb;
      const success = String(data?.message).toLowerCase() === "success" || Boolean(awb);
      return {
        success,
        ...(awb ? { awb: String(awb) } : {}),
        ...(providerOrderId ? { providerOrderId: String(providerOrderId) } : {}),
        rawResponse: data,
        ...(success ? {} : { error: data?.errors || data?.message || "Shadowfax reverse pickup creation failed" }),
      };
    } catch (err) {
      this.log("error", `Reverse pickup creation FAILED - ${this.formatError(err)}`);
      return { success: false, error: this.formatError(err) };
    }
  }

  async createOrder(params: OrderCreationParams): Promise<OrderCreationResult> {
    if (params.shipmentFlow === "reverse") {
      const result = await this.createReversePickup(this.buildReversePickupPayload(params));
      return {
        success: result.success,
        provider: this.slug,
        ...(result.awb ? { awb: result.awb } : {}),
        ...(result.providerOrderId ? { providerOrderId: result.providerOrderId } : {}),
        ...(result.error ? { error: result.error } : {}),
        rawResponse: result.rawResponse,
      };
    }

    const orderType = params.metaData?.shadowfaxOrderType === "warehouse" ? "warehouse" : "marketplace";
    const result = await this.createShadowfaxOrder(this.buildOrderPayload(params, orderType));
    return {
      success: result.success,
      provider: this.slug,
      ...(result.awb ? { awb: result.awb } : {}),
      ...(result.providerOrderId ? { providerOrderId: result.providerOrderId } : {}),
      ...(result.error ? { error: result.error } : {}),
      rawResponse: result.rawResponse,
    };
  }

  async trackOrder(awb: string): Promise<Record<string, unknown> | null> {
    if (/^R/i.test(awb)) {
      return this.trackReversePickup(awb);
    }

    try {
      const headers = await this.authHeaders();
      if (!headers) return null;

      const { data } = await axios.get(`${externalUrls.shadowfax.tracking}/${awb}/track/`, {
        headers,
        timeout: HTTP_TIMEOUT_MEDIUM,
      });
      return data;
    } catch (err) {
      this.log("error", `Tracking FAILED for ${awb} - ${this.formatError(err)}`);
      return null;
    }
  }

  async trackReversePickup(awb: string): Promise<Record<string, unknown> | null> {
    try {
      const headers = await this.authHeaders();
      if (!headers) return null;

      const { data } = await axios.get(`${externalUrls.shadowfax.reverseTracking}/${awb}`, {
        headers,
        timeout: HTTP_TIMEOUT_MEDIUM,
      });
      return data;
    } catch (err) {
      this.log("error", `Reverse tracking FAILED for ${awb} - ${this.formatError(err)}`);
      return null;
    }
  }

  async bulkTrack(awbNumbers: string[]): Promise<{ success: boolean; rawResponse?: unknown; error?: string }> {
    try {
      const headers = await this.authHeaders();
      if (!headers) return { success: false, error: "No Shadowfax token configured" };

      const awbs = [...new Set(awbNumbers.map(String).filter(Boolean))].slice(0, 50);
      const { data } = await axios.post(
        externalUrls.shadowfax.bulkTracking,
        { awb_numbers: awbs },
        { headers, timeout: HTTP_TIMEOUT_MEDIUM },
      );
      return { success: data?.message === "Success" || Array.isArray(data?.data), rawResponse: data };
    } catch (err) {
      this.log("error", `Bulk tracking FAILED - ${this.formatError(err)}`);
      return { success: false, error: this.formatError(err) };
    }
  }

  async bulkTrackReversePickups(awbNumbers: string[]): Promise<{ success: boolean; rawResponse?: unknown; error?: string }> {
    try {
      const headers = await this.authHeaders();
      if (!headers) return { success: false, error: "No Shadowfax token configured" };

      const requestIds = [...new Set(awbNumbers.map(String).filter(Boolean))].slice(0, 50);
      const { data } = await axios.post(
        externalUrls.shadowfax.reverseBulkTracking,
        { request_ids: requestIds },
        { headers, timeout: HTTP_TIMEOUT_MEDIUM },
      );
      return { success: Boolean(data), rawResponse: data };
    } catch (err) {
      this.log("error", `Reverse bulk tracking FAILED - ${this.formatError(err)}`);
      return { success: false, error: this.formatError(err) };
    }
  }

  async updateOrder(params: Record<string, unknown>): Promise<{ success: boolean; rawResponse?: unknown; error?: string }> {
    try {
      const headers = await this.authHeaders();
      if (!headers) return { success: false, error: "No Shadowfax token configured" };

      const { data } = await axios.post(externalUrls.shadowfax.updateOrder, params, {
        headers,
        timeout: HTTP_TIMEOUT_MEDIUM,
      });
      return { success: data?.message === "Request accepted." || data?.message === "Success", rawResponse: data };
    } catch (err) {
      this.log("error", `Order update FAILED - ${this.formatError(err)}`);
      return { success: false, error: this.formatError(err) };
    }
  }

  async updateReverseOrder(params: Record<string, unknown>): Promise<{ success: boolean; rawResponse?: unknown; error?: string }> {
    try {
      const headers = await this.authHeaders();
      if (!headers) return { success: false, error: "No Shadowfax token configured" };

      const { data } = await axios.post(externalUrls.shadowfax.updateReverseOrder, params, {
        headers,
        timeout: HTTP_TIMEOUT_MEDIUM,
      });
      return { success: data?.message === "Request accepted.", rawResponse: data };
    } catch (err) {
      this.log("error", `Reverse order update FAILED - ${this.formatError(err)}`);
      return { success: false, error: this.formatError(err) };
    }
  }

  async updateReverseQc(params: {
    awbNumber: string;
    qcFlag: boolean;
    skuId?: string;
  }): Promise<{ success: boolean; rawResponse?: unknown; error?: string }> {
    try {
      const headers = await this.authHeaders();
      if (!headers) return { success: false, error: "No Shadowfax token configured" };

      const { data } = await axios.put(
        externalUrls.shadowfax.updateReverseQc,
        {
          awb_number: params.awbNumber,
          qc_flag: params.qcFlag,
          ...(params.skuId ? { sku_id: params.skuId } : {}),
        },
        { headers, timeout: HTTP_TIMEOUT_MEDIUM },
      );
      const responseCode = Number(data?.responseCode);
      return {
        success: responseCode === 200 || data?.responseMsg === "QC flags are updated",
        rawResponse: data,
        ...(responseCode === 200 ? {} : { error: data?.responseMsg || "Shadowfax reverse QC update failed" }),
      };
    } catch (err) {
      this.log("error", `Reverse QC update FAILED - ${this.formatError(err)}`);
      return { success: false, error: this.formatError(err) };
    }
  }

  async ndrAction(
    awb: string,
    params: {
      action: string;
      rescheduledDate?: string;
      instructions?: string;
    },
  ): Promise<{ success: boolean; error?: string }> {
    const actionMap: Record<string, string> = {
      reattempt: "Re-Attempt",
      reschedule: "Re-Attempt",
      rto: "RTS",
    };
    const sfAction = actionMap[params.action.toLowerCase()];
    if (!sfAction) {
      return { success: false, error: `Shadowfax does not support NDR action "${params.action}"` };
    }

    const payload: Record<string, unknown> = { awb_number: awb, action: sfAction };
    if (params.rescheduledDate && sfAction === "Re-Attempt") {
      payload.re_attempt_date = params.rescheduledDate;
    }
    if (params.instructions) payload.remarks = params.instructions;

    const result = await this.updateOrder(payload);
    if (!result.success) {
      return { success: false, error: result.error || "Shadowfax rejected this NDR action" };
    }
    return { success: true };
  }

  async cancelOrder(awb: string): Promise<{ success: boolean; pending?: boolean; message?: string; error?: string }> {
    if (/^R/i.test(awb)) {
      const reverseResult = await this.cancelReversePickup({
        requestId: awb,
        cancelRemarks: "Request cancelled by client",
      });
      return {
        success: reverseResult.success,
        message: reverseResult.message,
        error: reverseResult.error,
      };
    }

    const result = await this.cancelShadowfaxOrder({
      requestId: awb,
      cancelRemarks: "Request cancelled by client",
    });
    return {
      success: result.success,
      pending: result.pending,
      message: result.message,
      error: result.error,
    };
  }

  async cancelShadowfaxOrder(params: {
    requestId: string;
    cancelRemarks: string;
  }): Promise<{ success: boolean; pending?: boolean; message?: string; rawResponse?: unknown; error?: string }> {
    try {
      const headers = await this.authHeaders();
      if (!headers) return { success: false, error: "No Shadowfax token configured" };

      const { data } = await axios.post(
        externalUrls.shadowfax.cancelOrder,
        { request_id: params.requestId, cancel_remarks: params.cancelRemarks },
        { headers, timeout: HTTP_TIMEOUT_MEDIUM },
      );
      const responseCode = Number(data?.responseCode);
      const message = data?.responseMsg || data?.message || "Shadowfax cancellation response received";
      this.log("info", `Cancellation response AWB=${params.requestId} code=${responseCode} message=${message}`);
      return {
        success: responseCode === 200 || responseCode === 304,
        pending: responseCode === 304,
        message,
        rawResponse: data,
        ...(responseCode === 200 || responseCode === 304 ? {} : { error: data?.responseMsg || "Shadowfax cancellation failed" }),
      };
    } catch (err) {
      this.log("error", `Cancellation FAILED - ${this.formatError(err)}`);
      return { success: false, error: this.formatError(err) };
    }
  }

  async cancelReversePickup(params: {
    requestId: string;
    cancelRemarks: string;
  }): Promise<{ success: boolean; message?: string; rawResponse?: unknown; error?: string }> {
    try {
      const headers = await this.authHeaders();
      if (!headers) return { success: false, error: "No Shadowfax token configured" };

      const { data } = await axios.post(
        externalUrls.shadowfax.cancelReversePickup,
        { request_id: params.requestId, cancel_remarks: params.cancelRemarks },
        { headers, timeout: HTTP_TIMEOUT_MEDIUM },
      );
      const responseCode = Number(data?.responseCode);
      const message = data?.responseMsg || data?.message || "Shadowfax reverse cancellation response received";
      this.log("info", `Reverse cancellation response AWB=${params.requestId} code=${responseCode} message=${message}`);
      return {
        success: responseCode === 200,
        message,
        rawResponse: data,
        ...(responseCode === 200 ? {} : { error: data?.responseMsg || data?.message || "Shadowfax reverse cancellation failed" }),
      };
    } catch (err) {
      this.log("error", `Reverse cancellation FAILED - ${this.formatError(err)}`);
      return { success: false, error: this.formatError(err) };
    }
  }

  async createEscalation(params: {
    awbNumber: string;
    issueCategory: number;
  }): Promise<{ success: boolean; rawResponse?: unknown; error?: string }> {
    try {
      const headers = await this.authHeaders();
      if (!headers) return { success: false, error: "No Shadowfax token configured" };

      const { data } = await axios.post(
        externalUrls.shadowfax.escalation,
        { awb_number: params.awbNumber, issue_category: params.issueCategory },
        { headers, timeout: HTTP_TIMEOUT_MEDIUM },
      );
      return { success: data?.status === "SUCCESS" || data?.message === "Issue received", rawResponse: data };
    } catch (err) {
      this.log("error", `Escalation FAILED - ${this.formatError(err)}`);
      return { success: false, error: this.formatError(err) };
    }
  }

  async getPodDetails(awbNumbers: string[]): Promise<{ success: boolean; rawResponse?: unknown; error?: string }> {
    try {
      const headers = await this.authHeaders();
      if (!headers) return { success: false, error: "No Shadowfax token configured" };

      const awbs = [...new Set(awbNumbers.map(String).filter(Boolean))].slice(0, 100);
      const { data } = await axios.post(
        externalUrls.shadowfax.podDetails,
        { awb_numbers: awbs },
        { headers, timeout: HTTP_TIMEOUT_MEDIUM },
      );
      return { success: data?.message === "Success" || Boolean(data?.pod_details), rawResponse: data };
    } catch (err) {
      this.log("error", `POD details FAILED - ${this.formatError(err)}`);
      return { success: false, error: this.formatError(err) };
    }
  }

  async generateQrCode(params: {
    awbNumber: string;
    gstin: string;
    invoiceNumber: string;
    invoiceDate: string;
    amount: number;
    taxableValue: number;
    gstPercentage: number;
    gst: number;
    cgst: number;
    sgst: number;
    igst: number;
    cess?: number;
  }): Promise<{ success: boolean; qrCodeString?: string; transactionId?: string; rawResponse?: unknown; error?: string }> {
    try {
      const headers = await this.authHeaders();
      if (!headers) return { success: false, error: "No Shadowfax token configured" };

      const { data } = await axios.post(
        externalUrls.shadowfax.qrCode,
        {
          awb_number: params.awbNumber,
          gstin: params.gstin,
          invoice_number: params.invoiceNumber,
          invoice_date: params.invoiceDate,
          amount: asNumber(params.amount),
          taxableValue: asNumber(params.taxableValue),
          gstPercentage: asNumber(params.gstPercentage),
          gst: asNumber(params.gst),
          cgst: asNumber(params.cgst),
          sgst: asNumber(params.sgst),
          igst: asNumber(params.igst),
          cess: asNumber(params.cess ?? 0),
        },
        { headers, timeout: HTTP_TIMEOUT_MEDIUM },
      );

      return {
        success: data?.message === "success" || Boolean(data?.qr_details?.qr_code_string),
        qrCodeString: data?.qr_details?.qr_code_string,
        transactionId: data?.qr_details?.transaction_id,
        rawResponse: data,
      };
    } catch (err) {
      this.log("error", `QR generation FAILED - ${this.formatError(err)}`);
      return { success: false, error: this.formatError(err) };
    }
  }
}
