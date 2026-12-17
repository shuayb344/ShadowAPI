import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { buildPaginationQuery } from "../api/client.js";
import { registerShadowApiTool, type ToolRuntimeDeps } from "./register.js";
import {
  createEndpointInputSchema,
  listEndpointsInputSchema,
  updateEndpointInputSchema,
} from "./schemas.js";

export function registerEndpointTools(
  server: McpServer,
  deps: ToolRuntimeDeps,
): void {
  registerShadowApiTool(server, deps, {
    name: "list_endpoints",
    description:
      "List mock endpoints in a ShadowAPI project with pagination (default limit 25, max 100, max offset 1,000,000).",
    inputSchema: listEndpointsInputSchema,
    requiredScope: "endpoints:read",
    annotations: {
      title: "List Endpoints",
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
        `/api/projects/${input.projectId}/endpoints`,
        ctx.accessToken,
        { query, requestId: ctx.requestId },
      );
    },
  });

  registerShadowApiTool(server, deps, {
    name: "create_endpoint",
    description: "Create a new mock endpoint inside a ShadowAPI project.",
    inputSchema: createEndpointInputSchema,
    requiredScope: "endpoints:write",
    annotations: {
      title: "Create Endpoint",
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    },
    execute: async (input, ctx) => {
      return ctx.apiClient.post(
        `/api/projects/${input.projectId}/endpoints`,
        ctx.accessToken,
        { name: input.name },
        { requestId: ctx.requestId },
      );
    },
  });

  registerShadowApiTool(server, deps, {
    name: "update_endpoint",
    description:
      "Update a mock endpoint's name or enabled state. Disabling an endpoint (isEnabled: false) stops all live mock traffic on it and requires confirm: true after obtaining genuine user approval.",
    inputSchema: updateEndpointInputSchema,
    requiredScope: "endpoints:write",
    annotations: {
      title: "Update Endpoint",
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    validate: (input) => {
      if (input.name === undefined && input.isEnabled === undefined) {
        return "At least one field (name or isEnabled) must be provided";
      }
      if (input.isEnabled === false && input.confirm !== true) {
        return "Disabling an endpoint requires explicit user confirmation (set confirm: true after obtaining user approval)";
      }
      return null;
    },
    execute: async (input, ctx) => {
      const body: Record<string, unknown> = {};
      if (input.name !== undefined) {
        body.name = input.name;
      }
      if (input.isEnabled !== undefined) {
        body.isEnabled = input.isEnabled;
      }
      return ctx.apiClient.patch(
        `/api/projects/${input.projectId}/endpoints/${input.endpointId}`,
        ctx.accessToken,
        body,
        { requestId: ctx.requestId },
      );
    },
  });
}
