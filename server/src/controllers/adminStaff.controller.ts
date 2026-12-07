import type { Request, Response } from "express";
import mongoose from "mongoose";
import { User, UserRole, TeamRole } from "../models/User.js";
import { AdminAuditLog } from "../models/AdminAuditLog.js";
import { hashPassword, generateAndSetTempPassword } from "../services/auth.js";
import { notifyAsync } from "../services/notificationService.js";
import { recordAudit } from "../utils/auditLog.js";
import { isValidPermission } from "../config/permissions.js";
import { AppError } from "../utils/AppError.js";
import logger from "../config/logger.js";

const TAG = "[AdminStaff]";

interface FormattedStaff {
  id: string;
  name: string | null;
  email: string | null;
  phone: string | null;
  designation: string | null;
  roleLabel: string | null;
  isActive: boolean;
  lastLogin: string | null;
  canAccessAllSellers: boolean;
  assignedSellerIds: string[];
  permissions: string[];
  createdAt: string;
  updatedAt: string;
}

function formatStaff(user: {
  _id: unknown;
  name?: string;
  email?: string;
  phone?: string;
  designation?: string;
  roleLabel?: string;
  isActive: boolean;
  lastLogin?: Date;
  canAccessAllSellers?: boolean;
  assignedSellerIds?: mongoose.Types.ObjectId[];
  permissions?: string[];
  createdAt: Date;
  updatedAt: Date;
}): FormattedStaff {
  return {
    id: String(user._id),
    name: user.name ?? null,
    email: user.email ?? null,
    phone: user.phone ?? null,
    designation: user.designation ?? null,
    roleLabel: user.roleLabel ?? null,
    isActive: user.isActive,
    lastLogin: user.lastLogin ? user.lastLogin.toISOString() : null,
    canAccessAllSellers: Boolean(user.canAccessAllSellers),
    assignedSellerIds: (user.assignedSellerIds ?? []).map((id) => id.toString()),
    permissions: user.permissions ?? [],
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString(),
  };
}

/** Loads a staff admin by id, throwing 404 if missing or not a staff admin. */
async function loadStaff(id: string) {
  if (!mongoose.isValidObjectId(id)) {
    throw new AppError(400, "Invalid staff id");
  }
  const staff = await User.findOne({ _id: id, role: UserRole.ADMIN });
  if (!staff) {
    throw new AppError(404, "Team member not found");
  }
  return staff;
}

function validateAndFilterPermissions(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  for (const p of input) {
    if (typeof p === "string" && isValidPermission(p)) seen.add(p);
  }
  return Array.from(seen);
}

async function resolveSellerNames(
  ids: mongoose.Types.ObjectId[] | string[],
): Promise<string> {
  if (ids.length === 0) return "";
  const sellers = await User.find({ _id: { $in: ids } })
    .select("businessName name email")
    .lean();
  return sellers
    .map((s) => s.businessName ?? s.name ?? s.email ?? "Seller")
    .slice(0, 5)
    .join(", ") + (sellers.length > 5 ? `, +${sellers.length - 5} more` : "");
}

// ── List ──────────────────────────────────────────────────────────────

export async function handleListStaff(req: Request, res: Response) {
  const search = typeof req.query.search === "string" ? req.query.search.trim() : "";
  const page = Number(req.query.page) || 1;
  const limit = Math.min(100, Number(req.query.limit) || 20);
  const skip = (page - 1) * limit;
  const isActive = req.query.isActive;

  const filter: Record<string, unknown> = { role: UserRole.ADMIN };
  if (search) {
    const regex = { $regex: search, $options: "i" };
    filter.$or = [{ name: regex }, { email: regex }, { phone: regex }, { designation: regex }];
  }
  if (isActive === "true") filter.isActive = true;
  if (isActive === "false") filter.isActive = false;

  const [staff, total] = await Promise.all([
    User.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    User.countDocuments(filter),
  ]);

  res.json({
    items: staff.map((s) =>
      formatStaff({
        ...s,
        assignedSellerIds: s.assignedSellerIds ?? [],
        permissions: s.permissions ?? [],
      }),
    ),
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  });
}

// ── Detail ────────────────────────────────────────────────────────────

export async function handleGetStaff(req: Request, res: Response) {
  const staff = await loadStaff(req.params.id);
  // Populate assigned sellers with display info
  const assignedSellers = staff.assignedSellerIds.length
    ? await User.find({ _id: { $in: staff.assignedSellerIds } })
        .select("name businessName email phone")
        .lean()
    : [];

  res.json({
    staff: formatStaff(staff),
    assignedSellers: assignedSellers.map((s) => ({
      id: s._id.toString(),
      name: s.name ?? null,
      businessName: s.businessName ?? null,
      email: s.email ?? null,
      phone: s.phone ?? null,
    })),
  });
}

// ── Create ────────────────────────────────────────────────────────────

export async function handleCreateStaff(req: Request, res: Response) {
  const {
    name,
    email,
    phone,
    designation,
    password,
    assignedSellerIds = [],
    canAccessAllSellers = false,
    permissions = [],
    roleLabel,
  } = req.body as {
    name: string;
    email: string;
    phone?: string;
    designation?: string;
    password: string;
    assignedSellerIds?: string[];
    canAccessAllSellers?: boolean;
    permissions?: string[];
    roleLabel?: string;
  };

  // Reject if email or phone already exists
  const conflict = await User.findOne({
    $or: [{ email: email.toLowerCase() }, ...(phone ? [{ phone }] : [])],
  })
    .select("_id email phone")
    .lean();
  if (conflict) {
    throw new AppError(409, "A user with that email or phone already exists");
  }

  // Validate seller ids — every assigned id must be a real seller (owner)
  const sellerObjIds = canAccessAllSellers
    ? []
    : assignedSellerIds.map((id) => new mongoose.Types.ObjectId(id));
  if (sellerObjIds.length) {
    const matchedCount = await User.countDocuments({
      _id: { $in: sellerObjIds },
      role: UserRole.USER,
      teamRole: TeamRole.OWNER,
    });
    if (matchedCount !== sellerObjIds.length) {
      throw new AppError(400, "One or more assigned sellers are invalid");
    }
  }

  const passwordHash = await hashPassword(password);
  const staff = await User.create({
    name: name.trim(),
    email: email.toLowerCase().trim(),
    phone: phone?.trim(),
    designation: designation?.trim(),
    roleLabel: roleLabel?.trim(),
    passwordHash,
    role: UserRole.ADMIN,
    isActive: true,
    isVerified: true,
    onboardingComplete: true,
    canAccessAllSellers: Boolean(canAccessAllSellers),
    assignedSellerIds: sellerObjIds,
    permissions: validateAndFilterPermissions(permissions),
  });

  recordAudit(req, {
    action: "staff.create",
    targetType: "AdminStaff",
    targetId: staff._id,
    metadata: {
      email: staff.email,
      phone: staff.phone,
      assignedSellerCount: sellerObjIds.length,
      permissionCount: staff.permissions.length,
      roleLabel: staff.roleLabel,
    },
  });

  // Welcome email with the temp password
  notifyAsync({
    userId: staff._id.toString(),
    event: "staff.welcome",
    data: {
      email: staff.email,
      tempPassword: password,
      roleLabel: staff.roleLabel ?? "Team member",
    },
  });

  logger.info(`${TAG} Created staff admin ${staff.email} (${staff._id})`);
  res.status(201).json({ staff: formatStaff(staff) });
}

// ── Update profile (name, phone, designation, isActive) ──────────────

export async function handleUpdateStaff(req: Request, res: Response) {
  const staff = await loadStaff(req.params.id);
  const { name, phone, designation, isActive } = req.body as {
    name?: string;
    phone?: string;
    designation?: string;
    isActive?: boolean;
  };

  const before = {
    name: staff.name,
    phone: staff.phone,
    designation: staff.designation,
    isActive: staff.isActive,
  };

  if (typeof name === "string") staff.name = name.trim();
  if (typeof phone === "string") staff.phone = phone.trim();
  if (typeof designation === "string") staff.designation = designation.trim();
  const wasActive = staff.isActive;
  if (typeof isActive === "boolean") staff.isActive = isActive;

  await staff.save();

  recordAudit(req, {
    action: "staff.update",
    targetType: "AdminStaff",
    targetId: staff._id,
    metadata: {
      before,
      after: {
        name: staff.name,
        phone: staff.phone,
        designation: staff.designation,
        isActive: staff.isActive,
      },
    },
  });

  if (wasActive && !staff.isActive) {
    notifyAsync({ userId: staff._id.toString(), event: "staff.deactivated" });
  }

  res.json({ staff: formatStaff(staff) });
}

// ── Replace assigned sellers ──────────────────────────────────────────

export async function handleSetAssignedSellers(req: Request, res: Response) {
  const staff = await loadStaff(req.params.id);
  const { sellerIds, canAccessAllSellers } = req.body as {
    sellerIds?: string[];
    canAccessAllSellers?: boolean;
  };

  const willHaveAllAccess = Boolean(canAccessAllSellers);
  const newIds = willHaveAllAccess
    ? []
    : (sellerIds ?? []).map((id) => new mongoose.Types.ObjectId(id));

  if (!willHaveAllAccess && newIds.length) {
    const matchedCount = await User.countDocuments({
      _id: { $in: newIds },
      role: UserRole.USER,
      teamRole: TeamRole.OWNER,
    });
    if (matchedCount !== newIds.length) {
      throw new AppError(400, "One or more sellers are invalid");
    }
  }

  const oldAllAccess = Boolean(staff.canAccessAllSellers);
  const oldSet = new Set(staff.assignedSellerIds.map((id) => id.toString()));
  const newSet = new Set(newIds.map((id) => id.toString()));
  const added = newIds.filter((id) => !oldSet.has(id.toString()));
  const removed = staff.assignedSellerIds.filter((id) => !newSet.has(id.toString()));

  staff.canAccessAllSellers = willHaveAllAccess;
  staff.assignedSellerIds = newIds;
  await staff.save();

  recordAudit(req, {
    action: "staff.assign-sellers",
    targetType: "AdminStaff",
    targetId: staff._id,
    metadata: {
      canAccessAllSellers: willHaveAllAccess,
      previousCanAccessAllSellers: oldAllAccess,
      added: added.map((i) => i.toString()),
      removed: removed.map((i) => i.toString()),
      total: willHaveAllAccess ? "ALL" : newIds.length,
    },
  });

  if (willHaveAllAccess && !oldAllAccess) {
    notifyAsync({
      userId: staff._id.toString(),
      event: "staff.sellers_assigned",
      data: {
        count: "ALL",
        sellerList: "All current and future sellers",
      },
    });
  } else if (!willHaveAllAccess) {
    if (added.length > 0) {
      notifyAsync({
        userId: staff._id.toString(),
        event: "staff.sellers_assigned",
        data: {
          count: added.length,
          sellerList: await resolveSellerNames(added),
        },
      });
    }
    if (removed.length > 0) {
      notifyAsync({
        userId: staff._id.toString(),
        event: "staff.sellers_unassigned",
        data: {
          count: removed.length,
          sellerList: await resolveSellerNames(removed),
        },
      });
    }
  }

  res.json({ staff: formatStaff(staff) });
}

// ── Set permissions ───────────────────────────────────────────────────

export async function handleSetPermissions(req: Request, res: Response) {
  const staff = await loadStaff(req.params.id);
  const { permissions, roleLabel } = req.body as { permissions: string[]; roleLabel?: string };

  const before = {
    permissions: [...staff.permissions],
    roleLabel: staff.roleLabel,
  };

  staff.permissions = validateAndFilterPermissions(permissions);
  if (typeof roleLabel === "string") staff.roleLabel = roleLabel.trim();
  await staff.save();

  recordAudit(req, {
    action: "staff.set-permissions",
    targetType: "AdminStaff",
    targetId: staff._id,
    metadata: {
      before,
      after: { permissions: staff.permissions, roleLabel: staff.roleLabel },
    },
  });

  notifyAsync({
    userId: staff._id.toString(),
    event: "staff.permissions_changed",
    data: {
      permissionCount: staff.permissions.length,
      roleLabel: staff.roleLabel ?? "Team member",
    },
  });

  res.json({ staff: formatStaff(staff) });
}

// ── Reset password ────────────────────────────────────────────────────

export async function handleResetStaffPassword(req: Request, res: Response) {
  // Explicit superadmin guard before falling through to the staff loader so we
  // can surface a friendlier "contact support" message instead of a generic 404.
  if (mongoose.isValidObjectId(req.params.id)) {
    const target = await User.findById(req.params.id).select("role").lean();
    if (target?.role === UserRole.SUPERADMIN) {
      throw new AppError(
        403,
        "Superadmin passwords cannot be reset from the admin panel. Please contact support.",
      );
    }
  }

  const staff = await loadStaff(req.params.id);
  const tempPassword = await generateAndSetTempPassword(staff._id.toString());

  recordAudit(req, {
    action: "staff.reset-password",
    targetType: "AdminStaff",
    targetId: staff._id,
    metadata: {},
  });

  notifyAsync({
    userId: staff._id.toString(),
    event: "staff.password_reset",
    data: { tempPassword },
  });

  res.json({ message: "Password reset. The team member has been emailed.", tempPassword });
}

// ── Activity log for a staff admin ────────────────────────────────────

export async function handleStaffActivity(req: Request, res: Response) {
  const staff = await loadStaff(req.params.id);
  const page = Number(req.query.page) || 1;
  const limit = Math.min(200, Number(req.query.limit) || 50);
  const skip = (page - 1) * limit;

  const filter: Record<string, unknown> = { actorAdminId: staff._id };
  if (typeof req.query.action === "string" && req.query.action) {
    filter.action = req.query.action;
  }
  if (typeof req.query.sellerId === "string" && mongoose.isValidObjectId(req.query.sellerId)) {
    filter.sellerId = new mongoose.Types.ObjectId(req.query.sellerId);
  }

  const [items, total] = await Promise.all([
    AdminAuditLog.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    AdminAuditLog.countDocuments(filter),
  ]);

  res.json({
    items,
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  });
}
