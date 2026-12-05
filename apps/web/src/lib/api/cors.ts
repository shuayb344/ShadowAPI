import { encodePathSegment, requestJson, requestVoid } from "./client";
import type {
  CorsRule,
  CreateCorsRuleInput,
  RequestOptions,
} from "./types";

function corsBasePath(projectId: string, endpointId: string): string {
  return `/api/projects/${encodePathSegment(projectId)}/endpoints/${encodePathSegment(endpointId)}/cors`;
}

function corsRulePath(
  projectId: string,
  endpointId: string,
  corsId: string,
): string {
  return `${corsBasePath(projectId, endpointId)}/${encodePathSegment(corsId)}`;
}

export async function listCorsRules(
  projectId: string,
  endpointId: string,
  options?: RequestOptions,
): Promise<CorsRule[]> {
  const data = await requestJson<{ cors: CorsRule[] }>(
    corsBasePath(projectId, endpointId),
    options,
  );
  return data.cors;
}

export async function createCorsRule(
  projectId: string,
  endpointId: string,
  input: CreateCorsRuleInput,
  options?: RequestOptions,
): Promise<CorsRule> {
  const data = await requestJson<{ cors: CorsRule }>(
    corsBasePath(projectId, endpointId),
    {
      ...options,
      method: "POST",
      body: input,
    },
  );
  return data.cors;
}

export function deleteCorsRule(
  projectId: string,
  endpointId: string,
  corsId: string,
  options?: RequestOptions,
): Promise<void> {
  return requestVoid(corsRulePath(projectId, endpointId, corsId), {
    ...options,
    method: "DELETE",
  });
}
