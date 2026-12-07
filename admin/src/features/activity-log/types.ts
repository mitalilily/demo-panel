/**
 * Global activity-log feature types. Mirrors the audit log API shape from
 * `server/src/controllers/adminAuditLog.controller.ts`.
 */

export interface AuditLogEntry {
  _id: string;
  actorAdminId: string;
  actorRole: "admin" | "superadmin";
  actorName: string;
  action: string;
  targetType: string;
  targetId: string;
  sellerId: string | null;
  sellerName: string | null;
  metadata: Record<string, unknown>;
  ipAddress?: string;
  userAgent?: string;
  createdAt: string;
}

export interface ListAuditLogsResponse {
  items: AuditLogEntry[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

export interface AuditLogFilters {
  actorAdminId?: string;
  sellerId?: string;
  action?: string;
  targetType?: string;
  from?: string;
  to?: string;
  page?: number;
  limit?: number;
}
