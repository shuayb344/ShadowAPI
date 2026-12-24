import { z } from "zod";
import {
  DEFAULT_MCP_PAGE_LIMIT,
  MAX_MCP_PAGE_LIMIT,
  MAX_MCP_PAGE_OFFSET,
} from "../api/client.js";

export const ROUTE_METHODS = [
  "GET",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "HEAD",
  "OPTIONS",
] as const;

export const SCENARIO_FAILURE_TYPES = [
  "http_error",
  "timeout",
  "connection_reset",
] as const;

export const SUPPORTED_CONDITION_SOURCES = [
  "query",
  "body",
  "header",
] as const;

export const CONDITION_SOURCES = [
  ...SUPPORTED_CONDITION_SOURCES,
  "path_param",
] as const;

export const CONDITION_OPERATORS = [
  "equals",
  "not_equals",
  "exists",
  "not_exists",
] as const;

export const MAX_RESPONSE_BODY_BYTES = 1024 * 1024;

export const uuidSchema = z
  .string()
  .uuid({ message: "Must be a valid UUID" });

export const paginationLimitSchema = z
  .number()
  .int("Limit must be an integer")
  .min(1, "Limit must be at least 1")
  .max(MAX_MCP_PAGE_LIMIT, `Limit must be at most ${MAX_MCP_PAGE_LIMIT}`)
  .default(DEFAULT_MCP_PAGE_LIMIT);

export const paginationOffsetSchema = z
  .number()
  .int("Offset must be an integer")
  .min(0, "Offset must be non-negative")
  .max(MAX_MCP_PAGE_OFFSET, `Offset must be at most ${MAX_MCP_PAGE_OFFSET}`)
  .default(0);

export const routePathSchema = z
  .string({ error: "Route path is required" })
  .min(1, "Route path cannot be empty")
  .refine((val) => val.startsWith("/"), "Route path must begin with '/'")
  .refine(
    // eslint-disable-next-line no-control-regex
    (val) => !/[\x00-\x1f\x7f]/.test(val),
    "Route path must not contain control characters",
  );

export const conditionSchema = z.strictObject({
  source: z.enum(SUPPORTED_CONDITION_SOURCES, {
    error: (issue) =>
      issue.input === "path_param"
        ? `Condition source "path_param" is not currently supported. Supported sources are: ${SUPPORTED_CONDITION_SOURCES.join(", ")}`
        : `Source must be one of: ${SUPPORTED_CONDITION_SOURCES.join(", ")}`,
  }),
  property: z
    .string()
    .trim()
    .min(1, "Condition property must be at least 1 character")
    .max(255, "Condition property must be at most 255 characters"),
  operator: z.enum(CONDITION_OPERATORS),
  value: z.unknown().optional(),
});

export const responseHeadersSchema = z
  .record(z.string(), z.string())
  .nullable();

// --- Projects ---

export const listProjectsInputSchema = z.strictObject({
  limit: paginationLimitSchema.optional(),
  offset: paginationOffsetSchema.optional(),
});

export const createProjectInputSchema = z.strictObject({
  name: z
    .string({ error: "Project name is required" })
    .trim()
    .min(1, "Project name cannot be empty")
    .max(100, "Project name must be at most 100 characters"),
});

export const getProjectUsageInputSchema = z.strictObject({
  projectId: uuidSchema,
});

// --- Endpoints ---

export const listEndpointsInputSchema = z.strictObject({
  projectId: uuidSchema,
  limit: paginationLimitSchema.optional(),
  offset: paginationOffsetSchema.optional(),
});

export const createEndpointInputSchema = z.strictObject({
  projectId: uuidSchema,
  name: z
    .string({ error: "Endpoint name is required" })
    .trim()
    .min(3, "Endpoint name must be at least 3 characters")
    .max(50, "Endpoint name must be at most 50 characters"),
});

export const updateEndpointInputSchema = z.strictObject({
  projectId: uuidSchema,
  endpointId: uuidSchema,
  name: z
    .string()
    .trim()
    .min(3, "Endpoint name must be at least 3 characters")
    .max(50, "Endpoint name must be at most 50 characters")
    .optional(),
  isEnabled: z.boolean().optional(),
  confirm: z.boolean().optional(),
});

// --- Routes ---

export const listRoutesInputSchema = z.strictObject({
  projectId: uuidSchema,
  endpointId: uuidSchema,
  limit: paginationLimitSchema.optional(),
  offset: paginationOffsetSchema.optional(),
});

export const createRouteInputSchema = z.strictObject({
  projectId: uuidSchema,
  endpointId: uuidSchema,
  method: z.enum(ROUTE_METHODS),
  path: routePathSchema,
});

export const updateRouteInputSchema = z.strictObject({
  projectId: uuidSchema,
  endpointId: uuidSchema,
  routeId: uuidSchema,
  method: z.enum(ROUTE_METHODS).optional(),
  path: routePathSchema.optional(),
  isEnabled: z.boolean().optional(),
  confirm: z.boolean().optional(),
});

// --- Scenarios ---

export const listScenariosInputSchema = z.strictObject({
  projectId: uuidSchema,
  endpointId: uuidSchema,
  routeId: uuidSchema,
});

export const getScenarioInputSchema = z.strictObject({
  projectId: uuidSchema,
  endpointId: uuidSchema,
  routeId: uuidSchema,
  scenarioId: uuidSchema,
});

export const createScenarioInputSchema = z.strictObject({
  projectId: uuidSchema,
  endpointId: uuidSchema,
  routeId: uuidSchema,
  name: z
    .string()
    .trim()
    .min(1, "Scenario name must be at least 1 character")
    .max(100, "Scenario name must be at most 100 characters"),
  priority: z
    .number()
    .int("Priority must be an integer")
    .min(1, "Priority must be between 1 and 1000")
    .max(1000, "Priority must be between 1 and 1000"),
  statusCode: z
    .number()
    .int("Status code must be an integer")
    .min(200, "Status code must be between 200 and 599")
    .max(599, "Status code must be between 200 and 599")
    .optional(),
  responseBody: z
    .string()
    .nullable()
    .refine(
      (val) =>
        val === null ||
        Buffer.byteLength(val, "utf8") <= MAX_RESPONSE_BODY_BYTES,
      "Response body cannot exceed 1 MiB",
    )
    .optional(),
  responseHeaders: responseHeadersSchema.optional(),
  delayMs: z
    .number()
    .int("Delay must be an integer")
    .min(0, "Delay must be between 0 and 30000")
    .max(30000, "Delay must be between 0 and 30000")
    .optional(),
  failureType: z.enum(SCENARIO_FAILURE_TYPES).nullable().optional(),
  conditions: z
    .array(conditionSchema)
    .min(1, "At least one condition is required")
    .max(20, "Maximum of 20 conditions per scenario"),
});

export const updateScenarioInputSchema = z.strictObject({
  projectId: uuidSchema,
  endpointId: uuidSchema,
  routeId: uuidSchema,
  scenarioId: uuidSchema,
  name: z
    .string()
    .trim()
    .min(1, "Scenario name must be at least 1 character")
    .max(100, "Scenario name must be at most 100 characters")
    .optional(),
  priority: z
    .number()
    .int("Priority must be an integer")
    .min(1, "Priority must be between 1 and 1000")
    .max(1000, "Priority must be between 1 and 1000")
    .optional(),
  statusCode: z
    .number()
    .int("Status code must be an integer")
    .min(200, "Status code must be between 200 and 599")
    .max(599, "Status code must be between 200 and 599")
    .optional(),
  responseBody: z
    .string()
    .nullable()
    .refine(
      (val) =>
        val === null ||
        Buffer.byteLength(val, "utf8") <= MAX_RESPONSE_BODY_BYTES,
      "Response body cannot exceed 1 MiB",
    )
    .optional(),
  responseHeaders: responseHeadersSchema.optional(),
  delayMs: z
    .number()
    .int("Delay must be an integer")
    .min(0, "Delay must be between 0 and 30000")
    .max(30000, "Delay must be between 0 and 30000")
    .optional(),
  failureType: z.enum(SCENARIO_FAILURE_TYPES).nullable().optional(),
  conditions: z
    .array(conditionSchema)
    .min(1, "At least one condition is required")
    .max(20, "Maximum of 20 conditions per scenario")
    .optional(),
  confirm: z.boolean().optional(),
});

// --- History ---

export const getRequestHistoryInputSchema = z.strictObject({
  projectId: uuidSchema,
  endpointId: uuidSchema,
  limit: paginationLimitSchema.optional(),
  offset: paginationOffsetSchema.optional(),
  routeId: uuidSchema.optional(),
  scenarioId: uuidSchema.optional(),
  statusCode: z
    .number()
    .int("Status code must be an integer")
    .min(100, "Status code must be between 100 and 599")
    .max(599, "Status code must be between 100 and 599")
    .optional(),
  httpMethod: z.enum(ROUTE_METHODS).optional(),
  failureType: z.enum(SCENARIO_FAILURE_TYPES).optional(),
});
