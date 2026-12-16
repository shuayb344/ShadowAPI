import { eq } from "drizzle-orm";
import { Router, type RequestHandler } from "express";

import type { Auth } from "../auth/auth.js";
import { requireAuth, requireSessionOnly } from "../auth/middleware.js";
import type { Database } from "../db/client.js";
import { user } from "../db/schema.js";

export interface AccountRouterOptions {
  db: Database;
  auth: Auth;
  /** Optional shared authentication middleware configured by createApp(). */
  authMiddleware?: RequestHandler;
  /** Optional authenticated per-user rate limiter, mounted after auth. */
  rateLimit?: RequestHandler;
}

/**
 * Creates the Express router for account management endpoints under `/api/account`.
 *
 * All routes are protected by `requireAuth(auth)`. Target user identity is
 * derived strictly from the authenticated session (`req.user.id`).
 */
export function createAccountRouter({
  db,
  auth,
  authMiddleware,
  rateLimit,
}: AccountRouterOptions): Router {
  const router = Router();

  router.use(authMiddleware ?? requireAuth(auth, { db }));
  router.use(requireSessionOnly());

  if (rateLimit) {
    router.use(rateLimit);
  }

  router.delete("/", async (req, res, next) => {
    try {
      const userId = req.user?.id;
      if (!userId) {
        res.status(401).json({
          error: "Unauthorized",
          message: "Authentication required",
        });
        return;
      }

      const [deletedUser] = await db
        .delete(user)
        .where(eq(user.id, userId))
        .returning({ id: user.id });

      if (!deletedUser) {
        res.status(404).json({
          error: "Not Found",
          message: "Account not found",
        });
        return;
      }

      res.status(204).end();
    } catch (error) {
      next(error);
    }
  });

  return router;
}
