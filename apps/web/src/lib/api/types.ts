/**
 * ISO-8601 date-time string as serialized by JSON API responses.
 */
export type IsoDateString = string;

export type JsonPrimitive = string | number | boolean | null;
export type JsonValue = JsonPrimitive | JsonObject | JsonArray;
export interface JsonObject {
  [key: string]: JsonValue;
}
export type JsonArray = JsonValue[];

/**
 * Shared options supported by all API client operations.
 */
export interface RequestOptions {
  signal?: AbortSignal;
}

export type RouteMethod =
  | "GET"
  | "POST"
  | "PUT"
  | "PATCH"
  | "DELETE"
  | "HEAD"
  | "OPTIONS";

export type ScenarioFailureType = "http_error" | "timeout" | "connection_reset";

/**
 * Source inspected when evaluating a scenario condition.
 *
 * Note: `"path_param"` is rejected for new submissions by API and MCP
 * validation, but may still exist in legacy stored conditions and
 * evaluates to `false` at runtime on the backend.
 */
export type ConditionSource = "query" | "body" | "header" | "path_param";

export type ConditionOperator =
  | "equals"
  | "not_equals"
  | "exists"
  | "not_exists";

export interface Project {
  id: string;
  name: string;
  ownerId: string;
  createdAt: IsoDateString;
  updatedAt: IsoDateString;
}

export interface CreateProjectInput {
  name: string;
}

export interface UpdateProjectInput {
  name: string;
}

export interface ProjectUsage {
  projectId: string;
  periodStart: IsoDateString;
  periodEnd: IsoDateString;
  requestCount: number;
  quotaLimit: number;
  remainingRequests: number;
  percentUsed: number;
}

export interface Endpoint {
  id: string;
  projectId: string;
  name: string;
  publicId: string;
  isEnabled: boolean;
  createdAt: IsoDateString;
  updatedAt: IsoDateString;
}

export interface CreateEndpointInput {
  name: string;
}

export interface UpdateEndpointInput {
  name?: string;
  isEnabled?: boolean;
}

export interface Route {
  id: string;
  endpointId: string;
  method: RouteMethod;
  path: string;
  isEnabled: boolean;
  createdAt: IsoDateString;
  updatedAt: IsoDateString;
}

export interface CreateRouteInput {
  method: RouteMethod;
  path: string;
}

export interface UpdateRouteInput {
  method?: RouteMethod;
  path?: string;
  isEnabled?: boolean;
}

export interface ScenarioCondition {
  id: string;
  scenarioId: string;
  source: ConditionSource;
  property: string;
  operator: ConditionOperator;
  value: JsonValue | null;
  createdAt: IsoDateString;
}

export interface CreateScenarioConditionInput {
  source: ConditionSource;
  property: string;
  operator: ConditionOperator;
  value?: JsonValue;
}

export interface Scenario {
  id: string;
  routeId: string;
  name: string;
  isDefault: boolean;
  priority: number | null;
  statusCode: number;
  responseBody: string | null;
  responseHeaders: Record<string, string> | null;
  delayMs: number;
  failureType: ScenarioFailureType | null;
  createdAt: IsoDateString;
  updatedAt: IsoDateString;
  conditions: ScenarioCondition[];
}

export interface CreateScenarioInput {
  name: string;
  priority: number;
  statusCode?: number;
  responseBody?: string | null;
  responseHeaders?: Record<string, string> | null;
  delayMs?: number;
  failureType?: ScenarioFailureType | null;
  conditions: CreateScenarioConditionInput[];
}

export interface UpdateScenarioInput {
  name?: string;
  priority?: number;
  statusCode?: number;
  responseBody?: string | null;
  responseHeaders?: Record<string, string> | null;
  delayMs?: number;
  failureType?: ScenarioFailureType | null;
  conditions?: CreateScenarioConditionInput[];
}

export interface ApiKey {
  id: string;
  endpointId: string;
  name: string;
  keyPrefix: string;
  expiresAt: IsoDateString | null;
  revokedAt: IsoDateString | null;
  createdAt: IsoDateString;
}

/**
 * Returned only when creating a new API key; `key` is the one-time raw secret.
 */
export interface CreatedApiKey extends ApiKey {
  key: string;
}

export interface CreateApiKeyInput {
  name: string;
  expiresAt?: IsoDateString | null;
}

export interface CorsRule {
  id: string;
  endpointId: string;
  origin: string;
  allowCredentials: boolean;
  createdAt: IsoDateString;
}

export interface CreateCorsRuleInput {
  origin: string;
  allowCredentials?: boolean;
}

export interface RequestHistoryRecord {
  id: string;
  projectId: string;
  endpointId: string;
  routeId: string | null;
  scenarioId: string | null;
  scenarioName: string | null;
  httpMethod: string;
  path: string;
  statusCode: number | null;
  durationMs: number;
  delayMs: number;
  matched: boolean;
  failureType: ScenarioFailureType | null;
  createdAt: IsoDateString;
}

export interface ListHistoryParams {
  limit?: number;
  offset?: number;
  routeId?: string;
  scenarioId?: string;
  statusCode?: number;
  httpMethod?: RouteMethod;
  failureType?: ScenarioFailureType;
}

export interface HistoryPagination {
  limit: number;
  offset: number;
  total: number;
  hasMore: boolean;
}

export interface HistoryListResponse {
  history: RequestHistoryRecord[];
  pagination: HistoryPagination;
}

export interface TestMockExecuteRequest {
  projectId: string;
  endpointId: string;
  path: string;
  method: import("../test-runner").SupportedHttpMethod;
  query?: Record<string, string | string[]>;
  headers?: Record<string, string>;
  body?: string;
}

export type {
  SupportedHttpMethod,
  TestMockExecutionResult,
  TestMockOutcome,
  TestMockRequest,
  TestMockResponseHeader,
} from "../test-runner";
