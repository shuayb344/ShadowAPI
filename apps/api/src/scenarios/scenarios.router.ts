import { Router } from "express";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";

import type { Auth } from "../auth/auth.js";
import { requireAuth } from "../auth/middleware.js";
import type { Database } from "../db/client.js";
import {
  endpoints,
  projects,
  routes,
  scenarioConditions,
  scenarios,
} from "../db/schema.js";
import { scenarioParamsSchema } from "./scenarios.schema.js";

export interface ScenariosRouterOptions {
  db: Database;
  auth: Auth;
}

/**
 * Creates the Express router for scenario management under
 * `/api/projects/:projectId/endpoints/:endpointId/routes/:routeId/scenarios`.
 */
export function createScenariosRouter({
  db,
  auth,
}: ScenariosRouterOptions): Router {
  const router = Router({ mergeParams: true });

  router.use(requireAuth(auth));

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
          message: "Project not found",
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

  return router;
}
