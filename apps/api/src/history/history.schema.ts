import { z } from "zod";

import { ROUTE_METHODS } from "../routes/routes.schema.js";
import { SCENARIO_FAILURE_TYPES } from "../scenarios/scenarios.schema.js";

/**
 * Path parameter validation schema for history endpoints expecting `:projectId` and `:endpointId`.
 *
 * Rules:
 * - `projectId`: required string, valid UUID format.
 * - `endpointId`: required string, valid UUID format.
 * - Strict object rejects any extraneous parameters.
 */
export const historyParamsSchema = z.strictObject({
  projectId: z.string().uuid({ message: "Invalid project ID format" }),
  endpointId: z.string().uuid({ message: "Invalid endpoint ID format" }),
});

export type HistoryParams = z.infer<typeof historyParamsSchema>;

/**
 * Converts empty or whitespace-only strings to `Number.NaN` so `z.coerce.number()`
 * rejects them instead of silently coercing `""` or `" "` to `0`.
 */
function rejectBlankString(value: unknown): unknown {
  return typeof value === "string" && value.trim() === "" ? Number.NaN : value;
}

/**
 * Query parameter validation schema for GET /api/projects/:projectId/endpoints/:endpointId/history.
 *
 * Rules:
 * - `limit`: optional integer, 1 to 100, default 50.
 * - `offset`: optional integer, >= 0, default 0.
 * - `routeId`: optional UUID.
 * - `scenarioId`: optional UUID.
 * - `statusCode`: optional integer, 100 to 599.
 * - `httpMethod`: optional enum from ROUTE_METHODS.
 * - `failureType`: optional enum from SCENARIO_FAILURE_TYPES.
 * - Strict object rejects any unrecognized query parameters.
 */
export const historyQuerySchema = z.strictObject({
  limit: z.preprocess(
    rejectBlankString,
    z.coerce
      .number({ error: "Limit must be a number" })
      .int("Limit must be an integer")
      .min(1, "Limit must be at least 1")
      .max(100, "Limit must be at most 100")
      .default(50),
  ),
  offset: z.preprocess(
    rejectBlankString,
    z.coerce
      .number({ error: "Offset must be a number" })
      .int("Offset must be an integer")
      .min(0, "Offset must be non-negative")
      .default(0),
  ),
  routeId: z.string().uuid({ message: "Invalid route ID format" }).optional(),
  scenarioId: z.string().uuid({ message: "Invalid scenario ID format" }).optional(),
  statusCode: z.preprocess(
    rejectBlankString,
    z.coerce
      .number({ error: "Status code must be a number" })
      .int("Status code must be an integer")
      .min(100, "Status code must be between 100 and 599")
      .max(599, "Status code must be between 100 and 599")
      .optional(),
  ),
  httpMethod: z
    .enum(ROUTE_METHODS, {
      error: `Method must be one of: ${ROUTE_METHODS.join(", ")}`,
    })
    .optional(),
  failureType: z
    .enum(SCENARIO_FAILURE_TYPES, {
      error: `Failure type must be one of: ${SCENARIO_FAILURE_TYPES.join(", ")}`,
    })
    .optional(),
});

export type HistoryQuery = z.infer<typeof historyQuerySchema>;
