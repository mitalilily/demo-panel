import type { Request, Response } from "express";
import mongoose from "mongoose";
import { WhatsappSettings, WA_STATUSES } from "../models/WhatsappSettings.js";
import { WhatsappMessage } from "../models/WhatsappMessage.js";
import { AppError } from "../utils/AppError.js";

// ── GET /api/whatsapp/settings ──

export async function handleGetSettings(req: Request, res: Response) {
  const userId = req.userId!;
  const settings = await WhatsappSettings.findOne({ userId }).lean();
  res.json({ settings: settings ?? null });
}

// ── PUT /api/whatsapp/settings ──

export async function handleSaveSettings(req: Request, res: Response) {
  const userId = req.userId!;
  const { brandName, phoneNumberId, enabledStatuses, enabled } = req.body;

  if (!brandName || typeof brandName !== "string" || !brandName.trim()) {
    throw new AppError(400, "Brand name is required");
  }
  if (enabledStatuses && !Array.isArray(enabledStatuses)) {
    throw new AppError(400, "enabledStatuses must be an array");
  }
  if (enabledStatuses) {
    const invalid = enabledStatuses.filter((s: string) => !WA_STATUSES.includes(s as any));
    if (invalid.length) throw new AppError(400, `Invalid statuses: ${invalid.join(", ")}`);
  }

  const update: Record<string, unknown> = {
    brandName: brandName.trim(),
    ...(phoneNumberId !== undefined && { phoneNumberId }),
    ...(enabledStatuses !== undefined && { enabledStatuses }),
    ...(enabled !== undefined && { enabled: Boolean(enabled) }),
  };

  const isNew = !(await WhatsappSettings.exists({ userId: new mongoose.Types.ObjectId(userId) }));
  if (isNew) {
    update.enabled = true;
    update.activatedAt = new Date();
  }

  const settings = await WhatsappSettings.findOneAndUpdate(
    { userId },
    { $set: update },
    { upsert: true, new: true },
  );

  res.json({ settings });
}

// ── GET /api/whatsapp/performance ──

export async function handleGetPerformance(req: Request, res: Response) {
  const userId = req.userId!;
  const page = Math.max(1, parseInt(req.query.page as string) || 1);
  const limit = Math.min(50, Math.max(1, parseInt(req.query.limit as string) || 20));
  const skip = (page - 1) * limit;

  const dateFrom = req.query.dateFrom ? new Date(req.query.dateFrom as string) : undefined;
  const dateTo = req.query.dateTo ? new Date(req.query.dateTo as string) : undefined;
  const orderIdSearch = req.query.orderId as string | undefined;

  const sellerOid = new mongoose.Types.ObjectId(userId);
  const filter: Record<string, unknown> = { sellerId: sellerOid };
  if (dateFrom || dateTo) {
    filter.createdAt = {
      ...(dateFrom && { $gte: dateFrom }),
      ...(dateTo && { $lte: dateTo }),
    };
  }
  if (orderIdSearch) {
    filter.orderDisplayId = { $regex: orderIdSearch, $options: "i" };
  }

  const [total, items, agg] = await Promise.all([
    WhatsappMessage.countDocuments(filter),
    WhatsappMessage.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    WhatsappMessage.aggregate([
      { $match: { sellerId: sellerOid, ...(dateFrom || dateTo ? { createdAt: filter.createdAt } : {}) } },
      {
        $group: {
          _id: null,
          total: { $sum: 1 },
          sent: { $sum: { $cond: [{ $ne: ["$status", "failed"] }, 1, 0] } },
          delivered: { $sum: { $cond: [{ $eq: ["$status", "delivered"] }, 1, 0] } },
          read: { $sum: { $cond: [{ $eq: ["$status", "read"] }, 1, 0] } },
          failed: { $sum: { $cond: [{ $eq: ["$status", "failed"] }, 1, 0] } },
          totalCost: { $sum: "$cost" },
        },
      },
    ]),
  ]);

  const stats = agg[0] ?? { total: 0, sent: 0, delivered: 0, read: 0, failed: 0, totalCost: 0 };

  res.json({
    stats: {
      total: stats.total,
      sentPct: stats.total ? Math.round((stats.sent / stats.total) * 100) : 0,
      deliveredPct: stats.total ? Math.round((stats.delivered / stats.total) * 100) : 0,
      readPct: stats.total ? Math.round((stats.read / stats.total) * 100) : 0,
      failedPct: stats.total ? Math.round((stats.failed / stats.total) * 100) : 0,
      totalCost: Math.round(stats.totalCost * 100) / 100,
    },
    items,
    pagination: { page, limit, total, pages: Math.ceil(total / limit) },
  });
}

// ── GET /api/whatsapp/webhook (Meta + com.bot webhook verification) ──

export async function handleWebhookVerify(req: Request, res: Response) {
  // Log so we can see exactly what com.bot sends
  console.log("[WA-VERIFY-GET] query:", JSON.stringify(req.query));
  console.log("[WA-VERIFY-GET] headers:", JSON.stringify(req.headers));

  // Meta standard verification
  if (req.query["hub.mode"] === "subscribe") {
    const token     = req.query["hub.verify_token"];
    const challenge = req.query["hub.challenge"];
    const VERIFY_TOKEN = process.env.WA_WEBHOOK_VERIFY_TOKEN ?? "demopanel_wa_secret";
    if (token === VERIFY_TOKEN) {
      res.status(200).send(challenge);
    } else {
      res.sendStatus(403);
    }
    return;
  }

  // com.bot sends "challange" (typo) — echo whichever challenge param is present
  const challenge =
    req.query["challange"] ??   // com.bot typo
    req.query["challenge"] ??   // standard
    req.query["verify_token"] ??
    req.query["token"];

  res.status(200).send(challenge ?? "ok");
}

// ── POST /api/whatsapp/webhook (com.bot delivery receipts + buyer replies) ──

export async function handleWebhook(req: Request, res: Response) {
  try {
    console.log("[WA-WEBHOOK-POST] body:", JSON.stringify(req.body ?? null));

    // com.bot webhook verification: POST with { challenge: "..." } → echo it back
    const challenge = req.body?.challenge;
    if (challenge) {
      console.log("[WA-WEBHOOK-POST] challenge verification:", challenge);
      res.status(200).json({ challenge });
      return;
    }

    // Respond 200 immediately so com.bot doesn't retry
    res.json({ ok: true });
  } catch {
    if (!res.headersSent) res.status(200).json({ ok: true });
    return;
  }

  try {
    const body = req.body;
    const entries = body?.entry ?? [];

    for (const entry of entries) {
      for (const change of entry.changes ?? []) {
        const value = change.value ?? {};

        // ── Delivery status updates ──
        for (const s of value.statuses ?? []) {
          const { id: waMessageId, status } = s;
          if (["delivered", "read", "failed"].includes(status)) {
            const { handleWhatsappStatusUpdate } = await import("../services/whatsapp.service.js");
            await handleWhatsappStatusUpdate(waMessageId, status);
          }
        }

        // ── Incoming messages from buyer (button taps + text replies) ──
        for (const msg of value.messages ?? []) {
          const phone: string = msg.from ?? "";
          const type: string = msg.type ?? "";
          if (!phone) continue;

          let buttonPayload: string | null = null;
          let textBody: string | null = null;

          if (type === "interactive") {
            // Interactive quick reply (bot-sent)
            buttonPayload =
              msg.interactive?.button_reply?.id ??
              msg.interactive?.list_reply?.id ??
              null;
          } else if (type === "button") {
            // Template quick reply — payload is the button text label
            buttonPayload = msg.button?.payload ?? msg.button?.text ?? null;
          } else if (type === "text") {
            textBody = msg.text?.body ?? null;
          }

          if (buttonPayload || textBody) {
            const { handleIncomingWhatsappMessage } = await import("../services/whatsapp.service.js");
            await handleIncomingWhatsappMessage(phone, type, buttonPayload, textBody);
          }
        }
      }
    }
  } catch {
    // non-fatal
  }
}
