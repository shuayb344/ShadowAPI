import type { RouteMethod } from "../routes/routes.schema.js";
import type { ScenarioFailureType } from "../scenarios/scenarios.schema.js";

/**
 * Direct representation of a persisted row in the `request_history` table.
 */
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
  createdAt: Date;
}

/**
 * Input payload for recording an admitted mock request execution in history.
 *
 * Privacy requirement: Contains metadata only. Never includes request bodies,
 * response bodies, query strings, headers, cookies, credentials, or API keys.
 */
export interface RecordMockRequestHistoryInput {
  projectId: string;
  endpointId: string;
  routeId?: string | null;
  scenarioId?: string | null;
  scenarioName?: string | null;
  httpMethod: string;
  path: string;
  statusCode?: number | null;
  durationMs: number;
  delayMs?: number;
  matched: boolean;
  failureType?: ScenarioFailureType | null;
  createdAt?: Date;
}

/**
 * Optional query filters for endpoint history retrieval.
 */
export interface GetEndpointHistoryFilters {
  routeId?: string;
  scenarioId?: string;
  statusCode?: number;
  httpMethod?: RouteMethod;
  failureType?: ScenarioFailureType;
}

/**
 * Input parameters for retrieving paginated endpoint request history.
 */
export interface GetEndpointHistoryInput {
  endpointId: string;
  limit: number;
  offset: number;
  filters?: GetEndpointHistoryFilters;
}

/**
 * Pagination metadata returned with history retrieval responses.
 */
export interface HistoryPagination {
  limit: number;
  offset: number;
  total: number;
  hasMore: boolean;
}

/**
 * Internal result from retrieving endpoint history records from the database.
 */
export interface GetEndpointHistoryResult {
  records: RequestHistoryRecord[];
  pagination: HistoryPagination;
}

/**
 * Top-level response envelope for GET /api/projects/:projectId/endpoints/:endpointId/history.
 */
export interface EndpointHistoryResponse {
  history: RequestHistoryRecord[];
  pagination: HistoryPagination;
}

/**
 * Criteria for polling history records in integration tests.
 */
export interface WaitForHistoryOptions {
  projectId: string;
  endpointId?: string;
  routeId?: string;
  scenarioId?: string;
  failureType?: ScenarioFailureType | null;
  statusCode?: number | null;
  timeoutMs?: number;
  intervalMs?: number;
}
