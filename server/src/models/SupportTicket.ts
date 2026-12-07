import mongoose, { Schema, type Document } from "mongoose";

export const TICKET_STATUSES = ["open", "pending", "resolved", "closed"] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];

export const TICKET_PRIORITIES = ["low", "medium", "high", "urgent"] as const;
export type TicketPriority = (typeof TICKET_PRIORITIES)[number];

export const TICKET_CATEGORIES = [
  "order",
  "payment",
  "kyc",
  "wallet",
  "technical",
  "general",
] as const;
export type TicketCategory = (typeof TICKET_CATEGORIES)[number];

export interface ITicketAttachment {
  _id: mongoose.Types.ObjectId;
  url: string;
  name: string;
  contentType: string;
  size: number;
}

export interface ITicketMessage {
  _id: mongoose.Types.ObjectId;
  fromRole: "seller" | "admin";
  fromUserId: mongoose.Types.ObjectId;
  body: string;
  attachments?: ITicketAttachment[];
  createdAt: Date;
}

export interface ISupportTicket extends Document {
  _id: mongoose.Types.ObjectId;
  ticketNumber: string;
  userId: mongoose.Types.ObjectId;
  subject: string;
  category: TicketCategory;
  priority: TicketPriority;
  status: TicketStatus;
  relatedOrderId?: string;
  /**
   * Staff admins routed to this ticket — populated at create time from the
   * inverse of `User.assignedSellerIds` (whoever has this seller assigned).
   * Used for notification routing; visibility is enforced separately by the
   * scope filter on `userId`. Empty array means no staff admin is assigned →
   * ticket falls through to the global queue (superadmin only).
   */
  assigneeAdminIds: mongoose.Types.ObjectId[];
  messages: ITicketMessage[];
  lastMessageAt: Date;
  unreadBySeller: number;
  unreadByAdmin: number;
  createdAt: Date;
  updatedAt: Date;
}

const attachmentSchema = new Schema<ITicketAttachment>(
  {
    url: { type: String, required: true },
    name: { type: String, required: true },
    contentType: { type: String, required: true },
    size: { type: Number, required: true },
  },
  { _id: true },
);

const messageSchema = new Schema<ITicketMessage>(
  {
    fromRole: { type: String, enum: ["seller", "admin"], required: true },
    fromUserId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    body: { type: String, trim: true, default: "" },
    attachments: { type: [attachmentSchema], default: [] },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: true },
);

const ticketSchema = new Schema<ISupportTicket>(
  {
    ticketNumber: { type: String, required: true, unique: true, index: true },
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    subject: { type: String, required: true, trim: true },
    category: { type: String, enum: TICKET_CATEGORIES, default: "general" },
    priority: { type: String, enum: TICKET_PRIORITIES, default: "medium" },
    status: { type: String, enum: TICKET_STATUSES, default: "open", index: true },
    relatedOrderId: { type: String, trim: true },
    assigneeAdminIds: [{ type: Schema.Types.ObjectId, ref: "User", index: true }],
    messages: { type: [messageSchema], default: [] },
    lastMessageAt: { type: Date, default: Date.now },
    unreadBySeller: { type: Number, default: 0 },
    unreadByAdmin: { type: Number, default: 1 },
  },
  { timestamps: true },
);

ticketSchema.index({ userId: 1, status: 1, lastMessageAt: -1 });
ticketSchema.index({ status: 1, lastMessageAt: -1 });

export const SupportTicket = mongoose.model<ISupportTicket>(
  "SupportTicket",
  ticketSchema, "demo_panel_support_tickets",
);
