import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { Router, type RequestHandler } from "express";

import type { Auth } from "../auth/auth.js";
import { requireAuth, requireSessionOnly } from "../auth/middleware.js";
import type { Database } from "../db/client.js";
import { endpointCors, endpoints, projects } from "../db/schema.js";
import {
  capReachedMessage,
  DEFAULT_RESOURCE_LIMITS,
  isAtCap,
  type ResourceLimits,
} from "../limits/resource-limits.js";
import {
  buildPagination,
  paginationQuerySchema,
} from "../pagination/pagination.js";
import {
  corsParamsSchema,
  corsSingleParamsSchema,
  createCorsRuleSchema,
} from "./cors.schema.js";

export const CORS_UNIQUE_CONSTRAINT = "endpoint_cors_endpoint_origin_unique";
export const PG_UNIQUE_VIOLATION_CODE = "23505";

interface DatabaseConstraintError {
  code?: string;
  constraint?: string;
  cause?: {
    code?: string;
    constraint?: string;
  };
}

/**
 * Checks whether an error is a PostgreSQL 23505 unique constraint violation
 * specifically on endpoint_cors_endpoint_origin_unique.
 */
export function isCorsUniqueViolation(error: unknown): boolean {
  if (typeof error !== "object" || error === null) {
    return false;
  }

  const err = error as DatabaseConstraintError;
  const code = err.cause?.code ?? err.code;
  const constraint = err.cause?.constraint ?? err.constraint;

  return (
    code === PG_UNIQUE_VIOLATION_CODE &&
    constraint === CORS_UNIQUE_CONSTRAINT
  );
}

export interface CorsRouterOptions {
  db: Database;
  auth: Auth;
  /** Optional shared authentication middleware configured by createApp(). */
  authMiddleware?: RequestHandler;
  /** Optional authenticated per-user rate limiter, mounted after auth. */
  rateLimit?: RequestHandler;
  /** Creation caps; defaults to the approved production values. */
  limits?: ResourceLimits;
}

/**
 * Creates the Express router for endpoint CORS rule management under
 * `/api/projects/:projectId/endpoints/:endpointId/cors`.
 */
export function createCorsRouter({
  db,
  auth,
  authMiddleware,
  rateLimit,
  limits = DEFAULT_RESOURCE_LIMITS,
}: CorsRouterOptions): Router {
  const router = Router({ mergeParams: true });

  router.use(authMiddleware ?? requireAuth(auth, { db }));
  router.use(requireSessionOnly());

  if (rateLimit) {
    router.use(rateLimit);
  }

  router.get("/", async (req, res, next) => {
    try {
      const paramsResult = corsParamsSchema.safeParse(req.params);
      if (!paramsResult.success) {
        res.status(400).json({
          error: "Bad Request",
          message: paramsResult.error.issues[0]?.message ?? "Validation failed",
          details: paramsResult.error.issues,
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

      const [parentEndpoint] = await db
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

      if (!parentEndpoint) {
        res.status(404).json({
          error: "Not Found",
          message: "Resource not found",
        });
        return;
      }

      const queryResult = paginationQuerySchema.safeParse(req.query);
      if (!queryResult.success) {
        res.status(400).json({
          error: "Bad Request",
          message: queryResult.error.issues[0]?.message ?? "Validation failed",
          details: queryResult.error.issues,
        });
        return;
      }

      const { limit, offset } = queryResult.data;
      const scopeFilter = eq(endpointCors.endpointId, endpointId);

      const [countResult] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(endpointCors)
        .where(scopeFilter);
      const total = countResult?.count ?? 0;

      const rules = await db
        .select({
          id: endpointCors.id,
          endpointId: endpointCors.endpointId,
          origin: endpointCors.origin,
          allowCredentials: endpointCors.allowCredentials,
          createdAt: endpointCors.createdAt,
        })
        .from(endpointCors)
        .where(scopeFilter)
        .orderBy(asc(endpointCors.createdAt), asc(endpointCors.id))
        .limit(limit)
        .offset(offset);

      res.status(200).json({
        cors: rules,
        pagination: buildPagination(limit, offset, total, rules.length),
      });
    } catch (error) {
      next(error);
    }
  });

  router.post("/", async (req, res, next) => {
    try {
      const paramsResult = corsParamsSchema.safeParse(req.params);
      if (!paramsResult.success) {
        res.status(400).json({
          error: "Bad Request",
          message: paramsResult.error.issues[0]?.message ?? "Validation failed",
          details: paramsResult.error.issues,
        });
        return;
      }

      const bodyResult = createCorsRuleSchema.safeParse(req.body);
      if (!bodyResult.success) {
        res.status(400).json({
          error: "Bad Request",
          message: bodyResult.error.issues[0]?.message ?? "Validation failed",
          details: bodyResult.error.issues,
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

      try {
        const result = await db.transaction(async (tx) => {
          const [parentEndpoint] = await tx
            .select({ id: endpoints.id })
            .from(endpoints)
            .innerJoin(projects, eq(endpoints.projectId, projects.id))
            .where(
              and(
                eq(endpoints.id, endpointId),
                eq(endpoints.projectId, projectId),
                eq(projects.ownerId, userId),
              ),
            )
            .for("update");

          if (!parentEndpoint) {
            return {
              notFound: true as const,
              capReached: false,
              cors: null,
            };
          }

          const [countResult] = await tx
            .select({ count: sql<number>`count(*)::int` })
            .from(endpointCors)
            .where(eq(endpointCors.endpointId, endpointId));

          if (
            isAtCap(countResult?.count ?? 0, limits.maxCorsRulesPerEndpoint)
          ) {
            return {
              notFound: false,
              capReached: true as const,
              cors: null,
            };
          }

          const [createdCors] = await tx
            .insert(endpointCors)
            .values({
              endpointId,
              origin: bodyResult.data.origin,
              allowCredentials: bodyResult.data.allowCredentials,
            })
            .returning({
              id: endpointCors.id,
              endpointId: endpointCors.endpointId,
              origin: endpointCors.origin,
              allowCredentials: endpointCors.allowCredentials,
              createdAt: endpointCors.createdAt,
            });

          return {
            notFound: false as const,
            capReached: false,
            cors: createdCors,
          };
        });

        if (result.notFound) {
          res.status(404).json({
            error: "Not Found",
            message: "Resource not found",
          });
          return;
        }

        if (result.capReached) {
          res.status(409).json({
            error: "Conflict",
            message: capReachedMessage(
              "CORS rule",
              limits.maxCorsRulesPerEndpoint,
              "endpoint",
            ),
          });
          return;
        }

        res.status(201).json({ cors: result.cors });
      } catch (txError) {
        if (isCorsUniqueViolation(txError)) {
          res.status(409).json({
            error: "Conflict",
            message: "Origin already configured for this endpoint",
          });
          return;
        }
        next(txError);
      }
    } catch (outerError) {
      next(outerError);
    }
  });

  router.delete("/:corsId", async (req, res, next) => {
    try {
      const paramsResult = corsSingleParamsSchema.safeParse(req.params);
      if (!paramsResult.success) {
        res.status(400).json({
          error: "Bad Request",
          message: paramsResult.error.issues[0]?.message ?? "Validation failed",
          details: paramsResult.error.issues,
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

      const { projectId, endpointId, corsId } = paramsResult.data;

      const endpointOwnerSubquery = db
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

      const [deletedCors] = await db
        .delete(endpointCors)
        .where(
          and(
            eq(endpointCors.id, corsId),
            eq(endpointCors.endpointId, endpointId),
            inArray(endpointCors.endpointId, endpointOwnerSubquery),
          ),
        )
        .returning({ id: endpointCors.id });

      if (!deletedCors) {
        res.status(404).json({
          error: "Not Found",
          message: "Resource not found",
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
