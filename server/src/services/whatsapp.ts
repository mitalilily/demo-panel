import logger from "../config/logger.js";
import { readSetting, decryptSettingSecret } from "./operationalSettings.js";

/**
 * WhatsApp adapter — Meta Cloud API (free tier: 1,000 conversations/month).
 *
 * Env vars:
 *   META_WHATSAPP_TOKEN     — permanent access token from Meta Business
 *   META_WHATSAPP_PHONE_ID  — phone number ID from the WhatsApp Business config
 *
 * If env vars are missing, the service logs a warning and no-ops — other channels still work.
 *
 * For production "free-form" messages outside the 24h window, Meta requires pre-approved
 * templates. For transactional OTPs / alerts, register templates in Meta Business Manager
 * and pass `templateName` + `templateParams`. Otherwise, `body` is used as a free-form text
 * (only valid within a 24h customer-initiated window).
 */
const TAG = "[WhatsApp]";
const API_BASE = "https://graph.facebook.com/v19.0";

export interface WhatsAppMessage {
  to: string; // E.164 phone, e.g. 919876543210 (no +)
  body: string;
  /** Optional template name for outside-24h messages. */
  templateName?: string;
  templateParams?: string[];
  language?: string;
}

function normalizePhone(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.length === 10) return `91${digits}`; // default IN
  return digits;
}

export async function sendWhatsApp(msg: WhatsAppMessage): Promise<boolean> {
  const configured = await readSetting("whatsapp", true);
  if (configured.revision && !configured.value.enabled) return false;
  const token = configured.value.encryptedToken ? decryptSettingSecret(configured.value.encryptedToken) : process.env.META_WHATSAPP_TOKEN;
  const phoneId = configured.value.phoneNumberId || process.env.META_WHATSAPP_PHONE_ID;

  if (!token || !phoneId) {
    logger.warn(`${TAG} META_WHATSAPP_TOKEN/PHONE_ID not set — skipping send to ${msg.to}`);
    return false;
  }

  const to = normalizePhone(msg.to);

  const payload = msg.templateName
    ? {
        messaging_product: "whatsapp",
        to,
        type: "template",
        template: {
          name: msg.templateName,
          language: { code: msg.language || "en" },
          components: msg.templateParams?.length
            ? [
                {
                  type: "body",
                  parameters: msg.templateParams.map((text) => ({ type: "text", text })),
                },
              ]
            : undefined,
        },
      }
    : {
        messaging_product: "whatsapp",
        to,
        type: "text",
        text: { preview_url: false, body: msg.body },
      };

  try {
    const apiBase = configured.value.apiVersion ? `https://graph.facebook.com/${configured.value.apiVersion}` : API_BASE;
    const res = await fetch(`${apiBase}/${phoneId}/messages`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const body = await res.text();
      logger.error(`${TAG} Send failed (${res.status}) to=${to}: ${body.slice(0, 300)}`);
      return false;
    }
    logger.info(`${TAG} Sent to ${to}`);
    return true;
  } catch (err) {
    logger.error(`${TAG} Error sending to ${to}: ${(err as Error).message}`);
    return false;
  }
}
