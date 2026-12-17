import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { buildPaginationQuery } from "../api/client.js";
import { registerShadowApiTool, type ToolRuntimeDeps } from "./register.js";
import { getRequestHistoryInputSchema } from "./schemas.js";

export function registerHistoryTools(
  server: McpServer,
  deps: ToolRuntimeDeps,
): void {
  registerShadowApiTool(server, deps, {
    name: "get_request_history",
    description:
      "Retrieve metadata-only mock request execution history for an endpoint with optional filters and pagination (default limit 25, max 100, max offset 1,000,000).",
    inputSchema: getRequestHistoryInputSchema,
    requiredScope: "history:read",
    annotations: {
      title: "Get Request History",
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    execute: async (input, ctx) => {
      const pagination = buildPaginationQuery({
        limit: input.limit,
        offset: input.offset,
      });
      return ctx.apiClient.get(
        `/api/projects/${input.projectId}/endpoints/${input.endpointId}/history`,
        ctx.accessToken,
        {
          query: {
            ...pagination,
            routeId: input.routeId,
            scenarioId: input.scenarioId,
            statusCode: input.statusCode,
            httpMethod: input.httpMethod,
            failureType: input.failureType,
          },
          requestId: ctx.requestId,
        },
      );
    },
  });
}
