import {
  singleRouteParamsSchema,
  type SingleRouteParams,
} from "../routes/routes.schema.js";

/**
 * Route parameter validation schema for scenario endpoints expecting
 * `:projectId`, `:endpointId`, and `:routeId`.
 *
 * Reuses `singleRouteParamsSchema` to avoid duplicating UUID validation logic.
 */
export const scenarioParamsSchema = singleRouteParamsSchema;
export type ScenarioParams = SingleRouteParams;
