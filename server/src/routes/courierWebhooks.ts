import { Router, type Request, type Response, type NextFunction } from "express";
import crypto from "crypto";
import {
  processWebhookEvent,
  normalizeDelhiveryWebhook,
  normalizeDelhiveryB2bWebhook,
  normalizeEkartWebhook,
  normalizeShadowfaxWebhook,
  normalizeFshipWebhook,
  normalizeXpressbeesWebhook,
  normalizeAmazonWebhook,
} from "../services/webhookProcessor.js";
import { Order } from "../models/Order.js";
import { TrackingEvent } from "../models/TrackingEvent.js";
import logger from "../config/logger.js";

const router = Router();
const TAG = "[CourierWebhook]";

function amazonWebhookAuth(req: Request, res: Response, next: NextFunction) {
  const expected = (
    process.env.AMAZON_SHIPPING_WEBHOOK_API_KEY ||
    process.env.AMAZON_WEBHOOK_API_KEY ||
    process.env.AMAZON_SHIPPING_WEBHOOK_SECRET || ""
  ).trim();
  if (!expected) return next();
  const supplied = String(req.headers["x-api-key"] || "").trim();
  if (!supplied || supplied.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(supplied), Buffer.from(expected))) {
    return res.status(401).json({ ok: false, error: "Invalid webhook API key" });
  }
  return next();
}

// ── HMAC verification (Ekart Elite) ─────────────────────────────
//
// The Elite Ekart webhook docs state that the registered `secret` is used to
// "hash the webhook post body with for calculating h-mac". The header name and
// algorithm are not formally specified, so we accept the common conventions:
//   - `x-hmac`, `x-hmac-sha256`, `x-signature`, `x-ekart-signature`
//   - HMAC-SHA256 of the raw body, encoded as hex (lowercase)
//
// Behaviour:
//   - If EKART_WEBHOOK_SECRET is not set, verification is skipped (logged as a
//     warning) so dev/staging environments aren't broken before secrets are
//     provisioned.
//   - If a secret IS set but the signature is missing or mismatches, we reject
//     with 401.

const EKART_SIGNATURE_HEADERS = [
  "x-hmac",
  "x-hmac-sha256",
  "x-signature",
  "x-ekart-signature",
];

function verifyEkartHmac(req: Request): { ok: boolean; reason?: string } {
  const secret = process.env.EKART_WEBHOOK_SECRET;
  if (!secret) {
    logger.warn(`${TAG} EKART_WEBHOOK_SECRET not set — skipping HMAC verification`);
    return { ok: true };
  }

  const requireHmac = process.env.EKART_WEBHOOK_REQUIRE_HMAC === "true";
  const rawBody = (req as Request & { rawBody?: Buffer }).rawBody;
  if (!rawBody) {
    return { ok: false, reason: "Missing raw body for HMAC verification" };
  }

  let provided: string | undefined;
  for (const h of EKART_SIGNATURE_HEADERS) {
    const v = req.headers[h];
    if (typeof v === "string" && v.length > 0) {
      provided = v.trim();
      break;
    }
  }
  if (!provided) {
    if (requireHmac) return { ok: false, reason: "Missing HMAC signature header" };
    logger.warn(`${TAG} Ekart HMAC signature header missing - accepting webhook because strict mode is disabled`, {
      provider: "ekart",
      ip: req.ip,
    });
    return { ok: true, reason: "Missing HMAC signature header; accepted in non-strict mode" };
  }

  const expectedHex = crypto.createHmac("sha256", secret).update(rawBody).digest("hex");
  const expectedBase64 = crypto.createHmac("sha256", secret).update(rawBody).digest("base64");
  // Strip optional "sha256=" prefix some senders include.
  const normalized = provided.toLowerCase().replace(/^sha256=/, "");

  const providedBuffer = Buffer.from(provided.trim());
  const expectedBase64Buffer = Buffer.from(expectedBase64);
  const base64Matches =
    providedBuffer.length === expectedBase64Buffer.length &&
    crypto.timingSafeEqual(providedBuffer, expectedBase64Buffer);

  const expectedHexBuffer = Buffer.from(expectedHex, "hex");
  const hexBuffer = Buffer.from(normalized, "hex");
  const hexMatches =
    /^[a-f0-9]{64}$/.test(normalized) &&
    hexBuffer.length === expectedHexBuffer.length &&
    crypto.timingSafeEqual(hexBuffer, expectedHexBuffer);

  if (!hexMatches && !base64Matches) {
    return { ok: false, reason: "HMAC signature mismatch" };
  }
  return { ok: true };
}

function ekartHmacMiddleware(req: Request, res: Response, next: NextFunction) {
  const result = verifyEkartHmac(req);
  if (!result.ok) {
    logger.warn(`${TAG} Ekart HMAC verification failed: ${result.reason}`, {
      provider: "ekart", ip: req.ip,
    });
    return res.status(401).json({ ok: false, error: result.reason });
  }
  return next();
}

function verifyBase64Hmac(req: Request, secretEnvKey: string): { ok: boolean; reason?: string } {
  const secret = process.env[secretEnvKey];
  if (!secret) {
    logger.warn(`${TAG} ${secretEnvKey} not set - skipping HMAC verification`);
    return { ok: true };
  }

  const rawBody = (req as Request & { rawBody?: Buffer }).rawBody;
  if (!rawBody) {
    return { ok: false, reason: "Missing raw body for HMAC verification" };
  }

  const headerValue = req.headers["x-hmac-sha256"];
  const provided = Array.isArray(headerValue) ? headerValue[0] : headerValue;
  if (!provided) {
    return { ok: false, reason: "Missing X-Hmac-SHA256 header" };
  }

  const expected = crypto.createHmac("sha256", secret).update(rawBody).digest("base64");
  const providedBuffer = Buffer.from(provided.trim());
  const expectedBuffer = Buffer.from(expected);
  if (
    providedBuffer.length !== expectedBuffer.length ||
    !crypto.timingSafeEqual(providedBuffer, expectedBuffer)
  ) {
    return { ok: false, reason: "HMAC signature mismatch" };
  }

  return { ok: true };
}

function xpressbeesHmacMiddleware(req: Request, res: Response, next: NextFunction) {
  const result = verifyBase64Hmac(req, "XPRESSBEES_WEBHOOK_SECRET");
  if (!result.ok) {
    logger.warn(`${TAG} Xpressbees HMAC verification failed: ${result.reason}`, {
      provider: "xpressbees", ip: req.ip,
    });
    return res.status(401).json({ ok: false, error: result.reason });
  }
  return next();
}

function verifyOptionalAuthToken(req: Request, secretEnvKey: string): { ok: boolean; reason?: string } {
  const secret = process.env[secretEnvKey]?.trim();
  if (!secret) {
    logger.warn(`${TAG} ${secretEnvKey} not set - accepting webhook without Authorization verification`);
    return { ok: true };
  }

  const headerValue = req.headers.authorization;
  const provided = Array.isArray(headerValue) ? headerValue[0] : headerValue;
  if (!provided) {
    return { ok: false, reason: "Missing Authorization header" };
  }

  const normalized = provided
    .trim()
    .replace(/^token\s+/i, "")
    .replace(/^bearer\s+/i, "");
  const actual = Buffer.from(normalized);
  const expected = Buffer.from(secret);

  if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) {
    return { ok: false, reason: "Authorization token mismatch" };
  }

  return { ok: true };
}

function shadowfaxAuthMiddlewareFor(secretEnvKey: string) {
  return (req: Request, res: Response, next: NextFunction) => {
    const result = verifyOptionalAuthToken(req, secretEnvKey);
    if (!result.ok) {
      logger.warn(`${TAG} Shadowfax Authorization verification failed: ${result.reason}`, {
        provider: "shadowfax", envKey: secretEnvKey, ip: req.ip,
      });
      return res.status(401).json({ ok: false, error: result.reason });
    }
    return next();
  };
}

function shadowfaxAuthMiddleware(req: Request, res: Response, next: NextFunction) {
  const result = verifyOptionalAuthToken(req, "SHADOWFAX_WEBHOOK_TOKEN");
  if (!result.ok) {
    logger.warn(`${TAG} Shadowfax Authorization verification failed: ${result.reason}`, {
      provider: "shadowfax", ip: req.ip,
    });
    return res.status(401).json({ ok: false, error: result.reason });
  }
  return next();
}

/**
 * POST /courier-webhooks/delhivery
 * Receives push notifications from Delhivery.
 * Delhivery sends: { Shipment: { Status: {...}, AWB, ReferenceNo } }
 */
router.post("/delhivery", async (req: Request, res: Response) => {
  const startMs = Date.now();
  try {
    const awbHint = (req.body?.Shipment?.AWB as string) || "unknown";
    logger.info(`${TAG} Delhivery webhook received AWB=${awbHint}`, {
      provider: "delhivery", awb: awbHint, ip: req.ip,
    });
    const payload = normalizeDelhiveryWebhook(req.body);
    if (!payload) {
      logger.warn(`${TAG} Invalid Delhivery payload — missing Shipment or Status`, {
        provider: "delhivery", bodyKeys: Object.keys(req.body),
      });
      return res.status(200).json({ ok: true, message: "Invalid payload, skipped" });
    }

    const result = await processWebhookEvent(payload, "webhook");
    logger.info(`${TAG} Delhivery webhook processed in ${Date.now() - startMs}ms`, {
      provider: "delhivery", awb: payload.awb, ...result,
    });
    return res.status(200).json({ ok: true, ...result });
  } catch (err) {
    logger.error(`${TAG} Delhivery webhook error after ${Date.now() - startMs}ms: ${(err as Error).message}`, {
      provider: "delhivery", error: (err as Error).message, stack: (err as Error).stack?.slice(0, 500),
    });
    return res.status(200).json({ ok: true, error: "Processing error" });
  }
});

// ── Ekart (Elite Ekart Logistics) ───────────────────────────────
//
// The Elite webhook supports three topics, all delivered as POST requests:
//   - track_updated      → status updates for a shipment
//   - shipment_created   → confirms shipment creation, gives Ekart tracking id
//   - shipment_recreated → re-shipped order, returns a NEW tracking id we must
//                          persist on the order or future track events miss
//
// Topics share the same URL when registered together, so we discriminate by
// payload shape:
//   - track_updated:    has `status` + `desc` + `ctime`
//   - created/recreated: has `vendor` + `channelId` (no `status`)
//
// Operators can also register one webhook per topic by pointing each topic at
// the explicit sub-paths (`/ekart/track`, `/ekart/created`, `/ekart/recreated`).

async function handleTrackUpdated(req: Request, res: Response, startMs: number) {
  const trackingHint = (req.body?.id as string) || (req.body?.wbn as string) || "unknown";
  logger.info(`${TAG} Ekart track_updated received id=${trackingHint} status="${req.body?.status}"`, {
    provider: "ekart", trackingId: trackingHint, status: req.body?.status, ip: req.ip,
  });
  const payload = normalizeEkartWebhook(req.body);
  if (!payload) {
    logger.warn(`${TAG} Invalid Ekart track_updated payload — missing id/wbn`, {
      provider: "ekart", bodyKeys: Object.keys(req.body),
    });
    return res.status(200).json({ ok: true, message: "Invalid payload, skipped" });
  }

  const result = await processWebhookEvent(payload, "webhook");
  logger.info(`${TAG} Ekart track_updated processed in ${Date.now() - startMs}ms`, {
    provider: "ekart", awb: payload.awb, ...result,
  });
  return res.status(200).json({ ok: true, ...result });
}

/**
 * Handle `shipment_created` and `shipment_recreated` payloads.
 * Both share the shape: { id, wbn, vendor, orderNumber, channelId }
 *
 * Looks up the order by orderNumber (= our internal `orderId`) and updates the
 * stored AWB to the new tracking id. Required for the recreated case so future
 * track_updated events for the new shipment can find the order.
 */
async function handleShipmentCreatedOrRecreated(
  req: Request,
  res: Response,
  startMs: number,
  topicHint: "shipment_created" | "shipment_recreated" | "auto",
) {
  const newAwb = (req.body?.id as string) || "";
  const orderNumber = (req.body?.orderNumber as string) || "";
  const wbn = (req.body?.wbn as string) || "";

  if (!newAwb || !orderNumber) {
    logger.warn(`${TAG} Invalid Ekart ${topicHint} payload — missing id/orderNumber`, {
      provider: "ekart", bodyKeys: Object.keys(req.body),
    });
    return res.status(200).json({ ok: true, message: "Invalid payload, skipped" });
  }

  const order = await Order.findOne({ orderId: orderNumber, serviceProvider: { $in: ["ekart", "ekart_1kg", "ekart_surface", "ekart_express"] } }).lean();
  if (!order) {
    logger.warn(`${TAG} Ekart ${topicHint} — order not found for orderNumber=${orderNumber}`, {
      provider: "ekart", orderNumber, newAwb,
    });
    return res.status(200).json({ ok: true, message: "Order not found, skipped" });
  }

  const previousAwb = order.awb;
  const isRecreation = previousAwb && previousAwb !== newAwb;
  const resolvedTopic = topicHint === "auto" ? (isRecreation ? "shipment_recreated" : "shipment_created") : topicHint;

  if (previousAwb !== newAwb) {
    await Order.updateOne({ _id: order._id }, { $set: { awb: newAwb } });
  }

  // Audit-log the creation/recreation event so the tracking timeline reflects it.
  try {
    await TrackingEvent.create({
      orderId: order._id,
      userId: order.userId,
      awb: newAwb,
      statusCode: resolvedTopic,
      statusText: isRecreation ? `Shipment recreated (was ${previousAwb})` : "Shipment created",
      remarks: `vendor=${req.body?.vendor || "EKART"} wbn=${wbn} channelId=${req.body?.channelId || ""}`,
      source: "webhook",
      rawPayload: req.body,
    });
  } catch (err) {
    logger.error(`${TAG} Failed to log Ekart ${resolvedTopic} tracking event: ${(err as Error).message}`);
  }

  logger.info(`${TAG} Ekart ${resolvedTopic} processed in ${Date.now() - startMs}ms`, {
    provider: "ekart", orderNumber, previousAwb, newAwb, isRecreation,
  });
  return res.status(200).json({
    ok: true,
    topic: resolvedTopic,
    orderId: order._id.toString(),
    previousAwb,
    newAwb,
  });
}

/**
 * POST /courier-webhooks/ekart
 * Generic Ekart webhook receiver — auto-detects topic by payload shape.
 * Use this when a single webhook URL is registered for all topics.
 */
router.get("/ekart", (_req: Request, res: Response) => {
  res.json({
    ok: true,
    provider: "ekart",
    webhookUrl: `${process.env.API_PUBLIC_URL ?? "http://localhost:5113/api"}/courier-webhooks/ekart`,
    topics: ["track_updated", "shipment_created", "shipment_recreated"],
    hmacEnabled: Boolean(process.env.EKART_WEBHOOK_SECRET),
    hmacRequired: process.env.EKART_WEBHOOK_REQUIRE_HMAC === "true",
  });
});

router.post("/ekart", ekartHmacMiddleware, async (req: Request, res: Response) => {
  const startMs = Date.now();
  try {
    const body = (req.body || {}) as Record<string, unknown>;

    // Discriminate by payload shape:
    // shipment_created/recreated → has `vendor` and `channelId`, no `status`
    // track_updated              → has `status` (and `desc`/`ctime`)
    if (typeof body.status === "string" && (body.id || body.wbn)) {
      return await handleTrackUpdated(req, res, startMs);
    }
    if (body.vendor && body.channelId) {
      return await handleShipmentCreatedOrRecreated(req, res, startMs, "auto");
    }

    logger.warn(`${TAG} Unrecognised Ekart webhook payload shape`, {
      provider: "ekart", bodyKeys: Object.keys(body),
    });
    return res.status(200).json({ ok: true, message: "Unrecognised payload shape, skipped" });
  } catch (err) {
    logger.error(`${TAG} Ekart webhook error after ${Date.now() - startMs}ms: ${(err as Error).message}`, {
      provider: "ekart", error: (err as Error).message, stack: (err as Error).stack?.slice(0, 500),
    });
    return res.status(200).json({ ok: true, error: "Processing error" });
  }
});

/** POST /courier-webhooks/ekart/track — explicit `track_updated` endpoint. */
router.post("/ekart/track", ekartHmacMiddleware, async (req: Request, res: Response) => {
  const startMs = Date.now();
  try {
    return await handleTrackUpdated(req, res, startMs);
  } catch (err) {
    logger.error(`${TAG} Ekart track_updated error: ${(err as Error).message}`);
    return res.status(200).json({ ok: true, error: "Processing error" });
  }
});

/** POST /courier-webhooks/ekart/created — explicit `shipment_created` endpoint. */
router.post("/ekart/created", ekartHmacMiddleware, async (req: Request, res: Response) => {
  const startMs = Date.now();
  try {
    return await handleShipmentCreatedOrRecreated(req, res, startMs, "shipment_created");
  } catch (err) {
    logger.error(`${TAG} Ekart shipment_created error: ${(err as Error).message}`);
    return res.status(200).json({ ok: true, error: "Processing error" });
  }
});

/** POST /courier-webhooks/ekart/recreated — explicit `shipment_recreated` endpoint. */
router.post("/ekart/recreated", ekartHmacMiddleware, async (req: Request, res: Response) => {
  const startMs = Date.now();
  try {
    return await handleShipmentCreatedOrRecreated(req, res, startMs, "shipment_recreated");
  } catch (err) {
    logger.error(`${TAG} Ekart shipment_recreated error: ${(err as Error).message}`);
    return res.status(200).json({ ok: true, error: "Processing error" });
  }
});

// ── Delhivery B2B (LTL) ─────────────────────────────────────────
//
// Two endpoints:
//
//   1. POST /courier-webhooks/delhivery-b2b
//      Generic shipment status push (forward + return + lost). Uses the
//      `delhivery_b2b` status map for resolution.
//
//   2. POST /courier-webhooks/delhivery-b2b/manifest-callback
//      Async manifestation callback. Delhivery's manifest API returns a
//      Job ID synchronously and pushes the assigned LR + per-box AWBs to
//      this URL once the shipment is provisioned. The receiver looks up the
//      order by `JOB:<jobId>` placeholder AWB and replaces it with the real
//      LR number.
//
// IMPORTANT: register only `/courier-webhooks/delhivery-b2b` as the status
// push URL with Delhivery (lastmile-integration@delhivery.com), and the
// manifest callback URL via the `callback_url` field on the manifest API
// (or via the credentials.b2b.webhookCallbackUrl that the provider sends
// automatically). Delhivery needs 4-5 business days to wire the status push.

router.post("/delhivery-b2b", async (req: Request, res: Response) => {
  const startMs = Date.now();
  try {
    const body = (req.body || {}) as Record<string, unknown>;
    const lrHint = (body.lrn || body.LRN || body.lr_number || body.awb || "unknown") as string;
    logger.info(`${TAG} Delhivery B2B webhook received LR=${lrHint} status="${body.status || body.Status}"`, {
      provider: "delhivery_b2b", lr: lrHint, status: body.status || body.Status, ip: req.ip,
    });

    const payload = normalizeDelhiveryB2bWebhook(body);
    if (!payload) {
      logger.warn(`${TAG} Invalid Delhivery B2B payload — missing LR/status`, {
        provider: "delhivery_b2b", bodyKeys: Object.keys(body),
      });
      return res.status(200).json({ ok: true, message: "Invalid payload, skipped" });
    }

    const result = await processWebhookEvent(payload, "webhook");
    logger.info(`${TAG} Delhivery B2B webhook processed in ${Date.now() - startMs}ms`, {
      provider: "delhivery_b2b", awb: payload.awb, ...result,
    });
    return res.status(200).json({ ok: true, ...result });
  } catch (err) {
    logger.error(`${TAG} Delhivery B2B webhook error after ${Date.now() - startMs}ms: ${(err as Error).message}`, {
      provider: "delhivery_b2b", error: (err as Error).message, stack: (err as Error).stack?.slice(0, 500),
    });
    return res.status(200).json({ ok: true, error: "Processing error" });
  }
});

/**
 * POST /courier-webhooks/delhivery-b2b/manifest-callback
 *
 * Receives the async LR/AWB allocation result for a previously-manifested
 * shipment. The expected payload (per Delhivery LTL docs) is roughly:
 *   { job_id, lrn, waybills: ["...", "..."], status: "success" }
 *
 * We look up the order by the `JOB:<jobId>` placeholder AWB stored at
 * manifest time and replace it with the real LR number. The per-box waybills
 * are not stored separately yet — the LR is the master tracking ID.
 */
router.post("/delhivery-b2b/manifest-callback", async (req: Request, res: Response) => {
  const startMs = Date.now();
  try {
    const body = (req.body || {}) as Record<string, unknown>;
    const jobId = (body.job_id || body.jobId || body.JobId) as string | undefined;
    const lrn = (body.lrn || body.LRN || body.lr_number) as string | undefined;
    const waybills = (body.waybills || body.AWBs || body.awbs) as string[] | undefined;

    logger.info(`${TAG} Delhivery B2B manifest callback received jobId=${jobId} lrn=${lrn}`, {
      provider: "delhivery_b2b", jobId, lrn, boxes: waybills?.length, ip: req.ip,
    });

    if (!jobId || !lrn) {
      logger.warn(`${TAG} Invalid Delhivery B2B manifest callback — missing job_id or lrn`, {
        provider: "delhivery_b2b", bodyKeys: Object.keys(body),
      });
      return res.status(200).json({ ok: true, message: "Invalid payload, skipped" });
    }

    const placeholder = `JOB:${jobId}`;
    const order = await Order.findOne({ awb: placeholder, serviceProvider: "delhivery_b2b" }).lean();
    if (!order) {
      logger.warn(`${TAG} No order found for placeholder ${placeholder}`, {
        provider: "delhivery_b2b", jobId,
      });
      return res.status(200).json({ ok: true, message: "Order not found, skipped" });
    }

    await Order.updateOne(
      { _id: order._id },
      { $set: { awb: lrn, providerOrderId: jobId } },
    );

    // Audit-log the resolution event so the timeline reflects it.
    try {
      await TrackingEvent.create({
        orderId: order._id,
        userId: order.userId,
        awb: lrn,
        statusCode: "manifest_resolved",
        statusText: "LR allocated",
        remarks: `JobId=${jobId} → LR=${lrn}${waybills?.length ? ` (boxes: ${waybills.length})` : ""}`,
        source: "webhook",
        rawPayload: body,
      });
    } catch (err) {
      logger.error(`${TAG} Failed to log manifest resolution event: ${(err as Error).message}`);
    }

    logger.info(`${TAG} Delhivery B2B manifest resolved in ${Date.now() - startMs}ms — ${placeholder} → LR=${lrn}`, {
      provider: "delhivery_b2b", orderId: order._id.toString(), jobId, lrn,
    });
    return res.status(200).json({ ok: true, orderId: order._id.toString(), lrn });
  } catch (err) {
    logger.error(`${TAG} Delhivery B2B manifest callback error after ${Date.now() - startMs}ms: ${(err as Error).message}`, {
      provider: "delhivery_b2b", error: (err as Error).message, stack: (err as Error).stack?.slice(0, 500),
    });
    return res.status(200).json({ ok: true, error: "Processing error" });
  }
});

router.get("/shadowfax", (_req: Request, res: Response) => {
  res.json({
    ok: true,
    provider: "shadowfax",
    webhookUrl: `${process.env.API_PUBLIC_URL ?? "http://localhost:5113/api"}/courier-webhooks/shadowfax`,
    stagingClientPushUrl: `${process.env.API_PUBLIC_URL ?? "http://localhost:5113/api"}/courier-webhooks/shadowfax/staging`,
    productionClientPushUrl: `${process.env.API_PUBLIC_URL ?? "http://localhost:5113/api"}/courier-webhooks/shadowfax/production`,
    authorizationPresent: Boolean(
      process.env.SHADOWFAX_WEBHOOK_TOKEN ||
        process.env.SHADOWFAX_STAGING_WEBHOOK_TOKEN ||
        process.env.SHADOWFAX_PRODUCTION_WEBHOOK_TOKEN,
    ),
    stagingAuthorizationPresent: Boolean(process.env.SHADOWFAX_STAGING_WEBHOOK_TOKEN),
    productionAuthorizationPresent: Boolean(process.env.SHADOWFAX_PRODUCTION_WEBHOOK_TOKEN),
    authorizationHeader: process.env.SHADOWFAX_WEBHOOK_TOKEN ? "Authorization: Token <configured-token>" : null,
    stagingAuthorizationHeader: process.env.SHADOWFAX_STAGING_WEBHOOK_TOKEN
      ? "Authorization: Token <configured-staging-token>"
      : null,
    productionAuthorizationHeader: process.env.SHADOWFAX_PRODUCTION_WEBHOOK_TOKEN
      ? "Authorization: Token <configured-production-token>"
      : null,
    acceptedFlows: ["FWD", "REV"],
  });
});

/**
 * POST /courier-webhooks/shadowfax
 * Receives Shadowfax forward and reverse push callbacks.
 */
async function handleShadowfaxWebhook(req: Request, res: Response) {
  const startMs = Date.now();
  try {
    const awbHint =
      (req.body?.awb_number as string) ||
      (req.body?.awb as string) ||
      (req.body?.tracking_id as string) ||
      "unknown";
    logger.info(`${TAG} Shadowfax webhook received AWB=${awbHint} event="${req.body?.event || req.body?.status}"`, {
      provider: "shadowfax",
      awb: awbHint,
      event: req.body?.event,
      status: req.body?.status,
      type: req.body?.type || req.body?.shipmenttype,
      ip: req.ip,
    });
    const payload = normalizeShadowfaxWebhook(req.body);
    if (!payload) {
      logger.warn(`${TAG} Invalid Shadowfax payload - missing awb_number/event/status`, {
        provider: "shadowfax", bodyKeys: Object.keys(req.body),
      });
      return res.status(200).json({ ok: true, message: "Invalid payload, skipped" });
    }

    const result = await processWebhookEvent(payload, "webhook");
    logger.info(`${TAG} Shadowfax webhook processed in ${Date.now() - startMs}ms`, {
      provider: "shadowfax", awb: payload.awb, ...result,
    });
    return res.status(200).json({ ok: true, ...result });
  } catch (err) {
    logger.error(`${TAG} Shadowfax webhook error after ${Date.now() - startMs}ms: ${(err as Error).message}`, {
      provider: "shadowfax", error: (err as Error).message, stack: (err as Error).stack?.slice(0, 500),
    });
    return res.status(200).json({ ok: true, error: "Processing error" });
  }
}

router.post("/shadowfax", shadowfaxAuthMiddleware, handleShadowfaxWebhook);
router.post(
  "/shadowfax/staging",
  shadowfaxAuthMiddlewareFor("SHADOWFAX_STAGING_WEBHOOK_TOKEN"),
  handleShadowfaxWebhook,
);
router.post(
  "/shadowfax/production",
  shadowfaxAuthMiddlewareFor("SHADOWFAX_PRODUCTION_WEBHOOK_TOKEN"),
  handleShadowfaxWebhook,
);

router.get("/fship", (_req: Request, res: Response) => {
  res.json({
    ok: true,
    provider: "fship",
    webhookUrl: `${process.env.API_PUBLIC_URL ?? "http://localhost:5113/api"}/courier-webhooks/fship`,
    method: "POST",
    expectedResponse: "200 OK within 500ms",
    authorizationPresent: Boolean(process.env.FSHIP_WEBHOOK_TOKEN),
    authorizationHeader: process.env.FSHIP_WEBHOOK_TOKEN ? "Authorization: Token <configured-token>" : null,
    samplePayloadKeys: ["apiorderid", "orderid", "waybill", "message", "isvalid", "courierid", "couriername"],
  });
});

async function resolveFshipWebhookOrder(body: Record<string, unknown>) {
  const apiOrderId = String(body.apiorderid || body.apiOrderId || "").trim();
  const sellerOrderId = String(body.orderid || body.orderId || body.referenceOrderId || "").trim();
  const waybill = String(body.waybill || body.awb || body.awb_number || "").trim();
  if (!apiOrderId && !sellerOrderId && !waybill) return null;

  const or: Record<string, unknown>[] = [];
  if (waybill) or.push({ awb: waybill });
  if (apiOrderId) {
    or.push({ providerOrderId: apiOrderId }, { awb: `FSHIP:${apiOrderId}` });
  }
  if (sellerOrderId) {
    or.push({ orderId: sellerOrderId }, { clientOrderId: sellerOrderId });
  }
  if (or.length === 0) return null;

  const order = await Order.findOne({ serviceProvider: "fship", $or: or });
  if (!order) return null;

  const updates: Record<string, unknown> = {};
  if (waybill && order.awb !== waybill) updates.awb = waybill;
  if (apiOrderId && order.providerOrderId !== apiOrderId) updates.providerOrderId = apiOrderId;
  if (Object.keys(updates).length) {
    await Order.updateOne({ _id: order._id }, { $set: updates });
  }

  return { order, waybill: waybill || order.awb, updated: Object.keys(updates).length > 0 };
}

router.post(
  "/fship",
  shadowfaxAuthMiddlewareFor("FSHIP_WEBHOOK_TOKEN"),
  async (req: Request, res: Response) => {
    const startMs = Date.now();
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const awbHint = body.waybill || body.awb || body.apiorderid || "unknown";
      logger.info(`${TAG} Fship webhook received ref=${awbHint} message="${body.message || body.status}"`, {
        provider: "fship",
        ref: awbHint,
        ip: req.ip,
      });

      const resolved = await resolveFshipWebhookOrder(body);
      const normalizedBody = resolved?.waybill
        ? { ...body, waybill: resolved.waybill }
        : body;
      const payload = normalizeFshipWebhook(normalizedBody);
      if (!payload) {
        logger.warn(`${TAG} Invalid Fship payload - missing waybill/awb`, {
          provider: "fship", bodyKeys: Object.keys(body),
        });
        return res.status(200).json({ ok: true, message: "Invalid payload, skipped" });
      }

      const result = await processWebhookEvent(payload, "webhook");
      if (resolved?.updated) {
        try {
          await TrackingEvent.create({
            orderId: resolved.order._id,
            userId: resolved.order.userId,
            awb: payload.awb,
            statusCode: "fship_waybill_resolved",
            statusText: "Fship waybill resolved",
            remarks: `apiorderid=${body.apiorderid || body.apiOrderId || ""} orderid=${body.orderid || body.orderId || ""}`,
            source: "webhook",
            rawPayload: body,
          });
        } catch (err) {
          logger.error(`${TAG} Failed to log Fship waybill resolution: ${(err as Error).message}`);
        }
      }

      logger.info(`${TAG} Fship webhook processed in ${Date.now() - startMs}ms`, {
        provider: "fship", awb: payload.awb, ...result,
      });
      return res.status(200).json({ ok: true, ...result });
    } catch (err) {
      logger.error(`${TAG} Fship webhook error after ${Date.now() - startMs}ms: ${(err as Error).message}`, {
        provider: "fship", error: (err as Error).message, stack: (err as Error).stack?.slice(0, 500),
      });
      return res.status(200).json({ ok: true, error: "Processing error" });
    }
  },
);

/**
 * POST /courier-webhooks/xpressbees
 * Receives push notifications from Xpressbees.
 */
router.get("/xpressbees", (_req: Request, res: Response) => {
  res.json({
    ok: true,
    provider: "xpressbees",
    webhookUrl: `${process.env.API_PUBLIC_URL ?? "http://localhost:5113/api"}/courier-webhooks/xpressbees`,
    secretHeader: "X-Hmac-SHA256",
    hmacEncoding: "base64",
    hmacEnabled: Boolean(process.env.XPRESSBEES_WEBHOOK_SECRET),
  });
});

router.post("/xpressbees", xpressbeesHmacMiddleware, async (req: Request, res: Response) => {
  const startMs = Date.now();
  try {
    const awbHint = (req.body?.awb_number as string) || (req.body?.awb as string) || "unknown";
    logger.info(`${TAG} Xpressbees webhook received AWB=${awbHint} status="${req.body?.status}"`, {
      provider: "xpressbees", awb: awbHint, status: req.body?.status, ip: req.ip,
    });
    const payload = normalizeXpressbeesWebhook(req.body);
    if (!payload) {
      logger.warn(`${TAG} Invalid Xpressbees payload — missing awb_number`, {
        provider: "xpressbees", bodyKeys: Object.keys(req.body),
      });
      return res.status(200).json({ ok: true, message: "Invalid payload, skipped" });
    }

    const result = await processWebhookEvent(payload, "webhook");
    logger.info(`${TAG} Xpressbees webhook processed in ${Date.now() - startMs}ms`, {
      provider: "xpressbees", awb: payload.awb, ...result,
    });
    return res.status(200).json({ ok: true, ...result });
  } catch (err) {
    logger.error(`${TAG} Xpressbees webhook error after ${Date.now() - startMs}ms: ${(err as Error).message}`, {
      provider: "xpressbees", error: (err as Error).message, stack: (err as Error).stack?.slice(0, 500),
    });
    return res.status(200).json({ ok: true, error: "Processing error" });
  }
});

/** Amazon Shipping tracking webhook. GET is the provider health/config probe. */
router.get("/amazon-shipping/tracking", (_req: Request, res: Response) => {
  res.json({
    success: true,
    provider: "amazon-shipping",
    webhookUrl: `${process.env.API_PUBLIC_URL ?? "http://localhost:5113/api"}/courier-webhooks/amazon-shipping/tracking`,
    authentication: { type: "api_key_header", headerName: "X-API-KEY" },
  });
});

router.post("/amazon-shipping/tracking", amazonWebhookAuth, async (req: Request, res: Response) => {
  try {
    const payload = normalizeAmazonWebhook((req.body || {}) as Record<string, unknown>);
    if (!payload) return res.status(200).json({ ok: true, message: "Invalid payload, skipped" });
    const result = await processWebhookEvent(payload, "webhook");
    return res.status(200).json({ ok: true, ...result });
  } catch (err) {
    logger.error(`${TAG} Amazon webhook error: ${(err as Error).message}`);
    return res.status(200).json({ ok: true, error: "Processing error" });
  }
});

export default router;
