import { encodePathSegment, requestJson, requestVoid } from "./client";
import type {
  CreateScenarioInput,
  RequestOptions,
  Scenario,
  UpdateScenarioInput,
} from "./types";

function scenariosBasePath(
  projectId: string,
  endpointId: string,
  routeId: string,
): string {
  return `/api/projects/${encodePathSegment(projectId)}/endpoints/${encodePathSegment(endpointId)}/routes/${encodePathSegment(routeId)}/scenarios`;
}

function scenarioPath(
  projectId: string,
  endpointId: string,
  routeId: string,
  scenarioId: string,
): string {
  return `${scenariosBasePath(projectId, endpointId, routeId)}/${encodePathSegment(scenarioId)}`;
}

export async function listScenarios(
  projectId: string,
  endpointId: string,
  routeId: string,
  options?: RequestOptions,
): Promise<Scenario[]> {
  const data = await requestJson<{ scenarios: Scenario[] }>(
    scenariosBasePath(projectId, endpointId, routeId),
    options,
  );
  return data.scenarios;
}

export async function getScenario(
  projectId: string,
  endpointId: string,
  routeId: string,
  scenarioId: string,
  options?: RequestOptions,
): Promise<Scenario> {
  const data = await requestJson<{ scenario: Scenario }>(
    scenarioPath(projectId, endpointId, routeId, scenarioId),
    options,
  );
  return data.scenario;
}

export async function createScenario(
  projectId: string,
  endpointId: string,
  routeId: string,
  input: CreateScenarioInput,
  options?: RequestOptions,
): Promise<Scenario> {
  const data = await requestJson<{ scenario: Scenario }>(
    scenariosBasePath(projectId, endpointId, routeId),
    {
      ...options,
      method: "POST",
      body: input,
    },
  );
  return data.scenario;
}

export async function updateScenario(
  projectId: string,
  endpointId: string,
  routeId: string,
  scenarioId: string,
  input: UpdateScenarioInput,
  options?: RequestOptions,
): Promise<Scenario> {
  const data = await requestJson<{ scenario: Scenario }>(
    scenarioPath(projectId, endpointId, routeId, scenarioId),
    {
      ...options,
      method: "PATCH",
      body: input,
    },
  );
  return data.scenario;
}

export function deleteScenario(
  projectId: string,
  endpointId: string,
  routeId: string,
  scenarioId: string,
  options?: RequestOptions,
): Promise<void> {
  return requestVoid(
    scenarioPath(projectId, endpointId, routeId, scenarioId),
    {
      ...options,
      method: "DELETE",
    },
  );
}
