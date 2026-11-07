import type { RequestHandler } from "express";
import { fromNodeHeaders } from "better-auth/node";

import type { Auth } from "./auth.js";

/**
 * Creates Express middleware that enforces a valid Better Auth session.
 *
 * Validates the session against the injected Better Auth instance via
 * `auth.api.getSession`. Missing, invalid, or expired sessions return HTTP 401
 * with a safe JSON payload. Valid sessions attach `user` and `session` onto
 * the Express request and invoke `next()`. Any unexpected internal or
 * infrastructure errors are passed to `next(error)` without masking them as
 * 401 responses or leaking details.
 */
export function requireAuth(auth: Auth): RequestHandler {
  return async (req, res, next) => {
    try {
      const headers = fromNodeHeaders(req.headers);
      const session = await auth.api.getSession({ headers });

      if (!session) {
        res.status(401).json({
          error: "Unauthorized",
          message: "Authentication required",
        });
        return;
      }

      req.user = session.user;
      req.session = session.session;
      next();
    } catch (error) {
      next(error);
    }
  };
}
