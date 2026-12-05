import { encodePathSegment, requestJson, type QueryParams } from "./client";
import type {
  HistoryListResponse,
  ListHistoryParams,
  RequestOptions,
} from "./types";

export function listHistory(
  projectId: string,
  endpointId: string,
  params?: ListHistoryParams,
  options?: RequestOptions,
): Promise<HistoryListResponse> {
  const query: QueryParams | undefined = params
    ? {
        limit: params.limit,
        offset: params.offset,
        routeId: params.routeId,
        scenarioId: params.scenarioId,
        statusCode: params.statusCode,
        httpMethod: params.httpMethod,
        failureType: params.failureType,
      }
    : undefined;

  return requestJson<HistoryListResponse>(
    `/api/projects/${encodePathSegment(projectId)}/endpoints/${encodePathSegment(endpointId)}/history`,
    {
      ...options,
      query,
    },
  );
}
