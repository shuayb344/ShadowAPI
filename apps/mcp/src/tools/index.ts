import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { registerEndpointTools } from "./endpoints.js";
import { registerHistoryTools } from "./history.js";
import { registerProjectTools } from "./projects.js";
import type { ToolRuntimeDeps } from "./register.js";
import { registerRouteTools } from "./routes.js";
import { registerScenarioTools } from "./scenarios.js";

export type { ToolRuntimeDeps } from "./register.js";

/**
 * Registers all 14 approved ShadowAPI MCP tools on the given `McpServer`.
 */
export function registerAllShadowApiTools(
  server: McpServer,
  deps: ToolRuntimeDeps,
): void {
  registerProjectTools(server, deps);
  registerEndpointTools(server, deps);
  registerRouteTools(server, deps);
  registerScenarioTools(server, deps);
  registerHistoryTools(server, deps);
}
