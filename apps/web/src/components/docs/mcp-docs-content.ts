export type McpDocsGroupId =
  | "getting-started"
  | "connection-auth"
  | "tools-usage"
  | "safety-operations"
  | "reference";

export interface McpDocsGroup {
  id: McpDocsGroupId;
  title: string;
}

export type McpDocsSectionId =
  | "overview"
  | "compatibility"
  | "connection-discovery"
  | "authentication-consent"
  | "scopes"
  | "tools-reference"
  | "pagination-responses"
  | "mutation-safety"
  | "errors-rate-limits"
  | "limitations";

export interface McpDocsSectionMeta {
  id: McpDocsSectionId;
  groupId: McpDocsGroupId;
  title: string;
  description: string;
}

export type McpOAuthScope =
  | "projects:read"
  | "projects:write"
  | "endpoints:read"
  | "endpoints:write"
  | "routes:read"
  | "routes:write"
  | "scenarios:read"
  | "scenarios:write"
  | "history:read";

export interface McpScopeDefinition {
  scope: McpOAuthScope;
  description: string;
}

export type McpToolCategory =
  | "projects"
  | "endpoints"
  | "routes"
  | "scenarios"
  | "history";

export interface McpToolDefinition {
  name: string;
  category: McpToolCategory;
  scope: McpOAuthScope;
  restOperation: string;
  confirmation: string;
  notes: string;
}

export const MCP_DOCS_GROUPS: readonly McpDocsGroup[] = [
  { id: "getting-started", title: "Getting Started" },
  { id: "connection-auth", title: "Connection & Authentication" },
  { id: "tools-usage", title: "Tools & Usage" },
  { id: "safety-operations", title: "Safety & Operations" },
  { id: "reference", title: "Reference & Constraints" },
];

export const MCP_DOCS_SECTIONS: readonly McpDocsSectionMeta[] = [
  {
    id: "overview",
    groupId: "getting-started",
    title: "Overview & Architecture",
    description:
      "Stateless Streamable HTTP MCP server backed by ShadowAPI management REST endpoints.",
  },
  {
    id: "compatibility",
    groupId: "getting-started",
    title: "Requirements & Client Compatibility",
    description:
      "OAuth 2.1, PKCE, and CIMD protocol requirements and live client testing status.",
  },
  {
    id: "connection-discovery",
    groupId: "connection-auth",
    title: "Connection & Discovery",
    description:
      "Remote /mcp transport endpoint, RFC 9728 protected resource metadata, and /health probe.",
  },
  {
    id: "authentication-consent",
    groupId: "connection-auth",
    title: "Authentication, CIMD & Consent",
    description:
      "OAuth 2.1 + PKCE, CIMD client discovery, disabled DCR, consent screen, and RFC 8693 token exchange.",
  },
  {
    id: "scopes",
    groupId: "connection-auth",
    title: "OAuth Scopes & Permissions",
    description:
      "Nine fine-grained resource scopes and single-scope 60-second delegated API tokens.",
  },
  {
    id: "tools-reference",
    groupId: "tools-usage",
    title: "Available Tools Reference",
    description:
      "All 14 management tools for projects, endpoints, routes, scenarios, and request history.",
  },
  {
    id: "pagination-responses",
    groupId: "tools-usage",
    title: "Pagination & Response Behavior",
    description:
      "Default 25-item pagination, 100-item cap, and scenario summary body stripping.",
  },
  {
    id: "mutation-safety",
    groupId: "safety-operations",
    title: "Mutation Safety (confirm: true)",
    description:
      "Explicit user confirmation gates for disabling endpoints or routes and updating scenarios.",
  },
  {
    id: "errors-rate-limits",
    groupId: "safety-operations",
    title: "Errors, Rate Limits & Troubleshooting",
    description:
      "Normalized secret-safe error payloads, default IP/user rate limits, and 4 MiB body cap.",
  },
  {
    id: "limitations",
    groupId: "reference",
    title: "Limitations & Deferred Features",
    description:
      "Deferred stdio transport and PATs, disabled DCR, and unexposed management operations.",
  },
];

/**
 * Verified ShadowAPI MCP server defaults, token lifetimes, and operational limits
 * sourced from `apps/mcp/src` and `apps/api/src/auth`.
 */
export const MCP_DOCS_LIMITS = {
  hostedMcpUrl: "https://shadowapi-mcp.onrender.com/mcp",
  mcpEndpointPath: "/mcp",
  metadataEndpointPath: "/.well-known/oauth-protected-resource",
  healthEndpointPath: "/health",
  defaultMcpPort: 3002,
  defaultMcpAccessTokenTtlSeconds: 600,
  minMcpAccessTokenTtlSeconds: 300,
  maxMcpAccessTokenTtlSeconds: 900,
  delegatedApiAccessTokenTtlSeconds: 60,
  clockToleranceSeconds: 30,
  defaultMaxBodyBytes: 4_194_304,
  defaultIpRateLimitPerMinute: 120,
  defaultUserRateLimitPerMinute: 300,
  defaultPageLimit: 25,
  maxPageLimit: 100,
  maxPageOffset: 1_000_000,
  tokenExchangeTimeoutMs: 5_000,
  apiClientTimeoutMs: 10_000,
  scopeCount: 9,
  toolCount: 14,
} as const;

export const MCP_SCOPES: readonly McpScopeDefinition[] = [
  {
    scope: "projects:read",
    description: "List owned projects and inspect monthly UTC quota usage.",
  },
  {
    scope: "projects:write",
    description: "Create new ShadowAPI projects.",
  },
  {
    scope: "endpoints:read",
    description: "List mock endpoints within an owned project.",
  },
  {
    scope: "endpoints:write",
    description: "Create mock endpoints and update endpoint names or enabled state.",
  },
  {
    scope: "routes:read",
    description: "List HTTP routes configured under an endpoint.",
  },
  {
    scope: "routes:write",
    description: "Create HTTP routes and update route method, path, or enabled state.",
  },
  {
    scope: "scenarios:read",
    description: "List scenario summaries and inspect full scenario configurations.",
  },
  {
    scope: "scenarios:write",
    description: "Create conditional scenarios and update existing scenarios.",
  },
  {
    scope: "history:read",
    description: "Query metadata-only mock request history for an endpoint.",
  },
];

export const MCP_TOOLS: readonly McpToolDefinition[] = [
  {
    name: "list_projects",
    category: "projects",
    scope: "projects:read",
    restOperation: "GET /api/projects",
    confirmation: "None",
    notes: "Paginated (default limit 25, max 100, max offset 1,000,000).",
  },
  {
    name: "create_project",
    category: "projects",
    scope: "projects:write",
    restOperation: "POST /api/projects",
    confirmation: "None",
    notes: "Requires trimmed name (1–100 characters).",
  },
  {
    name: "get_project_usage",
    category: "projects",
    scope: "projects:read",
    restOperation: "GET /api/projects/:projectId/usage",
    confirmation: "None",
    notes: "Returns current UTC month request usage and quota limit.",
  },
  {
    name: "list_endpoints",
    category: "endpoints",
    scope: "endpoints:read",
    restOperation: "GET /api/projects/:projectId/endpoints",
    confirmation: "None",
    notes: "Paginated (default limit 25, max 100).",
  },
  {
    name: "create_endpoint",
    category: "endpoints",
    scope: "endpoints:write",
    restOperation: "POST /api/projects/:projectId/endpoints",
    confirmation: "None",
    notes: "Requires trimmed name (3–50 characters).",
  },
  {
    name: "update_endpoint",
    category: "endpoints",
    scope: "endpoints:write",
    restOperation: "PATCH /api/projects/:projectId/endpoints/:endpointId",
    confirmation: "confirm: true when isEnabled is false",
    notes: "At least one of name or isEnabled required; confirm is stripped before REST PATCH.",
  },
  {
    name: "list_routes",
    category: "routes",
    scope: "routes:read",
    restOperation: "GET /api/projects/:projectId/endpoints/:endpointId/routes",
    confirmation: "None",
    notes: "Paginated (default limit 25, max 100).",
  },
  {
    name: "create_route",
    category: "routes",
    scope: "routes:write",
    restOperation: "POST /api/projects/:projectId/endpoints/:endpointId/routes",
    confirmation: "None",
    notes: "Accepts 7 HTTP methods and /-prefixed path; API auto-creates default 200 scenario.",
  },
  {
    name: "update_route",
    category: "routes",
    scope: "routes:write",
    restOperation: "PATCH /api/projects/:projectId/endpoints/:endpointId/routes/:routeId",
    confirmation: "confirm: true when isEnabled is false",
    notes: "At least one of method, path, or isEnabled required; confirm is stripped.",
  },
  {
    name: "list_scenarios",
    category: "scenarios",
    scope: "scenarios:read",
    restOperation: "GET /api/projects/:projectId/endpoints/:endpointId/routes/:routeId/scenarios",
    confirmation: "None",
    notes: "Strips responseBody from every returned summary item.",
  },
  {
    name: "get_scenario",
    category: "scenarios",
    scope: "scenarios:read",
    restOperation:
      "GET /api/projects/:projectId/endpoints/:endpointId/routes/:routeId/scenarios/:scenarioId",
    confirmation: "None",
    notes: "Returns full scenario configuration including responseBody and conditions.",
  },
  {
    name: "create_scenario",
    category: "scenarios",
    scope: "scenarios:write",
    restOperation:
      "POST /api/projects/:projectId/endpoints/:endpointId/routes/:routeId/scenarios",
    confirmation: "None",
    notes: "Enforces bodyless 204/205/304 rules and 1–20 conditions.",
  },
  {
    name: "update_scenario",
    category: "scenarios",
    scope: "scenarios:write",
    restOperation:
      "PATCH /api/projects/:projectId/endpoints/:endpointId/routes/:routeId/scenarios/:scenarioId",
    confirmation: "confirm: true always required",
    notes: "At least one updatable field required; confirm is stripped before REST PATCH.",
  },
  {
    name: "get_request_history",
    category: "history",
    scope: "history:read",
    restOperation: "GET /api/projects/:projectId/endpoints/:endpointId/history",
    confirmation: "None",
    notes:
      "Paginated (default limit 25) with optional routeId, scenarioId, statusCode, httpMethod, failureType filters.",
  },
];

export interface McpClientCompatibilityEntry {
  client: string;
  classification: "Configuration guide";
  summary: string;
}

export const MCP_CLIENT_COMPATIBILITY: readonly McpClientCompatibilityEntry[] =
  [
    {
      client: "VS Code GitHub Copilot",
      classification: "Configuration guide",
      summary:
        "Configure ShadowAPI as a remote Streamable HTTP server in .vscode/mcp.json using OAuth 2.1 with PKCE and CIMD.",
    },
    {
      client: "Claude Desktop",
      classification: "Configuration guide",
      summary:
        "Add ShadowAPI as a remote custom connector using Streamable HTTP and OAuth 2.1 with PKCE and CIMD.",
    },
    {
      client: "Claude Code",
      classification: "Configuration guide",
      summary:
        "Add ShadowAPI as an HTTP MCP server via the Claude Code CLI using OAuth 2.1 with PKCE and CIMD.",
    },
    {
      client: "OpenAI Codex",
      classification: "Configuration guide",
      summary:
        "Configure ShadowAPI as a remote HTTP MCP server in ~/.codex/config.toml using OAuth 2.1 with PKCE and CIMD.",
    },
    {
      client: "Google Antigravity",
      classification: "Configuration guide",
      summary:
        "Configure ShadowAPI as a remote HTTP MCP server in ~/.gemini/config/mcp_config.json using OAuth 2.1 with PKCE and CIMD. Successfully tested against the hosted endpoint with OAuth authentication, discovery of all 14 tools, listing projects, and retrieving detailed project information.",
    },
  ];

export interface McpTroubleshootingEntry {
  issue: string;
  symptom: string;
  resolution: string;
}

export const MCP_TROUBLESHOOTING_GUIDE: readonly McpTroubleshootingEntry[] = [
  {
    issue: "401 Unauthorized (token missing, expired, or invalid)",
    symptom:
      "HTTP 401 with WWW-Authenticate Bearer challenge on /mcp, or client reports expired/invalid MCP access token.",
    resolution:
      "Verify the client completed OAuth 2.1 + PKCE against the discovered authorization server (not a static PAT or API key). Default MCP access tokens expire after 600 seconds; re-authenticate in the client if expired.",
  },
  {
    issue: "403 Forbidden / insufficient_scope",
    symptom:
      "Tool call fails with error: \"insufficient_scope\" and requiredScope (e.g., scenarios:write).",
    resolution:
      "The MCP token is valid, but the required resource scope was not approved during /consent. Re-authorize the connection and approve all requested scopes.",
  },
  {
    issue: "429 Too Many Requests (rate limit exceeded)",
    symptom:
      "MCP server HTTP 429 with a Retry-After header and { error: \"too_many_requests\" }, or an upstream REST API/tool execution rate-limit error that may include retryAfterSeconds.",
    resolution:
      "Wait for the Retry-After header or retryAfterSeconds duration before retrying. Defaults are 120 req/min/IP and 300 req/min/user on apps/mcp, plus upstream management API limits.",
  },
  {
    issue: "CIMD & Dynamic Client Registration (DCR) errors",
    symptom:
      "Client fails during OAuth registration with \"registration_not_supported\" or client metadata errors.",
    resolution:
      "DCR is disabled on ShadowAPI. Use a client that supports Client ID Metadata Documents (CIMD, mcp-2026-07-28) and ensure its client_id URL serves valid HTTPS metadata.",
  },
  {
    issue: "Browser sign-in, /consent, or callback failures",
    symptom:
      "Browser login stalls, consent is rejected, or local/hosted OAuth callback fails to return to the client.",
    resolution:
      "Complete sign-in at /sign-in and approve scopes on /consent in the same browser session, and ensure the client's loopback/HTTPS redirect URI matches its CIMD metadata.",
  },
  {
    issue: "Tool discovery (initialize / tools/list) failures",
    symptom:
      "Client connects to /mcp but fails to list the 14 tools.",
    resolution:
      "Confirm the client uses Streamable HTTP (POST /mcp) rather than stdio or legacy SSE-only transport, and check GET /health and GET /.well-known/oauth-protected-resource.",
  },
];

export const MCP_DOCS_EXAMPLES = {
  protectedResourceDiscovery: `curl -i https://shadowapi-mcp.onrender.com/.well-known/oauth-protected-resource`,

  protectedResourceResponse: `{
  "resource": "https://shadowapi-mcp.onrender.com/mcp",
  "authorization_servers": [
    "https://shadowapi-yhav.onrender.com"
  ],
  "scopes_supported": [
    "projects:read",
    "projects:write",
    "endpoints:read",
    "endpoints:write",
    "routes:read",
    "routes:write",
    "scenarios:read",
    "scenarios:write",
    "history:read"
  ],
  "bearer_methods_supported": ["header"]
}`,

  remoteEndpointUrl: `https://shadowapi-mcp.onrender.com/mcp`,

  vscodeMcpConfig: `// .vscode/mcp.json
{
  "servers": {
    "shadowapi": {
      "type": "http",
      "url": "https://shadowapi-mcp.onrender.com/mcp"
    }
  }
}`,

  claudeCodeCommand: `claude mcp add --transport http shadowapi https://shadowapi-mcp.onrender.com/mcp`,

  codexConfig: `# ~/.codex/config.toml
[mcp_servers.shadowapi]
url = "https://shadowapi-mcp.onrender.com/mcp"`,

  antigravityConfig: `// ~/.gemini/config/mcp_config.json
{
  "mcpServers": {
    "shadowapi": {
      "url": "https://shadowapi-mcp.onrender.com/mcp"
    }
  }
}`,

  paginationInput: `{
  "limit": 25,
  "offset": 0
}`,

  confirmDisableEndpoint: `{
  "projectId": "11111111-1111-4111-8111-111111111111",
  "endpointId": "22222222-2222-4222-8222-222222222222",
  "isEnabled": false,
  "confirm": true
}`,

  confirmUpdateScenario: `{
  "projectId": "11111111-1111-4111-8111-111111111111",
  "endpointId": "22222222-2222-4222-8222-222222222222",
  "routeId": "33333333-3333-4333-8333-333333333333",
  "scenarioId": "44444444-4444-4444-8444-444444444444",
  "delayMs": 250,
  "confirm": true
}`,

  normalizedError: `{
  "error": "insufficient_scope",
  "message": "Missing required OAuth scope: scenarios:write",
  "requiredScope": "scenarios:write"
}`,
} as const;
