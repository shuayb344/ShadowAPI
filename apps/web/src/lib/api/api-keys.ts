import { encodePathSegment, requestJson, requestVoid } from "./client";
import type {
  ApiKey,
  CreateApiKeyInput,
  CreatedApiKey,
  RequestOptions,
} from "./types";

function apiKeysBasePath(projectId: string, endpointId: string): string {
  return `/api/projects/${encodePathSegment(projectId)}/endpoints/${encodePathSegment(endpointId)}/api-keys`;
}

function apiKeyPath(
  projectId: string,
  endpointId: string,
  apiKeyId: string,
): string {
  return `${apiKeysBasePath(projectId, endpointId)}/${encodePathSegment(apiKeyId)}`;
}

export async function listApiKeys(
  projectId: string,
  endpointId: string,
  options?: RequestOptions,
): Promise<ApiKey[]> {
  const data = await requestJson<{ apiKeys: ApiKey[] }>(
    apiKeysBasePath(projectId, endpointId),
    options,
  );
  return data.apiKeys;
}

export async function createApiKey(
  projectId: string,
  endpointId: string,
  input: CreateApiKeyInput,
  options?: RequestOptions,
): Promise<CreatedApiKey> {
  const data = await requestJson<{ apiKey: CreatedApiKey }>(
    apiKeysBasePath(projectId, endpointId),
    {
      ...options,
      method: "POST",
      body: input,
    },
  );
  return data.apiKey;
}

export async function revokeApiKey(
  projectId: string,
  endpointId: string,
  apiKeyId: string,
  options?: RequestOptions,
): Promise<ApiKey> {
  const data = await requestJson<{ apiKey: ApiKey }>(
    `${apiKeyPath(projectId, endpointId, apiKeyId)}/revoke`,
    {
      ...options,
      method: "POST",
    },
  );
  return data.apiKey;
}

export function deleteApiKey(
  projectId: string,
  endpointId: string,
  apiKeyId: string,
  options?: RequestOptions,
): Promise<void> {
  return requestVoid(apiKeyPath(projectId, endpointId, apiKeyId), {
    ...options,
    method: "DELETE",
  });
}
