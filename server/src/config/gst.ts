export const APPYFLOW_BASE_URL =
  process.env.APPYFLOW_BASE_URL || "https://appyflow.in/api";

export function getAppyflowKeySecret(): string | undefined {
  return process.env.APPYFLOW_KEY_SECRET?.trim() || undefined;
}

export function isGstVerificationConfigured(): boolean {
  return Boolean(getAppyflowKeySecret());
}
