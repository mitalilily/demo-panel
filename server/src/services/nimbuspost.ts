import { ServiceProvider } from "../models/ServiceProvider.js";
import { AppError } from "../utils/AppError.js";
import { axios } from "./providers/BaseProvider.js";
import type { AxiosRequestConfig, AxiosResponse } from "axios";

export type NimbusHttpMethod = "GET" | "POST" | "PATCH" | "DELETE";

export interface NimbusOperation {
  operationId: string;
  method: NimbusHttpMethod;
  path: string;
}

/** Every operation published in api-1.json, kept explicit to prevent arbitrary proxying. */
export const NIMBUSPOST_OPERATIONS: NimbusOperation[] = [
  ["createOrder", "POST", "/v2/orders"], ["listOrders", "GET", "/v2/orders"],
  ["getOrder", "GET", "/v2/orders/{orderId}"], ["cancelOrder", "POST", "/v2/orders/{orderId}/cancel"],
  ["setOrderQc", "PATCH", "/v2/orders/{orderId}/qc"], ["getOrderQc", "GET", "/v2/orders/{orderId}/qc"],
  ["createShipment", "POST", "/v2/shipments"], ["bookShipment", "POST", "/v2/shipments/book"],
  ["cancelShipmentByAwb", "POST", "/v2/shipments/cancel"], ["requestPickup", "POST", "/v2/shipments/pickup"],
  ["generateLabels", "POST", "/v2/shipments/labels"], ["trackByAwb", "GET", "/v2/tracking/{awb}"],
  ["bulkTracking", "POST", "/v2/tracking/bulk"], ["checkServiceability", "POST", "/v2/serviceability"],
  ["listCouriers", "GET", "/v2/couriers"], ["generateManifest", "POST", "/v2/manifests"],
  ["listNdr", "GET", "/v2/ndr"], ["submitNdrAction", "POST", "/v2/ndr/{awb}/action"],
  ["listWarehouses", "GET", "/v2/warehouses"], ["findOrCreateWarehouse", "POST", "/v2/warehouses"],
  ["sendWarehouseOtp", "POST", "/v2/warehouses/otp/send"], ["verifyWarehouseOtp", "POST", "/v2/warehouses/otp/verify"],
  ["createWebhook", "POST", "/v2/webhooks"], ["listWebhooks", "GET", "/v2/webhooks"],
  ["getWebhook", "GET", "/v2/webhooks/{id}"], ["updateWebhook", "PATCH", "/v2/webhooks/{id}"],
  ["deleteWebhook", "DELETE", "/v2/webhooks/{id}"], ["listWebhookDeliveries", "GET", "/v2/webhooks/{id}/deliveries"],
  ["testWebhook", "POST", "/v2/webhooks/{id}/test"], ["cancelOrders", "POST", "/v2/orders/cancel"],
  ["trackOrder", "GET", "/v2/tracking/order/{orderId}"], ["createPincodeExport", "POST", "/v2/serviceability/pincode-exports"],
  ["getPincodeExport", "GET", "/v2/serviceability/pincode-exports/{exportId}"], ["getWalletBalance", "GET", "/v2/wallet/balance"],
  ["getShippingCharges", "GET", "/v2/shipments/charges"], ["updateOrderEwayBill", "PATCH", "/v2/orders/{orderId}/eway-bill"],
  ["updateShipmentEwayBill", "POST", "/v2/shipments/eway-bill"],
].map(([operationId, method, path]) => ({ operationId, method: method as NimbusHttpMethod, path }));

function matches(template: string, actual: string): boolean {
  const expected = template.split("/").filter(Boolean);
  const received = actual.split("/").filter(Boolean);
  return expected.length === received.length && expected.every((part, index) => part.startsWith("{") || part === received[index]);
}

export function findNimbusOperation(method: string, path: string): NimbusOperation | undefined {
  const normalizedMethod = method.toUpperCase() as NimbusHttpMethod;
  return NIMBUSPOST_OPERATIONS.find((operation) => operation.method === normalizedMethod && matches(operation.path, path));
}

export class NimbusPostClient {
  private async credentials(): Promise<{ key: string; secret: string; baseUrl: string }> {
    const provider = await ServiceProvider.findOne({ serviceProvider: "nimbuspost", isEnabled: true, status: "active" })
      .select("credentials.b2c.values")
      .lean();
    const values = provider?.credentials?.b2c?.values ?? {};
    const key = String(values.apiKey || process.env.NIMBUSPOST_API_KEY || "").trim();
    const secret = String(values.apiSecret || process.env.NIMBUSPOST_API_SECRET || "").trim();
    if (!key || !secret) throw new AppError(400, "NimbusPost API credentials are not configured");
    return {
      key,
      secret,
      baseUrl: (process.env.NIMBUSPOST_BASE_URL || "https://api-v2.nimbuspost.com").replace(/\/$/, ""),
    };
  }

  async request(method: NimbusHttpMethod, path: string, query: Record<string, unknown> = {}, body?: unknown): Promise<AxiosResponse> {
    const operation = findNimbusOperation(method, path);
    if (!operation) throw new AppError(404, `NimbusPost operation is not supported: ${method} ${path}`);
    const creds = await this.credentials();
    const config: AxiosRequestConfig = {
      method,
      baseURL: creds.baseUrl,
      url: path,
      params: query,
      data: body,
      headers: {
        "x-api-key": creds.key,
        "x-api-secret": creds.secret,
        Accept: "application/json",
        ...(method === "GET" || method === "DELETE" ? {} : { "Content-Type": "application/json" }),
      },
      timeout: 30_000,
      validateStatus: () => true,
    };
    return axios.request(config);
  }
}
