import { z } from "zod";

import {
  singleRouteParamsSchema,
  type SingleRouteParams,
} from "../routes/routes.schema.js";
import { isProhibitedResponseHeader } from "./response-headers.js";

/**
 * Route parameter validation schema for scenario endpoints expecting
 * `:projectId`, `:endpointId`, and `:routeId`.
 *
 * Reuses `singleRouteParamsSchema` to avoid duplicating UUID validation logic.
 */
export const scenarioParamsSchema = singleRouteParamsSchema;
export type ScenarioParams = SingleRouteParams;

/**
 * Route parameter validation schema for single-scenario endpoints expecting
 * `:projectId`, `:endpointId`, `:routeId`, and `:scenarioId`.
 *
 * Reuses `scenarioParamsSchema` and validates `:scenarioId` as a UUID.
 */
export const singleScenarioParamsSchema = scenarioParamsSchema.extend({
  scenarioId: z.string().uuid({ message: "Invalid scenario ID format" }),
});
export type SingleScenarioParams = z.infer<typeof singleScenarioParamsSchema>;

/**
 * Recursive JSON value type and schema.
 * Prevents usage of TypeScript `any` for condition values while accepting
 * any valid JSON data (string, number, boolean, null, object, array).
 */
export type JsonPrimitive = string | number | boolean | null;
export type JsonValue = JsonPrimitive | JsonObject | JsonArray;
export interface JsonObject {
  [key: string]: JsonValue;
}
export type JsonArray = JsonValue[];

export const jsonValueSchema: z.ZodType<JsonValue> = z.lazy(() =>
  z.union([
    z.string(),
    z.number().finite("Number must be finite"),
    z.boolean(),
    z.null(),
    z.array(jsonValueSchema),
    z.record(z.string(), jsonValueSchema),
  ]),
);

/**
 * Resource limits for scenario creation inputs.
 */
export const MAX_CONDITION_VALUE_BYTES = 64 * 1024;
export const MAX_AGGREGATE_CONDITION_BYTES = 256 * 1024;
export const MAX_CONDITION_NESTING_DEPTH = 32;
export const MAX_CONDITION_NODES = 4096;

export const MAX_RESPONSE_HEADERS_COUNT = 50;
export const MAX_HEADER_NAME_BYTES = 256;
export const MAX_HEADER_VALUE_BYTES = 8 * 1024;
export const MAX_AGGREGATE_HEADER_BYTES = 256 * 1024;

/**
 * Standard RFC 7230 / RFC 9110 HTTP header name token regex.
 * Disallows whitespace, colons, delimiters, and control characters.
 */
export const HTTP_HEADER_NAME_REGEX = /^[a-zA-Z0-9!#$%&'*+\-.^_`|~]+$/;

/**
 * Node.js HTTP response header value validation regex.
 * Conforms to Node.js http.ServerResponse.setHeader character validation:
 * allows HTAB (0x09), printable ASCII (0x20-0x7E), and extended latin/bytes (0x80-0xFF).
 * Disallows all ASCII control characters (0x00-0x08, 0x0A-0x1F) and DEL (0x7F).
 */
export const HTTP_HEADER_VALUE_REGEX = /^[\t\x20-\x7E\x80-\xFF]*$/;

/**
 * Maximum response body size: 1 MiB (1,048,576 bytes) measured in UTF-8 bytes.
 */
export const MAX_RESPONSE_BODY_BYTES = 1024 * 1024;

export interface JsonInspectionResult {
  ok: boolean;
  error?: string;
  reason?: string;
}

/**
 * Checks whether a value is a plain JavaScript object (not an Array, Date, Map, RegExp, etc.).
 */
export function isPlainObject(val: unknown): val is Record<string, unknown> {
  if (
    typeof val !== "object" ||
    val === null ||
    Array.isArray(val) ||
    Object.prototype.toString.call(val) !== "[object Object]"
  ) {
    return false;
  }
  const proto = Object.getPrototypeOf(val);
  return proto === Object.prototype || proto === null;
}

/**
 * Recursively inspects a condition value with strict call stack depth and node count bounds.
 * Incurs zero heap allocations for queue management and examines only own properties.
 * Guarantees rejection before serialization is ever attempted.
 */
export function inspectJsonValue(
  value: unknown,
  maxDepth = MAX_CONDITION_NESTING_DEPTH,
  maxNodes = MAX_CONDITION_NODES,
): JsonInspectionResult {
  let nodeCount = 0;

  function traverse(node: unknown, depth: number): JsonInspectionResult {
    if (depth > maxDepth) {
      const msg = `Condition value exceeds maximum nesting depth of ${maxDepth}`;
      return { ok: false, error: msg, reason: msg };
    }

    nodeCount++;
    if (nodeCount > maxNodes) {
      const msg = `Condition value exceeds maximum node count of ${maxNodes}`;
      return { ok: false, error: msg, reason: msg };
    }

    if (node === null) {
      return { ok: true };
    }

    const t = typeof node;
    if (t === "string" || t === "boolean") {
      return { ok: true };
    }

    if (t === "number") {
      if (!Number.isFinite(node)) {
        return {
          ok: false,
          error: "Number must be finite",
          reason: "Number must be finite",
        };
      }
      return { ok: true };
    }

    if (Array.isArray(node)) {
      for (let i = 0; i < node.length; i++) {
        const res = traverse(node[i], depth + 1);
        if (!res.ok) return res;
      }
      return { ok: true };
    }

    if (isPlainObject(node)) {
      for (const k in node) {
        if (Object.prototype.hasOwnProperty.call(node, k)) {
          const res = traverse(node[k], depth + 1);
          if (!res.ok) return res;
        }
      }
      return { ok: true };
    }

    return {
      ok: false,
      error: "Condition value must be a valid JSON value",
      reason: "Condition value must be a valid JSON value",
    };
  }

  return traverse(value, 1);
}

/**
 * Scoped map caching the verified serialized byte length of condition values.
 * Allows single-pass inspection and serialization during condition validation,
 * which is then read by the parent scenario schema without re-serializing.
 */
const conditionByteLengthMap = new WeakMap<object, number>();

export const SUPPORTED_CONDITION_SOURCES = [
  "query",
  "body",
  "header",
] as const;
export type SupportedConditionSource =
  (typeof SUPPORTED_CONDITION_SOURCES)[number];

/**
 * All condition sources that may exist in stored scenario conditions or
 * reach the runtime evaluator (including legacy `"path_param"` records).
 * Newly submitted conditions are restricted to `SUPPORTED_CONDITION_SOURCES`.
 */
export const CONDITION_SOURCES = [
  ...SUPPORTED_CONDITION_SOURCES,
  "path_param",
] as const;
export type ConditionSource = (typeof CONDITION_SOURCES)[number];

export const CONDITION_OPERATORS = [
  "equals",
  "not_equals",
  "exists",
  "not_exists",
] as const;
export type ConditionOperator = (typeof CONDITION_OPERATORS)[number];

/**
 * Validation schema for a single scenario condition.
 *
 * Rules:
 * - `source`: one of 'query', 'body', 'header' ('path_param' is rejected as unsupported).
 * - `property`: trimmed string, 1 to 255 characters.
 * - `operator`: one of 'equals', 'not_equals', 'exists', 'not_exists'.
 * - For 'equals' and 'not_equals', `value` is required (can be any JSON value including JSON null).
 * - For 'exists' and 'not_exists', `value` must be omitted or explicitly null (normalized to SQL NULL).
 * - Individual condition values are bounded to 64 KiB serialized JSON, max nesting depth 32, max 4096 nodes.
 * - Strictly rejects unknown condition properties.
 */
export const createConditionSchema = z
  .strictObject({
    source: z.enum(SUPPORTED_CONDITION_SOURCES, {
      error: (issue) =>
        issue.input === "path_param"
          ? `Condition source "path_param" is not currently supported. Supported sources are: ${SUPPORTED_CONDITION_SOURCES.join(", ")}`
          : `Source must be one of: ${SUPPORTED_CONDITION_SOURCES.join(", ")}`,
    }),
    property: z
      .string({ error: "Condition property is required" })
      .trim()
      .min(1, "Condition property must be at least 1 character")
      .max(255, "Condition property must be at most 255 characters"),
    operator: z.enum(CONDITION_OPERATORS, {
      error: `Operator must be one of: ${CONDITION_OPERATORS.join(", ")}`,
    }),
    value: z.unknown().optional(),
  })
  .superRefine((cond, ctx) => {
    if (cond.operator === "equals" || cond.operator === "not_equals") {
      if (cond.value === undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Value is required for operator "${cond.operator}"`,
          path: ["value"],
        });
        return;
      }

      if (cond.value === null) {
        conditionByteLengthMap.set(cond, 4);
        return;
      }

      const inspection = inspectJsonValue(cond.value);
      if (!inspection.ok) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: inspection.error ?? "Invalid JSON value",
          path: ["value"],
        });
        return;
      }

      const serialized = JSON.stringify(cond.value);
      const bytes = Buffer.byteLength(serialized, "utf8");
      if (bytes > MAX_CONDITION_VALUE_BYTES) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Condition value cannot exceed 64 KiB serialized JSON",
          path: ["value"],
        });
        return;
      }

      conditionByteLengthMap.set(cond, bytes);
    } else if (cond.operator === "exists" || cond.operator === "not_exists") {
      if (cond.value !== undefined && cond.value !== null) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Value must be omitted or null for operator "${cond.operator}"`,
          path: ["value"],
        });
      }
    }
  });

export type CreateConditionInput = z.infer<typeof createConditionSchema>;

export const SCENARIO_FAILURE_TYPES = [
  "http_error",
  "timeout",
  "connection_reset",
] as const;
export type ScenarioFailureType = (typeof SCENARIO_FAILURE_TYPES)[number];

/**
 * Validation schema for response headers.
 *
 * Rules:
 * - Accepts a record of string header values or null.
 * - Maximum 50 headers.
 * - Header names are limited to 256 bytes and must conform to RFC 7230 token syntax.
 * - Duplicate header names (compared case-insensitively) are rejected.
 * - Header values are limited to 8 KiB each and must match Node.js HTTP character spec.
 * - Aggregate size of all header names and values combined is limited to 256 KiB.
 */
export const responseHeadersSchema = z
  .record(z.string(), z.string({ error: "Header value must be a string" }))
  .nullable()
  .superRefine((headers, ctx) => {
    if (!headers) return;

    let headerCount = 0;
    for (const name in headers) {
      if (Object.prototype.hasOwnProperty.call(headers, name)) {
        headerCount++;
        if (headerCount > MAX_RESPONSE_HEADERS_COUNT) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: `Response headers cannot exceed ${MAX_RESPONSE_HEADERS_COUNT} entries`,
          });
          return;
        }
      }
    }

    const seenNames = new Set<string>();
    let totalHeaderBytes = 0;

    for (const name in headers) {
      if (!Object.prototype.hasOwnProperty.call(headers, name)) continue;

      const value = headers[name];
      const lowerName = name.toLowerCase();

      if (seenNames.has(lowerName)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Duplicate HTTP header name (case-insensitive): "${name}"`,
          path: [name],
        });
      } else {
        seenNames.add(lowerName);
      }

      if (!HTTP_HEADER_NAME_REGEX.test(name)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Invalid HTTP header name: "${name}"`,
          path: [name],
        });
      } else if (isProhibitedResponseHeader(name)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `HTTP header "${name}" is not allowed`,
          path: [name],
        });
      }

      const nameBytes = Buffer.byteLength(name, "utf8");
      if (nameBytes > MAX_HEADER_NAME_BYTES) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `HTTP header name "${name}" exceeds maximum size of 256 bytes`,
          path: [name],
        });
      }

      if (!HTTP_HEADER_VALUE_REGEX.test(value)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Invalid character in HTTP header "${name}" value`,
          path: [name],
        });
      }

      const valueBytes = Buffer.byteLength(value, "utf8");
      if (valueBytes > MAX_HEADER_VALUE_BYTES) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `HTTP header "${name}" value exceeds maximum size of 8 KiB`,
          path: [name],
        });
      }

      totalHeaderBytes += nameBytes + valueBytes;
    }

    if (totalHeaderBytes > MAX_AGGREGATE_HEADER_BYTES) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Aggregate response headers cannot exceed 256 KiB",
      });
    }
  });

/**
 * Request body schema for conditional scenario creation via:
 * POST /api/projects/:projectId/endpoints/:endpointId/routes/:routeId/scenarios.
 *
 * Rules:
 * - `name`: required trimmed string, 1 to 100 characters.
 * - `priority`: required integer, 1 to 1000.
 * - `statusCode`: optional integer, 200 to 599, default 200.
 * - `responseBody`: optional string or null, default null; max 1 MiB UTF-8 byte length.
 * - Status codes 204, 205, 304 cannot have a response body.
 * - `responseHeaders`: optional record of string values or null, default null;
 *   max 50 headers, header name <= 256 bytes, header value <= 8 KiB, aggregate <= 256 KiB,
 *   header names validated against RFC 7230 token spec (case-insensitive unique),
 *   values validated against Node.js HTTP character spec.
 * - `delayMs`: optional integer, 0 to 30000 ms, default 0.
 * - `failureType`: optional 'http_error' | 'timeout' | 'connection_reset' | null, default null.
 * - `conditions`: required array of 1 to 20 conditions, aggregate values <= 256 KiB serialized JSON.
 * - Strictly rejects unknown properties (e.g. `id`, `routeId`, `isDefault`, timestamps).
 */
export const createScenarioSchema = z
  .strictObject({
    name: z
      .string({ error: "Scenario name is required" })
      .trim()
      .min(1, "Scenario name must be at least 1 character")
      .max(100, "Scenario name must be at most 100 characters"),
    priority: z
      .number({ error: "Priority is required" })
      .int("Priority must be an integer")
      .min(1, "Priority must be between 1 and 1000")
      .max(1000, "Priority must be between 1 and 1000"),
    statusCode: z
      .number()
      .int("Status code must be an integer")
      .min(200, "Status code must be between 200 and 599")
      .max(599, "Status code must be between 200 and 599")
      .default(200),
    responseBody: z
      .string()
      .nullable()
      .default(null)
      .refine(
        (val) =>
          val === null ||
          Buffer.byteLength(val, "utf8") <= MAX_RESPONSE_BODY_BYTES,
        "Response body cannot exceed 1 MiB",
      ),
    responseHeaders: responseHeadersSchema.default(null),
    delayMs: z
      .number()
      .int("Delay must be an integer")
      .min(0, "Delay must be between 0 and 30000")
      .max(30000, "Delay must be between 0 and 30000")
      .default(0),
    failureType: z
      .enum(SCENARIO_FAILURE_TYPES)
      .nullable()
      .default(null),
    conditions: z
      .array(createConditionSchema)
      .min(1, "At least one condition is required")
      .max(20, "Maximum of 20 conditions per scenario"),
  })
  .superRefine((data, ctx) => {
    if (
      [204, 205, 304].includes(data.statusCode) &&
      data.responseBody !== null
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Status code ${data.statusCode} cannot have a response body`,
        path: ["responseBody"],
      });
    }

    if (Array.isArray(data.conditions)) {
      let aggregateConditionBytes = 0;
      let allValid = true;

      for (const cond of data.conditions) {
        if (cond.operator === "equals" || cond.operator === "not_equals") {
          const bytes = conditionByteLengthMap.get(cond);
          if (bytes === undefined) {
            allValid = false;
            break;
          }
          aggregateConditionBytes += bytes;
        }
      }

      if (allValid && aggregateConditionBytes > MAX_AGGREGATE_CONDITION_BYTES) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message:
            "Aggregate condition values cannot exceed 256 KiB serialized JSON",
          path: ["conditions"],
        });
      }
    }
  });

export type CreateScenarioInput = z.infer<typeof createScenarioSchema>;

/**
 * Request body schema for scenario updating via:
 * PATCH /api/projects/:projectId/endpoints/:endpointId/routes/:routeId/scenarios/:scenarioId.
 *
 * Rules:
 * - `name`: optional trimmed string, 1 to 100 characters.
 * - `priority`: optional integer, 1 to 1000.
 * - `statusCode`: optional integer, 200 to 599.
 * - `responseBody`: optional string or null; max 1 MiB UTF-8 byte length.
 * - `responseHeaders`: optional record of string values or null (reuses `responseHeadersSchema`).
 * - `delayMs`: optional integer, 0 to 30000 ms.
 * - `failureType`: optional 'http_error' | 'timeout' | 'connection_reset' | null.
 * - `conditions`: optional array of 1 to 20 conditions, aggregate values <= 256 KiB serialized JSON.
 * - At least one field must be provided (rejects empty object `{}`).
 * - Strictly rejects unknown or server-managed properties (e.g. `id`, `routeId`, `isDefault`, timestamps).
 * - Distinguishes omitted properties (undefined) from explicit null values.
 */
export const updateScenarioSchema = z
  .strictObject({
    name: z
      .string({ error: "Scenario name must be a string" })
      .trim()
      .min(1, "Scenario name must be at least 1 character")
      .max(100, "Scenario name must be at most 100 characters")
      .optional(),
    priority: z
      .number({ error: "Priority must be a number" })
      .int("Priority must be an integer")
      .min(1, "Priority must be between 1 and 1000")
      .max(1000, "Priority must be between 1 and 1000")
      .optional(),
    statusCode: z
      .number({ error: "Status code must be a number" })
      .int("Status code must be an integer")
      .min(200, "Status code must be between 200 and 599")
      .max(599, "Status code must be between 200 and 599")
      .optional(),
    responseBody: z
      .string({ error: "Response body must be a string or null" })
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
      .number({ error: "Delay must be a number" })
      .int("Delay must be an integer")
      .min(0, "Delay must be between 0 and 30000")
      .max(30000, "Delay must be between 0 and 30000")
      .optional(),
    failureType: z
      .enum(SCENARIO_FAILURE_TYPES, {
        error: `Failure type must be one of: ${SCENARIO_FAILURE_TYPES.join(", ")}, or null`,
      })
      .nullable()
      .optional(),
    conditions: z
      .array(createConditionSchema)
      .min(1, "At least one condition is required")
      .max(20, "Maximum of 20 conditions per scenario")
      .optional(),
  })
  .refine(
    (data) =>
      data.name !== undefined ||
      data.priority !== undefined ||
      data.statusCode !== undefined ||
      data.responseBody !== undefined ||
      data.responseHeaders !== undefined ||
      data.delayMs !== undefined ||
      data.failureType !== undefined ||
      data.conditions !== undefined,
    {
      message: "At least one field must be provided for update",
    },
  )
  .superRefine((data, ctx) => {
    if (
      data.statusCode !== undefined &&
      [204, 205, 304].includes(data.statusCode) &&
      data.responseBody !== undefined &&
      data.responseBody !== null
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Status code ${data.statusCode} cannot have a response body`,
        path: ["responseBody"],
      });
    }

    if (Array.isArray(data.conditions)) {
      let aggregateConditionBytes = 0;
      let allValid = true;

      for (const cond of data.conditions) {
        if (cond.operator === "equals" || cond.operator === "not_equals") {
          const bytes = conditionByteLengthMap.get(cond);
          if (bytes === undefined) {
            allValid = false;
            break;
          }
          aggregateConditionBytes += bytes;
        }
      }

      if (allValid && aggregateConditionBytes > MAX_AGGREGATE_CONDITION_BYTES) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message:
            "Aggregate condition values cannot exceed 256 KiB serialized JSON",
          path: ["conditions"],
        });
      }
    }
  });

export type UpdateScenarioInput = z.infer<typeof updateScenarioSchema>;
