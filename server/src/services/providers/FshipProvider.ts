import { BaseProvider, axios } from "./BaseProvider.js";
import { externalUrls } from "../../config/externalUrls.js";
import { HTTP_TIMEOUT_MEDIUM, HTTP_TIMEOUT_SHORT } from "../../config/constants.js";
import type {
  OrderCreationParams,
  OrderCreationResult,
  ServiceabilityParams,
  ServiceabilityResult,
} from "../../types/provider.js";

type FshipCourier = Record<string, unknown>;

function asString(value: unknown): string {
  if (value === null || value === undefined) return "";
  return String(value).trim();
}

function asNumber(value: unknown, fallback = 0): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function cleanPhone(phone?: string): string {
  const digits = String(phone || "").replace(/\D/g, "").slice(-10);
  return digits || "1000000000";
}

function compactAddress(...parts: Array<string | undefined>): string {
  return parts.map((p) => p?.trim()).filter(Boolean).join(", ");
}

function responseMessage(data: unknown, fallback: string): string {
  if (!data || typeof data !== "object") return fallback;
  const obj = data as Record<string, unknown>;
  const parts = [obj.message, obj.response, obj.error, obj.errors, obj.remark]
    .filter((value) => value !== undefined && value !== null && value !== "")
    .map((value) => (typeof value === "string" ? value : JSON.stringify(value)));
  return parts.length ? parts.join(" - ") : fallback;
}

function firstRecord(value: unknown): Record<string, unknown> | null {
  if (Array.isArray(value)) return firstRecord(value[0]);
  if (value && typeof value === "object") return value as Record<string, unknown>;
  return null;
}

export class FshipProvider extends BaseProvider {
  readonly slug: string;
  readonly displayName: string;

  constructor(slug = "fship", displayName = "F_BD") {
    super();
    this.slug = slug;
    this.displayName = displayName;
  }

  // checkServiceability ignores params entirely — it only verifies credentials exist.
  readonly serviceabilityCacheParams = [] as const;

  private async authHeaders(): Promise<Record<string, string> | null> {
    const creds = await this.getCredentials();
    const signature = asString(creds?.signature || creds?.securityToken || process.env.FSHIP_SIGNATURE);
    if (!signature) {
      this.log("warn", "No Fship signature configured");
      return null;
    }
    return {
      signature,
      Accept: "application/json",
      "Content-Type": "application/json",
    };
  }

  async listCouriers(): Promise<{
    success: boolean;
    couriers?: FshipCourier[];
    rawResponse?: unknown;
    error?: string;
  }> {
    try {
      const headers = await this.authHeaders();
      if (!headers) return { success: false, error: "No Fship signature configured" };

      const { data } = await axios.get(externalUrls.fship.getAllCourier, {
        headers,
        timeout: HTTP_TIMEOUT_SHORT,
      });
      const couriers =
        (Array.isArray(data) ? data : undefined) ||
        (Array.isArray(data?.data) ? data.data : undefined) ||
        (Array.isArray(data?.couriers) ? data.couriers : undefined) ||
        (Array.isArray(data?.courierList) ? data.courierList : undefined) ||
        [];

      return { success: true, couriers, rawResponse: data };
    } catch (err) {
      this.log("error", `Courier list FAILED - ${this.formatError(err)}`);
      return { success: false, error: this.formatError(err) };
    }
  }

  async addWarehouse(payload: Record<string, unknown>): Promise<{
    success: boolean;
    warehouseId?: string;
    rawResponse?: unknown;
    error?: string;
  }> {
    return this.sendWarehouseRequest(externalUrls.fship.addWarehouse, payload, "Add warehouse");
  }

  async updateWarehouse(payload: Record<string, unknown>): Promise<{
    success: boolean;
    warehouseId?: string;
    rawResponse?: unknown;
    error?: string;
  }> {
    return this.sendWarehouseRequest(externalUrls.fship.updateWarehouse, payload, "Update warehouse");
  }

  private async sendWarehouseRequest(url: string, payload: Record<string, unknown>, label: string) {
    try {
      const headers = await this.authHeaders();
      if (!headers) return { success: false, error: "No Fship signature configured" };

      const { data } = await axios.post(url, payload, { headers, timeout: HTTP_TIMEOUT_MEDIUM });
      const warehouseId = asString(data?.warehouseId || data?.data?.warehouseId || payload.warehouseId);
      const failed = data?.status === false || String(data?.status || "").toLowerCase() === "false";
      return {
        success: !failed && Boolean(warehouseId || data),
        ...(warehouseId ? { warehouseId } : {}),
        rawResponse: data,
        ...(failed ? { error: responseMessage(data, `${label} failed`) } : {}),
      };
    } catch (err) {
      this.log("error", `${label} FAILED - ${this.formatError(err)}`);
      return { success: false, error: this.formatError(err) };
    }
  }

  buildWarehousePayload(params: OrderCreationParams, address: OrderCreationParams["pickup"]) {
    const meta = params.metaData || {};
    return {
      warehouseId: asNumber(meta.fshipWarehouseId || meta.pickAddressId || meta.pick_Address_ID, 0),
      warehouseName: asString(meta.warehouseName || meta.pickupLocationName || address.contactName || "SearchCraft Warehouse"),
      contactName: address.contactName,
      addressLine1: address.addressLine1,
      addressLine2: address.addressLine2 || "",
      pincode: Number(address.pincode),
      city: address.city,
      stateId: asNumber(meta.fshipStateId || meta.stateId, 0),
      countryId: asNumber(meta.fshipCountryId || meta.countryId, 1),
      phoneNumber: cleanPhone(address.phone),
      email: asString(meta.pickupEmail || meta.email || ""),
    };
  }

  buildForwardOrderPayload(params: OrderCreationParams, pickAddressId?: string, returnAddressId?: string) {
    const meta = params.metaData || {};
    const isCod = params.paymentType === "cod";
    const pickupId = pickAddressId || asString(meta.fshipPickAddressId || meta.pick_Address_ID || meta.pickAddressId);
    const rtoId = returnAddressId || asString(meta.fshipReturnAddressId || meta.return_Address_ID || meta.returnAddressId) || pickupId;
    const invoice = params.invoices?.[0];
    const totalProductValue = params.products.reduce((sum, p) => sum + p.unitPrice * p.quantity, 0) || params.orderAmount;
    const volumetricWeightKg = (Math.max(1, params.length) * Math.max(1, params.breadth) * Math.max(1, params.height)) / 5000;

    return {
      customer_Name: params.delivery.name,
      customer_Mobile: cleanPhone(params.delivery.phone),
      customer_Emailid: params.delivery.email || "",
      customer_Address: compactAddress(params.delivery.addressLine1, params.delivery.addressLine2),
      landMark: asString(meta.landmark || meta.landMark || ""),
      customer_Address_Type: asString(meta.customerAddressType || "Home"),
      customer_PinCode: Number(params.delivery.pincode),
      customer_City: params.delivery.city,
      orderId: params.orderId,
      invoice_Number: invoice?.invoiceNumber || params.orderId,
      payment_Mode: isCod ? 1 : 2,
      express_Type: asString(meta.mode).toLowerCase() === "air" ? "air" : "surface",
      is_Ndd: Boolean(meta.isNdd || meta.is_Ndd),
      order_Amount: totalProductValue,
      tax_Amount: params.products.reduce((sum, p) => sum + (p.taxRate ? (p.unitPrice * p.quantity * p.taxRate) / 100 : 0), 0),
      extra_Charges: (params.shippingCharges || 0) + (params.codCharges || 0),
      total_Amount: params.orderAmount,
      cod_Amount: isCod ? params.codAmount || params.orderAmount : 0,
      shipment_Weight: Math.max(0.001, params.weight / 1000),
      shipment_Length: Math.max(1, params.length),
      shipment_Width: Math.max(1, params.breadth),
      shipment_Height: Math.max(1, params.height),
      volumetric_Weight: Number(volumetricWeightKg.toFixed(3)),
      latitude: asString(meta.latitude || ""),
      longitude: asString(meta.longitude || ""),
      pick_Address_ID: pickupId ? Number(pickupId) || pickupId : 0,
      return_Address_ID: rtoId ? Number(rtoId) || rtoId : 0,
      products: params.products.map((product, index) => ({
        productDetailId: asString(meta[`productDetailId${index + 1}`] || ""),
        productId: asString(meta[`productId${index + 1}`] || product.hsn || `ITEM-${index + 1}`),
        productName: product.name,
        unitPrice: product.unitPrice,
        quantity: product.quantity,
        productCategory: asString(meta.category || meta.productCategory || "General"),
        hsnCode: product.hsn || "",
        sku: asString(meta[`sku${index + 1}`] || product.hsn || `SKU-${index + 1}`),
        taxRate: product.taxRate || 0,
        productDiscount: 0,
      })),
      courierId: asString(meta.fshipCourierId || meta.courierId) || "0",
      referenceOrderId: asString(meta.referenceOrderId || params.orderId),
      orderDate: params.orderDate,
    };
  }

  async createBulkForwardOrders(payload: Record<string, unknown>[]): Promise<{
    success: boolean;
    results?: Record<string, unknown>[];
    rawResponse?: unknown;
    error?: string;
  }> {
    try {
      const headers = await this.authHeaders();
      if (!headers) return { success: false, error: "No Fship signature configured" };

      const { data } = await axios.post(externalUrls.fship.bulkForwardOrder, payload, {
        headers,
        timeout: HTTP_TIMEOUT_MEDIUM,
      });
      const results = Array.isArray(data?.orderResults)
        ? data.orderResults
        : Array.isArray(data?.data?.orderResults)
          ? data.data.orderResults
          : Array.isArray(data?.data)
            ? data.data
            : Array.isArray(data)
              ? data
              : [];
      const failed = data?.success === false || data?.status === false;
      return {
        success: !failed && (results.length > 0 || Boolean(data)),
        results,
        rawResponse: data,
        ...(failed ? { error: responseMessage(data, "Fship bulk forward order failed") } : {}),
      };
    } catch (err) {
      this.log("error", `Bulk forward order FAILED - ${this.formatError(err)}`);
      return { success: false, error: this.formatError(err) };
    }
  }

  async checkServiceability(_params: ServiceabilityParams): Promise<ServiceabilityResult> {
    const headers = await this.authHeaders();
    return {
      provider: this.slug,
      serviceable: Boolean(headers),
      codSupported: Boolean(headers),
      rawResponse: { note: "Fship serviceability endpoint was not present in supplied docs; rate cards control courier availability." },
    };
  }

  async createOrder(params: OrderCreationParams): Promise<OrderCreationResult> {
    if (params.shipmentFlow === "reverse") {
      return {
        success: false,
        provider: this.slug,
        error: "Fship reverse pickup API was not present in the supplied Fship docs",
      };
    }

    const meta = params.metaData || {};
    let pickupId = asString(meta.fshipPickAddressId || meta.pick_Address_ID || meta.pickAddressId);
    let returnId = asString(meta.fshipReturnAddressId || meta.return_Address_ID || meta.returnAddressId);

    if (!pickupId) {
      const warehouse = await this.addWarehouse(this.buildWarehousePayload(params, params.pickup));
      if (!warehouse.success || !warehouse.warehouseId) {
        return {
          success: false,
          provider: this.slug,
          error: warehouse.error || "Fship pickup warehouse id missing and warehouse creation failed",
          rawResponse: warehouse.rawResponse,
        };
      }
      pickupId = warehouse.warehouseId;
      if (!returnId) returnId = pickupId;
    }

    const payload = this.buildForwardOrderPayload(params, pickupId, returnId);
    const booked = await this.createBulkForwardOrders([payload]);
    const row = firstRecord(booked.results?.[0]) || firstRecord(booked.rawResponse);
    const rowSuccess =
      booked.success &&
      row?.success !== false &&
      String(row?.status || "true").toLowerCase() !== "false";

    const awb = asString(row?.waybill || row?.awb || row?.awbNumber || row?.awb_number);
    const providerOrderId = asString(row?.apiOrderId || row?.apiorderid || row?.orderId || row?.id || params.orderId);
    if (!rowSuccess) {
      return {
        success: false,
        provider: this.slug,
        error: responseMessage(row || booked.rawResponse, booked.error || "Fship order creation failed"),
        rawResponse: booked.rawResponse,
      };
    }

    return {
      success: true,
      provider: this.slug,
      awb: awb || `FSHIP:${providerOrderId}`,
      providerOrderId,
      rawResponse: booked.rawResponse,
    };
  }
}
