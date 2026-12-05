import {
  createApiKey,
  deleteApiKey,
  listApiKeys,
  revokeApiKey,
} from "./api-keys";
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

export const api = {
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
  UpdateEndpointInput,
  UpdateProjectInput,
  UpdateRouteInput,
  UpdateScenarioInput,
} from "./types";
