import type { Request, Response } from "express";
import mongoose from "mongoose";
import { Notification } from "../models/Notification.js";
import { NotificationPreference, type EventPref } from "../models/NotificationPreference.js";
import { allEvents, eventsByCategory, getEvent } from "../config/notificationEvents.js";

// Tolerant of both the new array shape and the legacy Map shape (stored as a
// plain BSON object) so pre-migration docs still render correctly.
function indexEvents(events: unknown): Record<string, EventPref> {
  const out: Record<string, EventPref> = {};
  if (!events) return out;
  if (Array.isArray(events)) {
    for (const e of events as EventPref[]) out[e.key] = e;
    return out;
  }
  if (typeof events === "object") {
    for (const [key, raw] of Object.entries(events as Record<string, unknown>)) {
      if (raw && typeof raw === "object") {
        const v = raw as Record<string, unknown>;
        out[key] = {
          key,
          email: typeof v.email === "boolean" ? v.email : true,
          whatsapp: typeof v.whatsapp === "boolean" ? v.whatsapp : false,
          inApp: typeof v.inApp === "boolean" ? v.inApp : true,
        };
      }
    }
  }
  return out;
}

export async function handleListNotifications(req: Request, res: Response): Promise<void> {
  const userId = req.userId!;
  const limit = Math.min(Number(req.query.limit ?? 30), 100);
  const page = Math.max(Number(req.query.page ?? 1), 1);
  const unreadOnly = req.query.unread === "true";
  const filter: Record<string, unknown> = { userId };
  if (unreadOnly) filter.readAt = null;
  const [items, total, unreadCount] = await Promise.all([
    Notification.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    Notification.countDocuments(filter),
    Notification.countDocuments({ userId, readAt: null }),
  ]);
  res.json({ items, unreadCount, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } });
}

export async function handleMarkRead(req: Request, res: Response): Promise<void> {
  const userId = req.userId!;
  const id = req.params.id;
  if (!mongoose.isValidObjectId(id)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  await Notification.updateOne({ _id: id, userId }, { $set: { readAt: new Date() } });
  res.json({ ok: true });
}

export async function handleMarkAllRead(req: Request, res: Response): Promise<void> {
  const userId = req.userId!;
  await Notification.updateMany({ userId, readAt: null }, { $set: { readAt: new Date() } });
  res.json({ ok: true });
}

export async function handleGetUnreadCount(req: Request, res: Response): Promise<void> {
  const userId = req.userId!;
  const count = await Notification.countDocuments({ userId, readAt: null });
  res.json({ count });
}

export async function handleGetPreferences(req: Request, res: Response): Promise<void> {
  const userId = req.userId!;
  const prefs = await NotificationPreference.findOne({ userId }).lean();
  const prefEvents = indexEvents(prefs?.events);
  const events = allEvents("seller").map((evt) => {
    const userPref = prefEvents[evt.key];
    return {
      key: evt.key,
      category: evt.category,
      label: evt.label,
      description: evt.description,
      // WhatsApp is temporarily unsupported — hide it from the preferences UI
      // so users can't toggle a channel that no-ops on send.
      channels: evt.channels.filter((c) => c !== "whatsapp"),
      mandatory: !!evt.mandatory,
      settings: {
        email: userPref?.email ?? evt.defaultEnabled.email,
        whatsapp: userPref?.whatsapp ?? evt.defaultEnabled.whatsapp,
        inApp: userPref?.inApp ?? evt.defaultEnabled.inApp,
      },
    };
  });
  res.json({
    mute: prefs?.mute ?? { email: false, whatsapp: false, inApp: false },
    events,
    categories: Object.keys(eventsByCategory("seller")),
  });
}

// ── Admin notification preferences ──

export async function handleAdminGetPreferences(req: Request, res: Response): Promise<void> {
  const userId = req.userId!;
  const prefs = await NotificationPreference.findOne({ userId }).lean();
  const prefEvents = indexEvents(prefs?.events);
  const events = allEvents("admin").map((evt) => {
    const userPref = prefEvents[evt.key];
    return {
      key: evt.key,
      category: evt.category,
      label: evt.label,
      description: evt.description,
      // WhatsApp is temporarily unsupported — hide it from the preferences UI
      // so users can't toggle a channel that no-ops on send.
      channels: evt.channels.filter((c) => c !== "whatsapp"),
      mandatory: !!evt.mandatory,
      settings: {
        email: userPref?.email ?? evt.defaultEnabled.email,
        whatsapp: userPref?.whatsapp ?? evt.defaultEnabled.whatsapp,
        inApp: userPref?.inApp ?? evt.defaultEnabled.inApp,
      },
    };
  });
  res.json({
    mute: prefs?.mute ?? { email: false, whatsapp: false, inApp: false },
    events,
    categories: Object.keys(eventsByCategory("admin")),
  });
}

async function applyPreferenceUpdate(
  userId: string,
  body: {
    event?: string;
    channel?: "email" | "whatsapp" | "inApp";
    enabled?: boolean;
    mute?: { email?: boolean; whatsapp?: boolean; inApp?: boolean };
  },
): Promise<{ ok: true } | { error: string }> {
  const { event, channel, enabled, mute } = body;
  const hasEventChange = !!(event && channel && typeof enabled === "boolean");
  const hasMuteChange = !!mute && Object.values(mute).some((v) => typeof v === "boolean");

  if (!hasEventChange && !hasMuteChange) {
    return { error: "Nothing to update" };
  }

  // Mute flags — flat dot-path $set is safe (no dynamic keys).
  const muteSet: Record<string, unknown> = {};
  if (mute) {
    if (typeof mute.email === "boolean") muteSet["mute.email"] = mute.email;
    if (typeof mute.whatsapp === "boolean") muteSet["mute.whatsapp"] = mute.whatsapp;
    if (typeof mute.inApp === "boolean") muteSet["mute.inApp"] = mute.inApp;
  }

  if (hasEventChange) {
    // Try to update the existing array element with this event key.
    const updated = await NotificationPreference.updateOne(
      { userId, "events.key": event },
      {
        $set: { ...muteSet, [`events.$.${channel}`]: enabled },
      },
    );

    // No matching array element — either the doc is missing, the entry doesn't
    // exist yet, or the doc still holds the legacy Map shape (`events: {}`).
    // Read once, merge, and rewrite the events array wholesale so this path
    // also migrates legacy docs forward on first write.
    if (updated.matchedCount === 0) {
      const evtDef = getEvent(event!);
      const existing = await NotificationPreference.findOne({ userId }).lean();
      const currentByKey = indexEvents(existing?.events);
      const newEntry: EventPref = currentByKey[event!] ?? {
        key: event!,
        email: evtDef?.defaultEnabled.email ?? true,
        whatsapp: evtDef?.defaultEnabled.whatsapp ?? false,
        inApp: evtDef?.defaultEnabled.inApp ?? true,
      };
      newEntry[channel!] = enabled!;
      currentByKey[event!] = newEntry;

      await NotificationPreference.updateOne(
        { userId },
        {
          $set: { ...muteSet, events: Object.values(currentByKey) },
          $setOnInsert: { userId },
        },
        { upsert: true },
      );
    }
  } else if (hasMuteChange) {
    await NotificationPreference.updateOne(
      { userId },
      { $set: muteSet, $setOnInsert: { userId } },
      { upsert: true },
    );
  }

  return { ok: true };
}

export async function handleAdminUpdatePreferences(req: Request, res: Response): Promise<void> {
  const result = await applyPreferenceUpdate(req.userId!, req.body);
  if ("error" in result) {
    res.status(400).json(result);
    return;
  }
  res.json(result);
}

export async function handleUpdatePreferences(req: Request, res: Response): Promise<void> {
  const result = await applyPreferenceUpdate(req.userId!, req.body);
  if ("error" in result) {
    res.status(400).json(result);
    return;
  }
  res.json(result);
}
