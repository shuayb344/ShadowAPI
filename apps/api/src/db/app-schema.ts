import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

import { user } from "./auth-schema.js";
import type { ScenarioFailureType } from "../scenarios/scenarios.schema.js";

/**
 * Projects table in the "public" schema.
 *
 * Groups related endpoints under an authenticated Better Auth user.
 * Cross-schema ownership is established via `owner_id` referencing `auth.user.id`.
 */
export const projects = pgTable(
  "projects",
  {
    id: uuid("id")
      .default(sql`pg_catalog.gen_random_uuid()`)
      .primaryKey(),
    name: text("name").notNull(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("projects_owner_id_idx").on(table.ownerId),
  ],
);

/**
 * Endpoints table in the "public" schema.
 *
 * Represents addressable mock HTTP endpoints belonging to a project.
 * `public_id` serves as the unpredictable, stable routing identifier.
 */
export const endpoints = pgTable(
  "endpoints",
  {
    id: uuid("id")
      .default(sql`pg_catalog.gen_random_uuid()`)
      .primaryKey(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 50 }).notNull(),
    publicId: text("public_id").notNull().unique(),
    isEnabled: boolean("is_enabled").default(true).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("endpoints_project_id_idx").on(table.projectId),
    check(
      "endpoints_name_length_check",
      sql`char_length(${table.name}) >= 3 AND char_length(${table.name}) <= 50`,
    ),
  ],
);

/**
 * Routes table in the "public" schema.
 *
 * Defines HTTP method and normalized path rules within an endpoint.
 * Route identity is unique per (endpoint_id, method, path).
 */
export const routes = pgTable(
  "routes",
  {
    id: uuid("id")
      .default(sql`pg_catalog.gen_random_uuid()`)
      .primaryKey(),
    endpointId: uuid("endpoint_id")
      .notNull()
      .references(() => endpoints.id, { onDelete: "cascade" }),
    method: text("method").notNull(),
    path: text("path").notNull(),
    isEnabled: boolean("is_enabled").default(true).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    unique("routes_endpoint_method_path_unique").on(
      table.endpointId,
      table.method,
      table.path,
    ),
    check(
      "routes_method_check",
      sql`${table.method} IN ('GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS')`,
    ),
    check("routes_path_check", sql`${table.path} ~ '^/'`),
  ],
);

/**
 * Scenarios table in the "public" schema.
 *
 * Defines response outcomes, status codes, timing delays, and failure simulations.
 * Scenarios belong directly to routes (not endpoints).
 * At most one default scenario per route is enforced by a partial unique index.
 */
export const scenarios = pgTable(
  "scenarios",
  {
    id: uuid("id")
      .default(sql`pg_catalog.gen_random_uuid()`)
      .primaryKey(),
    routeId: uuid("route_id")
      .notNull()
      .references(() => routes.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    isDefault: boolean("is_default").default(false).notNull(),
    priority: integer("priority"),
    statusCode: integer("status_code").notNull(),
    responseBody: text("response_body"),
    responseHeaders: jsonb("response_headers"),
    delayMs: integer("delay_ms").default(0).notNull(),
    failureType: text("failure_type").$type<ScenarioFailureType>(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    unique("scenarios_route_name_unique").on(table.routeId, table.name),
    uniqueIndex("scenarios_route_default_idx")
      .on(table.routeId)
      .where(sql`${table.isDefault} = true`),
    index("scenarios_route_id_idx").on(table.routeId),
    check(
      "scenarios_priority_check",
      sql`(${table.isDefault} = true AND ${table.priority} IS NULL) OR (${table.isDefault} = false AND ${table.priority} IS NOT NULL AND ${table.priority} BETWEEN 1 AND 1000)`,
    ),
    check(
      "scenarios_status_code_check",
      sql`${table.statusCode} BETWEEN 200 AND 599`,
    ),
    check("scenarios_delay_ms_check", sql`${table.delayMs} BETWEEN 0 AND 30000`),
    check(
      "scenarios_failure_type_check",
      sql`${table.failureType} IS NULL OR ${table.failureType} IN ('http_error', 'timeout', 'connection_reset')`,
    ),
    check(
      "scenarios_bodyless_status_check",
      sql`${table.statusCode} NOT IN (204, 205, 304) OR ${table.responseBody} IS NULL`,
    ),
  ],
);

/**
 * Scenario conditions table in the "public" schema.
 *
 * Declarative matching rules evaluated with strict AND logic against requests.
 * Value column uses JSONB to preserve strict scalar types (SQL NULL vs JSON null).
 */
export const scenarioConditions = pgTable(
  "scenario_conditions",
  {
    id: uuid("id")
      .default(sql`pg_catalog.gen_random_uuid()`)
      .primaryKey(),
    scenarioId: uuid("scenario_id")
      .notNull()
      .references(() => scenarios.id, { onDelete: "cascade" }),
    source: text("source").notNull(),
    property: text("property").notNull(),
    operator: text("operator").notNull(),
    value: jsonb("value"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("scenario_conditions_scenario_id_idx").on(table.scenarioId),
    check(
      "scenario_conditions_source_check",
      sql`${table.source} IN ('query', 'body', 'header', 'path_param')`,
    ),
    check(
      "scenario_conditions_operator_check",
      sql`${table.operator} IN ('equals', 'not_equals', 'exists', 'not_exists')`,
    ),
    check(
      "scenario_conditions_value_check",
      sql`(${table.operator} IN ('exists', 'not_exists') AND ${table.value} IS NULL) OR (${table.operator} IN ('equals', 'not_equals') AND ${table.value} IS NOT NULL)`,
    ),
  ],
);

/**
 * API keys table in the "public" schema.
 *
 * Securely hashed keys for mock endpoint caller authentication.
 * Raw keys are never stored; lookups execute against `key_hash`.
 */
export const apiKeys = pgTable(
  "api_keys",
  {
    id: uuid("id")
      .default(sql`pg_catalog.gen_random_uuid()`)
      .primaryKey(),
    endpointId: uuid("endpoint_id")
      .notNull()
      .references(() => endpoints.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    keyHash: text("key_hash").notNull().unique(),
    keyPrefix: text("key_prefix").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("api_keys_endpoint_id_idx").on(table.endpointId),
  ],
);

/**
 * Endpoint CORS table in the "public" schema.
 *
 * Granular allowed origin rules and credentials policy per endpoint.
 */
export const endpointCors = pgTable(
  "endpoint_cors",
  {
    id: uuid("id")
      .default(sql`pg_catalog.gen_random_uuid()`)
      .primaryKey(),
    endpointId: uuid("endpoint_id")
      .notNull()
      .references(() => endpoints.id, { onDelete: "cascade" }),
    origin: text("origin").notNull(),
    allowCredentials: boolean("allow_credentials").default(false).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    unique("endpoint_cors_endpoint_origin_unique").on(
      table.endpointId,
      table.origin,
    ),
    index("endpoint_cors_endpoint_id_idx").on(table.endpointId),
    check(
      "endpoint_cors_wildcard_credentials_check",
      sql`NOT (${table.origin} = '*' AND ${table.allowCredentials} = true)`,
    ),
  ],
);

/**
 * Usage records table in the "public" schema.
 *
 * Concurrency-safe monthly quota accounting per project and period.
 * Exactly one record per project and period start.
 */
export const usageRecords = pgTable(
  "usage_records",
  {
    id: uuid("id")
      .default(sql`pg_catalog.gen_random_uuid()`)
      .primaryKey(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    periodStart: timestamp("period_start", { withTimezone: true }).notNull(),
    periodEnd: timestamp("period_end", { withTimezone: true }).notNull(),
    requestCount: integer("request_count").default(0).notNull(),
    quotaLimit: integer("quota_limit").default(10000).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    unique("usage_records_project_period_unique").on(
      table.projectId,
      table.periodStart,
    ),
    check("usage_records_request_count_check", sql`${table.requestCount} >= 0`),
    check("usage_records_quota_limit_check", sql`${table.quotaLimit} >= 0`),
  ],
);

/**
 * Request history table in the "public" schema.
 *
 * Metadata-only request execution logs with 7-day retention.
 * Route and scenario references use ON DELETE SET NULL to preserve historical records.
 */
export const requestHistory = pgTable(
  "request_history",
  {
    id: uuid("id")
      .default(sql`pg_catalog.gen_random_uuid()`)
      .primaryKey(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    endpointId: uuid("endpoint_id")
      .notNull()
      .references(() => endpoints.id, { onDelete: "cascade" }),
    routeId: uuid("route_id").references(() => routes.id, {
      onDelete: "set null",
    }),
    scenarioId: uuid("scenario_id").references(() => scenarios.id, {
      onDelete: "set null",
    }),
    scenarioName: text("scenario_name"),
    httpMethod: text("http_method").notNull(),
    path: text("path").notNull(),
    statusCode: integer("status_code"),
    durationMs: integer("duration_ms").notNull(),
    delayMs: integer("delay_ms").default(0).notNull(),
    matched: boolean("matched").notNull(),
    failureType: text("failure_type").$type<ScenarioFailureType>(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("request_history_project_created_at_idx").on(
      table.projectId,
      table.createdAt.desc(),
    ),
    index("request_history_endpoint_created_at_idx").on(
      table.endpointId,
      table.createdAt.desc(),
    ),
    index("request_history_route_id_idx").on(table.routeId),
    index("request_history_scenario_id_idx").on(table.scenarioId),
    index("request_history_created_at_idx").on(table.createdAt),
    check(
      "request_history_failure_type_check",
      sql`${table.failureType} IS NULL OR ${table.failureType} IN ('http_error', 'timeout', 'connection_reset')`,
    ),
    check("request_history_duration_check", sql`${table.durationMs} >= 0`),
    check("request_history_delay_check", sql`${table.delayMs} >= 0`),
  ],
);
