import express, { Router, type RequestHandler } from "express";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";

import type { Auth } from "../auth/auth.js";
import { createMethodScopeGuard, requireAuth } from "../auth/middleware.js";
import type { Database } from "../db/client.js";
import {
  endpoints,
  projects,
  routes,
  scenarioConditions,
  scenarios,
} from "../db/schema.js";
import {
  createScenarioSchema,
  scenarioParamsSchema,
  singleScenarioParamsSchema,
  updateScenarioSchema,
} from "./scenarios.schema.js";

export const SCENARIO_NAME_UNIQUE_CONSTRAINT = "scenarios_route_name_unique";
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
 * specifically on scenarios_route_name_unique.
 */
export function isScenarioNameUniqueViolation(error: unknown): boolean {
  if (typeof error !== "object" || error === null) {
    return false;
  }

  const err = error as DatabaseConstraintError;
  const code = err.cause?.code ?? err.code;
  const constraint = err.cause?.constraint ?? err.constraint;

  return (
    code === PG_UNIQUE_VIOLATION_CODE &&
    constraint === SCENARIO_NAME_UNIQUE_CONSTRAINT
  );
}

export interface ScenariosRouterOptions {
  db: Database;
  auth: Auth;
  /** Optional shared authentication middleware configured by createApp(). */
  authMiddleware?: RequestHandler;
  /** Optional authenticated per-user rate limiter, mounted after auth. */
  rateLimit?: RequestHandler;
}

/**
 * Creates the Express router for scenario management under
 * `/api/projects/:projectId/endpoints/:endpointId/routes/:routeId/scenarios`.
 */
export function createScenariosRouter({
  db,
  auth,
  authMiddleware,
  rateLimit,
}: ScenariosRouterOptions): Router {
  const router = Router({ mergeParams: true });

  // Authentication and authorization run before rate limiting and the 8 MiB
  // parser so unauthenticated/unauthorized requests are rejected without
  // allocating or parsing the body (ADR-027).
  router.use(authMiddleware ?? requireAuth(auth, { db }));
  router.use(
    createMethodScopeGuard({
      read: "scenarios:read",
      write: "scenarios:write",
    }),
  );

  if (rateLimit) {
    router.use(rateLimit);
  }

  router.use(express.json({ limit: "8mb" }));

  router.get("/", async (req, res, next) => {
    try {
      const paramsResult = scenarioParamsSchema.safeParse(req.params);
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

      // 1. Verify parent route and ownership hierarchy
      const [parentRoute] = await db
        .select({ id: routes.id })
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

      if (!parentRoute) {
        res.status(404).json({
          error: "Not Found",
          message: "Resource not found",
        });
        return;
      }

      // 2. Retrieve scenarios for route
      const routeScenarios = await db
        .select({
          id: scenarios.id,
          routeId: scenarios.routeId,
          name: scenarios.name,
          isDefault: scenarios.isDefault,
          priority: scenarios.priority,
          statusCode: scenarios.statusCode,
          responseBody: scenarios.responseBody,
          responseHeaders: scenarios.responseHeaders,
          delayMs: scenarios.delayMs,
          failureType: scenarios.failureType,
          createdAt: scenarios.createdAt,
          updatedAt: scenarios.updatedAt,
        })
        .from(scenarios)
        .where(eq(scenarios.routeId, routeId))
        .orderBy(
          desc(scenarios.isDefault),
          sql`${scenarios.priority} DESC NULLS LAST`,
          asc(scenarios.createdAt),
          asc(scenarios.id),
        );

      if (routeScenarios.length === 0) {
        res.status(200).json({ scenarios: [] });
        return;
      }

      // 3. Batch retrieve conditions for these scenarios
      const scenarioIds = routeScenarios.map((s) => s.id);

      const conditions = await db
        .select({
          id: scenarioConditions.id,
          scenarioId: scenarioConditions.scenarioId,
          source: scenarioConditions.source,
          property: scenarioConditions.property,
          operator: scenarioConditions.operator,
          value: scenarioConditions.value,
          createdAt: scenarioConditions.createdAt,
        })
        .from(scenarioConditions)
        .where(inArray(scenarioConditions.scenarioId, scenarioIds))
        .orderBy(asc(scenarioConditions.createdAt), asc(scenarioConditions.id));

      // 4. In-memory aggregation
      const conditionsByScenarioId = new Map<string, typeof conditions>();
      for (const condition of conditions) {
        const scenarioConditionsList = conditionsByScenarioId.get(
          condition.scenarioId,
        );
        if (scenarioConditionsList) {
          scenarioConditionsList.push(condition);
        } else {
          conditionsByScenarioId.set(condition.scenarioId, [condition]);
        }
      }

      const responseScenarios = routeScenarios.map((scenario) => ({
        ...scenario,
        conditions: conditionsByScenarioId.get(scenario.id) ?? [],
      }));

      res.status(200).json({ scenarios: responseScenarios });
    } catch (error) {
      next(error);
    }
  });

  router.get("/:scenarioId", async (req, res, next) => {
    try {
      const paramsResult = singleScenarioParamsSchema.safeParse(req.params);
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

      const { projectId, endpointId, routeId, scenarioId } = paramsResult.data;

      const result = await db.transaction(
        async (tx) => {
          // Query 1: retrieve the scenario through the full ownership hierarchy
          const [scenario] = await tx
            .select({
              id: scenarios.id,
              routeId: scenarios.routeId,
              name: scenarios.name,
              isDefault: scenarios.isDefault,
              priority: scenarios.priority,
              statusCode: scenarios.statusCode,
              responseBody: scenarios.responseBody,
              responseHeaders: scenarios.responseHeaders,
              delayMs: scenarios.delayMs,
              failureType: scenarios.failureType,
              createdAt: scenarios.createdAt,
              updatedAt: scenarios.updatedAt,
            })
            .from(scenarios)
            .innerJoin(routes, eq(scenarios.routeId, routes.id))
            .innerJoin(endpoints, eq(routes.endpointId, endpoints.id))
            .innerJoin(projects, eq(endpoints.projectId, projects.id))
            .where(
              and(
                eq(scenarios.id, scenarioId),
                eq(scenarios.routeId, routeId),
                eq(routes.endpointId, endpointId),
                eq(endpoints.projectId, projectId),
                eq(projects.ownerId, userId),
              ),
            );

          if (!scenario) {
            return { kind: "not_found" as const };
          }

          // Query 2: retrieve all conditions for the scenario
          const conditions = await tx
            .select({
              id: scenarioConditions.id,
              scenarioId: scenarioConditions.scenarioId,
              source: scenarioConditions.source,
              property: scenarioConditions.property,
              operator: scenarioConditions.operator,
              value: scenarioConditions.value,
              createdAt: scenarioConditions.createdAt,
            })
            .from(scenarioConditions)
            .where(eq(scenarioConditions.scenarioId, scenarioId))
            .orderBy(
              asc(scenarioConditions.createdAt),
              asc(scenarioConditions.id),
            );

          return {
            kind: "found" as const,
            scenario: {
              ...scenario,
              conditions,
            },
          };
        },
        {
          isolationLevel: "repeatable read",
          accessMode: "read only",
        },
      );

      if (result.kind === "not_found") {
        res.status(404).json({
          error: "Not Found",
          message: "Resource not found",
        });
        return;
      }

      res.status(200).json({ scenario: result.scenario });
    } catch (error) {
      next(error);
    }
  });

  router.post("/", async (req, res, next) => {
    try {
      const paramsResult = scenarioParamsSchema.safeParse(req.params);
      if (!paramsResult.success) {
        res.status(400).json({
          error: "Bad Request",
          message: paramsResult.error.issues[0]?.message ?? "Validation failed",
          details: paramsResult.error.issues,
        });
        return;
      }

      const bodyResult = createScenarioSchema.safeParse(req.body);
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

      try {
        const result = await db.transaction(async (tx) => {
          // Step 1: Lock route and verify ownership
          const [parentRoute] = await tx
            .select({ id: routes.id })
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
            )
            .for("update", { of: routes });

          if (!parentRoute) {
            return { kind: "not_found" as const };
          }

          // Step 2: Enforce the scenario limit (max 20 scenarios per route)
          const [countResult] = await tx
            .select({ count: sql<number>`count(*)::int` })
            .from(scenarios)
            .where(eq(scenarios.routeId, routeId));

          const scenarioCount = countResult?.count ?? 0;
          if (scenarioCount >= 20) {
            return { kind: "limit_exceeded" as const };
          }

          // Step 3: Insert the scenario (always non-default)
          const [createdScenario] = await tx
            .insert(scenarios)
            .values({
              routeId,
              name: bodyResult.data.name,
              isDefault: false,
              priority: bodyResult.data.priority,
              statusCode: bodyResult.data.statusCode,
              responseBody: bodyResult.data.responseBody,
              responseHeaders: bodyResult.data.responseHeaders,
              delayMs: bodyResult.data.delayMs,
              failureType: bodyResult.data.failureType,
            })
            .returning({
              id: scenarios.id,
              routeId: scenarios.routeId,
              name: scenarios.name,
              isDefault: scenarios.isDefault,
              priority: scenarios.priority,
              statusCode: scenarios.statusCode,
              responseBody: scenarios.responseBody,
              responseHeaders: scenarios.responseHeaders,
              delayMs: scenarios.delayMs,
              failureType: scenarios.failureType,
              createdAt: scenarios.createdAt,
              updatedAt: scenarios.updatedAt,
            });

          // Step 4: Batch insert conditions
          const conditionRowsToInsert = bodyResult.data.conditions.map(
            (cond) => ({
              scenarioId: createdScenario.id,
              source: cond.source,
              property: cond.property,
              operator: cond.operator,
              value:
                cond.operator === "exists" || cond.operator === "not_exists"
                  ? null
                  : cond.value === null
                    ? sql`'null'::jsonb`
                    : cond.value,
            }),
          );

          const createdConditions = await tx
            .insert(scenarioConditions)
            .values(conditionRowsToInsert)
            .returning({
              id: scenarioConditions.id,
              scenarioId: scenarioConditions.scenarioId,
              source: scenarioConditions.source,
              property: scenarioConditions.property,
              operator: scenarioConditions.operator,
              value: scenarioConditions.value,
              createdAt: scenarioConditions.createdAt,
            });

          return {
            kind: "created" as const,
            scenario: {
              ...createdScenario,
              conditions: createdConditions,
            },
          };
        });

        if (result.kind === "not_found") {
          res.status(404).json({
            error: "Not Found",
            message: "Resource not found",
          });
          return;
        }

        if (result.kind === "limit_exceeded") {
          res.status(409).json({
            error: "Conflict",
            message: "Route has reached the maximum of 20 scenarios",
          });
          return;
        }

        res.status(201).json({ scenario: result.scenario });
      } catch (txError) {
        if (isScenarioNameUniqueViolation(txError)) {
          res.status(409).json({
            error: "Conflict",
            message: "Scenario name already exists on this route",
          });
          return;
        }
        next(txError);
      }
    } catch (outerError) {
      next(outerError);
    }
  });

  router.patch("/:scenarioId", async (req, res, next) => {
    try {
      const paramsResult = singleScenarioParamsSchema.safeParse(req.params);
      if (!paramsResult.success) {
        res.status(400).json({
          error: "Bad Request",
          message: paramsResult.error.issues[0]?.message ?? "Validation failed",
          details: paramsResult.error.issues,
        });
        return;
      }

      const bodyResult = updateScenarioSchema.safeParse(req.body);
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

      const { projectId, endpointId, routeId, scenarioId } = paramsResult.data;

      try {
        const result = await db.transaction(async (tx) => {
          // Step 1: Find the target scenario through the complete hierarchy and lock it
          const [scenario] = await tx
            .select({
              id: scenarios.id,
              routeId: scenarios.routeId,
              name: scenarios.name,
              isDefault: scenarios.isDefault,
              priority: scenarios.priority,
              statusCode: scenarios.statusCode,
              responseBody: scenarios.responseBody,
              responseHeaders: scenarios.responseHeaders,
              delayMs: scenarios.delayMs,
              failureType: scenarios.failureType,
              createdAt: scenarios.createdAt,
              updatedAt: scenarios.updatedAt,
            })
            .from(scenarios)
            .innerJoin(routes, eq(scenarios.routeId, routes.id))
            .innerJoin(endpoints, eq(routes.endpointId, endpoints.id))
            .innerJoin(projects, eq(endpoints.projectId, projects.id))
            .where(
              and(
                eq(scenarios.id, scenarioId),
                eq(scenarios.routeId, routeId),
                eq(routes.endpointId, endpointId),
                eq(endpoints.projectId, projectId),
                eq(projects.ownerId, userId),
              ),
            )
            .for("update", { of: scenarios });

          if (!scenario) {
            return { kind: "not_found" as const };
          }

          // Step 2: Effective-state validation
          // 1. Default scenarios cannot receive priority or conditions updates
          if (scenario.isDefault) {
            if (bodyResult.data.priority !== undefined) {
              return {
                kind: "bad_request" as const,
                message: "Default scenario cannot have a priority",
              };
            }
            if (bodyResult.data.conditions !== undefined) {
              return {
                kind: "bad_request" as const,
                message: "Default scenario cannot have conditions",
              };
            }
          }

          // 2. Effective status codes 204, 205, and 304 require an effective null response body
          const effectiveStatusCode =
            bodyResult.data.statusCode !== undefined
              ? bodyResult.data.statusCode
              : scenario.statusCode;
          const effectiveResponseBody =
            bodyResult.data.responseBody !== undefined
              ? bodyResult.data.responseBody
              : scenario.responseBody;

          if (
            [204, 205, 304].includes(effectiveStatusCode) &&
            effectiveResponseBody !== null
          ) {
            return {
              kind: "bad_request" as const,
              message: `Status code ${effectiveStatusCode} cannot have a response body`,
            };
          }

          // Step 3: Update scalar fields and advance updatedAt monotonically
          const [updatedScenario] = await tx
            .update(scenarios)
            .set({
              ...(bodyResult.data.name !== undefined
                ? { name: bodyResult.data.name }
                : {}),
              ...(bodyResult.data.priority !== undefined
                ? { priority: bodyResult.data.priority }
                : {}),
              ...(bodyResult.data.statusCode !== undefined
                ? { statusCode: bodyResult.data.statusCode }
                : {}),
              ...(bodyResult.data.responseBody !== undefined
                ? { responseBody: bodyResult.data.responseBody }
                : {}),
              ...(bodyResult.data.responseHeaders !== undefined
                ? { responseHeaders: bodyResult.data.responseHeaders }
                : {}),
              ...(bodyResult.data.delayMs !== undefined
                ? { delayMs: bodyResult.data.delayMs }
                : {}),
              ...(bodyResult.data.failureType !== undefined
                ? { failureType: bodyResult.data.failureType }
                : {}),
              updatedAt: sql`GREATEST(clock_timestamp(), ${scenarios.updatedAt} + interval '1 millisecond')`,
            })
            .where(eq(scenarios.id, scenarioId))
            .returning({
              id: scenarios.id,
              routeId: scenarios.routeId,
              name: scenarios.name,
              isDefault: scenarios.isDefault,
              priority: scenarios.priority,
              statusCode: scenarios.statusCode,
              responseBody: scenarios.responseBody,
              responseHeaders: scenarios.responseHeaders,
              delayMs: scenarios.delayMs,
              failureType: scenarios.failureType,
              createdAt: scenarios.createdAt,
              updatedAt: scenarios.updatedAt,
            });

          // Step 4: Handle conditions
          let conditionsResult: Array<{
            id: string;
            scenarioId: string;
            source: string;
            property: string;
            operator: string;
            value: unknown;
            createdAt: Date;
          }>;

          if (bodyResult.data.conditions !== undefined) {
            // Delete existing conditions
            await tx
              .delete(scenarioConditions)
              .where(eq(scenarioConditions.scenarioId, scenarioId));

            // Insert replacement conditions
            const conditionRowsToInsert = bodyResult.data.conditions.map(
              (cond) => ({
                scenarioId,
                source: cond.source,
                property: cond.property,
                operator: cond.operator,
                value:
                  cond.operator === "exists" || cond.operator === "not_exists"
                    ? null
                    : cond.value === null
                      ? sql`'null'::jsonb`
                      : cond.value,
              }),
            );

            conditionsResult = await tx
              .insert(scenarioConditions)
              .values(conditionRowsToInsert)
              .returning({
                id: scenarioConditions.id,
                scenarioId: scenarioConditions.scenarioId,
                source: scenarioConditions.source,
                property: scenarioConditions.property,
                operator: scenarioConditions.operator,
                value: scenarioConditions.value,
                createdAt: scenarioConditions.createdAt,
              });

            conditionsResult.sort((a, b) => {
              const timeDiff = a.createdAt.getTime() - b.createdAt.getTime();
              if (timeDiff !== 0) return timeDiff;
              return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
            });
          } else {
            // Fetch existing conditions ordered deterministically
            conditionsResult = await tx
              .select({
                id: scenarioConditions.id,
                scenarioId: scenarioConditions.scenarioId,
                source: scenarioConditions.source,
                property: scenarioConditions.property,
                operator: scenarioConditions.operator,
                value: scenarioConditions.value,
                createdAt: scenarioConditions.createdAt,
              })
              .from(scenarioConditions)
              .where(eq(scenarioConditions.scenarioId, scenarioId))
              .orderBy(
                asc(scenarioConditions.createdAt),
                asc(scenarioConditions.id),
              );
          }

          return {
            kind: "updated" as const,
            scenario: {
              ...updatedScenario,
              conditions: conditionsResult,
            },
          };
        });

        if (result.kind === "not_found") {
          res.status(404).json({
            error: "Not Found",
            message: "Resource not found",
          });
          return;
        }

        if (result.kind === "bad_request") {
          res.status(400).json({
            error: "Bad Request",
            message: result.message,
          });
          return;
        }

        res.status(200).json({ scenario: result.scenario });
      } catch (txError) {
        if (isScenarioNameUniqueViolation(txError)) {
          res.status(409).json({
            error: "Conflict",
            message: "Scenario name already exists on this route",
          });
          return;
        }
        next(txError);
      }
    } catch (outerError) {
      next(outerError);
    }
  });

  router.delete("/:scenarioId", async (req, res, next) => {
    try {
      const paramsResult = singleScenarioParamsSchema.safeParse(req.params);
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

      const { projectId, endpointId, routeId, scenarioId } = paramsResult.data;

      const result = await db.transaction(async (tx) => {
        // Step 1: Lock and verify the parent route per ADR-015
        const [parentRoute] = await tx
          .select({ id: routes.id })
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
          )
          .for("update", { of: routes });

        if (!parentRoute) {
          return {
            kind: "not_found" as const,
            message: "Resource not found",
          };
        }

        // Step 2: Lock and inspect the target scenario
        const [scenario] = await tx
          .select({
            id: scenarios.id,
            isDefault: scenarios.isDefault,
          })
          .from(scenarios)
          .where(
            and(
              eq(scenarios.id, scenarioId),
              eq(scenarios.routeId, routeId),
            ),
          )
          .for("update", { of: scenarios });

        if (!scenario) {
          return {
            kind: "not_found" as const,
            message: "Scenario not found",
          };
        }

        // Step 3: Protect the default scenario
        if (scenario.isDefault) {
          return {
            kind: "bad_request" as const,
            message: "Default scenario cannot be deleted",
          };
        }

        // Step 4: Delete the conditional scenario (DB cascades to scenario_conditions and sets NULL on request_history)
        await tx.delete(scenarios).where(eq(scenarios.id, scenarioId));

        return { kind: "deleted" as const };
      });

      if (result.kind === "not_found") {
        res.status(404).json({
          error: "Not Found",
          message: result.message,
        });
        return;
      }

      if (result.kind === "bad_request") {
        res.status(400).json({
          error: "Bad Request",
          message: result.message,
        });
        return;
      }

      res.status(204).end();
    } catch (outerError) {
      next(outerError);
    }
  });

  return router;
}
