import {
  createApiKey,
  deleteApiKey,
  listApiKeys,
  revokeApiKey,
} from "./api-keys";
import { deleteAccount } from "./account";
import { ApiError, isApiError } from "./client";
import { createCorsRule, deleteCorsRule, listCorsRules } from "./cors";
import {
  createEndpoint,
  deleteEndpoint,
  getEndpoint,
  listEndpoints,
  updateEndpoint,
} from "./endpoints";
import { listHistory } from "./history";
import {
  createProject,
  deleteProject,
  getProject,
  getProjectUsage,
  listProjects,
  updateProject,
} from "./projects";
import {
  createRoute,
  deleteRoute,
  getRoute,
  listRoutes,
  updateRoute,
} from "./routes";
import {
  createScenario,
  deleteScenario,
  getScenario,
  listScenarios,
  updateScenario,
} from "./scenarios";
import { executeTestMock } from "./test-mock";

export const api = {
  account: {
    delete: deleteAccount,
  },
  projects: {
    list: listProjects,
    get: getProject,
    create: createProject,
    update: updateProject,
    delete: deleteProject,
    usage: getProjectUsage,
  },
  endpoints: {
    list: listEndpoints,
    get: getEndpoint,
    create: createEndpoint,
    update: updateEndpoint,
    delete: deleteEndpoint,
  },
  routes: {
    list: listRoutes,
    get: getRoute,
    create: createRoute,
    update: updateRoute,
    delete: deleteRoute,
  },
  scenarios: {
    list: listScenarios,
    get: getScenario,
    create: createScenario,
    update: updateScenario,
    delete: deleteScenario,
  },
  apiKeys: {
    list: listApiKeys,
    create: createApiKey,
    revoke: revokeApiKey,
    delete: deleteApiKey,
  },
  cors: {
    list: listCorsRules,
    create: createCorsRule,
    delete: deleteCorsRule,
  },
  history: {
    list: listHistory,
  },
  testMock: {
    execute: executeTestMock,
  },
} as const;

export { ApiError, isApiError };

export type {
  ApiKey,
  ConditionOperator,
  ConditionSource,
  CorsRule,
  CreateApiKeyInput,
  CreateCorsRuleInput,
  CreatedApiKey,
  CreateEndpointInput,
  CreateProjectInput,
  CreateRouteInput,
  CreateScenarioConditionInput,
  CreateScenarioInput,
  Endpoint,
  HistoryListResponse,
  HistoryPagination,
  IsoDateString,
  JsonArray,
  JsonObject,
  JsonPrimitive,
  JsonValue,
  ListHistoryParams,
  Project,
  ProjectUsage,
  RequestHistoryRecord,
  RequestOptions,
  Route,
  RouteMethod,
  Scenario,
  ScenarioCondition,
  ScenarioFailureType,
  SupportedHttpMethod,
  TestMockExecuteRequest,
  TestMockExecutionResult,
  TestMockOutcome,
  TestMockRequest,
  TestMockResponseHeader,
  UpdateEndpointInput,
  UpdateProjectInput,
  UpdateRouteInput,
  UpdateScenarioInput,
} from "./types";
export {
  TEST_MOCK_DEFAULT_UPSTREAM_TIMEOUT_MS,
  TEST_MOCK_FORBIDDEN_HEADERS,
  TEST_MOCK_MAX_HEADER_NAME_BYTES,
  TEST_MOCK_MAX_HEADER_VALUE_BYTES,
  TEST_MOCK_MAX_HEADERS_COUNT,
  TEST_MOCK_MAX_HEADERS_TOTAL_BYTES,
  TEST_MOCK_MAX_INCOMING_ENVELOPE_BYTES,
  TEST_MOCK_MAX_PATH_BYTES,
  TEST_MOCK_MAX_QUERY_COUNT,
  TEST_MOCK_MAX_QUERY_KEY_BYTES,
  TEST_MOCK_MAX_QUERY_TOTAL_BYTES,
  TEST_MOCK_MAX_QUERY_VALUE_BYTES,
  TEST_MOCK_MAX_QUERY_VALUES_PER_KEY,
  TEST_MOCK_MAX_REQUEST_BODY_BYTES,
  TEST_MOCK_MAX_UPSTREAM_RESPONSE_BYTES,
  TEST_MOCK_SUPPORTED_METHODS,
  validateAndBuildTestMockRequest,
  validateAndNormalizeTestMockPath,
  validateTestMockHeaderRows,
  validateTestMockMethodAndBody,
  validateTestMockQueryRows,
  validateTestMockUuid,
  type BuildTestMockRequestInput,
  type BuildTestMockRequestResult,
  type TestMockKeyValueRow,
} from "./test-mock";
