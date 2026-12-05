import { encodePathSegment, requestJson, requestVoid } from "./client";
import type {
  CreateEndpointInput,
  Endpoint,
  RequestOptions,
  UpdateEndpointInput,
} from "./types";

function endpointsBasePath(projectId: string): string {
  return `/api/projects/${encodePathSegment(projectId)}/endpoints`;
}

function endpointPath(projectId: string, endpointId: string): string {
  return `${endpointsBasePath(projectId)}/${encodePathSegment(endpointId)}`;
}

export async function listEndpoints(
  projectId: string,
  options?: RequestOptions,
): Promise<Endpoint[]> {
  const data = await requestJson<{ endpoints: Endpoint[] }>(
    endpointsBasePath(projectId),
    options,
  );
  return data.endpoints;
}

export async function getEndpoint(
  projectId: string,
  endpointId: string,
  options?: RequestOptions,
): Promise<Endpoint> {
  const data = await requestJson<{ endpoint: Endpoint }>(
    endpointPath(projectId, endpointId),
    options,
  );
  return data.endpoint;
}

export async function createEndpoint(
  projectId: string,
  input: CreateEndpointInput,
  options?: RequestOptions,
): Promise<Endpoint> {
  const data = await requestJson<{ endpoint: Endpoint }>(
    endpointsBasePath(projectId),
    {
      ...options,
      method: "POST",
      body: input,
    },
  );
  return data.endpoint;
}

export async function updateEndpoint(
  projectId: string,
  endpointId: string,
  input: UpdateEndpointInput,
  options?: RequestOptions,
): Promise<Endpoint> {
  const data = await requestJson<{ endpoint: Endpoint }>(
    endpointPath(projectId, endpointId),
    {
      ...options,
      method: "PATCH",
      body: input,
    },
  );
  return data.endpoint;
}

export function deleteEndpoint(
  projectId: string,
  endpointId: string,
  options?: RequestOptions,
): Promise<void> {
  return requestVoid(endpointPath(projectId, endpointId), {
    ...options,
    method: "DELETE",
  });
}
