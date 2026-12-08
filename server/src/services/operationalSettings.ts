import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from "node:crypto";
import { OperationalSetting } from "../models/AdminOperations.js";
import { ORDER_STATUSES } from "../models/Order.js";
import { courierStatusMap } from "../config/courierStatusMap.js";
import { AppError } from "../utils/AppError.js";
import { bool, cleanText, positiveNumber } from "./adminOperations.js";

export const labelKeys = [
  "showLogo",
  "hideCustomerMobile",
  "hideCustomerOrderBarcode",
  "hideGstNumber",
  "hidePickupAddress",
  "hideRtoAddress",
  "hideRtoName",
  "hidePickupMobile",
  "hideRtoMobile",
  "hidePickupName",
  "hideHsn",
  "hideSku",
  "hideQty",
  "hideTotalAmount",
  "hideOrderAmount",
  "hideProduct",
];
export const settingDefaults: Record<string, any> = {
  general: {
    companyName: "SearchCraft",
    email: "",
    phone: "",
    address: "",
    website: "",
    gstin: "",
  },
  labels: Object.fromEntries(labelKeys.map((key) => [key, key === "showLogo"])),
  dimensions: { rows: [] },
  status_mapping: { providers: {} },
  whatsapp: {
    enabled: false,
    phoneNumberId: "",
    apiVersion: "v22.0",
    templates: [],
  },
  recharge: {
    bankName: "",
    accountName: "",
    accountNumber: "",
    ifsc: "",
    upiId: "",
    instructions: "",
  },
};
const originalMaps = structuredClone(courierStatusMap);
export async function loadStatusOverrides() {
  for (const key of Object.keys(courierStatusMap)) delete courierStatusMap[key];
  Object.assign(courierStatusMap, structuredClone(originalMaps));
  const saved = await OperationalSetting.findOne({
    kind: "status_mapping",
  }).lean();
  for (const [provider, overrides] of Object.entries(
    saved?.value?.providers || {},
  ))
    courierStatusMap[provider] = {
      ...courierStatusMap[provider],
      ...(overrides as any),
    };
}
function cipherKey() {
  const secret =
    process.env.SETTINGS_ENCRYPTION_KEY ||
    process.env.JWT_ACCESS_SECRET ||
    process.env.JWT_SECRET;
  if (!secret)
    throw new AppError(
      503,
      "A server encryption key is required before storing credentials",
    );
  return createHash("sha256").update(secret).digest();
}
export function encryptSettingSecret(value: string) {
  const iv = randomBytes(12),
    cipher = createCipheriv("aes-256-gcm", cipherKey(), iv);
  const encrypted = Buffer.concat([
    cipher.update(value, "utf8"),
    cipher.final(),
  ]);
  return [
    iv.toString("base64"),
    cipher.getAuthTag().toString("base64"),
    encrypted.toString("base64"),
  ].join(".");
}
export function decryptSettingSecret(value?: string) {
  if (!value) return "";
  const [iv, tag, payload] = value
    .split(".")
    .map((part) => Buffer.from(part, "base64"));
  const decipher = createDecipheriv("aes-256-gcm", cipherKey(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(payload), decipher.final()]).toString(
    "utf8",
  );
}
export async function readSetting(kind: string, includeSecret = false) {
  if (!Object.hasOwn(settingDefaults, kind))
    throw new AppError(404, "Unknown settings section");
  const saved = await OperationalSetting.findOne({ kind }).lean();
  const value = { ...settingDefaults[kind], ...saved?.value };
  if (kind === "whatsapp" && !includeSecret) {
    value.hasToken = Boolean(
      value.encryptedToken || process.env.META_WHATSAPP_TOKEN,
    );
    delete value.encryptedToken;
  }
  return {
    value,
    revision: saved?.revision ?? 0,
    ...(kind === "status_mapping"
      ? { effective: courierStatusMap, statuses: ORDER_STATUSES }
      : {}),
  };
}
export async function validateSetting(kind: string, input: any) {
  if (!input || typeof input !== "object" || Array.isArray(input))
    throw new AppError(400, "Settings must be an object");
  if (kind === "general" || kind === "recharge") {
    const result = Object.fromEntries(
      Object.keys(settingDefaults[kind]).map((key) => [
        key,
        cleanText(
          input[key],
          key,
          key === "companyName",
          key === "address" || key === "instructions" ? 2000 : 250,
        ),
      ]),
    );
    if (result.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(result.email))
      throw new AppError(400, "Invalid email");
    if (result.website && !/^https:\/\/[^\s]+$/.test(result.website))
      throw new AppError(400, "Website must be an HTTPS URL");
    return result;
  }
  if (kind === "labels")
    return Object.fromEntries(
      labelKeys.map((key) => [key, bool(input[key], key === "showLogo")]),
    );
  if (kind === "dimensions") {
    if (!Array.isArray(input.rows) || input.rows.length > 100)
      throw new AppError(400, "Provide up to 100 package presets");
    return {
      rows: input.rows.map((row: any) => ({
        name: cleanText(row.name, "Preset name", true, 100),
        length: positiveNumber(row.length, "Length", 0.1, 1000),
        breadth: positiveNumber(row.breadth, "Breadth", 0.1, 1000),
        height: positiveNumber(row.height, "Height", 0.1, 1000),
        weight: positiveNumber(row.weight, "Weight (grams)", 1, 1000000),
      })),
    };
  }
  if (kind === "status_mapping") {
    if (
      !input.providers ||
      typeof input.providers !== "object" ||
      Array.isArray(input.providers)
    )
      throw new AppError(400, "Provider mappings are required");
    const providers: Record<string, Record<string, string>> = {};
    for (const [provider, statuses] of Object.entries(input.providers)) {
      if (
        !/^[a-z0-9_]{2,60}$/.test(provider) ||
        ["__proto__", "prototype", "constructor"].includes(provider) ||
        !statuses ||
        typeof statuses !== "object" ||
        Array.isArray(statuses)
      )
        throw new AppError(400, "Invalid provider mapping");
      providers[provider] = {};
      if (Object.keys(statuses).length > 300)
        throw new AppError(400, "Too many statuses");
      for (const [external, internal] of Object.entries(statuses)) {
        if (
          !external.trim() ||
          external.length > 150 ||
          ["__proto__", "constructor", "prototype"].includes(external) ||
          !ORDER_STATUSES.includes(internal as any)
        )
          throw new AppError(400, "Invalid status mapping");
        providers[provider][external] = internal as string;
      }
    }
    return { providers };
  }
  if (kind === "whatsapp") {
    const prior = await readSetting(kind, true);
    const phoneNumberId = cleanText(
      input.phoneNumberId,
      "Phone number ID",
      false,
      40,
    );
    const apiVersion = cleanText(
      input.apiVersion || "v22.0",
      "API version",
      true,
      20,
    );
    if (
      (phoneNumberId && !/^\d+$/.test(phoneNumberId)) ||
      !/^v\d+\.\d+$/.test(apiVersion)
    )
      throw new AppError(400, "Invalid Meta API settings");
    if (!Array.isArray(input.templates) || input.templates.length > 100)
      throw new AppError(400, "Invalid templates");
    const templates = input.templates.map((row: any) => ({
      event: cleanText(row.event, "Event", true, 100),
      name: cleanText(row.name, "Template name", true, 150),
      language: cleanText(row.language || "en", "Language", true, 20),
    }));
    let encryptedToken = prior.value.encryptedToken;
    if (input.clearToken === true) encryptedToken = undefined;
    if (input.token)
      encryptedToken = encryptSettingSecret(
        cleanText(input.token, "Access token", true, 5000),
      );
    return {
      enabled: bool(input.enabled, false),
      phoneNumberId,
      apiVersion,
      templates,
      ...(encryptedToken ? { encryptedToken } : {}),
    };
  }
  throw new AppError(404, "Unknown settings section");
}
