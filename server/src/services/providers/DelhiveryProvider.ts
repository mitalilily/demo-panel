import { BaseProvider, axios } from "./BaseProvider.js";
import type { ServiceabilityParams, ServiceabilityResult, OrderCreationParams, OrderCreationResult } from "../../types/provider.js";
import { externalUrls } from "../../config/externalUrls.js";
import { HTTP_TIMEOUT_SHORT, HTTP_TIMEOUT_MEDIUM } from "../../config/constants.js";

type DelhiveryMode = "S" | "E" | "N";
type DelhiveryProductType = "B2B" | "B2C" | "";
type DelhiveryShipmentStatus = "Delivered" | "RTO" | "DTO";

export class DelhiveryProvider extends BaseProvider {
  readonly slug: string;
  readonly displayName: string;

  constructor(slug = "delhivery", displayName = "Delhivery") {
    super();
    this.slug = slug;
    this.displayName = displayName;
  }

  // checkServiceability passes only destination + paymentType to checkPincodeServiceability.
  readonly serviceabilityCacheParams = ["destination", "paymentType"] as const;

  private async getToken(): Promise<string | null> {
    const creds = await this.getCredentials();
    return creds?.accessToken || process.env.DELHIVERY_TOKEN || null;
  }

  private authHeaders(token: string): Record<string, string> {
    return { Authorization: `Token ${token}` };
  }

  async checkServiceability(params: ServiceabilityParams): Promise<ServiceabilityResult> {
    const start = Date.now();

    try {
      const result = await this.checkPincodeServiceability({
        pincode: params.destination,
        paymentType: params.paymentType,
      });

      this.log(
        "debug",
        `Pincode ${params.destination} -> ${result.serviceable ? "SERVICEABLE" : "NOT SERVICEABLE"} (${Date.now() - start}ms)`,
      );

      return { provider: this.slug, serviceable: result.serviceable };
    } catch (err) {
      this.log("error", `Serviceability check FAILED - ${this.formatError(err)} (${Date.now() - start}ms)`);
      return { provider: this.slug, serviceable: false };
    }
  }

  async checkPincodeServiceability(params: {
    pincode: string;
    paymentType?: "prepaid" | "cod";
  }): Promise<{ success: boolean; serviceable: boolean; rawResponse?: unknown; error?: string }> {
    try {
      const token = await this.getToken();
      if (!token) return { success: false, serviceable: false, error: "No access token configured" };

      const { data } = await axios.get(externalUrls.delhivery.serviceability, {
        params: { filter_codes: params.pincode },
        headers: this.authHeaders(token),
        timeout: HTTP_TIMEOUT_SHORT,
      });

      const deliveryCodes = Array.isArray(data?.delivery_codes) ? data.delivery_codes : [];
      const postalCode = deliveryCodes[0]?.postal_code ?? deliveryCodes[0] ?? {};
      const prepaid = postalCode.pre_paid === "Y" || postalCode.pre_paid === true;
      const cod = postalCode.cod === "Y" || postalCode.cod === true;
      const serviceable = params.paymentType === "cod" ? cod : prepaid || cod || deliveryCodes.length > 0;

      return { success: true, serviceable, rawResponse: data };
    } catch (err) {
      this.log("error", `Pincode serviceability FAILED for ${params.pincode} - ${this.formatError(err)}`);
      return { success: false, serviceable: false, error: this.formatError(err) };
    }
  }

  async checkHeavyServiceability(params: {
    pincode: string;
    productType?: "Heavy";
  }): Promise<{ success: boolean; serviceable: boolean; rawResponse?: unknown; error?: string }> {
    try {
      const token = await this.getToken();
      if (!token) return { success: false, serviceable: false, error: "No access token configured" };

      const { data } = await axios.get(externalUrls.delhivery.heavyServiceability, {
        params: { pincode: params.pincode, product_type: params.productType || "Heavy" },
        headers: { ...this.authHeaders(token), Accept: "application/json" },
        timeout: HTTP_TIMEOUT_SHORT,
      });

      const serviceable = !!(data?.success && Array.isArray(data.data) && data.data[0]?.center);
      return { success: true, serviceable, rawResponse: data };
    } catch (err) {
      this.log("error", `Heavy serviceability FAILED for ${params.pincode} - ${this.formatError(err)}`);
      return { success: false, serviceable: false, error: this.formatError(err) };
    }
  }

  async getExpectedTat(params: {
    originPin: string;
    destinationPin: string;
    mot?: DelhiveryMode;
    pdt?: DelhiveryProductType;
    expectedPickupDate?: string;
  }): Promise<{ success: boolean; tatDays?: number; expectedDeliveryDate?: string; rawResponse?: unknown; error?: string }> {
    try {
      const token = await this.getToken();
      if (!token) return { success: false, error: "No access token configured" };

      const { data } = await axios.get(externalUrls.delhivery.expectedTat, {
        params: {
          origin_pin: params.originPin,
          destination_pin: params.destinationPin,
          mot: params.mot || "S",
          ...(params.pdt !== undefined ? { pdt: params.pdt } : {}),
          ...(params.expectedPickupDate ? { expected_pickup_date: params.expectedPickupDate } : {}),
        },
        headers: {
          ...this.authHeaders(token),
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        timeout: HTTP_TIMEOUT_SHORT,
      });

      const raw = Array.isArray(data) ? data[0] : data;
      return {
        success: true,
        tatDays: raw?.tat || raw?.tat_days || raw?.expected_tat || raw?.data?.tat,
        expectedDeliveryDate: raw?.expected_delivery_date || raw?.edd || raw?.data?.expected_delivery_date,
        rawResponse: data,
      };
    } catch (err) {
      this.log("error", `Expected TAT FAILED - ${this.formatError(err)}`);
      return { success: false, error: this.formatError(err) };
    }
  }

  async fetchWaybill(): Promise<{ success: boolean; waybill?: string; rawResponse?: unknown; error?: string }> {
    try {
      const token = await this.getToken();
      if (!token) return { success: false, error: "No access token configured" };

      const { data } = await axios.get(externalUrls.delhivery.fetchWaybill, {
        params: { token },
        headers: { Accept: "application/json" },
        timeout: HTTP_TIMEOUT_MEDIUM,
      });

      const waybill =
        (typeof data === "string" ? data : undefined) ||
        data?.waybill ||
        data?.wbn ||
        data?.awb ||
        data?.data?.waybill;

      if (!waybill) return { success: false, error: "No waybill returned by Delhivery", rawResponse: data };
      return { success: true, waybill: String(waybill), rawResponse: data };
    } catch (err) {
      this.log("error", `fetchWaybill FAILED - ${this.formatError(err)}`);
      return { success: false, error: this.formatError(err) };
    }
  }

  async fetchBulkWaybills(params: {
    count: number;
  }): Promise<{ success: boolean; waybills?: string[]; rawResponse?: unknown; error?: string }> {
    try {
      const token = await this.getToken();
      if (!token) return { success: false, error: "No access token configured" };

      const count = Math.max(1, Math.min(10000, Math.floor(params.count)));
      const { data } = await axios.get(externalUrls.delhivery.bulkWaybill, {
        params: { token, count },
        headers: { Accept: "application/json" },
        timeout: HTTP_TIMEOUT_MEDIUM,
      });

      const rawWaybills = Array.isArray(data)
        ? data
        : data?.waybills || data?.wbns || data?.data || data?.waybill;
      const waybills = Array.isArray(rawWaybills)
        ? rawWaybills.map((item) => String(item)).filter(Boolean)
        : typeof rawWaybills === "string"
          ? rawWaybills.split(/[,\s]+/).filter(Boolean)
          : [];

      if (waybills.length === 0) {
        return { success: false, error: "No bulk waybills returned by Delhivery", rawResponse: data };
      }

      return { success: true, waybills, rawResponse: data };
    } catch (err) {
      this.log("error", `fetchBulkWaybills FAILED - ${this.formatError(err)}`);
      return { success: false, error: this.formatError(err) };
    }
  }

  async registerPickupAddress(params: {
    name: string;
    phone: string;
    email: string;
    address: string;
    pin: string;
    city: string;
    state: string;
    country?: string;
    registeredName?: string;
    returnAddress?: string;
    returnPin?: string;
    returnCity?: string;
    returnState?: string;
    returnCountry?: string;
  }): Promise<{ success: boolean; facilityId?: string; rawResponse?: unknown; error?: string }> {
    try {
      const token = await this.getToken();
      if (!token) return { success: false, error: "No access token configured" };

      const returnAddress = params.returnAddress ?? params.address;
      const returnPin = params.returnPin ?? params.pin;
      const returnCity = params.returnCity ?? params.city;
      const returnState = params.returnState ?? params.state;
      const returnCountry = params.returnCountry ?? params.country ?? "India";

      const payload = {
        name: params.name,
        registered_name: params.registeredName || process.env.DELHIVERY_REGISTERED_NAME || params.name,
        phone: params.phone.replace(/\D/g, "").slice(-10),
        email: params.email,
        address: params.address,
        pin: params.pin,
        city: params.city,
        state: params.state,
        country: params.country ?? "India",
        return_address: returnAddress,
        return_pin: returnPin,
        return_city: returnCity,
        return_state: returnState,
        return_country: returnCountry,
      };

      const { data } = await axios.post(externalUrls.delhivery.createWarehouse, payload, {
        headers: {
          ...this.authHeaders(token),
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        timeout: HTTP_TIMEOUT_MEDIUM,
      });

      const facilityId = data?.facility_id ?? data?.id ?? data?.client_warehouse_uuid;
      if (data && !data.error) {
        this.log("info", `Pickup address "${params.name}" registered on Delhivery`);
        return { success: true, facilityId, rawResponse: data };
      }

      const errorMsg = data?.error ?? data?.message ?? "Registration failed";
      this.log("warn", `Pickup address registration failed - ${errorMsg}`);
      return { success: false, error: errorMsg, rawResponse: data };
    } catch (err) {
      this.log("error", `registerPickupAddress FAILED - ${this.formatError(err)}`);
      return { success: false, error: this.formatError(err) };
    }
  }

  async listWarehouses(): Promise<{ success: boolean; warehouses?: { name: string; city?: string; pin?: string }[]; error?: string }> {
    try {
      const token = await this.getToken();
      if (!token) return { success: false, error: "No access token configured" };

      const { data } = await axios.get(externalUrls.delhivery.listWarehouses, {
        headers: { ...this.authHeaders(token), Accept: "application/json" },
        timeout: 10000,
      });

      // Response is typically { client_warehouse_list: [...] } or an array directly
      const raw: unknown[] = Array.isArray(data)
        ? data
        : Array.isArray(data?.client_warehouse_list)
          ? data.client_warehouse_list
          : [];

      const warehouses = raw
        .map((w: any) => ({
          name: String(w?.name || w?.registered_name || ""),
          city: w?.city ? String(w.city) : undefined,
          pin: w?.pin ? String(w.pin) : undefined,
        }))
        .filter((w) => w.name);

      return { success: true, warehouses };
    } catch (err) {
      this.log("error", `listWarehouses FAILED - ${this.formatError(err)}`);
      return { success: false, error: this.formatError(err) };
    }
  }

  async editPickupAddress(params: {
    name: string;
    phone?: string;
    address?: string;
    pin?: string;
  }): Promise<{ success: boolean; rawResponse?: unknown; error?: string }> {
    try {
      const token = await this.getToken();
      if (!token) return { success: false, error: "No access token configured" };

      const payload: Record<string, string> = { name: params.name };
      if (params.phone) payload.phone = params.phone.replace(/\D/g, "").slice(-10);
      if (params.address) payload.address = params.address;
      if (params.pin) payload.pin = params.pin;

      const { data } = await axios.post(externalUrls.delhivery.editWarehouse, payload, {
        headers: {
          ...this.authHeaders(token),
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        timeout: HTTP_TIMEOUT_MEDIUM,
      });

      if (data?.error) return { success: false, error: data.error, rawResponse: data };
      return { success: true, rawResponse: data };
    } catch (err) {
      this.log("error", `editPickupAddress FAILED - ${this.formatError(err)}`);
      return { success: false, error: this.formatError(err) };
    }
  }

  async trackOrder(
    awb: string,
    options: { refIds?: string | string[] } = {},
  ): Promise<Record<string, unknown> | null> {
    try {
      const token = await this.getToken();
      if (!token) return null;

      const { data } = await axios.get(externalUrls.delhivery.tracking, {
        params: {
          waybill: awb,
          ref_ids: Array.isArray(options.refIds) ? options.refIds.join(",") : options.refIds || "",
        },
        headers: {
          ...this.authHeaders(token),
          "Content-Type": "application/json",
        },
        timeout: HTTP_TIMEOUT_MEDIUM,
      });

      return (data ?? null) as Record<string, unknown> | null;
    } catch (err) {
      this.log("error", `Track FAILED for AWB=${awb} - ${this.formatError(err)}`);
      return null;
    }
  }

  async trackOrders(params: {
    waybills?: string[];
    refIds?: string[];
  }): Promise<{ success: boolean; rawResponse?: unknown; error?: string }> {
    try {
      const token = await this.getToken();
      if (!token) return { success: false, error: "No access token configured" };

      const waybills = (params.waybills || []).map((item) => item.trim()).filter(Boolean);
      const refIds = (params.refIds || []).map((item) => item.trim()).filter(Boolean);
      if (waybills.length === 0 && refIds.length === 0) {
        return { success: false, error: "At least one waybill or refId is required" };
      }
      if (waybills.length > 50) {
        return { success: false, error: "Delhivery tracking supports up to 50 waybills per request" };
      }

      const { data } = await axios.get(externalUrls.delhivery.tracking, {
        params: {
          waybill: waybills.join(","),
          ref_ids: refIds.join(","),
        },
        headers: {
          ...this.authHeaders(token),
          "Content-Type": "application/json",
        },
        timeout: HTTP_TIMEOUT_MEDIUM,
      });

      return { success: true, rawResponse: data };
    } catch (err) {
      this.log("error", `Bulk tracking FAILED - ${this.formatError(err)}`);
      return { success: false, error: this.formatError(err) };
    }
  }

  async getPackingSlip(
    waybills: string | string[],
    options: { pdf?: boolean; pdfSize?: "A4" | "4R" } = {},
  ): Promise<{
    success: boolean;
    rawResponse?: unknown;
    error?: string;
  }> {
    try {
      const token = await this.getToken();
      if (!token) return { success: false, error: "No access token configured" };

      const wbns = Array.isArray(waybills) ? waybills.join(",") : waybills;
      const { data } = await axios.get(externalUrls.delhivery.packingSlip, {
        params: {
          wbns,
          ...(options.pdf !== undefined ? { pdf: options.pdf ? "true" : "false" } : {}),
          ...(options.pdfSize ? { pdf_size: options.pdfSize } : {}),
        },
        headers: {
          ...this.authHeaders(token),
          "Content-Type": "application/json",
        },
        timeout: HTTP_TIMEOUT_MEDIUM,
      });

      return { success: true, rawResponse: data };
    } catch (err) {
      this.log("error", `Packing slip FAILED - ${this.formatError(err)}`);
      return { success: false, error: this.formatError(err) };
    }
  }

  async calculateInvoiceCharges(params: {
    originPin: string;
    destinationPin: string;
    weightGrams: number;
    mode?: Exclude<DelhiveryMode, "N">;
    shipmentStatus?: DelhiveryShipmentStatus;
    paymentType?: "Pre-paid" | "COD" | "Pickup" | "prepaid" | "cod" | string;
    length?: number;
    breadth?: number;
    height?: number;
    packageType?: "box" | "flyer" | string;
  }): Promise<{ success: boolean; rawResponse?: unknown; error?: string }> {
    try {
      const token = await this.getToken();
      if (!token) return { success: false, error: "No access token configured" };

      const { data } = await axios.get(externalUrls.delhivery.invoiceCharges, {
        params: {
          md: params.mode || "S",
          ss: params.shipmentStatus || "Delivered",
          pt:
            params.paymentType === "prepaid"
              ? "Pre-paid"
              : params.paymentType === "cod"
                ? "COD"
                : params.paymentType || "Pre-paid",
          cgm: Math.max(1, Math.round(params.weightGrams)),
          o_pin: params.originPin,
          d_pin: params.destinationPin,
          ...(params.length !== undefined ? { l: Math.round(params.length) } : {}),
          ...(params.breadth !== undefined ? { b: Math.round(params.breadth) } : {}),
          ...(params.height !== undefined ? { h: Math.round(params.height) } : {}),
          ...(params.packageType ? { ipkg_type: params.packageType } : {}),
        },
        headers: {
          ...this.authHeaders(token),
          "Content-Type": "application/json",
        },
        timeout: HTTP_TIMEOUT_MEDIUM,
      });

      return { success: true, rawResponse: data };
    } catch (err) {
      this.log("error", `Invoice charges FAILED - ${this.formatError(err)}`);
      return { success: false, error: this.formatError(err) };
    }
  }

  async editOrder(
    awb: string,
    updates: {
      name?: string;
      phone?: string;
      address?: string;
      codAmount?: number;
      weightGrams?: number;
      length?: number;
      breadth?: number;
      height?: number;
      productDetails?: string;
      paymentMode?: "COD" | "Pre-paid" | "Prepaid" | string;
    },
  ): Promise<{ success: boolean; rawResponse?: unknown; error?: string }> {
    try {
      const token = await this.getToken();
      if (!token) return { success: false, error: "No access token configured" };

      const payload: Record<string, unknown> = { waybill: awb };
      if (updates.name) payload.name = updates.name;
      if (updates.phone) payload.phone = updates.phone;
      if (updates.address) payload.add = updates.address;
      if (updates.codAmount !== undefined) payload.cod = updates.codAmount;
      if (updates.weightGrams !== undefined) payload.gm = updates.weightGrams;
      if (updates.length !== undefined) payload.shipment_length = updates.length;
      if (updates.breadth !== undefined) payload.shipment_width = updates.breadth;
      if (updates.height !== undefined) payload.shipment_height = updates.height;
      if (updates.productDetails) payload.products_desc = updates.productDetails;
      if (updates.paymentMode) payload.pt = updates.paymentMode === "Prepaid" ? "Pre-paid" : updates.paymentMode;

      const { data } = await axios.post(externalUrls.delhivery.editOrder, payload, {
        headers: {
          ...this.authHeaders(token),
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        timeout: HTTP_TIMEOUT_MEDIUM,
      });

      if (data?.status === false || data?.error) {
        return {
          success: false,
          error: data?.error || data?.message || data?.rmk || "Order edit rejected by Delhivery",
          rawResponse: data,
        };
      }

      return { success: true, rawResponse: data };
    } catch (err) {
      this.log("error", `Edit FAILED for AWB=${awb} - ${this.formatError(err)}`);
      return { success: false, error: this.formatError(err) };
    }
  }

  async updateEwaybill(
    awb: string,
    params: { invoiceNumber: string; ewaybillNumber: string },
  ): Promise<{ success: boolean; rawResponse?: unknown; error?: string }> {
    try {
      const token = await this.getToken();
      if (!token) return { success: false, error: "No access token configured" };

      const endpoint = `${externalUrls.delhivery.ewaybill}/${encodeURIComponent(awb)}/`;
      const { data } = await axios.put(
        endpoint,
        {
          data: [
            {
              dcn: params.invoiceNumber,
              ewbn: params.ewaybillNumber,
            },
          ],
        },
        {
          headers: {
            ...this.authHeaders(token),
            "Content-Type": "application/json",
          },
          timeout: HTTP_TIMEOUT_MEDIUM,
        },
      );

      if (data?.success === false || data?.error) {
        return {
          success: false,
          error: data?.error || data?.message || data?.rmk || "E-waybill update rejected by Delhivery",
          rawResponse: data,
        };
      }

      return { success: true, rawResponse: data };
    } catch (err) {
      this.log("error", `E-waybill update FAILED for AWB=${awb} - ${this.formatError(err)}`);
      return { success: false, error: this.formatError(err) };
    }
  }

  async cancelOrder(awb: string): Promise<{ success: boolean; error?: string }> {
    try {
      const token = await this.getToken();
      if (!token) return { success: false, error: "No access token configured" };

      const { data } = await axios.post(
        externalUrls.delhivery.editOrder,
        { waybill: awb, cancellation: "true" },
        {
          headers: {
            ...this.authHeaders(token),
            Accept: "application/json",
            "Content-Type": "application/json",
          },
          timeout: HTTP_TIMEOUT_MEDIUM,
        },
      );

      if (data?.status === false || data?.error) {
        const errorMsg = data?.error || data?.message || data?.rmk || "Cancellation rejected by Delhivery";
        this.log("warn", `Delhivery rejected cancel for AWB=${awb} - ${errorMsg}`);
        return { success: false, error: errorMsg };
      }

      this.log("info", `Order cancelled on Delhivery - AWB: ${awb}`);
      return { success: true };
    } catch (err) {
      this.log("error", `Cancel FAILED for AWB=${awb} - ${this.formatError(err)}`);
      return { success: false, error: this.formatError(err) };
    }
  }

  async ndrAction(
    awb: string,
    params: { action: string; rescheduledDate?: string; instructions?: string },
  ): Promise<{ success: boolean; uplId?: string; rawResponse?: unknown; error?: string }> {
    try {
      const token = await this.getToken();
      if (!token) return { success: false, error: "No access token configured" };

      const actionMap: Record<string, "RE-ATTEMPT" | "PICKUP_RESCHEDULE"> = {
        reattempt: "RE-ATTEMPT",
        "RE-ATTEMPT": "RE-ATTEMPT",
        reschedule: "PICKUP_RESCHEDULE",
        pickup_reschedule: "PICKUP_RESCHEDULE",
        PICKUP_RESCHEDULE: "PICKUP_RESCHEDULE",
      };
      const act = actionMap[params.action];
      if (!act) {
        return {
          success: false,
          error: "Delhivery B2C NDR action must be RE-ATTEMPT or PICKUP_RESCHEDULE",
        };
      }

      const entry: Record<string, string> = { waybill: awb, act };
      if (params.rescheduledDate) {
        const [y, m, d] = params.rescheduledDate.split("-");
        entry.comm = `Re-attempt requested for ${d}/${m}/${y}`;
      }
      if (params.instructions) entry.comm = params.instructions;

      const formData = `format=json&data=${encodeURIComponent(JSON.stringify([entry]))}`;

      const { data } = await axios.post(externalUrls.delhivery.ndrAction, formData, {
        headers: {
          ...this.authHeaders(token),
          Accept: "application/json",
          "Content-Type": "application/x-www-form-urlencoded",
        },
        timeout: HTTP_TIMEOUT_MEDIUM,
      });

      if (data?.success === false || data?.error) {
        const errorMsg = data?.rmk || data?.error || data?.message || "Delhivery rejected NDR action";
        this.log("warn", `Delhivery rejected NDR action "${act}" for AWB=${awb} - ${errorMsg}`);
        return { success: false, error: errorMsg };
      }

      this.log("info", `NDR action "${act}" taken for AWB=${awb}`);
      return {
        success: true,
        uplId: data?.upl_id || data?.request_id || data?.data?.upl_id || data?.data?.request_id,
        rawResponse: data,
      };
    } catch (err) {
      this.log("error", `NDR action FAILED for AWB=${awb} - ${this.formatError(err)}`);
      return { success: false, error: this.formatError(err) };
    }
  }

  async getNdrStatus(
    uplId: string,
    options: { verbose?: boolean } = {},
  ): Promise<{ success: boolean; rawResponse?: unknown; error?: string }> {
    try {
      const token = await this.getToken();
      if (!token) return { success: false, error: "No access token configured" };

      const endpoint = `${externalUrls.delhivery.ndrStatus}/${encodeURIComponent(uplId)}`;
      const { data } = await axios.get(endpoint, {
        params: { verbose: options.verbose ?? true },
        headers: {
          ...this.authHeaders(token),
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        timeout: HTTP_TIMEOUT_MEDIUM,
      });

      return { success: true, rawResponse: data };
    } catch (err) {
      this.log("error", `NDR status lookup FAILED for UPL=${uplId} - ${this.formatError(err)}`);
      return { success: false, error: this.formatError(err) };
    }
  }

  async requestPickup(
    awb: string,
    params: { pickupDate?: string; pickupTime?: string; pickupLocation?: string; expectedPackageCount?: number },
  ): Promise<{ success: boolean; pickupId?: string; rawResponse?: unknown; error?: string }> {
    try {
      const token = await this.getToken();
      if (!token) return { success: false, error: "No access token configured" };

      const pickupDate = params.pickupDate || new Date().toISOString().split("T")[0];
      const pickupTime = params.pickupTime || "18:00:00";
      const pickupLocation = params.pickupLocation;
      if (!pickupLocation) {
        return {
          success: false,
          error: "Delhivery pickup_location must be the exact registered warehouse name",
        };
      }

      const { data } = await axios.post(
        externalUrls.delhivery.pickupRequest,
        {
          pickup_time: pickupTime,
          pickup_date: pickupDate,
          pickup_location: pickupLocation,
          expected_package_count: params.expectedPackageCount || 1,
        },
        {
          headers: {
            ...this.authHeaders(token),
            "Content-Type": "application/json",
          },
          timeout: HTTP_TIMEOUT_MEDIUM,
        },
      );

      this.log("info", `Pickup requested for AWB=${awb}`);
      return { success: true, pickupId: data?.pickup_id || data?.pr_id || data?.id, rawResponse: data };
    } catch (err) {
      this.log("error", `Pickup request FAILED for AWB=${awb} - ${this.formatError(err)}`);
      return { success: false, error: this.formatError(err) };
    }
  }

  async createOrder(params: OrderCreationParams): Promise<OrderCreationResult> {
    const start = Date.now();

    try {
      const token = await this.getToken();
      if (!token) {
        return { success: false, provider: this.slug, error: "No access token configured" };
      }

      this.log("info", `Creating order ${params.orderId} -> ${params.delivery.pincode}`);

      const productDesc = params.products.map((p) => p.name).join(", ");
      const weightGrams = Math.max(1, Math.round(params.weight));
      const meta = params.metaData || {};
      const pickupLocationName =
        String(meta.pickupLocationName || meta.warehouseName || "") ||
        params.pickup.contactName;
      const paymentMode =
        String(meta.delhiveryPaymentMode || meta.paymentMode || "") ||
        (params.paymentType === "cod" ? "COD" : "Prepaid");
      const shippingMode =
        String(meta.shippingMode || meta.delhiveryShippingMode || "") ||
        (String(meta.courierName || "").toLowerCase().includes("express") ? "Express" : "Surface");
      const addressType = String(meta.addressType || meta.delhiveryAddressType || "");
      const transportSpeed = meta.transportSpeed ? String(meta.transportSpeed) : undefined;
      const explicitWaybill = meta.waybill ? String(meta.waybill) : undefined;
      const hasMpsPackages = params.orderType === "B2C" && Array.isArray(params.packages) && params.packages.length > 1;
      const mpsWaybills = hasMpsPackages
        ? (Array.isArray(meta.waybills)
            ? (meta.waybills as unknown[]).map((item) => String(item)).filter(Boolean)
            : (await this.fetchBulkWaybills({ count: params.packages!.length })).waybills || [])
        : [];

      if (hasMpsPackages && mpsWaybills.length < params.packages!.length) {
        return {
          success: false,
          provider: this.slug,
          error: "Delhivery MPS shipment creation requires one prefetched waybill per box",
        };
      }

      const baseShipment = {
        name: params.delivery.name,
        add: [params.delivery.addressLine1, params.delivery.addressLine2].filter(Boolean).join(", "),
        pin: params.delivery.pincode,
        city: params.delivery.city,
        state: params.delivery.state,
        country: params.delivery.country || "India",
        phone: params.delivery.phone.replace(/\D/g, "").slice(-10),
        order: params.orderId,
        payment_mode: paymentMode,
        cod_amount: params.codAmount || 0,
        total_amount: params.orderAmount,
        weight: weightGrams,
        shipment_length: params.length,
        shipment_width: params.breadth,
        shipment_height: params.height,
        products_desc: productDesc,
        quantity: params.products.reduce((sum, p) => sum + p.quantity, 0),
        hsn_code: params.products.map((p) => p.hsn).filter(Boolean).join(","),
        seller_name: params.pickup.contactName,
        seller_add: [params.pickup.addressLine1, params.pickup.addressLine2].filter(Boolean).join(", "),
        seller_inv: params.invoices?.[0]?.invoiceNumber || params.orderId,
        seller_inv_date: params.invoices?.[0]?.invoiceDate || params.orderDate,
        order_date: params.orderDate || null,
        shipping_mode: shippingMode,
        address_type: addressType,
        waybill: explicitWaybill || "",
        fragile_shipment: Boolean(meta.fragileShipment),
        dangerous_good: Boolean(meta.dangerousGood),
        plastic_packaging: Boolean(meta.plasticPackaging),
        ...(transportSpeed ? { transport_speed: transportSpeed } : {}),
        ...(params.companyGst ? { seller_gst_tin: params.companyGst } : {}),
        ...(params.rtoAddress && {
          return_name: params.rtoAddress.contactName,
          return_phone: params.rtoAddress.phone.replace(/\D/g, "").slice(-10),
          return_add: [params.rtoAddress.addressLine1, params.rtoAddress.addressLine2].filter(Boolean).join(", "),
          return_address: [params.rtoAddress.addressLine1, params.rtoAddress.addressLine2].filter(Boolean).join(", "),
          return_pin: params.rtoAddress.pincode,
          return_city: params.rtoAddress.city,
          return_state: params.rtoAddress.state,
          return_country: params.rtoAddress.country || "India",
        }),
      };

      const shipments = hasMpsPackages
        ? params.packages!.map((pkg, index) => ({
            ...baseShipment,
            order: index === 0 ? params.orderId : `${params.orderId}-${pkg.boxId || index + 1}`,
            weight: Math.max(1, Math.round(pkg.weight * 1000)),
            shipment_length: pkg.length,
            shipment_width: pkg.breadth,
            shipment_height: pkg.height,
            waybill: mpsWaybills[index],
            shipment_type: "MPS",
            master_id: mpsWaybills[0],
            mps_children: String(params.packages!.length),
            mps_amount: params.paymentType === "cod" ? String(params.codAmount || params.orderAmount || 0) : "0",
          }))
        : [baseShipment];

      const payload = {
        shipments,
        pickup_location: { name: pickupLocationName },
      };

      const formData = `format=json&data=${encodeURIComponent(JSON.stringify(payload))}`;

      const { data } = await axios.post(externalUrls.delhivery.createOrder, formData, {
        headers: {
          ...this.authHeaders(token),
          Accept: "application/json",
          "Content-Type": "application/x-www-form-urlencoded",
        },
        timeout: HTTP_TIMEOUT_MEDIUM,
      });

      const pkg = data?.packages?.[0];
      if (!data?.success || !pkg?.waybill) {
        const errorMsg = pkg?.remarks?.join(", ") || data?.rmk || data?.error || data?.message || "Order creation failed";
        this.log("warn", `Order creation failed for ${params.orderId} - ${errorMsg} (${Date.now() - start}ms)`);
        return { success: false, provider: this.slug, error: errorMsg, rawResponse: data };
      }

      this.log("info", `Order ${params.orderId} created - AWB: ${pkg.waybill} (${Date.now() - start}ms)`);
      return {
        success: true,
        provider: this.slug,
        awb: pkg.waybill,
        providerOrderId: pkg.refnum || params.orderId,
        rawResponse: data,
      };
    } catch (err) {
      this.log("error", `Order creation FAILED - ${this.formatError(err)} (${Date.now() - start}ms)`);
      return { success: false, provider: this.slug, error: this.formatError(err) };
    }
  }
}
