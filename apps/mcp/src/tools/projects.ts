import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { buildPaginationQuery } from "../api/client.js";
import { registerShadowApiTool, type ToolRuntimeDeps } from "./register.js";
import {
  createProjectInputSchema,
  getProjectUsageInputSchema,
  listProjectsInputSchema,
} from "./schemas.js";

export function registerProjectTools(
  server: McpServer,
  deps: ToolRuntimeDeps,
): void {
  registerShadowApiTool(server, deps, {
    name: "list_projects",
    description:
      "List ShadowAPI projects owned by the authenticated user with pagination (default limit 25, max 100, max offset 1,000,000).",
    inputSchema: listProjectsInputSchema,
    requiredScope: "projects:read",
    annotations: {
      title: "List Projects",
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
      return ctx.apiClient.get("/api/projects", ctx.accessToken, {
        query,
        requestId: ctx.requestId,
      });
    },
  });

  registerShadowApiTool(server, deps, {
    name: "create_project",
    description: "Create a new ShadowAPI project.",
    inputSchema: createProjectInputSchema,
    requiredScope: "projects:write",
    annotations: {
      title: "Create Project",
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    },
    execute: async (input, ctx) => {
      return ctx.apiClient.post(
        "/api/projects",
        ctx.accessToken,
        { name: input.name },
        { requestId: ctx.requestId },
      );
    },
  });

  registerShadowApiTool(server, deps, {
    name: "get_project_usage",
    description:
      "Retrieve current monthly request usage and quota metrics for a ShadowAPI project.",
    inputSchema: getProjectUsageInputSchema,
    requiredScope: "projects:read",
    annotations: {
      title: "Get Project Usage",
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    execute: async (input, ctx) => {
      return ctx.apiClient.get(
        `/api/projects/${input.projectId}/usage`,
        ctx.accessToken,
        { requestId: ctx.requestId },
      );
    },
  });
}
