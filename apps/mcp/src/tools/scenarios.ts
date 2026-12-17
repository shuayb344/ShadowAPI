import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { registerShadowApiTool, type ToolRuntimeDeps } from "./register.js";
import {
  createScenarioInputSchema,
  getScenarioInputSchema,
  listScenariosInputSchema,
  updateScenarioInputSchema,
} from "./schemas.js";

const listScenariosResponseSchema = z.object({
  scenarios: z.array(
    z.looseObject({
      responseBody: z.unknown().optional(),
    }),
  ),
});

function validateConditionsSemantics(
  conditions: ReadonlyArray<{
    operator: string;
    value?: unknown;
  }>,
): string | null {
  for (const cond of conditions) {
    if (
      (cond.operator === "equals" || cond.operator === "not_equals") &&
      cond.value === undefined
    ) {
      return `Value is required for condition operator "${cond.operator}"`;
    }
    if (
      (cond.operator === "exists" || cond.operator === "not_exists") &&
      cond.value !== undefined &&
      cond.value !== null
    ) {
      return `Value must be omitted or null for condition operator "${cond.operator}"`;
    }
  }
  return null;
}

export function registerScenarioTools(
  server: McpServer,
  deps: ToolRuntimeDeps,
): void {
  registerShadowApiTool(server, deps, {
    name: "list_scenarios",
    description:
      "List scenario summaries for a route without response bodies. Use get_scenario to retrieve the full scenario including responseBody.",
    inputSchema: listScenariosInputSchema,
    requiredScope: "scenarios:read",
    annotations: {
      title: "List Scenarios",
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    execute: async (input, ctx) => {
      const response = await ctx.apiClient.get(
        `/api/projects/${input.projectId}/endpoints/${input.endpointId}/routes/${input.routeId}/scenarios`,
        ctx.accessToken,
        {
          responseSchema: listScenariosResponseSchema,
          requestId: ctx.requestId,
        },
      );

      // Strip responseBody completely from every summary item.
      const summaries = response.scenarios.map(
        ({ responseBody: _omitted, ...summary }) => summary,
      );

      return { scenarios: summaries };
    },
  });

  registerShadowApiTool(server, deps, {
    name: "get_scenario",
    description:
      "Retrieve the complete configuration of a single scenario, including responseBody, responseHeaders, and conditions.",
    inputSchema: getScenarioInputSchema,
    requiredScope: "scenarios:read",
    annotations: {
      title: "Get Scenario",
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    execute: async (input, ctx) => {
      return ctx.apiClient.get(
        `/api/projects/${input.projectId}/endpoints/${input.endpointId}/routes/${input.routeId}/scenarios/${input.scenarioId}`,
        ctx.accessToken,
        { requestId: ctx.requestId },
      );
    },
  });

  registerShadowApiTool(server, deps, {
    name: "create_scenario",
    description:
      "Create a new conditional response scenario for a route.",
    inputSchema: createScenarioInputSchema,
    requiredScope: "scenarios:write",
    annotations: {
      title: "Create Scenario",
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    },
    validate: (input) => {
      const statusCode = input.statusCode ?? 200;
      if (
        [204, 205, 304].includes(statusCode) &&
        input.responseBody !== undefined &&
        input.responseBody !== null
      ) {
        return `Status code ${statusCode} cannot have a response body`;
      }
      return validateConditionsSemantics(input.conditions);
    },
    execute: async (input, ctx) => {
      const { projectId, endpointId, routeId, ...body } = input;
      return ctx.apiClient.post(
        `/api/projects/${projectId}/endpoints/${endpointId}/routes/${routeId}/scenarios`,
        ctx.accessToken,
        body,
        { requestId: ctx.requestId },
      );
    },
  });

  registerShadowApiTool(server, deps, {
    name: "update_scenario",
    description:
      "Update an existing scenario's response, headers, delay, failure simulation, or conditions. Because updating scenarios can alter live or default fallback mock behavior, confirm: true is required for every update_scenario call after obtaining genuine user approval.",
    inputSchema: updateScenarioInputSchema,
    requiredScope: "scenarios:write",
    annotations: {
      title: "Update Scenario",
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    validate: (input) => {
      if (input.confirm !== true) {
        return "Updating a scenario requires explicit user confirmation (set confirm: true after obtaining user approval)";
      }
      const hasUpdateField =
        input.name !== undefined ||
        input.priority !== undefined ||
        input.statusCode !== undefined ||
        input.responseBody !== undefined ||
        input.responseHeaders !== undefined ||
        input.delayMs !== undefined ||
        input.failureType !== undefined ||
        input.conditions !== undefined;
      if (!hasUpdateField) {
        return "At least one field must be provided for update";
      }
      if (
        input.statusCode !== undefined &&
        [204, 205, 304].includes(input.statusCode) &&
        input.responseBody !== undefined &&
        input.responseBody !== null
      ) {
        return `Status code ${input.statusCode} cannot have a response body`;
      }
      if (input.conditions !== undefined) {
        return validateConditionsSemantics(input.conditions);
      }
      return null;
    },
    execute: async (input, ctx) => {
      const {
        projectId,
        endpointId,
        routeId,
        scenarioId,
        confirm: _confirm,
        ...body
      } = input;
      return ctx.apiClient.patch(
        `/api/projects/${projectId}/endpoints/${endpointId}/routes/${routeId}/scenarios/${scenarioId}`,
        ctx.accessToken,
        body,
        { requestId: ctx.requestId },
      );
    },
  });
}
