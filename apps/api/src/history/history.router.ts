import { and, eq } from "drizzle-orm";
import { Router, type RequestHandler } from "express";

import type { Auth } from "../auth/auth.js";
import { requireAuth, requireScope } from "../auth/middleware.js";
import type { Database } from "../db/client.js";
import { endpoints, projects } from "../db/schema.js";
import { historyParamsSchema, historyQuerySchema } from "./history.schema.js";
import { getEndpointHistory } from "./history.service.js";

export interface HistoryRouterOptions {
  db: Database;
  auth: Auth;
  /** Optional shared authentication middleware configured by createApp(). */
  authMiddleware?: RequestHandler;
  /** Optional authenticated per-user rate limiter, mounted after auth. */
  rateLimit?: RequestHandler;
}

/**
 * Creates the Express router for request history retrieval under
 * `/api/projects/:projectId/endpoints/:endpointId/history`.
 */
export function createHistoryRouter({
  db,
  auth,
  authMiddleware,
  rateLimit,
}: HistoryRouterOptions): Router {
  const router = Router({ mergeParams: true });

  router.use(authMiddleware ?? requireAuth(auth, { db }));
  router.use(requireScope("history:read"));

  if (rateLimit) {
    router.use(rateLimit);
  }

  router.get("/", async (req, res, next) => {
    try {
      const paramsResult = historyParamsSchema.safeParse(req.params);
      if (!paramsResult.success) {
        res.status(400).json({
          error: "Bad Request",
          message: paramsResult.error.issues[0]?.message ?? "Validation failed",
          details: paramsResult.error.issues,
        });
        return;
      }

      const queryResult = historyQuerySchema.safeParse(req.query);
      if (!queryResult.success) {
        res.status(400).json({
          error: "Bad Request",
          message: queryResult.error.issues[0]?.message ?? "Validation failed",
          details: queryResult.error.issues,
        });
        return;
      }

      const userId = req.user?.id;
      if (!userId) {
        res.status(401).json({
          error: "Unauthorized",
          message: "Authentication required",
        });
        return;
      }

      const { projectId, endpointId } = paramsResult.data;
      const {
        limit,
        offset,
        routeId,
        scenarioId,
        statusCode,
        httpMethod,
        failureType,
      } = queryResult.data;

      // Ownership and cross-resource verification in a single join query
      const [endpoint] = await db
        .select({ id: endpoints.id })
        .from(endpoints)
        .innerJoin(projects, eq(endpoints.projectId, projects.id))
        .where(
          and(
            eq(endpoints.id, endpointId),
            eq(endpoints.projectId, projectId),
            eq(projects.ownerId, userId),
          ),
        );

      if (!endpoint) {
        res.status(404).json({
          error: "Not Found",
          message: "Resource not found",
        });
        return;
      }

      const result = await getEndpointHistory(db, {
        endpointId,
        limit,
        offset,
        filters: {
          routeId,
          scenarioId,
          statusCode,
          httpMethod,
          failureType,
        },
      });

      res.status(200).json({
        history: result.records,
        pagination: result.pagination,
      });
    } catch (error) {
      next(error);
    }
  });

  return router;
}
