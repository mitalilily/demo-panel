import axios from "axios";
import { APPYFLOW_BASE_URL, getAppyflowKeySecret } from "../config/gst.js";
import { regex } from "../config/regex.js";
import { AppError } from "../utils/AppError.js";

type RequestMethod = "GET" | "POST";

export interface GstTaxpayerInfo {
  gstin?: string;
  sts?: string;
  lgnm?: string;
  tradeNam?: string;
  ctb?: string;
  rgdt?: string;
  cxdt?: string;
  dty?: string;
  lstupdt?: string;
  pradr?: unknown;
  adadr?: unknown[];
  [key: string]: unknown;
}

export interface GstVerificationResponse {
  error?: boolean;
  message?: string;
  taxpayerInfo?: GstTaxpayerInfo;
  filing?: unknown[];
  compliance?: unknown;
  [key: string]: unknown;
}

export interface GstVerificationSummary {
  gstin: string;
  status: "verified";
  legalName?: string;
  tradeName?: string;
  taxpayerStatus: string;
  verifiedAt: string;
}

interface FilingDetailsResponse {
  error?: boolean;
  message?: string;
  EFiledlist?: unknown[];
  [key: string]: unknown;
}

interface FilingFrequencyResponse {
  error?: boolean;
  message?: string;
  response?: unknown[];
  [key: string]: unknown;
}

interface HsnCodeResponse {
  error?: boolean;
  message?: string;
  hsn_code?: string;
  type?: "HSN" | "SAC" | string;
  rate?: string;
  [key: string]: unknown;
}

function requireKeySecret(): string {
  const keySecret = getAppyflowKeySecret();
  if (!keySecret) {
    throw new AppError(503, "GST verification is not configured. Set APPYFLOW_KEY_SECRET.");
  }
  return keySecret;
}

function normalizeGstin(gstNo: string): string {
  const normalized = gstNo.trim().toUpperCase();
  if (!regex.gstin.test(normalized)) {
    throw new AppError(400, "Invalid GSTIN format");
  }
  return normalized;
}

function normalizeFinancialYear(year: string): string {
  const normalized = year.trim();
  if (!/^\d{4}-\d{2}$/.test(normalized)) {
    throw new AppError(400, "Financial year must use YYYY-YY format");
  }
  return normalized;
}

function normalizeHsnCode(hsnCode: string): string {
  const normalized = hsnCode.trim();
  if (!/^\d{4,8}$/.test(normalized)) {
    throw new AppError(400, "HSN/SAC code must be 4 to 8 digits");
  }
  return normalized;
}

async function appyflowRequest<T>(
  path: string,
  params: Record<string, string>,
  method: RequestMethod = "GET",
): Promise<T> {
  const keySecret = requireKeySecret();
  const payload = { key_secret: keySecret, ...params };
  const url = `${APPYFLOW_BASE_URL}${path}`;

  try {
    const response = method === "POST"
      ? await axios.post<T>(url, payload, { timeout: 15000 })
      : await axios.get<T>(url, { params: payload, timeout: 15000 });

    return response.data;
  } catch (error) {
    if (axios.isAxiosError(error)) {
      const providerMessage = error.response?.data && typeof error.response.data === "object"
        ? String((error.response.data as { message?: unknown; error?: unknown }).message
          || (error.response.data as { error?: unknown }).error
          || "")
        : "";
      const status = error.response?.status;
      throw new AppError(
        status && status >= 400 && status < 500 ? 400 : 502,
        providerMessage || "GST verification service is temporarily unavailable",
      );
    }
    throw error;
  }
}

export async function verifyGst(
  gstNo: string,
  method: RequestMethod = "GET",
): Promise<GstVerificationResponse> {
  return appyflowRequest<GstVerificationResponse>(
    "/verifyGST",
    { gstNo: normalizeGstin(gstNo) },
    method,
  );
}

export async function getGstFilingDetails(
  gstNo: string,
  year: string,
  method: RequestMethod = "GET",
): Promise<FilingDetailsResponse> {
  return appyflowRequest<FilingDetailsResponse>(
    "/GST/filing-details",
    { gstNo: normalizeGstin(gstNo), year: normalizeFinancialYear(year) },
    method,
  );
}

export async function getGstFilingFrequency(
  gstNo: string,
  year: string,
  method: RequestMethod = "GET",
): Promise<FilingFrequencyResponse> {
  return appyflowRequest<FilingFrequencyResponse>(
    "/GST/filing-frequency",
    { gstNo: normalizeGstin(gstNo), year: normalizeFinancialYear(year) },
    method,
  );
}

export async function getHsnCodeDetails(
  hsnCode: string,
  method: RequestMethod = "GET",
): Promise<HsnCodeResponse> {
  return appyflowRequest<HsnCodeResponse>(
    "/hsn_code_details",
    { hsn_code: normalizeHsnCode(hsnCode) },
    method,
  );
}

export function assertActiveGstVerification(
  gstNo: string,
  result: GstVerificationResponse,
): GstTaxpayerInfo {
  if (result.error) {
    throw new AppError(400, result.message || "GST verification failed");
  }

  const taxpayerInfo = result.taxpayerInfo;
  if (!taxpayerInfo?.gstin) {
    throw new AppError(400, "GST verification failed: taxpayer information was not returned");
  }

  if (taxpayerInfo.gstin.toUpperCase() !== normalizeGstin(gstNo)) {
    throw new AppError(400, "GST verification failed: returned GSTIN did not match request");
  }

  if ((taxpayerInfo.sts || "").toLowerCase() !== "active") {
    throw new AppError(400, `GSTIN is not active${taxpayerInfo.sts ? `: ${taxpayerInfo.sts}` : ""}`);
  }

  return taxpayerInfo;
}

export function summarizeGstVerification(
  gstNo: string,
  result: GstVerificationResponse,
): GstVerificationSummary {
  const taxpayerInfo = assertActiveGstVerification(gstNo, result);
  return {
    gstin: normalizeGstin(gstNo),
    status: "verified",
    legalName: taxpayerInfo.lgnm?.trim() || undefined,
    tradeName: taxpayerInfo.tradeNam?.trim() || undefined,
    taxpayerStatus: taxpayerInfo.sts?.trim() || "Active",
    verifiedAt: new Date().toISOString(),
  };
}

export async function verifyActiveGst(
  gstNo: string,
  method: RequestMethod = "GET",
): Promise<{ result: GstVerificationResponse; verification: GstVerificationSummary }> {
  const result = await verifyGst(gstNo, method);
  return { result, verification: summarizeGstVerification(gstNo, result) };
}
