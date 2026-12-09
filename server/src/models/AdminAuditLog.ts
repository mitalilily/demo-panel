import mongoose, { Schema, type Document } from "mongoose";

export const AUDIT_TARGET_TYPES = [
  "FranchiseApplication", "FranchisePartner", "FranchiseSettlement", "TransportBooking",
  "Recipient", "PickupAddress", "PickupRequest", "ContactEnquiry", "RechargeRequest", "OperationalSetting", "CourierBrand", "ShipmentDraft", "WeightFreeze", "OperationDocument", "InternationalAccount", "Webhook",
  "Order",
  "User",
  "Wallet",
  "WalletTransaction",
  "Kyc",
  "BankAccount",
  "Invoice",
  "CreditBillingSetting",
  "CreditStatement",
  "CreditSettlement",
  "WeightDiscrepancy",
  "CodRemittance",
  "SupportTicket",
  "AdminStaff",
  "RolePreset",
  "Expense",
  "ExpenseCategory",
  "CostCenter",
  "CourierTaxProfile",
  "CourierNote",
  "Courier",
] as const;

export type AuditTargetType = (typeof AUDIT_TARGET_TYPES)[number];

/**
 * Append-only audit trail of every admin mutation (and a few sensitive reads).
 * Read endpoints are not logged — would flood the table.
 *
 * `actorName` and `sellerName` are denormalized at write time so the UI can
 * render entries even if the referenced user is later renamed or deleted.
 */
export interface IAdminAuditLog extends Document {
  _id: mongoose.Types.ObjectId;
  actorAdminId: mongoose.Types.ObjectId;
  actorRole: "admin" | "superadmin";
  actorName: string;
  action: string; // permission key (e.g. "wallet.adjust") or staff op (e.g. "staff.assign-sellers")
  targetType: AuditTargetType;
  targetId: mongoose.Types.ObjectId;
  sellerId?: mongoose.Types.ObjectId | null;
  sellerName?: string | null;
  metadata: Record<string, unknown>;
  ipAddress?: string;
  userAgent?: string;
  createdAt: Date;
}

const adminAuditLogSchema = new Schema<IAdminAuditLog>(
  {
    actorAdminId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    actorRole: { type: String, enum: ["admin", "superadmin"], required: true },
    actorName: { type: String, required: true },
    action: { type: String, required: true, index: true },
    targetType: { type: String, enum: AUDIT_TARGET_TYPES, required: true },
    targetId: { type: Schema.Types.ObjectId, required: true },
    sellerId: { type: Schema.Types.ObjectId, ref: "User", default: null, index: true },
    sellerName: { type: String, default: null },
    metadata: { type: Schema.Types.Mixed, default: {} },
    ipAddress: { type: String },
    userAgent: { type: String },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
  },
);

adminAuditLogSchema.index({ actorAdminId: 1, createdAt: -1 });
adminAuditLogSchema.index({ sellerId: 1, createdAt: -1 });
adminAuditLogSchema.index({ targetType: 1, targetId: 1, createdAt: -1 });

export const AdminAuditLog = mongoose.model<IAdminAuditLog>(
  "AdminAuditLog",
  adminAuditLogSchema, "demo_panel_admin_audit_logs",
);
