import { encodePathSegment, requestJson, requestVoid } from "./client";
import type {
  CreateRouteInput,
  RequestOptions,
  Route,
  UpdateRouteInput,
} from "./types";

function routesBasePath(projectId: string, endpointId: string): string {
  return `/api/projects/${encodePathSegment(projectId)}/endpoints/${encodePathSegment(endpointId)}/routes`;
}

function routePath(
  projectId: string,
  endpointId: string,
  routeId: string,
): string {
  return `${routesBasePath(projectId, endpointId)}/${encodePathSegment(routeId)}`;
}

export async function listRoutes(
  projectId: string,
  endpointId: string,
  options?: RequestOptions,
): Promise<Route[]> {
  const data = await requestJson<{ routes: Route[] }>(
    routesBasePath(projectId, endpointId),
    options,
  );
  return data.routes;
}

export async function getRoute(
  projectId: string,
  endpointId: string,
  routeId: string,
  options?: RequestOptions,
): Promise<Route> {
  const data = await requestJson<{ route: Route }>(
    routePath(projectId, endpointId, routeId),
    options,
  );
  return data.route;
}

export async function createRoute(
  projectId: string,
  endpointId: string,
  input: CreateRouteInput,
  options?: RequestOptions,
): Promise<Route> {
  const data = await requestJson<{ route: Route }>(
    routesBasePath(projectId, endpointId),
    {
      ...options,
      method: "POST",
      body: input,
    },
  );
  return data.route;
}

export async function updateRoute(
  projectId: string,
  endpointId: string,
  routeId: string,
  input: UpdateRouteInput,
  options?: RequestOptions,
): Promise<Route> {
  const data = await requestJson<{ route: Route }>(
    routePath(projectId, endpointId, routeId),
    {
      ...options,
      method: "PATCH",
      body: input,
    },
  );
  return data.route;
}

export function deleteRoute(
  projectId: string,
  endpointId: string,
  routeId: string,
  options?: RequestOptions,
): Promise<void> {
  return requestVoid(routePath(projectId, endpointId, routeId), {
    ...options,
    method: "DELETE",
  });
}
