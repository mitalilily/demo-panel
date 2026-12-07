import mongoose, { Schema, type Document } from "mongoose";

export type NotificationChannel = "email" | "whatsapp" | "inApp";

export interface INotification extends Document {
  _id: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  event: string;
  category: string;
  title: string;
  body: string;
  link?: string;
  data?: Record<string, unknown>;
  readAt?: Date | null;
  channelsDelivered: NotificationChannel[];
  createdAt: Date;
  updatedAt: Date;
}

const notificationSchema = new Schema<INotification>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    event: { type: String, required: true, index: true },
    category: { type: String, required: true },
    title: { type: String, required: true },
    body: { type: String, required: true },
    link: { type: String },
    data: { type: Schema.Types.Mixed },
    readAt: { type: Date, default: null },
    channelsDelivered: [{ type: String }],
  },
  { timestamps: true },
);

notificationSchema.index({ userId: 1, readAt: 1, createdAt: -1 });

export const Notification = mongoose.model<INotification>(
  "Notification",
  notificationSchema, "demo_panel_notifications",
);
