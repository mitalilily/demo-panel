import mongoose, { Schema, type Document } from "mongoose";

export interface EventPref {
  key: string;
  email: boolean;
  whatsapp: boolean;
  inApp: boolean;
}

export interface INotificationPreference extends Document {
  _id: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  /** Per-event channel settings. Missing entry = use event's defaultEnabled. */
  events: EventPref[];
  /** Global mute flags — override per-event. */
  mute: { email: boolean; whatsapp: boolean; inApp: boolean };
  createdAt: Date;
  updatedAt: Date;
}

// Array of sub-docs instead of a Map because event keys contain dots (e.g.
// "auth.otp", "support.ticket_reply") and Mongoose Maps reject dotted keys.
const eventPrefSchema = new Schema<EventPref>(
  {
    key: { type: String, required: true },
    email: { type: Boolean, default: true },
    whatsapp: { type: Boolean, default: false },
    inApp: { type: Boolean, default: true },
  },
  { _id: false },
);

const prefsSchema = new Schema<INotificationPreference>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, unique: true },
    events: { type: [eventPrefSchema], default: [] },
    mute: {
      email: { type: Boolean, default: false },
      whatsapp: { type: Boolean, default: false },
      inApp: { type: Boolean, default: false },
    },
  },
  { timestamps: true },
);

export const NotificationPreference = mongoose.model<INotificationPreference>(
  "NotificationPreference",
  prefsSchema, "demo_panel_notification_preferences",
);
