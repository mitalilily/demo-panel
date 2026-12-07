import type { Request, Response, NextFunction } from "express";
import mongoose from "mongoose";
import { User, UserRole } from "../models/User.js";

type ScopeFilter = Record<string, unknown>;
import { AppError } from "../utils/AppError.js";
import logger from "../config/logger.js";

/**
 * Scoping context for admin/superadmin requests.
 *
 * Mounted by `attachAdminScope` after `requireAdminAuth`. Every admin
 * controller that lists or mutates seller-scoped data should consult this
 * object — `scopeFilter()` for queries, `assertCanAccessSeller()` for detail
 * mutations, `requirePermission()` for action gates.
 *
 * Superadmins bypass every check (`isSuperadmin === true`, `scopeFilter()`
 * returns `{}`, every `has()` returns `true`).
 */
export interface AdminScope {
  adminId: string;
  adminName: string;
  role: UserRole.ADMIN | UserRole.SUPERADMIN;
  isSuperadmin: boolean;
  canAccessAllSellers: boolean;
  /** Raw assignment list (owner sellers only) — empty for superadmin or when canAccessAllSellers is true. */
  assignedSellerIds: mongoose.Types.ObjectId[];
  /**
   * Expanded list including team members of assigned sellers.
   * This is what `scopeFilter` uses, so resources stamped with a team-member
   * userId are still visible to the staff admin who is assigned the owner.
   * Empty array for superadmin (use `isSuperadmin` to skip filtering).
   */
  scopedSellerIds: mongoose.Types.ObjectId[];
  permissions: Set<string>;
  /** Permission check — always true for superadmin. */
  has(permission: string): boolean;
  /** Throws 403 if the staff admin lacks the permission. No-op for superadmin. */
  requirePermission(permission: string): void;
  /**
   * Returns a Mongo filter clause to merge into list/aggregate queries.
   *  - Superadmin: `{}` (no filter)
   *  - Staff admin: `{ [field]: { $in: scopedSellerIds } }`
   *  - Staff admin with no assignments: `{ [field]: { $in: [] } }` (matches nothing)
   *
   * The `field` defaults to `userId` since most scoped resources stamp
   * `userId` on the document.
   */
  scopeFilter(field?: string): ScopeFilter;
  /** Throws 403 if the seller (or its owner) is outside scope. No-op for superadmin. */
  assertCanAccessSeller(sellerId: mongoose.Types.ObjectId | string): void;
}

function toIdString(id: mongoose.Types.ObjectId | string): string {
  return typeof id === "string" ? id : id.toString();
}

function buildScope(opts: {
  adminId: string;
  adminName: string;
  role: UserRole.ADMIN | UserRole.SUPERADMIN;
  canAccessAllSellers?: boolean;
  assignedSellerIds: mongoose.Types.ObjectId[];
  scopedSellerIds: mongoose.Types.ObjectId[];
  permissions: string[];
}): AdminScope {
  const isSuperadmin = opts.role === UserRole.SUPERADMIN;
  const canAccessAllSellers = isSuperadmin || Boolean(opts.canAccessAllSellers);
  const permissions = new Set(opts.permissions);
  const scopedIdSet = new Set(opts.scopedSellerIds.map((id) => id.toString()));

  return {
    adminId: opts.adminId,
    adminName: opts.adminName,
    role: opts.role,
    isSuperadmin,
    canAccessAllSellers,
    assignedSellerIds: opts.assignedSellerIds,
    scopedSellerIds: opts.scopedSellerIds,
    permissions,
    has(permission) {
      return isSuperadmin || permissions.has(permission);
    },
    requirePermission(permission) {
      if (isSuperadmin) return;
      if (!permissions.has(permission)) {
        throw new AppError(
          403,
          "You don't have permission to do this. Ask your administrator.",
        );
      }
    },
    scopeFilter(field = "userId"): ScopeFilter {
      if (canAccessAllSellers) return {};
      return { [field]: { $in: opts.scopedSellerIds } };
    },
    assertCanAccessSeller(sellerId) {
      if (canAccessAllSellers) return;
      if (!scopedIdSet.has(toIdString(sellerId))) {
        throw new AppError(
          403,
          "You don't have access to this seller's data.",
        );
      }
    },
  };
}

/**
 * Loads the admin user and attaches `req.adminScope`. Must run AFTER
 * `requireAdminAuth`. For staff admins, expands assigned sellers to include
 * their team members (sub-accounts) so resources stamped with a team-member
 * userId remain visible.
 */
export async function attachAdminScope(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const adminId = req.userId;
  if (!adminId) {
    res.status(401).json({ error: "Authentication required" });
    return;
  }

  try {
    const admin = await User.findById(adminId)
      .select("role name firstName lastName email assignedSellerIds canAccessAllSellers permissions isActive")
      .lean();

    if (!admin) {
      logger.warn(`[AdminScope] Admin not found: ${adminId}`);
      res.status(401).json({ error: "Admin user not found" });
      return;
    }

    if (!admin.isActive) {
      logger.warn(`[AdminScope] Inactive admin attempted access: ${adminId}`);
      res.status(403).json({ error: "Your account has been deactivated." });
      return;
    }

    if (admin.role !== UserRole.ADMIN && admin.role !== UserRole.SUPERADMIN) {
      logger.warn(`[AdminScope] Non-admin role ${admin.role} on admin route for userId=${adminId}`);
      res.status(403).json({ error: "Access denied" });
      return;
    }

    const adminName =
      admin.name?.trim() ||
      [admin.firstName, admin.lastName].filter(Boolean).join(" ").trim() ||
      admin.email ||
      "Admin";

    let scopedSellerIds: mongoose.Types.ObjectId[] = [];
    const assignedSellerIds = (admin.assignedSellerIds ?? []) as mongoose.Types.ObjectId[];

    if (admin.role === UserRole.ADMIN && !admin.canAccessAllSellers) {
      // Expand assigned owners → owners ∪ their team members
      if (assignedSellerIds.length === 0) {
        scopedSellerIds = [];
      } else {
        const teamMembers = await User.find({
          parentUserId: { $in: assignedSellerIds },
        })
          .select("_id")
          .lean();
        const merged = new Map<string, mongoose.Types.ObjectId>();
        for (const id of assignedSellerIds) merged.set(id.toString(), id);
        for (const tm of teamMembers) merged.set(tm._id.toString(), tm._id);
        scopedSellerIds = Array.from(merged.values());
      }
    }

    req.adminScope = buildScope({
      adminId,
      adminName,
      role: admin.role,
      canAccessAllSellers: admin.canAccessAllSellers,
      assignedSellerIds,
      scopedSellerIds,
      permissions: admin.permissions ?? [],
    });

    next();
  } catch (err) {
    logger.error(`[AdminScope] Unexpected error for adminId=${adminId}`, err);
    res.status(500).json({ error: "Failed to load admin scope" });
  }
}
