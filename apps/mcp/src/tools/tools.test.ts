import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { AuthInfo } from "@modelcontextprotocol/sdk/server/auth/types.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ShadowApiClient } from "../api/client.js";
import { ShadowApiError } from "../api/errors.js";
import { SHADOWAPI_OAUTH_SCOPES } from "../auth/scopes.js";
import type { McpConfig } from "../config.js";
import {
  MCP_ENDPOINT_PATH,
  MCP_SERVICE_NAME,
  shutdownMcpServer,
  startMcpServer,
} from "../server.js";
import { registerAllShadowApiTools } from "./index.js";

const PROJECT_ID = "11111111-1111-4111-8111-111111111111";
const ENDPOINT_ID = "22222222-2222-4222-8222-222222222222";
const ROUTE_ID = "33333333-3333-4333-8333-333333333333";
const SCENARIO_ID = "44444444-4444-4444-8444-444444444444";

const MCP_TOKEN = "mcp-subject-token-must-never-reach-rest-api";
const DELEGATED_API_TOKEN = "delegated-short-lived-api-token";

const EXPECTED_TOOL_NAMES = [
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
] as const;

function createTestConfig(): McpConfig {
  return {
    nodeEnv: "test",
    port: 0,
    logLevel: "info",
    mcpResourceUrl: "https://mcp.shadowapi.com",
    apiBaseUrl: "http://127.0.0.1:3001",
    apiResourceUrl: "http://127.0.0.1:3001",
    oauthIssuerUrl: "https://api.shadowapi.com",
    oauthJwksUrl: "http://127.0.0.1:3001/api/auth/jwks",
    oauthTokenEndpoint: "http://127.0.0.1:3001/api/auth/oauth2/token",
    serviceClient: {
      clientId: "shadowapi-mcp-service",
      clientSecret: "test-secret-that-must-never-leak-0123456789",
    },
  };
}

function getServerUrl(server: Server): string {
  const address = server.address() as AddressInfo;
  return `http://127.0.0.1:${address.port}`;
}

async function parseMcpResponseBody(response: Response): Promise<{
  result?: {
    tools?: Array<{ name: string; annotations?: Record<string, unknown> }>;
    content?: Array<{ type: string; text: string }>;
    isError?: boolean;
  };
  error?: { code: number; message: string };
}> {
  const text = await response.text();
  const contentType = response.headers.get("content-type") ?? "";
  if (contentType.includes("text/event-stream")) {
    const dataLine = text
      .split("\n")
      .find((line) => line.startsWith("data: "));
    if (!dataLine) {
      throw new Error(`Expected SSE data line, got: ${text}`);
    }
    return JSON.parse(dataLine.slice("data: ".length));
  }
  return JSON.parse(text);
}

async function callMcpRpc(
  server: Server,
  method: string,
  params: Record<string, unknown> = {},
) {
  const res = await fetch(`${getServerUrl(server)}${MCP_ENDPOINT_PATH}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${MCP_TOKEN}`,
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method,
      params,
    }),
  });
  expect(res.status).toBe(200);
  return parseMcpResponseBody(res);
}

describe("MCP Tool Registration and Execution", () => {
  const serversToClean = new Set<Server>();

  afterEach(async () => {
    for (const server of serversToClean) {
      await shutdownMcpServer(server, { timeoutMs: 250 });
    }
    serversToClean.clear();
  });

  async function setupTestHarness(options?: {
    scopes?: string[];
    apiFetch?: typeof fetch;
    exchangeImpl?: () => Promise<{
      accessToken: string;
      tokenType: "Bearer";
      expiresIn: number;
      scopes: string[];
    }>;
  }) {
    const config = createTestConfig();
    const recordedApiCalls: Array<{
      url: string;
      method: string;
      authorization: string | undefined;
      body: unknown;
    }> = [];

    const mockApiFetch: typeof fetch =
      options?.apiFetch ??
      (async (input, init) => {
        const headers = (init?.headers ?? {}) as Record<string, string>;
        recordedApiCalls.push({
          url: String(input),
          method: init?.method ?? "GET",
          authorization: headers.Authorization,
          body: init?.body ? JSON.parse(String(init.body)) : undefined,
        });
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      });

    const exchangeSpy = vi.fn(
      options?.exchangeImpl ??
        (async (params: { scopes: readonly string[] }) => ({
          accessToken: DELEGATED_API_TOKEN,
          tokenType: "Bearer" as const,
          expiresIn: 60,
          scopes: [...params.scopes],
        })),
    );

    const grantedScopes = options?.scopes ?? [...SHADOWAPI_OAUTH_SCOPES];
    const authInfo: AuthInfo = {
      token: MCP_TOKEN,
      clientId: "https://client.example.com/oauth-client.json",
      scopes: grantedScopes,
      expiresAt: Math.floor(Date.now() / 1000) + 600,
      resource: new URL(config.mcpResourceUrl),
      extra: {
        sub: "99999999-9999-4999-8999-999999999999",
        jti: "jti-test-1",
      },
    };

    const server = await startMcpServer(config, {
      host: "127.0.0.1",
      verifier: {
        async verifyAccessToken() {
          return authInfo;
        },
      },
      createMcpServer: () => {
        const mcp = new McpServer({
          name: MCP_SERVICE_NAME,
          version: "0.0.0",
        });
        registerAllShadowApiTools(mcp, {
          config,
          apiClient: new ShadowApiClient(config, { fetchImpl: mockApiFetch }),
          exchangeToken: exchangeSpy,
        });
        return mcp;
      },
    });
    serversToClean.add(server);

    return { server, recordedApiCalls, exchangeSpy };
  }

  it("registers all 14 approved tools with expected names and annotations", async () => {
    const { server } = await setupTestHarness();
    const listRes = await callMcpRpc(server, "tools/list");
    const tools = listRes.result?.tools ?? [];
    const names = tools.map((t) => t.name);

    expect(names).toHaveLength(14);
    expect(names).toEqual([...EXPECTED_TOOL_NAMES]);

    const byName = new Map(tools.map((t) => [t.name, t]));
    expect(byName.get("list_projects")?.annotations?.readOnlyHint).toBe(true);
    expect(byName.get("create_project")?.annotations?.readOnlyHint).toBe(false);
    expect(byName.get("get_request_history")?.annotations?.readOnlyHint).toBe(true);
  });

  it("routes all 14 tools to the exact REST endpoints, HTTP methods, and single required scopes using delegated tokens", async () => {
    const { server, recordedApiCalls, exchangeSpy } = await setupTestHarness();

    const cases: Array<{
      tool: string;
      args: Record<string, unknown>;
      expectedScope: string;
      expectedMethod: string;
      expectedUrl: string;
      expectedBody?: unknown;
    }> = [
      {
        tool: "list_projects",
        args: {},
        expectedScope: "projects:read",
        expectedMethod: "GET",
        expectedUrl: "http://127.0.0.1:3001/api/projects?limit=25&offset=0",
      },
      {
        tool: "create_project",
        args: { name: "My Project" },
        expectedScope: "projects:write",
        expectedMethod: "POST",
        expectedUrl: "http://127.0.0.1:3001/api/projects",
        expectedBody: { name: "My Project" },
      },
      {
        tool: "get_project_usage",
        args: { projectId: PROJECT_ID },
        expectedScope: "projects:read",
        expectedMethod: "GET",
        expectedUrl: `http://127.0.0.1:3001/api/projects/${PROJECT_ID}/usage`,
      },
      {
        tool: "list_endpoints",
        args: { projectId: PROJECT_ID, limit: 10, offset: 5 },
        expectedScope: "endpoints:read",
        expectedMethod: "GET",
        expectedUrl: `http://127.0.0.1:3001/api/projects/${PROJECT_ID}/endpoints?limit=10&offset=5`,
      },
      {
        tool: "create_endpoint",
        args: { projectId: PROJECT_ID, name: "Users API" },
        expectedScope: "endpoints:write",
        expectedMethod: "POST",
        expectedUrl: `http://127.0.0.1:3001/api/projects/${PROJECT_ID}/endpoints`,
        expectedBody: { name: "Users API" },
      },
      {
        tool: "update_endpoint",
        args: { projectId: PROJECT_ID, endpointId: ENDPOINT_ID, name: "Renamed" },
        expectedScope: "endpoints:write",
        expectedMethod: "PATCH",
        expectedUrl: `http://127.0.0.1:3001/api/projects/${PROJECT_ID}/endpoints/${ENDPOINT_ID}`,
        expectedBody: { name: "Renamed" },
      },
      {
        tool: "list_routes",
        args: { projectId: PROJECT_ID, endpointId: ENDPOINT_ID },
        expectedScope: "routes:read",
        expectedMethod: "GET",
        expectedUrl: `http://127.0.0.1:3001/api/projects/${PROJECT_ID}/endpoints/${ENDPOINT_ID}/routes?limit=25&offset=0`,
      },
      {
        tool: "create_route",
        args: {
          projectId: PROJECT_ID,
          endpointId: ENDPOINT_ID,
          method: "GET",
          path: "/users",
        },
        expectedScope: "routes:write",
        expectedMethod: "POST",
        expectedUrl: `http://127.0.0.1:3001/api/projects/${PROJECT_ID}/endpoints/${ENDPOINT_ID}/routes`,
        expectedBody: { method: "GET", path: "/users" },
      },
      {
        tool: "update_route",
        args: {
          projectId: PROJECT_ID,
          endpointId: ENDPOINT_ID,
          routeId: ROUTE_ID,
          path: "/v2/users",
        },
        expectedScope: "routes:write",
        expectedMethod: "PATCH",
        expectedUrl: `http://127.0.0.1:3001/api/projects/${PROJECT_ID}/endpoints/${ENDPOINT_ID}/routes/${ROUTE_ID}`,
        expectedBody: { path: "/v2/users" },
      },
      {
        tool: "get_scenario",
        args: {
          projectId: PROJECT_ID,
          endpointId: ENDPOINT_ID,
          routeId: ROUTE_ID,
          scenarioId: SCENARIO_ID,
        },
        expectedScope: "scenarios:read",
        expectedMethod: "GET",
        expectedUrl: `http://127.0.0.1:3001/api/projects/${PROJECT_ID}/endpoints/${ENDPOINT_ID}/routes/${ROUTE_ID}/scenarios/${SCENARIO_ID}`,
      },
      {
        tool: "create_scenario",
        args: {
          projectId: PROJECT_ID,
          endpointId: ENDPOINT_ID,
          routeId: ROUTE_ID,
          name: "Rate limit",
          priority: 10,
          statusCode: 429,
          conditions: [{ source: "header", property: "x-test", operator: "exists" }],
        },
        expectedScope: "scenarios:write",
        expectedMethod: "POST",
        expectedUrl: `http://127.0.0.1:3001/api/projects/${PROJECT_ID}/endpoints/${ENDPOINT_ID}/routes/${ROUTE_ID}/scenarios`,
        expectedBody: {
          name: "Rate limit",
          priority: 10,
          statusCode: 429,
          conditions: [{ source: "header", property: "x-test", operator: "exists" }],
        },
      },
      {
        tool: "update_scenario",
        args: {
          projectId: PROJECT_ID,
          endpointId: ENDPOINT_ID,
          routeId: ROUTE_ID,
          scenarioId: SCENARIO_ID,
          delayMs: 250,
          confirm: true,
        },
        expectedScope: "scenarios:write",
        expectedMethod: "PATCH",
        expectedUrl: `http://127.0.0.1:3001/api/projects/${PROJECT_ID}/endpoints/${ENDPOINT_ID}/routes/${ROUTE_ID}/scenarios/${SCENARIO_ID}`,
        expectedBody: { delayMs: 250 },
      },
      {
        tool: "get_request_history",
        args: {
          projectId: PROJECT_ID,
          endpointId: ENDPOINT_ID,
          statusCode: 200,
          httpMethod: "GET",
        },
        expectedScope: "history:read",
        expectedMethod: "GET",
        expectedUrl: `http://127.0.0.1:3001/api/projects/${PROJECT_ID}/endpoints/${ENDPOINT_ID}/history?limit=25&offset=0&statusCode=200&httpMethod=GET`,
      },
    ];

    for (const c of cases) {
      recordedApiCalls.length = 0;
      exchangeSpy.mockClear();

      const rpc = await callMcpRpc(server, "tools/call", {
        name: c.tool,
        arguments: c.args,
      });

      expect(rpc.result?.isError).not.toBe(true);
      expect(exchangeSpy).toHaveBeenCalledTimes(1);
      expect(exchangeSpy.mock.calls[0]?.[0]).toMatchObject({
        subjectToken: MCP_TOKEN,
        scopes: [c.expectedScope],
      });

      expect(recordedApiCalls).toHaveLength(1);
      const call = recordedApiCalls[0]!;
      expect(call.method).toBe(c.expectedMethod);
      expect(call.url).toBe(c.expectedUrl);
      expect(call.authorization).toBe(`Bearer ${DELEGATED_API_TOKEN}`);
      expect(call.authorization).not.toContain(MCP_TOKEN);
      if (c.expectedBody !== undefined) {
        expect(call.body).toEqual(c.expectedBody);
      }
    }
  });

  it("list_scenarios strips responseBody while get_scenario returns full scenario", async () => {
    const scenarioFull = {
      id: SCENARIO_ID,
      routeId: ROUTE_ID,
      name: "Default",
      isDefault: true,
      priority: null,
      statusCode: 200,
      responseBody: '{"secret":"full-body-payload"}',
      responseHeaders: { "content-type": "application/json" },
      delayMs: 0,
      failureType: null,
      conditions: [],
    };

    const { server } = await setupTestHarness({
      apiFetch: async (input) => {
        const url = String(input);
        if (url.endsWith("/scenarios")) {
          return new Response(
            JSON.stringify({ scenarios: [scenarioFull] }),
            { status: 200 },
          );
        }
        return new Response(
          JSON.stringify({ scenario: scenarioFull }),
          { status: 200 },
        );
      },
    });

    const listRpc = await callMcpRpc(server, "tools/call", {
      name: "list_scenarios",
      arguments: {
        projectId: PROJECT_ID,
        endpointId: ENDPOINT_ID,
        routeId: ROUTE_ID,
      },
    });
    expect(listRpc.result?.isError).not.toBe(true);
    const listData = JSON.parse(listRpc.result?.content?.[0]?.text ?? "{}") as {
      scenarios: Array<Record<string, unknown>>;
    };
    expect(listData.scenarios).toHaveLength(1);
    expect("responseBody" in listData.scenarios[0]!).toBe(false);
    expect(listData.scenarios[0]!.name).toBe("Default");

    const getRpc = await callMcpRpc(server, "tools/call", {
      name: "get_scenario",
      arguments: {
        projectId: PROJECT_ID,
        endpointId: ENDPOINT_ID,
        routeId: ROUTE_ID,
        scenarioId: SCENARIO_ID,
      },
    });
    expect(getRpc.result?.isError).not.toBe(true);
    const getData = JSON.parse(getRpc.result?.content?.[0]?.text ?? "{}") as {
      scenario: Record<string, unknown>;
    };
    expect(getData.scenario.responseBody).toBe('{"secret":"full-body-payload"}');
  });

  it("enforces confirm: true for sensitive updates and rejects missing/false confirmation before token exchange", async () => {
    const { server, recordedApiCalls, exchangeSpy } = await setupTestHarness();

    const sensitiveCases = [
      {
        name: "update_endpoint",
        arguments: {
          projectId: PROJECT_ID,
          endpointId: ENDPOINT_ID,
          isEnabled: false,
        },
      },
      {
        name: "update_endpoint",
        arguments: {
          projectId: PROJECT_ID,
          endpointId: ENDPOINT_ID,
          isEnabled: false,
          confirm: false,
        },
      },
      {
        name: "update_route",
        arguments: {
          projectId: PROJECT_ID,
          endpointId: ENDPOINT_ID,
          routeId: ROUTE_ID,
          isEnabled: false,
        },
      },
      {
        name: "update_scenario",
        arguments: {
          projectId: PROJECT_ID,
          endpointId: ENDPOINT_ID,
          routeId: ROUTE_ID,
          scenarioId: SCENARIO_ID,
          statusCode: 500,
        },
      },
      {
        name: "update_scenario",
        arguments: {
          projectId: PROJECT_ID,
          endpointId: ENDPOINT_ID,
          routeId: ROUTE_ID,
          scenarioId: SCENARIO_ID,
          statusCode: 500,
          confirm: false,
        },
      },
    ];

    for (const c of sensitiveCases) {
      const rpc = await callMcpRpc(server, "tools/call", c);
      expect(rpc.result?.isError).toBe(true);
      const err = JSON.parse(rpc.result?.content?.[0]?.text ?? "{}");
      expect(err.error).toBe("bad_request");
      expect(err.message).toContain("confirm: true");
    }

    expect(exchangeSpy).not.toHaveBeenCalled();
    expect(recordedApiCalls).toHaveLength(0);

    // When confirm: true is provided, update_endpoint(isEnabled: false) proceeds.
    const confirmedRpc = await callMcpRpc(server, "tools/call", {
      name: "update_endpoint",
      arguments: {
        projectId: PROJECT_ID,
        endpointId: ENDPOINT_ID,
        isEnabled: false,
        confirm: true,
      },
    });
    expect(confirmedRpc.result?.isError).not.toBe(true);
    expect(exchangeSpy).toHaveBeenCalledTimes(1);
    expect(recordedApiCalls).toHaveLength(1);
  });

  it("checks required scope before token exchange and rejects invalid inputs without calling API", async () => {
    const { server, recordedApiCalls, exchangeSpy } = await setupTestHarness({
      scopes: ["projects:read"],
    });

    // Missing scope -> insufficient_scope before token exchange.
    const missingScopeRpc = await callMcpRpc(server, "tools/call", {
      name: "create_project",
      arguments: { name: "Blocked" },
    });
    expect(missingScopeRpc.result?.isError).toBe(true);
    const scopeErr = JSON.parse(missingScopeRpc.result?.content?.[0]?.text ?? "{}");
    expect(scopeErr.error).toBe("insufficient_scope");
    expect(scopeErr.requiredScope).toBe("projects:write");

    // Invalid pagination bounds -> rejected before token exchange.
    const badLimitRpc = await callMcpRpc(server, "tools/call", {
      name: "list_projects",
      arguments: { limit: 101 },
    });
    expect(badLimitRpc.error?.code ?? -32602).toBe(-32602);

    const badOffsetRpc = await callMcpRpc(server, "tools/call", {
      name: "list_projects",
      arguments: { offset: 1_000_001 },
    });
    expect(badOffsetRpc.error?.code ?? -32602).toBe(-32602);

    expect(exchangeSpy).not.toHaveBeenCalled();
    expect(recordedApiCalls).toHaveLength(0);
  });

  it("normalizes API and token-exchange errors safely without leaking tokens", async () => {
    const { server } = await setupTestHarness({
      apiFetch: async () =>
        new Response(
          JSON.stringify({
            error: "Too Many Requests",
            message: `Rate limit for Bearer ${DELEGATED_API_TOKEN}`,
          }),
          { status: 429, headers: { "retry-after": "12" } },
        ),
    });

    const rateLimitRpc = await callMcpRpc(server, "tools/call", {
      name: "list_projects",
      arguments: {},
    });
    expect(rateLimitRpc.result?.isError).toBe(true);
    const text = rateLimitRpc.result?.content?.[0]?.text ?? "";
    expect(text).not.toContain(DELEGATED_API_TOKEN);
    expect(text).not.toContain(MCP_TOKEN);
    expect(JSON.parse(text)).toMatchObject({
      error: "rate_limited",
      status: 429,
      retryAfterSeconds: 12,
    });

    const { server: exchangeFailServer } = await setupTestHarness({
      exchangeImpl: async () => {
        throw new ShadowApiError({
          code: "upstream_unavailable",
          status: 503,
          message: "API service temporarily unavailable",
        });
      },
    });

    const exchangeFailRpc = await callMcpRpc(exchangeFailServer, "tools/call", {
      name: "list_projects",
      arguments: {},
    });
    expect(exchangeFailRpc.result?.isError).toBe(true);
    expect(
      JSON.parse(exchangeFailRpc.result?.content?.[0]?.text ?? "{}"),
    ).toMatchObject({
      error: "upstream_unavailable",
      status: 503,
    });
  });

  it("rejects path_param conditions in create_scenario and update_scenario while advertising only supported sources", async () => {
    const { server, recordedApiCalls, exchangeSpy } = await setupTestHarness();

    const listRpc = await callMcpRpc(server, "tools/list");
    const tools = (
      listRpc.result as {
        tools: Array<{
          name: string;
          inputSchema?: {
            properties?: {
              conditions?: {
                items?: {
                  properties?: {
                    source?: { enum?: string[] };
                  };
                };
              };
            };
          };
        }>;
      }
    ).tools;

    for (const toolName of ["create_scenario", "update_scenario"]) {
      const tool = tools.find((t) => t.name === toolName);
      const sourceEnum =
        tool?.inputSchema?.properties?.conditions?.items?.properties?.source
          ?.enum;
      expect(sourceEnum).toEqual(["query", "body", "header"]);
      expect(sourceEnum).not.toContain("path_param");
    }

    const createRpc = await callMcpRpc(server, "tools/call", {
      name: "create_scenario",
      arguments: {
        projectId: PROJECT_ID,
        endpointId: ENDPOINT_ID,
        routeId: ROUTE_ID,
        name: "Path param test",
        priority: 10,
        conditions: [
          { source: "path_param", property: "id", operator: "equals", value: "123" },
        ],
      },
    });
    expect(createRpc.result?.isError).toBe(true);
    const createErrText = createRpc.result?.content?.[0]?.text ?? "";
    expect(createErrText).toContain(
      'Condition source "path_param" is not currently supported. Supported sources are: query, body, header',
    );

    const updateRpc = await callMcpRpc(server, "tools/call", {
      name: "update_scenario",
      arguments: {
        projectId: PROJECT_ID,
        endpointId: ENDPOINT_ID,
        routeId: ROUTE_ID,
        scenarioId: SCENARIO_ID,
        confirm: true,
        conditions: [
          { source: "path_param", property: "userId", operator: "exists" },
        ],
      },
    });
    expect(updateRpc.result?.isError).toBe(true);
    const updateErrText = updateRpc.result?.content?.[0]?.text ?? "";
    expect(updateErrText).toContain(
      'Condition source "path_param" is not currently supported. Supported sources are: query, body, header',
    );

    expect(exchangeSpy).not.toHaveBeenCalled();
    expect(recordedApiCalls).toHaveLength(0);

    // Supported condition sources remain accepted.
    for (const source of ["query", "body", "header"] as const) {
      recordedApiCalls.length = 0;
      const validRpc = await callMcpRpc(server, "tools/call", {
        name: "create_scenario",
        arguments: {
          projectId: PROJECT_ID,
          endpointId: ENDPOINT_ID,
          routeId: ROUTE_ID,
          name: `Valid ${source}`,
          priority: 10,
          conditions: [{ source, property: "x", operator: "exists" }],
        },
      });
      expect(validRpc.result?.isError).not.toBe(true);
      expect(recordedApiCalls).toHaveLength(1);
    }
  });
});
