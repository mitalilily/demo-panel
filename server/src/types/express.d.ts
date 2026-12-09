import type { AdminScope } from "../middleware/adminScope.js";

declare global {
  namespace Express {
    interface Request {
      /**
       * Effective scope user id — for team members this resolves to the parent
       * (owner) account so existing data queries continue to return the seller's
       * data without per-controller refactoring.
       */
      userId?: string;
      franchiseId?: string;
      /**
       * The actual logged-in user id. For owners this equals `userId`; for team
       * members this is the member's own document id (used for self-operations
       * like change-password and /auth/me).
       */
      actorId?: string;
      /**
       * Role of the authenticated user (set by auth middleware).
       */
      userRole?: "user" | "admin" | "superadmin";
      /**
       * Scoping context for admin/superadmin requests — populated by
       * `attachAdminScope` middleware. Provides scopeFilter / requirePermission
       * helpers used across admin controllers.
       */
      adminScope?: AdminScope;
    }
  }
}

export {};
