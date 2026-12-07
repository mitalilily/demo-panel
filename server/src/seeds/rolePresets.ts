import { AdminRolePreset } from "../models/AdminRolePreset.js";
import { BUILT_IN_PRESETS } from "../config/permissions.js";
import logger from "../config/logger.js";

/**
 * Seeds the 4 built-in admin role presets (View only / Customer Support /
 * Operations / Manager). Idempotent — upserts by name. Built-in presets are
 * always re-synced from the catalogue so changes to the permission set ship
 * automatically on the next deploy.
 */
export async function seedAdminRolePresets(): Promise<void> {
  try {
    for (const preset of BUILT_IN_PRESETS) {
      await AdminRolePreset.findOneAndUpdate(
        { name: preset.name },
        {
          $set: {
            description: preset.description,
            permissions: preset.permissions,
            isBuiltIn: true,
            createdBy: null,
          },
        },
        { upsert: true, new: true, setDefaultsOnInsert: true },
      );
    }
    logger.info(`[Seed] Synced ${BUILT_IN_PRESETS.length} built-in role presets`);
  } catch (err) {
    logger.error("[Seed] Failed to seed admin role presets", err);
  }
}
