import axios from "axios";
import { WhatsappSettings, type WaStatus } from "../models/WhatsappSettings.js";
import { WhatsappMessage } from "../models/WhatsappMessage.js";
import { ConversationState } from "../models/ConversationState.js";
import { Wallet } from "../models/Wallet.js";
import { createWalletTransaction } from "./wallet.js";
import { TransactionType } from "../models/WalletTransaction.js";
import type { IOrder } from "../models/Order.js";
import logger from "../config/logger.js";

const TAG = "[WhatsApp]";

const COMBOT_DOMAIN = process.env.COMBOT_DOMAIN ?? "";
const COMBOT_TOKEN = process.env.COMBOT_ACCESS_TOKEN ?? "";
const COMBOT_VERSION = process.env.COMBOT_API_VERSION ?? "v19.0";
const COMBOT_DEFAULT_PHONE_ID = process.env.COMBOT_PHONE_NUMBER_ID ?? "";
const PRICE_PER_MSG = 0.99;
const TRACKING_BASE = process.env.TRACKING_BASE_URL ?? `${process.env.CLIENT_URL ?? "http://localhost:5111"}/track`;

// ── Template name → WaStatus mapping ──
const ORDER_STATUS_TO_WA: Record<string, WaStatus | null> = {
  shipped: "pickup",
  pickup_initiated: "pickup",
  out_for_delivery: "out_for_delivery",
  ndr: "ndr",
  delivered: "delivered",
  rto_initiated: "rto_warning",
  rto_in_transit: "rto_warning",
};

// ── Build template components for each template ──

function buildComponents(templateName: string, order: IOrder, brandName: string): object[] {
  const buyer = order.deliveryAddress?.contactName ?? "Customer";
  const product = order.products?.[0]?.name ?? "your order";
  const brand = brandName;
  const courierId = order.serviceProvider ?? "courier";
  const awb = order.awb ?? "";
  const orderId = order.orderId ?? "";
  const trackUrl = `${TRACKING_BASE}/${awb}`;
  const now = new Date();
  const dateStr = now.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
  const edd = order.expectedDeliveryDate
    ? new Date(order.expectedDeliveryDate).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })
    : dateStr;

  const bodyParams = (texts: string[]) => ({
    type: "body",
    parameters: texts.map((t) => ({ type: "text", text: t })),
  });

  switch (templateName) {
    case "pickup":
      return [bodyParams([buyer, product, brand, orderId, courierId, awb, edd, trackUrl])];

    case "out_for_delivery":
      return [bodyParams([buyer, product, brand, "6:00 PM", courierId, awb, trackUrl])];

    case "cod":
      return [bodyParams([buyer, product, brand, String(order.codAmount ?? 0), edd, courierId, awb, "support number"])];

    case "ndr":
      return [bodyParams([buyer, product, brand, orderId, dateStr, "support number"])];

    case "action_required":
      // No button components — com.bot renders the template's approved buttons automatically.
      return [bodyParams([buyer, product, brand, orderId, dateStr])];

    case "delivered":
      return [bodyParams([buyer, product, brand, orderId, dateStr, "support number"])];

    case "rto_warning": {
      const attempts = "3";
      const deadline = new Date(Date.now() + 24 * 60 * 60 * 1000).toLocaleDateString("en-IN", {
        day: "2-digit", month: "short", year: "numeric",
      });
      return [bodyParams([buyer, product, brand, attempts, deadline, orderId, "support number"])];
    }

    default:
      return [];
  }
}

// ── Call com.bot / Meta Graph API ──

async function callWhatsappApi(
  phoneNumberId: string,
  recipientPhone: string,
  templateName: string,
  components: object[],
): Promise<string> {
  if (!COMBOT_DOMAIN || !COMBOT_TOKEN) {
    throw new Error("WhatsApp API not configured (missing COMBOT_DOMAIN or COMBOT_ACCESS_TOKEN)");
  }

  const url = `${COMBOT_DOMAIN}/api/meta/${COMBOT_VERSION}/${phoneNumberId}/messages`;
  const body = {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to: recipientPhone,
    type: "template",
    template: {
      language: { policy: "deterministic", code: "en" },
      name: templateName,
      components,
    },
  };

  const response = await axios.post(url, body, {
    headers: {
      Authorization: `Bearer ${COMBOT_TOKEN}`,
      "Content-Type": "application/json",
    },
    timeout: 10_000,
  });

  // 1automations returns { message: { queue_id } } instead of Meta's { messages: [{ id }] }
  const messageId: string =
    response.data?.messages?.[0]?.id ??
    response.data?.message?.queue_id ??
    "";
  return messageId;
}

// ── Main: send notification for an order status change ──

export async function sendWhatsappOrderNotification(
  order: IOrder,
  newStatus: string,
): Promise<void> {
  try {
    const waStatus = ORDER_STATUS_TO_WA[newStatus];
    if (!waStatus) return;

    const settings = await WhatsappSettings.findOne({ userId: order.userId }).lean();
    if (!settings?.enabled) return;
    if (!settings.enabledStatuses.includes(waStatus)) return;
    const phoneNumberId = settings.phoneNumberId || COMBOT_DEFAULT_PHONE_ID;
    if (!phoneNumberId) return;

    // COD reminder is a special case — only for COD orders on out_for_delivery
    if (waStatus === "out_for_delivery" && order.paymentType === "cod" && settings.enabledStatuses.includes("cod_reminder")) {
      await _sendTemplate(order, settings, "cod", phoneNumberId);
    }
    await _sendTemplate(order, settings, waStatus, phoneNumberId);
  } catch (err) {
    logger.warn(`${TAG} Failed to send WA notification for order ${order.orderId}: ${(err as Error).message}`);
  }
}

type WaSettingsLean = {
  phoneNumberId: string;
  brandName: string;
  enabledStatuses: WaStatus[];
};

async function _sendTemplate(
  order: IOrder,
  settings: WaSettingsLean,
  templateName: string,
  phoneNumberId: string,
): Promise<void> {
  const sellerId = order.userId.toString();
  const buyerPhone = order.deliveryAddress?.phone ?? "";
  if (!buyerPhone) return;

  const components = buildComponents(templateName, order, settings!.brandName ?? "");

  // Debit wallet before sending (fail-fast if insufficient balance)
  const wallet = await Wallet.findOne({ userId: sellerId });
  if (!wallet || wallet.balance < PRICE_PER_MSG) {
    logger.warn(`${TAG} Seller ${sellerId} has insufficient wallet balance for WA message`);
    return;
  }

  let waMessageId = "";
  let status: "sent" | "failed" = "sent";
  let errorMessage: string | undefined;

  try {
    waMessageId = await callWhatsappApi(
      phoneNumberId,
      buyerPhone,
      templateName,
      components,
    );
  } catch (err) {
    status = "failed";
    errorMessage = (err as Error).message;
  }

  // Log the message
  await WhatsappMessage.create({
    sellerId: order.userId,
    orderId: order._id,
    orderDisplayId: order.orderId,
    buyerPhone,
    buyerName: order.deliveryAddress?.contactName ?? "",
    productName: order.products?.[0]?.name ?? "",
    templateName,
    status,
    waMessageId: waMessageId || undefined,
    errorMessage,
    cost: status === "sent" ? PRICE_PER_MSG : 0,
    sentAt: status === "sent" ? new Date() : undefined,
    failedAt: status === "failed" ? new Date() : undefined,
  });

  // Deduct from wallet only if message was sent
  if (status === "sent") {
    await createWalletTransaction({
      walletId: wallet._id.toString(),
      amount: PRICE_PER_MSG,
      type: TransactionType.DEBIT,
      reason: `WhatsApp notification — ${templateName} for order ${order.orderId}`,
      ref: order.orderId,
      meta: { templateName, buyerPhone, waMessageId },
    });
  }

  logger.info(`${TAG} Template "${templateName}" for order ${order.orderId} — status=${status} msgId=${waMessageId}`);
}

// ── Status update from WhatsApp webhook (delivery receipts) ──

export async function handleWhatsappStatusUpdate(
  waMessageId: string,
  status: "delivered" | "read" | "failed",
): Promise<void> {
  const update: Record<string, unknown> = { status };
  if (status === "delivered") update.deliveredAt = new Date();
  if (status === "read") update.readAt = new Date();
  if (status === "failed") update.failedAt = new Date();

  await WhatsappMessage.updateOne({ waMessageId }, { $set: update });
}

// ── Chatbot: send plain text back to buyer (within 24h session) ──

async function sendTextMessage(recipientPhone: string, text: string): Promise<void> {
  if (!COMBOT_DOMAIN || !COMBOT_TOKEN || !COMBOT_DEFAULT_PHONE_ID) return;
  const url = `${COMBOT_DOMAIN}/api/meta/${COMBOT_VERSION}/${COMBOT_DEFAULT_PHONE_ID}/messages`;
  await axios.post(url, {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to: recipientPhone,
    type: "text",
    text: { body: text, preview_url: false },
  }, {
    headers: { Authorization: `Bearer ${COMBOT_TOKEN}`, "Content-Type": "application/json" },
    timeout: 10_000,
  });
}

// Normalize button text labels → canonical payload IDs
function normalizePayload(raw: string): string {
  const MAP: Record<string, string> = {
    "update delivery address": "UPDATE_ADDRESS",
    "reschedule date & time":  "RESCHEDULE",
    "reschedule date and time":"RESCHEDULE",
    "cancel order":            "CANCEL_ORDER",
  };
  return MAP[raw.toLowerCase().trim()] ?? raw.toUpperCase().replace(/\s+/g, "_");
}

// ── Chatbot: handle a quick-reply button tap ──

async function handleButtonTap(phone: string, rawPayload: string): Promise<void> {
  const payload = normalizePayload(rawPayload);
  // Find the most recent action_required message sent to this buyer
  const lastMsg = await WhatsappMessage.findOne({ buyerPhone: phone, templateName: "action_required" })
    .sort({ createdAt: -1 })
    .lean();

  if (!lastMsg) {
    await sendTextMessage(phone, "We couldn't find your order. Please contact our support team.");
    return;
  }

  const expiresAt = new Date(Date.now() + 23 * 60 * 60 * 1000);
  const stateBase = {
    phone,
    orderId: lastMsg.orderDisplayId,
    orderObjectId: lastMsg.orderId,
    sellerId: lastMsg.sellerId,
    expiresAt,
  };

  switch (payload) {
    case "UPDATE_ADDRESS": {
      await ConversationState.findOneAndUpdate(
        { phone },
        { ...stateBase, step: "awaiting_address" },
        { upsert: true, new: true },
      );
      await sendTextMessage(
        phone,
        `Please reply with your new delivery address for order *${lastMsg.orderDisplayId}*.\n\nInclude: House/Flat No., Street, City, State, Pincode.`,
      );
      break;
    }
    case "RESCHEDULE": {
      await ConversationState.findOneAndUpdate(
        { phone },
        { ...stateBase, step: "awaiting_reschedule" },
        { upsert: true, new: true },
      );
      await sendTextMessage(
        phone,
        `Please reply with your preferred delivery date and time for order *${lastMsg.orderDisplayId}*.\n\nExample: "Tomorrow 3pm" or "26 Oct, 2pm-5pm"`,
      );
      break;
    }
    case "CANCEL_ORDER": {
      await ConversationState.findOneAndUpdate(
        { phone },
        { ...stateBase, step: "awaiting_cancel_confirm" },
        { upsert: true, new: true },
      );
      await sendTextMessage(
        phone,
        `Are you sure you want to cancel order *${lastMsg.orderDisplayId}*?\n\nReply *YES* to confirm or *NO* to keep your order.`,
      );
      break;
    }
    default:
      break;
  }
}

// ── Chatbot: handle buyer text reply ──

async function handleTextReply(phone: string, text: string): Promise<void> {
  const state = await ConversationState.findOne({ phone }).lean();
  if (!state) return; // No active conversation — ignore the message

  const { Order } = await import("../models/Order.js");
  const noteEntry = { text: "", createdAt: new Date() };

  switch (state.step) {
    case "awaiting_address": {
      noteEntry.text = `[WhatsApp] Buyer requested address update: ${text}`;
      await Order.findByIdAndUpdate(state.orderObjectId, { $push: { ndrNotes: noteEntry } });
      await ConversationState.deleteOne({ phone });
      await sendTextMessage(
        phone,
        `✅ Address update received for order *${state.orderId}*!\n\n"${text}"\n\nOur delivery team will contact you to confirm and attempt redelivery.`,
      );
      break;
    }
    case "awaiting_reschedule": {
      noteEntry.text = `[WhatsApp] Buyer requested reschedule: ${text}`;
      await Order.findByIdAndUpdate(state.orderObjectId, { $push: { ndrNotes: noteEntry } });
      await ConversationState.deleteOne({ phone });
      await sendTextMessage(
        phone,
        `✅ Reschedule request noted for order *${state.orderId}*!\n\nPreferred time: "${text}"\n\nOur delivery team will contact you to confirm.`,
      );
      break;
    }
    case "awaiting_cancel_confirm": {
      const upper = text.toUpperCase().trim();
      if (upper === "YES" || upper === "Y") {
        noteEntry.text = `[WhatsApp] Buyer requested cancellation`;
        await Order.findByIdAndUpdate(state.orderObjectId, { $push: { ndrNotes: noteEntry } });
        await ConversationState.deleteOne({ phone });
        await sendTextMessage(
          phone,
          `✅ Cancellation request noted for order *${state.orderId}*. Our team will process it and contact you shortly.`,
        );
      } else if (upper === "NO" || upper === "N") {
        await ConversationState.deleteOne({ phone });
        await sendTextMessage(
          phone,
          `👍 Great! Order *${state.orderId}* is still active. Our delivery team will attempt delivery again soon.`,
        );
      } else {
        await sendTextMessage(phone, `Please reply *YES* to confirm cancellation or *NO* to keep your order.`);
      }
      break;
    }
  }
}

// ── Chatbot: entry point called from webhook handler ──

export async function handleIncomingWhatsappMessage(
  phone: string,
  messageType: string,
  buttonPayload: string | null,
  textBody: string | null,
): Promise<void> {
  try {
    if (buttonPayload) {
      await handleButtonTap(phone, buttonPayload);
    } else if (textBody) {
      await handleTextReply(phone, textBody.trim());
    }
  } catch (err) {
    logger.warn(`${TAG} Chatbot error for ${phone}: ${(err as Error).message}`);
  }
}
