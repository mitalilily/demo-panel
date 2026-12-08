import crypto from "node:crypto";
import https from "node:https";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import axios from "axios";
import { Webhook, type WebhookEventType } from "../models/Webhook.js";
import { WebhookDelivery } from "../models/WebhookDelivery.js";
import { generateWebhookDeliveryId } from "./idGenerator.js";
import logger from "../config/logger.js";
import { User } from "../models/User.js";

const RETRIES = [30_000, 120_000, 600_000, 1_800_000];
export function isPublicWebhookIP(ip: string) {
  if (isIP(ip) === 4) {
    const [a, b] = ip.split(".").map(Number);
    return !(
      a === 0 ||
      a === 10 ||
      a === 127 ||
      a >= 224 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && [0, 168].includes(b)) ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 198 && [18, 19, 51].includes(b)) ||
      (a === 203 && b === 0)
    );
  }
  return (
    isIP(ip) === 6 &&
    /^[23]/.test(ip) &&
    !ip.toLowerCase().startsWith("2001:db8:")
  );
}
async function publicAgent(rawUrl: string) {
  const url = new URL(rawUrl);
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    (url.port && url.port !== "443")
  )
    throw new Error("Webhook endpoints must use public HTTPS on port 443");
  const hostname = url.hostname.replace(/^\[|\]$/g, "");
  const records = isIP(hostname)
    ? [{ address: hostname, family: isIP(hostname) }]
    : await lookup(hostname, { all: true });
  if (
    !records.length ||
    records.some((record) => !isPublicWebhookIP(record.address))
  )
    throw new Error("Private and reserved webhook destinations are blocked");
  const record = records[0];
  return new https.Agent({
    lookup: ((_host: string, options: any, callback: any) =>
      options?.all
        ? callback(null, [record])
        : callback(null, record.address, record.family)) as any,
  });
}
export async function queueWebhook(
  webhook: any,
  event: WebhookEventType,
  payload: Record<string, unknown>,
  redeliveryOf?: string,
) {
  return WebhookDelivery.create({
    webhookId: webhook._id,
    userId: webhook.userId,
    webhookDeliveryNumber: await generateWebhookDeliveryId(),
    event,
    url: webhook.url,
    payload,
    status: "pending",
    attempts: 0,
    nextRetryAt: new Date(),
    ...(redeliveryOf ? { redeliveryOf } : {}),
  });
}
export async function dispatchWebhookEvent(
  userId: string,
  event: WebhookEventType,
  payload: Record<string, unknown>,
): Promise<void> {
  if (await User.exists({ _id: userId, isDemoData: true })) return;
  try {
    for (const webhook of await Webhook.find({
      userId,
      isActive: true,
      events: event,
    }).lean())
      await queueWebhook(webhook, event, payload);
  } catch (error) {
    logger.error("[Webhook] Could not queue event", error);
  }
}
export async function deliverNextWebhook() {
  const now = new Date(),
    leaseId = crypto.randomUUID();
  const delivery = await WebhookDelivery.findOneAndUpdate(
    {
      $or: [
        {
          status: "pending",
          $or: [
            { nextRetryAt: { $lte: now } },
            { nextRetryAt: { $exists: false } },
          ],
        },
        { status: "delivering", leaseUntil: { $lt: now } },
      ],
    },
    {
      $set: {
        status: "delivering",
        leaseId,
        leaseUntil: new Date(Date.now() + 90_000),
      },
    },
    { returnDocument: "after", sort: { createdAt: 1 } },
  );
  if (!delivery) return false;
  const webhook = await Webhook.findOne({
    _id: delivery.webhookId,
    userId: delivery.userId,
    isActive: true,
  }).lean();
  if (!webhook) {
    await WebhookDelivery.updateOne(
      { _id: delivery._id, leaseId },
      {
        $set: { status: "pending", nextRetryAt: new Date(Date.now() + 60_000) },
        $unset: { leaseId: 1, leaseUntil: 1 },
      },
    );
    return true;
  }
  const started = Date.now();
  let responseStatus: number | undefined,
    responseBody = "",
    error = "";
  let agent: https.Agent | undefined;
  try {
    agent = await publicAgent(webhook.url);
    const body = JSON.stringify(delivery.payload),
      signature = crypto
        .createHmac("sha256", webhook.secret)
        .update(body)
        .digest("hex");
    const response = await axios.post(webhook.url, body, {
      httpsAgent: agent,
      proxy: false,
      maxRedirects: 0,
      timeout: 20_000,
      maxContentLength: 64 * 1024,
      headers: {
        "Content-Type": "application/json",
        "X-Webhook-Id": String(delivery._id),
        "X-Webhook-Event": delivery.event,
        "X-Webhook-Signature": signature,
        "X-Webhook-Timestamp": new Date().toISOString(),
      },
      validateStatus: () => true,
    });
    responseStatus = response.status;
    responseBody = (
      typeof response.data === "string"
        ? response.data
        : JSON.stringify(response.data) || ""
    ).slice(0, 1000);
    if (response.status < 200 || response.status >= 300)
      error = `Endpoint returned HTTP ${response.status}`;
  } catch (caught) {
    error = (caught as Error).message.slice(0, 1000);
  } finally {
    agent?.destroy();
  }
  const attempts = delivery.attempts + 1,
    success = !error,
    status = success ? "success" : attempts >= 5 ? "failed" : "pending";
  await WebhookDelivery.updateOne(
    { _id: delivery._id, leaseId },
    {
      $set: {
        status,
        attempts,
        responseStatus,
        responseBody,
        error,
        ...(status === "pending"
          ? { nextRetryAt: new Date(Date.now() + RETRIES[attempts - 1]) }
          : {}),
      },
      $push: {
        attemptHistory: {
          attempt: attempts,
          at: new Date(started),
          durationMs: Date.now() - started,
          status: responseStatus,
          error,
        },
      },
      $unset: {
        leaseId: 1,
        leaseUntil: 1,
        ...(status !== "pending" ? { nextRetryAt: 1 } : {}),
      },
    },
  );
  return true;
}
export function startWebhookWorker() {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      for (let i = 0; i < 20; i++) if (!(await deliverNextWebhook())) break;
    } catch (error) {
      logger.error("[Webhook] Queue worker failed", error);
    } finally {
      running = false;
    }
  };
  const timer = setInterval(() => void tick(), 15_000);
  timer.unref();
  void tick();
  return timer;
}
