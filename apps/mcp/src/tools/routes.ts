import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { buildPaginationQuery } from "../api/client.js";
import { registerShadowApiTool, type ToolRuntimeDeps } from "./register.js";
import {
  createRouteInputSchema,
  listRoutesInputSchema,
  updateRouteInputSchema,
} from "./schemas.js";

export function registerRouteTools(
  server: McpServer,
  deps: ToolRuntimeDeps,
): void {
  registerShadowApiTool(server, deps, {
    name: "list_routes",
    description:
      "List HTTP routes configured under a mock endpoint with pagination (default limit 25, max 100, max offset 1,000,000).",
    inputSchema: listRoutesInputSchema,
    requiredScope: "routes:read",
    annotations: {
      title: "List Routes",
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    execute: async (input, ctx) => {
      const query = buildPaginationQuery({
        limit: input.limit,
        offset: input.offset,
      });
      return ctx.apiClient.get(
        `/api/projects/${input.projectId}/endpoints/${input.endpointId}/routes`,
        ctx.accessToken,
        { query, requestId: ctx.requestId },
      );
    },
  });

  registerShadowApiTool(server, deps, {
    name: "create_route",
    description:
      "Create a new HTTP method and path route under a mock endpoint. Note: the API automatically creates a default 200 success scenario for the new route.",
    inputSchema: createRouteInputSchema,
    requiredScope: "routes:write",
    annotations: {
      title: "Create Route",
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    },
    execute: async (input, ctx) => {
      return ctx.apiClient.post(
        `/api/projects/${input.projectId}/endpoints/${input.endpointId}/routes`,
        ctx.accessToken,
        { method: input.method, path: input.path },
        { requestId: ctx.requestId },
      );
    },
  });

  registerShadowApiTool(server, deps, {
    name: "update_route",
    description:
      "Update a route's method, path, or enabled state. Disabling a route (isEnabled: false) stops mock traffic on that route and requires confirm: true after obtaining genuine user approval.",
    inputSchema: updateRouteInputSchema,
    requiredScope: "routes:write",
    annotations: {
      title: "Update Route",
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    validate: (input) => {
      if (
        input.method === undefined &&
        input.path === undefined &&
        input.isEnabled === undefined
      ) {
        return "At least one field (method, path, or isEnabled) must be provided";
      }
      if (input.isEnabled === false && input.confirm !== true) {
        return "Disabling a route requires explicit user confirmation (set confirm: true after obtaining user approval)";
      }
      return null;
    },
    execute: async (input, ctx) => {
      const body: Record<string, unknown> = {};
      if (input.method !== undefined) {
        body.method = input.method;
      }
      if (input.path !== undefined) {
        body.path = input.path;
      }
      if (input.isEnabled !== undefined) {
        body.isEnabled = input.isEnabled;
      }
      return ctx.apiClient.patch(
        `/api/projects/${input.projectId}/endpoints/${input.endpointId}/routes/${input.routeId}`,
        ctx.accessToken,
        body,
        { requestId: ctx.requestId },
      );
    },
  });
}
