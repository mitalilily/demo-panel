import { User, UserRole } from "../models/User.js";
import { hashPassword } from "../services/auth.js";
import logger from "../config/logger.js";

const ADMIN_EMAIL = process.env.BOOTSTRAP_ADMIN_EMAIL?.trim().toLowerCase();
const ADMIN_PASSWORD = process.env.BOOTSTRAP_ADMIN_PASSWORD;

/**
 * Ensures the bootstrap superadmin exists on every server start.
 * Safe to call multiple times.
 *
 * Migration behavior: an existing seed account with role=admin is upgraded
 * to superadmin (one-time bump as part of the scoping rollout).
 */
export async function seedAdminUser(): Promise<void> {
  if (!ADMIN_EMAIL || !ADMIN_PASSWORD) {
    throw new Error("BOOTSTRAP_ADMIN_EMAIL and BOOTSTRAP_ADMIN_PASSWORD are required");
  }
  try {
    const existing = await User.findOne({ email: ADMIN_EMAIL });

    if (existing) {
      if (existing.role === UserRole.ADMIN) {
        existing.role = UserRole.SUPERADMIN;
        await existing.save();
        logger.info(`[Seed] Promoted bootstrap admin → superadmin: ${ADMIN_EMAIL}`);
      } else {
        logger.info("[Seed] Bootstrap superadmin already exists — skipping");
      }
      return;
    }

    const passwordHash = await hashPassword(ADMIN_PASSWORD);

    await User.create({
      email: ADMIN_EMAIL,
      passwordHash,
      role: UserRole.SUPERADMIN,
      firstName: "Demo",
      lastName: "Admin",
      name: "SearchCraft Admin",
      isVerified: true,
      isActive: true,
      onboardingComplete: true,
    });

    logger.info(`[Seed] Bootstrap superadmin created: ${ADMIN_EMAIL}`);
  } catch (err) {
    // A missing administrator must fail the bootstrap visibly.
    logger.error("[Seed] Failed to create bootstrap superadmin", err);
    throw err;
  }
}
