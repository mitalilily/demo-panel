import crypto from "crypto";
import axios from "axios";
import { HTTP_TIMEOUT_SHORT } from "../config/constants.js";
import { Webhook, type WebhookEventType } from "../models/Webhook.js";
import { WebhookDelivery } from "../models/WebhookDelivery.js";
import logger from "../config/logger.js";
import { generateWebhookDeliveryId } from "./idGenerator.js";

const TAG = "[Webhook]";
const MAX_ATTEMPTS = 3;
const RETRY_DELAYS_MS = [0, 30_000, 120_000]; // immediate, 30s, 2min

/**
 * Sign a payload with the webhook secret using HMAC-SHA256.
 */
function signPayload(payload: string, secret: string): string {
  return crypto.createHmac("sha256", secret).update(payload).digest("hex");
}

/**
 * Dispatch a webhook event to all matching webhooks for a user.
 * This is fire-and-forget — errors are logged but don't bubble up.
 */
export async function dispatchWebhookEvent(
  userId: string,
  event: WebhookEventType,
  payload: Record<string, unknown>,
): Promise<void> {
  try {
    const webhooks = await Webhook.find({
      userId,
      isActive: true,
      events: event,
    }).lean();

    if (webhooks.length === 0) {
      logger.debug(`${TAG} No webhooks registered for ${event} (userId: ${userId})`);
      return;
    }

    logger.debug(`${TAG} Dispatching ${event} to ${webhooks.length} webhook(s) for userId: ${userId}`);

    const deliveryPromises = webhooks.map((webhook) =>
      deliverWebhook(webhook._id.toString(), userId, webhook.url, webhook.secret, event, payload),
    );

    // Fire all in parallel, don't await — this is non-blocking
    Promise.allSettled(deliveryPromises).then((results) => {
      const failed = results.filter((r) => r.status === "rejected").length;
      if (failed > 0) {
        logger.warn(`${TAG} ${failed}/${webhooks.length} webhook deliveries failed for ${event}`);
      }
    });
  } catch (err) {
    logger.error(`${TAG} Failed to dispatch ${event} — ${(err as Error).message}`);
  }
}

/**
 * Deliver a single webhook event to a URL with retry logic.
 */
async function deliverWebhook(
  webhookId: string,
  userId: string,
  url: string,
  secret: string,
  event: WebhookEventType,
  payload: Record<string, unknown>,
): Promise<void> {
  const delivery = await WebhookDelivery.create({
    webhookId,
    userId,
    webhookDeliveryNumber: await generateWebhookDeliveryId(),
    event,
    url,
    payload,
    status: "pending",
    attempts: 0,
  });

  await attemptDelivery(delivery._id.toString(), url, secret, event, payload, 0);
}

/**
 * Attempt to deliver a webhook. Retries with exponential backoff on failure.
 */
async function attemptDelivery(
  deliveryId: string,
  url: string,
  secret: string,
  event: WebhookEventType,
  payload: Record<string, unknown>,
  attempt: number,
): Promise<void> {
  const payloadStr = JSON.stringify(payload);
  const signature = signPayload(payloadStr, secret);

  try {
    const response = await axios.post(url, payload, {
      headers: {
        "Content-Type": "application/json",
        "X-Webhook-Event": event,
        "X-Webhook-Signature": signature,
        "X-Webhook-Timestamp": new Date().toISOString(),
      },
      timeout: HTTP_TIMEOUT_SHORT,
      validateStatus: () => true, // Don't throw on non-2xx
    });

    const isSuccess = response.status >= 200 && response.status < 300;
    const responseBody = typeof response.data === "string"
      ? response.data.slice(0, 500)
      : JSON.stringify(response.data).slice(0, 500);

    await WebhookDelivery.updateOne(
      { _id: deliveryId },
      {
        $set: {
          responseStatus: response.status,
          responseBody,
          attempts: attempt + 1,
          status: isSuccess ? "success" : attempt + 1 >= MAX_ATTEMPTS ? "failed" : "pending",
          ...(isSuccess || attempt + 1 >= MAX_ATTEMPTS
            ? {}
            : { nextRetryAt: new Date(Date.now() + RETRY_DELAYS_MS[attempt + 1]) }),
        },
      },
    );

    if (isSuccess) {
      logger.debug(`${TAG} Delivered ${event} to ${url} — HTTP ${response.status}`);
    } else if (attempt + 1 < MAX_ATTEMPTS) {
      logger.warn(`${TAG} Delivery failed (attempt ${attempt + 1}/${MAX_ATTEMPTS}) — HTTP ${response.status}, retrying in ${RETRY_DELAYS_MS[attempt + 1] / 1000}s`);
      // Schedule retry
      setTimeout(
        () => attemptDelivery(deliveryId, url, secret, event, payload, attempt + 1),
        RETRY_DELAYS_MS[attempt + 1],
      );
    } else {
      logger.error(`${TAG} Delivery FAILED after ${MAX_ATTEMPTS} attempts — ${url} — HTTP ${response.status}`);
    }
  } catch (err) {
    const errorMsg = (err as Error).message;
    await WebhookDelivery.updateOne(
      { _id: deliveryId },
      {
        $set: {
          attempts: attempt + 1,
          error: errorMsg,
          status: attempt + 1 >= MAX_ATTEMPTS ? "failed" : "pending",
          ...(attempt + 1 >= MAX_ATTEMPTS
            ? {}
            : { nextRetryAt: new Date(Date.now() + RETRY_DELAYS_MS[attempt + 1]) }),
        },
      },
    );

    if (attempt + 1 < MAX_ATTEMPTS) {
      logger.warn(`${TAG} Delivery error (attempt ${attempt + 1}/${MAX_ATTEMPTS}) — ${errorMsg}, retrying`);
      setTimeout(
        () => attemptDelivery(deliveryId, url, secret, event, payload, attempt + 1),
        RETRY_DELAYS_MS[attempt + 1],
      );
    } else {
      logger.error(`${TAG} Delivery FAILED after ${MAX_ATTEMPTS} attempts — ${url} — ${errorMsg}`);
    }
  }
}
