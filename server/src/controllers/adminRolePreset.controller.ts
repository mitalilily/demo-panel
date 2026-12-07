import type { Request, Response } from "express";
import mongoose from "mongoose";
import { AdminRolePreset } from "../models/AdminRolePreset.js";
import { isValidPermission } from "../config/permissions.js";
import { recordAudit } from "../utils/auditLog.js";
import { AppError } from "../utils/AppError.js";

function formatPreset(p: {
  _id: unknown;
  name: string;
  description?: string;
  permissions: string[];
  isBuiltIn: boolean;
  createdBy?: mongoose.Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    id: String(p._id),
    name: p.name,
    description: p.description ?? null,
    permissions: p.permissions,
    isBuiltIn: p.isBuiltIn,
    createdBy: p.createdBy ? p.createdBy.toString() : null,
    createdAt: p.createdAt.toISOString(),
    updatedAt: p.updatedAt.toISOString(),
  };
}

function filterValidPermissions(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  for (const p of input) {
    if (typeof p === "string" && isValidPermission(p)) seen.add(p);
  }
  return Array.from(seen);
}

// ── List ──────────────────────────────────────────────────────────────

export async function handleListRolePresets(_req: Request, res: Response) {
  // Built-ins first, then custom — alphabetical within each group
  const presets = await AdminRolePreset.find().sort({ isBuiltIn: -1, name: 1 }).lean();
  res.json({ items: presets.map(formatPreset) });
}

// ── Create custom ─────────────────────────────────────────────────────

export async function handleCreateRolePreset(req: Request, res: Response) {
  const { name, description, permissions } = req.body as {
    name: string;
    description?: string;
    permissions: string[];
  };

  const trimmedName = name.trim();
  const conflict = await AdminRolePreset.findOne({ name: trimmedName }).lean();
  if (conflict) throw new AppError(409, "A preset with that name already exists");

  const preset = await AdminRolePreset.create({
    name: trimmedName,
    description: description?.trim(),
    permissions: filterValidPermissions(permissions),
    isBuiltIn: false,
    createdBy: new mongoose.Types.ObjectId(req.userId!),
  });

  recordAudit(req, {
    action: "presets.create",
    targetType: "RolePreset",
    targetId: preset._id,
    metadata: { name: preset.name, permissionCount: preset.permissions.length },
  });

  res.status(201).json({ preset: formatPreset(preset) });
}

// ── Update custom ─────────────────────────────────────────────────────

export async function handleUpdateRolePreset(req: Request, res: Response) {
  const preset = await AdminRolePreset.findById(req.params.id);
  if (!preset) throw new AppError(404, "Preset not found");
  if (preset.isBuiltIn) {
    throw new AppError(400, "Built-in presets cannot be edited");
  }

  const { name, description, permissions } = req.body as {
    name?: string;
    description?: string;
    permissions?: string[];
  };

  const before = {
    name: preset.name,
    description: preset.description,
    permissions: [...preset.permissions],
  };

  if (typeof name === "string") {
    const trimmedName = name.trim();
    if (trimmedName !== preset.name) {
      const conflict = await AdminRolePreset.findOne({
        name: trimmedName,
        _id: { $ne: preset._id },
      }).lean();
      if (conflict) throw new AppError(409, "A preset with that name already exists");
      preset.name = trimmedName;
    }
  }
  if (typeof description === "string") preset.description = description.trim();
  if (Array.isArray(permissions)) preset.permissions = filterValidPermissions(permissions);

  await preset.save();

  recordAudit(req, {
    action: "presets.update",
    targetType: "RolePreset",
    targetId: preset._id,
    metadata: {
      before,
      after: {
        name: preset.name,
        description: preset.description,
        permissions: preset.permissions,
      },
    },
  });

  res.json({ preset: formatPreset(preset) });
}

// ── Delete custom ─────────────────────────────────────────────────────

export async function handleDeleteRolePreset(req: Request, res: Response) {
  const preset = await AdminRolePreset.findById(req.params.id);
  if (!preset) throw new AppError(404, "Preset not found");
  if (preset.isBuiltIn) {
    throw new AppError(400, "Built-in presets cannot be deleted");
  }

  await preset.deleteOne();

  recordAudit(req, {
    action: "presets.delete",
    targetType: "RolePreset",
    targetId: preset._id,
    metadata: { name: preset.name },
  });

  res.json({ message: "Preset deleted" });
}
