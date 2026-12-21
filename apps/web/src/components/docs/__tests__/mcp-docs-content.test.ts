import { describe, expect, it } from "vitest";

import {
  MCP_DOCS_GROUPS,
  MCP_DOCS_LIMITS,
  MCP_DOCS_SECTIONS,
  MCP_SCOPES,
  MCP_TOOLS,
} from "../mcp-docs-content";

describe("mcp-docs-content metadata", () => {
  it("defines five documentation groups and 10 unique, group-mapped sections", () => {
    expect(MCP_DOCS_GROUPS).toHaveLength(5);
    expect(MCP_DOCS_SECTIONS).toHaveLength(10);

    const groupIds = new Set(MCP_DOCS_GROUPS.map((g) => g.id));
    expect(groupIds.size).toBe(5);

    const sectionIds = new Set<string>();
    for (const section of MCP_DOCS_SECTIONS) {
      expect(groupIds.has(section.groupId)).toBe(true);
      expect(sectionIds.has(section.id)).toBe(false);
      sectionIds.add(section.id);
      expect(section.title.trim().length).toBeGreaterThan(0);
      expect(section.description.trim().length).toBeGreaterThan(0);
    }

    expect(sectionIds.size).toBe(10);
  });

  it("defines all nine approved OAuth scopes without openid or offline_access", () => {
    expect(MCP_SCOPES).toHaveLength(9);
    const scopeNames = MCP_SCOPES.map((item) => item.scope);
    expect(new Set(scopeNames)).toEqual(
      new Set([
        "projects:read",
        "projects:write",
        "endpoints:read",
        "endpoints:write",
        "routes:read",
        "routes:write",
        "scenarios:read",
        "scenarios:write",
        "history:read",
      ]),
    );
  });

  it("lists all 14 MCP tools mapped to valid approved scopes", () => {
    expect(MCP_TOOLS).toHaveLength(14);
    const validScopes = new Set(MCP_SCOPES.map((item) => item.scope));
    const toolNames = new Set<string>();

    for (const tool of MCP_TOOLS) {
      expect(validScopes.has(tool.scope)).toBe(true);
      expect(toolNames.has(tool.name)).toBe(false);
      toolNames.add(tool.name);
      expect(tool.restOperation.startsWith("GET ") || tool.restOperation.startsWith("POST ") || tool.restOperation.startsWith("PATCH ")).toBe(true);
    }

    expect(toolNames).toEqual(
      new Set([
        "list_projects",
        "create_project",
        "get_project_usage",
        "list_endpoints",
        "create_endpoint",
        "update_endpoint",
        "list_routes",
        "create_route",
        "update_route",
        "list_scenarios",
        "get_scenario",
        "create_scenario",
        "update_scenario",
        "get_request_history",
      ]),
    );
  });

  it("matches verified MCP limits and defaults", () => {
    expect(MCP_DOCS_LIMITS.mcpEndpointPath).toBe("/mcp");
    expect(MCP_DOCS_LIMITS.metadataEndpointPath).toBe(
      "/.well-known/oauth-protected-resource",
    );
    expect(MCP_DOCS_LIMITS.defaultMcpAccessTokenTtlSeconds).toBe(600);
    expect(MCP_DOCS_LIMITS.delegatedApiAccessTokenTtlSeconds).toBe(60);
    expect(MCP_DOCS_LIMITS.defaultPageLimit).toBe(25);
    expect(MCP_DOCS_LIMITS.maxPageLimit).toBe(100);
    expect(MCP_DOCS_LIMITS.defaultIpRateLimitPerMinute).toBe(120);
    expect(MCP_DOCS_LIMITS.defaultUserRateLimitPerMinute).toBe(300);
    expect(MCP_DOCS_LIMITS.defaultMaxBodyBytes).toBe(4_194_304);
    expect(MCP_DOCS_LIMITS.scopeCount).toBe(9);
    expect(MCP_DOCS_LIMITS.toolCount).toBe(14);
  });
});
