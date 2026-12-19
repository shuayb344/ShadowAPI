import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { Router, type RequestHandler } from "express";

import type { Auth } from "../auth/auth.js";
import { createMethodScopeGuard, requireAuth } from "../auth/middleware.js";
import type { Database } from "../db/client.js";
import { endpoints, projects, routes, scenarios } from "../db/schema.js";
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
  createRouteSchema,
  routeParamsSchema,
  singleRouteParamsSchema,
  updateRouteSchema,
} from "./routes.schema.js";

export const ROUTES_UNIQUE_CONSTRAINT = "routes_endpoint_method_path_unique";
export const PG_UNIQUE_VIOLATION_CODE = "23505";

export const DEFAULT_SCENARIO_RESPONSE_BODY = JSON.stringify(
  {
    ok: true,
    message: "Mock endpoint is ready",
    data: {
      id: 1,
      name: "Example resource",
    },
  },
  null,
  2,
);

export const DEFAULT_SCENARIO_RESPONSE_HEADERS: Record<string, string> = {
  "Content-Type": "application/json",
};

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
 * specifically on routes_endpoint_method_path_unique.
 */
export function isRouteUniqueViolation(error: unknown): boolean {
  if (typeof error !== "object" || error === null) {
    return false;
  }

  const err = error as DatabaseConstraintError;
  const code = err.cause?.code ?? err.code;
  const constraint = err.cause?.constraint ?? err.constraint;

  return (
    code === PG_UNIQUE_VIOLATION_CODE &&
    constraint === ROUTES_UNIQUE_CONSTRAINT
  );
}

export interface RoutesRouterOptions {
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
 * Creates the Express router for route management under
 * `/api/projects/:projectId/endpoints/:endpointId/routes`.
 */
export function createRoutesRouter({
  db,
  auth,
  authMiddleware,
  rateLimit,
  limits = DEFAULT_RESOURCE_LIMITS,
}: RoutesRouterOptions): Router {
  const router = Router({ mergeParams: true });

  router.use(authMiddleware ?? requireAuth(auth, { db }));
  router.use(
    createMethodScopeGuard({
      read: "routes:read",
      write: "routes:write",
    }),
  );

  if (rateLimit) {
    router.use(rateLimit);
  }

  router.get("/", async (req, res, next) => {
    try {
      const paramsResult = routeParamsSchema.safeParse(req.params);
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
      const scopeFilter = eq(routes.endpointId, endpointId);

      const [countResult] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(routes)
        .where(scopeFilter);
      const total = countResult?.count ?? 0;

      const endpointRoutes = await db
        .select({
          id: routes.id,
          endpointId: routes.endpointId,
          method: routes.method,
          path: routes.path,
          isEnabled: routes.isEnabled,
          createdAt: routes.createdAt,
          updatedAt: routes.updatedAt,
        })
        .from(routes)
        .where(scopeFilter)
        .orderBy(desc(routes.createdAt), desc(routes.id))
        .limit(limit)
        .offset(offset);

      res.status(200).json({
        routes: endpointRoutes,
        pagination: buildPagination(limit, offset, total, endpointRoutes.length),
      });
    } catch (error) {
      next(error);
    }
  });

  router.get("/:routeId", async (req, res, next) => {
    try {
      const paramsResult = singleRouteParamsSchema.safeParse(req.params);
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

      const { projectId, endpointId, routeId } = paramsResult.data;

      const [route] = await db
        .select({
          id: routes.id,
          endpointId: routes.endpointId,
          method: routes.method,
          path: routes.path,
          isEnabled: routes.isEnabled,
          createdAt: routes.createdAt,
          updatedAt: routes.updatedAt,
        })
        .from(routes)
        .innerJoin(endpoints, eq(routes.endpointId, endpoints.id))
        .innerJoin(projects, eq(endpoints.projectId, projects.id))
        .where(
          and(
            eq(routes.id, routeId),
            eq(routes.endpointId, endpointId),
            eq(endpoints.projectId, projectId),
            eq(projects.ownerId, userId),
          ),
        );

      if (!route) {
        res.status(404).json({
          error: "Not Found",
          message: "Resource not found",
        });
        return;
      }

      res.status(200).json({ route });
    } catch (error) {
      next(error);
    }
  });

  router.patch("/:routeId", async (req, res, next) => {
    try {
      const paramsResult = singleRouteParamsSchema.safeParse(req.params);
      if (!paramsResult.success) {
        res.status(400).json({
          error: "Bad Request",
          message: paramsResult.error.issues[0]?.message ?? "Validation failed",
          details: paramsResult.error.issues,
        });
        return;
      }

      const bodyResult = updateRouteSchema.safeParse(req.body);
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

      const { projectId, endpointId, routeId } = paramsResult.data;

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

      try {
        const [updatedRoute] = await db
          .update(routes)
          .set({
            ...(bodyResult.data.method !== undefined
              ? { method: bodyResult.data.method }
              : {}),
            ...(bodyResult.data.path !== undefined
              ? { path: bodyResult.data.path }
              : {}),
            ...(bodyResult.data.isEnabled !== undefined
              ? { isEnabled: bodyResult.data.isEnabled }
              : {}),
            updatedAt: sql`GREATEST(clock_timestamp(), ${routes.updatedAt} + interval '1 millisecond')`,
          })
          .where(
            and(
              eq(routes.id, routeId),
              eq(routes.endpointId, endpointId),
              inArray(routes.endpointId, endpointOwnerSubquery),
            ),
          )
          .returning({
            id: routes.id,
            endpointId: routes.endpointId,
            method: routes.method,
            path: routes.path,
            isEnabled: routes.isEnabled,
            createdAt: routes.createdAt,
            updatedAt: routes.updatedAt,
          });

        if (!updatedRoute) {
          res.status(404).json({
            error: "Not Found",
            message: "Resource not found",
          });
          return;
        }

        res.status(200).json({ route: updatedRoute });
      } catch (updateError) {
        if (isRouteUniqueViolation(updateError)) {
          res.status(409).json({
            error: "Conflict",
            message: "Route already exists for this method and path",
          });
          return;
        }
        next(updateError);
      }
    } catch (error) {
      next(error);
    }
  });

  router.delete("/:routeId", async (req, res, next) => {
    try {
      const paramsResult = singleRouteParamsSchema.safeParse(req.params);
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

      const { projectId, endpointId, routeId } = paramsResult.data;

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

      const [deletedRoute] = await db
        .delete(routes)
        .where(
          and(
            eq(routes.id, routeId),
            eq(routes.endpointId, endpointId),
            inArray(routes.endpointId, endpointOwnerSubquery),
          ),
        )
        .returning({ id: routes.id });

      if (!deletedRoute) {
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

  router.post("/", async (req, res, next) => {
    try {
      const paramsResult = routeParamsSchema.safeParse(req.params);
      if (!paramsResult.success) {
        res.status(400).json({
          error: "Bad Request",
          message: paramsResult.error.issues[0]?.message ?? "Validation failed",
          details: paramsResult.error.issues,
        });
        return;
      }

      const bodyResult = createRouteSchema.safeParse(req.body);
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
              route: null,
            };
          }

          const [countResult] = await tx
            .select({ count: sql<number>`count(*)::int` })
            .from(routes)
            .where(eq(routes.endpointId, endpointId));

          if (isAtCap(countResult?.count ?? 0, limits.maxRoutesPerEndpoint)) {
            return {
              notFound: false,
              capReached: true as const,
              route: null,
            };
          }

          const [createdRoute] = await tx
            .insert(routes)
            .values({
              endpointId,
              method: bodyResult.data.method,
              path: bodyResult.data.path,
              isEnabled: true,
            })
            .returning({
              id: routes.id,
              endpointId: routes.endpointId,
              method: routes.method,
              path: routes.path,
              isEnabled: routes.isEnabled,
              createdAt: routes.createdAt,
              updatedAt: routes.updatedAt,
            });

          await tx.insert(scenarios).values({
            routeId: createdRoute.id,
            name: "success",
            isDefault: true,
            priority: null,
            statusCode: 200,
            responseBody: DEFAULT_SCENARIO_RESPONSE_BODY,
            responseHeaders: { ...DEFAULT_SCENARIO_RESPONSE_HEADERS },
            delayMs: 0,
            failureType: null,
          });

          return {
            notFound: false as const,
            capReached: false,
            route: createdRoute,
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
              "route",
              limits.maxRoutesPerEndpoint,
              "endpoint",
            ),
          });
          return;
        }

        res.status(201).json({ route: result.route });
      } catch (txError) {
        if (isRouteUniqueViolation(txError)) {
          res.status(409).json({
            error: "Conflict",
            message: "Route already exists for this method and path",
          });
          return;
        }
        next(txError);
      }
    } catch (outerError) {
      next(outerError);
    }
  });

  return router;
}
