import type { Request, Response } from "express";
import mongoose from "mongoose";
import {
  SupportTicket,
  TICKET_CATEGORIES,
  TICKET_PRIORITIES,
  TICKET_STATUSES,
  type ITicketAttachment,
  type TicketCategory,
  type TicketPriority,
  type TicketStatus,
} from "../models/SupportTicket.js";
import { notifyAsync, notifyAdmins } from "../services/notificationService.js";
import { emitToUser, emitToAdmins } from "../services/realtime.js";
import { uploadDocument, downloadDocument } from "../services/storage.js";
import { MIME_TO_EXT } from "../config/constants.js";
import { User, UserRole } from "../models/User.js";
import { recordAudit } from "../utils/auditLog.js";
import { PERMISSIONS } from "../config/permissions.js";
import { generateTicketId } from "../services/idGenerator.js";

/**
 * For a given seller, find the staff admins that have the seller (or its
 * owner if the seller is a team member) in their `assignedSellerIds`. These
 * are the admins notified about the ticket. Superadmins are NOT included
 * here — they always see all tickets via the global queue.
 */
async function resolveAssigneeAdmins(sellerUserId: string): Promise<mongoose.Types.ObjectId[]> {
  const seller = await User.findById(sellerUserId).select("parentUserId").lean();
  if (!seller) return [];
  const ownerId = seller.parentUserId ?? new mongoose.Types.ObjectId(sellerUserId);
  const admins = await User.find({
    role: UserRole.ADMIN,
    isActive: true,
    $or: [{ assignedSellerIds: ownerId }, { canAccessAllSellers: true }],
  })
    .select("_id")
    .lean();
  return admins.map((a) => a._id);
}

async function storeAttachments(
  ticketId: string,
  messageId: string,
  files: Express.Multer.File[] | undefined,
): Promise<ITicketAttachment[]> {
  if (!files || files.length === 0) return [];
  const results: ITicketAttachment[] = [];
  for (const file of files) {
    const ext = MIME_TO_EXT[file.mimetype] || file.originalname.split(".").pop() || "bin";
    const attachmentId = new mongoose.Types.ObjectId();
    const key = `support-tickets/${ticketId}/${messageId}/${attachmentId.toString()}.${ext}`;
    await uploadDocument(key, file.buffer, file.mimetype);
    results.push({
      _id: attachmentId,
      url: key,
      name: file.originalname,
      contentType: file.mimetype,
      size: file.size,
    });
  }
  return results;
}

// ── Seller endpoints ──

export async function handleSellerListTickets(req: Request, res: Response): Promise<void> {
  const userId = req.userId!;
  const status = req.query.status as TicketStatus | undefined;
  const filter: Record<string, unknown> = { userId };
  if (status && TICKET_STATUSES.includes(status)) filter.status = status;
  const tickets = await SupportTicket.find(filter)
    .sort({ lastMessageAt: -1 })
    .select("-messages")
    .lean();
  res.json({ items: tickets });
}

export async function handleSellerCreateTicket(req: Request, res: Response): Promise<void> {
  const userId = req.userId!;
  const { subject, category, priority, message, relatedOrderId } = req.body as {
    subject?: string;
    category?: TicketCategory;
    priority?: TicketPriority;
    message?: string;
    relatedOrderId?: string;
  };
  const files = (req.files as Express.Multer.File[] | undefined) ?? [];
  if (!subject?.trim() || (!message?.trim() && files.length === 0)) {
    res.status(400).json({ error: "subject and either a message or attachment are required" });
    return;
  }

  const ticketId = new mongoose.Types.ObjectId();
  const messageId = new mongoose.Types.ObjectId();
  const attachments = await storeAttachments(ticketId.toString(), messageId.toString(), files);
  const assigneeAdminIds = await resolveAssigneeAdmins(userId);

  const ticket = await SupportTicket.create({
    _id: ticketId,
    ticketNumber: await generateTicketId(),
    userId,
    subject: subject.trim(),
    category: category && TICKET_CATEGORIES.includes(category) ? category : "general",
    priority: priority && TICKET_PRIORITIES.includes(priority) ? priority : "medium",
    relatedOrderId,
    assigneeAdminIds,
    messages: [
      {
        _id: messageId,
        fromRole: "seller",
        fromUserId: new mongoose.Types.ObjectId(userId),
        body: message?.trim() ?? "",
        attachments,
        createdAt: new Date(),
      },
    ],
    lastMessageAt: new Date(),
    unreadByAdmin: 1,
    unreadBySeller: 0,
  });

  notifyAsync({
    userId,
    event: "support.ticket_created",
    data: {
      ticketNumber: ticket.ticketNumber,
      ticketId: ticket._id.toString(),
      subject: ticket.subject,
    },
  });
  emitToAdmins("support:new_ticket", {
    _id: ticket._id,
    ticketNumber: ticket.ticketNumber,
    subject: ticket.subject,
  });

  (async () => {
    const seller = await User.findById(userId).select("name firstName email").lean();
    const sellerName = seller?.name ?? seller?.firstName ?? "A seller";
    notifyAdmins("admin.new_support_ticket", {
      ticketNumber: ticket.ticketNumber,
      ticketId: ticket._id.toString(),
      subject: ticket.subject,
      sellerName,
      sellerEmail: seller?.email ?? "",
    });
    // Also notify the specifically assigned staff admins (per-seller routing)
    for (const adminId of assigneeAdminIds) {
      notifyAsync({
        userId: adminId.toString(),
        event: "admin.support_ticket_assigned",
        data: {
          ticketNumber: ticket.ticketNumber,
          ticketId: ticket._id.toString(),
          subject: ticket.subject,
          sellerName,
        },
      });
    }
  })().catch(() => {});

  res.status(201).json({ ticket });
}

export async function handleSellerGetTicket(req: Request, res: Response): Promise<void> {
  const userId = req.userId!;
  const { id } = req.params;
  if (!mongoose.isValidObjectId(id)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const ticket = await SupportTicket.findOneAndUpdate(
    { _id: id, userId },
    { $set: { unreadBySeller: 0 } },
    { new: true },
  ).lean();
  if (!ticket) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  res.json({ ticket });
}

export async function handleSellerReply(req: Request, res: Response): Promise<void> {
  const userId = req.userId!;
  const { id } = req.params;
  const { message } = req.body as { message?: string };
  const files = (req.files as Express.Multer.File[] | undefined) ?? [];
  if (!message?.trim() && files.length === 0) {
    res.status(400).json({ error: "message or attachment required" });
    return;
  }
  const ticket = await SupportTicket.findOne({ _id: id, userId });
  if (!ticket) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  const messageId = new mongoose.Types.ObjectId();
  const attachments = await storeAttachments(ticket._id.toString(), messageId.toString(), files);
  ticket.messages.push({
    _id: messageId,
    fromRole: "seller",
    fromUserId: new mongoose.Types.ObjectId(userId),
    body: message?.trim() ?? "",
    attachments,
    createdAt: new Date(),
  });
  ticket.lastMessageAt = new Date();
  ticket.unreadByAdmin += 1;
  if (ticket.status === "resolved" || ticket.status === "closed") ticket.status = "open";
  await ticket.save();
  emitToAdmins("support:ticket_updated", { _id: ticket._id });

  (async () => {
    const seller = await User.findById(userId).select("name firstName").lean();
    const preview = (message?.trim() || `📎 ${attachments.length} attachment${attachments.length > 1 ? "s" : ""}`).slice(0, 140);
    notifyAdmins("admin.support_ticket_reply", {
      ticketNumber: ticket.ticketNumber,
      ticketId: ticket._id.toString(),
      sellerName: seller?.name ?? seller?.firstName ?? "A seller",
      preview,
    });
  })().catch(() => {});

  res.json({ ticket });
}

// ── Admin endpoints ──

export async function handleAdminListTickets(req: Request, res: Response): Promise<void> {
  const scope = req.adminScope!;
  const status = req.query.status as TicketStatus | undefined;
  const filter: Record<string, unknown> = { ...scope.scopeFilter("userId") };
  if (status && TICKET_STATUSES.includes(status)) filter.status = status;
  const tickets = await SupportTicket.find(filter)
    .sort({ lastMessageAt: -1 })
    .select("-messages")
    .populate("userId", "name email businessName")
    .lean();
  res.json({ items: tickets });
}

export async function handleAdminGetTicket(req: Request, res: Response): Promise<void> {
  const { id } = req.params;
  if (!mongoose.isValidObjectId(id)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  // Pre-fetch userId for scope check before mutating unreadByAdmin
  const existing = await SupportTicket.findById(id).select("userId").lean();
  if (!existing) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  req.adminScope!.assertCanAccessSeller(existing.userId.toString());
  const ticket = await SupportTicket.findByIdAndUpdate(
    id,
    { $set: { unreadByAdmin: 0 } },
    { new: true },
  )
    .populate("userId", "name email businessName contactNumber")
    .lean();
  if (!ticket) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  res.json({ ticket });
}

export async function handleAdminReply(req: Request, res: Response): Promise<void> {
  req.adminScope!.requirePermission(PERMISSIONS.SUPPORT_TICKET_REPLY);
  const adminId = req.userId!;
  const { id } = req.params;
  const { message } = req.body as { message?: string };
  const files = (req.files as Express.Multer.File[] | undefined) ?? [];
  if (!message?.trim() && files.length === 0) {
    res.status(400).json({ error: "message or attachment required" });
    return;
  }
  const ticket = await SupportTicket.findById(id);
  if (!ticket) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  req.adminScope!.assertCanAccessSeller(ticket.userId.toString());
  const messageId = new mongoose.Types.ObjectId();
  const attachments = await storeAttachments(ticket._id.toString(), messageId.toString(), files);
  ticket.messages.push({
    _id: messageId,
    fromRole: "admin",
    fromUserId: new mongoose.Types.ObjectId(adminId),
    body: message?.trim() ?? "",
    attachments,
    createdAt: new Date(),
  });
  ticket.lastMessageAt = new Date();
  ticket.unreadBySeller += 1;
  if (ticket.status === "open") ticket.status = "pending";
  await ticket.save();

  notifyAsync({
    userId: ticket.userId.toString(),
    event: "support.ticket_reply",
    data: {
      ticketNumber: ticket.ticketNumber,
      ticketId: ticket._id.toString(),
      preview: (message?.trim() || `📎 ${attachments.length} attachment${attachments.length > 1 ? "s" : ""}`).slice(0, 140),
    },
  });
  emitToUser(ticket.userId.toString(), "support:ticket_updated", { _id: ticket._id });
  recordAudit(req, {
    action: PERMISSIONS.SUPPORT_TICKET_REPLY,
    targetType: "SupportTicket",
    targetId: ticket._id,
    sellerId: ticket.userId,
    metadata: { ticketNumber: ticket.ticketNumber, attachments: attachments.length },
  });
  res.json({ ticket });
}

// ── Attachment serving ──

async function serveAttachment(
  req: Request,
  res: Response,
  opts: { requireOwner: boolean },
): Promise<void> {
  const { id, attachmentId } = req.params;
  if (!mongoose.isValidObjectId(id) || !mongoose.isValidObjectId(attachmentId)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  const filter: Record<string, unknown> = { _id: id };
  if (opts.requireOwner) filter.userId = req.userId;
  const ticket = await SupportTicket.findOne(filter).select("messages userId").lean();
  if (!ticket) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  let attachment: ITicketAttachment | undefined;
  for (const m of ticket.messages ?? []) {
    const a = (m.attachments ?? []).find((x) => x._id?.toString() === attachmentId);
    if (a) {
      attachment = a;
      break;
    }
  }
  if (!attachment) {
    res.status(404).json({ error: "Attachment not found" });
    return;
  }
  try {
    const { buffer, contentType } = await downloadDocument(attachment.url);
    res.set({
      "Content-Type": contentType || attachment.contentType,
      "Content-Disposition": `inline; filename="${attachment.name}"`,
      "Content-Length": String(buffer.length),
    });
    res.send(buffer);
  } catch {
    res.status(404).json({ error: "File not found" });
  }
}

export async function handleSellerGetAttachment(req: Request, res: Response): Promise<void> {
  await serveAttachment(req, res, { requireOwner: true });
}

export async function handleAdminGetAttachment(req: Request, res: Response): Promise<void> {
  // Pre-fetch ticket userId for scope check (admin path bypasses ownership)
  const { id } = req.params;
  if (mongoose.isValidObjectId(id)) {
    const ticket = await SupportTicket.findById(id).select("userId").lean();
    if (ticket) req.adminScope!.assertCanAccessSeller(ticket.userId.toString());
  }
  await serveAttachment(req, res, { requireOwner: false });
}

export async function handleAdminUpdateStatus(req: Request, res: Response): Promise<void> {
  req.adminScope!.requirePermission(PERMISSIONS.SUPPORT_TICKET_UPDATE_STATUS);
  const { id } = req.params;
  const existing = await SupportTicket.findById(id).select("userId status priority").lean();
  if (!existing) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  req.adminScope!.assertCanAccessSeller(existing.userId.toString());

  const { status, priority } = req.body as { status?: TicketStatus; priority?: TicketPriority };
  const update: Record<string, unknown> = {};
  if (status && TICKET_STATUSES.includes(status)) update.status = status;
  if (priority && TICKET_PRIORITIES.includes(priority)) update.priority = priority;
  if (Object.keys(update).length === 0) {
    res.status(400).json({ error: "Nothing to update" });
    return;
  }
  const ticket = await SupportTicket.findByIdAndUpdate(id, { $set: update }, { new: true }).lean();
  if (!ticket) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  if (status === "resolved") {
    notifyAsync({
      userId: ticket.userId.toString(),
      event: "support.ticket_resolved",
      data: {
        ticketNumber: ticket.ticketNumber,
        ticketId: ticket._id.toString(),
      },
    });
  }
  emitToUser(ticket.userId.toString(), "support:ticket_updated", { _id: ticket._id });
  recordAudit(req, {
    action: PERMISSIONS.SUPPORT_TICKET_UPDATE_STATUS,
    targetType: "SupportTicket",
    targetId: ticket._id,
    sellerId: ticket.userId,
    metadata: { from: { status: existing.status, priority: existing.priority }, to: update },
  });
  res.json({ ticket });
}
