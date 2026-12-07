import crypto from "crypto";
import type { Request, Response } from "express";
import { Webhook, WEBHOOK_EVENTS } from "../models/Webhook.js";
import { WebhookDelivery } from "../models/WebhookDelivery.js";
import { generateWebhookId } from "../services/idGenerator.js";

/**
 * GET /webhooks — List user's webhooks
 */
export async function handleListWebhooks(req: Request, res: Response) {
  const webhooks = await Webhook.find({ userId: req.userId! })
    .sort({ createdAt: -1 })
    .lean();

  res.json({ success: true, webhooks });
}

/**
 * POST /webhooks — Register a new webhook
 * Body: { url, events, description? }
 */
export async function handleCreateWebhook(req: Request, res: Response) {
  const { url, events, description } = req.body;

  if (!url || !Array.isArray(events) || events.length === 0) {
    res.status(400).json({ success: false, error: "url and events[] are required" });
    return;
  }

  const invalidEvents = events.filter((e: string) => !WEBHOOK_EVENTS.includes(e as any));
  if (invalidEvents.length > 0) {
    res.status(400).json({
      success: false,
      error: `Invalid events: ${invalidEvents.join(", ")}. Valid: ${WEBHOOK_EVENTS.join(", ")}`,
    });
    return;
  }

  // Generate a secret for HMAC signing
  const secret = crypto.randomBytes(32).toString("hex");

  const webhook = await Webhook.create({
    userId: req.userId!,
    webhookNumber: await generateWebhookId(),
    url,
    secret,
    events,
    description,
  });

  res.status(201).json({ success: true, webhook });
}

/**
 * PATCH /webhooks/:id — Update a webhook
 * Body: { url?, events?, isActive?, description? }
 */
export async function handleUpdateWebhook(req: Request, res: Response) {
  const webhook = await Webhook.findOne({ _id: req.params.id, userId: req.userId! });
  if (!webhook) {
    res.status(404).json({ success: false, error: "Webhook not found" });
    return;
  }

  const { url, events, isActive, description } = req.body;

  if (url !== undefined) webhook.url = url;
  if (description !== undefined) webhook.description = description;
  if (isActive !== undefined) webhook.isActive = isActive;
  if (events !== undefined) {
    const invalidEvents = events.filter((e: string) => !WEBHOOK_EVENTS.includes(e as any));
    if (invalidEvents.length > 0) {
      res.status(400).json({ success: false, error: `Invalid events: ${invalidEvents.join(", ")}` });
      return;
    }
    webhook.events = events;
  }

  await webhook.save();
  res.json({ success: true, webhook });
}

/**
 * DELETE /webhooks/:id — Delete a webhook
 */
export async function handleDeleteWebhook(req: Request, res: Response) {
  const result = await Webhook.deleteOne({ _id: req.params.id, userId: req.userId! });
  if (result.deletedCount === 0) {
    res.status(404).json({ success: false, error: "Webhook not found" });
    return;
  }
  res.json({ success: true });
}

/**
 * GET /webhooks/:id/deliveries — List delivery logs for a webhook
 */
export async function handleListDeliveries(req: Request, res: Response) {
  const page = parseInt(req.query.page as string) || 1;
  const limit = parseInt(req.query.limit as string) || 20;
  const skip = (page - 1) * limit;

  const [total, deliveries] = await Promise.all([
    WebhookDelivery.countDocuments({ webhookId: req.params.id, userId: req.userId! }),
    WebhookDelivery.find({ webhookId: req.params.id, userId: req.userId! })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
  ]);

  res.json({
    success: true,
    deliveries,
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  });
}
