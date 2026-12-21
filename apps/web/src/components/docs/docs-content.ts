export type DocsGroupId =
  | "getting-started"
  | "endpoints-routing"
  | "scenarios-failures"
  | "security-observability"
  | "reference";

export interface DocsGroup {
  id: DocsGroupId;
  title: string;
}

export type DocsSectionId =
  | "introduction"
  | "core-concepts"
  | "creating-endpoints"
  | "public-endpoint-ids"
  | "route-path-normalization"
  | "conditional-scenarios"
  | "configured-delays"
  | "failure-simulation"
  | "api-key-authentication"
  | "cors-configuration"
  | "request-history"
  | "monthly-quotas"
  | "request-tester"
  | "limitations";

export interface DocsSectionMeta {
  id: DocsSectionId;
  groupId: DocsGroupId;
  title: string;
  description: string;
}

export const DOCS_GROUPS: readonly DocsGroup[] = [
  { id: "getting-started", title: "Getting Started" },
  { id: "endpoints-routing", title: "Endpoints & Routing" },
  { id: "scenarios-failures", title: "Scenarios, Delays & Failures" },
  { id: "security-observability", title: "Security, Observability & Testing" },
  { id: "reference", title: "Reference & Constraints" },
];

export const DOCS_SECTIONS: readonly DocsSectionMeta[] = [
  {
    id: "introduction",
    groupId: "getting-started",
    title: "Introduction",
    description:
      "Declarative HTTP mocking and failure simulation for frontend and backend workflows.",
  },
  {
    id: "core-concepts",
    groupId: "getting-started",
    title: "Core Concepts",
    description:
      "How projects, endpoints, routes, scenarios, and conditions fit together.",
  },
  {
    id: "creating-endpoints",
    groupId: "endpoints-routing",
    title: "Creating & Configuring Endpoints",
    description:
      "Endpoint naming rules, enable/disable state, and per-project caps.",
  },
  {
    id: "public-endpoint-ids",
    groupId: "endpoints-routing",
    title: "Public Endpoint IDs",
    description:
      "Stable, backend-generated ep_ identifiers used to invoke public mock URLs.",
  },
  {
    id: "route-path-normalization",
    groupId: "endpoints-routing",
    title: "Route & Path Normalization",
    description:
      "Supported HTTP methods, path canonicalization, 405 Allow headers, and HEAD fallback.",
  },
  {
    id: "conditional-scenarios",
    groupId: "scenarios-failures",
    title: "Conditional Scenarios & Priority",
    description:
      "Request matching across headers, query parameters, and JSON bodies with AND logic.",
  },
  {
    id: "configured-delays",
    groupId: "scenarios-failures",
    title: "Configured Delays",
    description:
      "Artificial response latency from 0 to 30,000 ms and client-disconnect cancellation.",
  },
  {
    id: "failure-simulation",
    groupId: "scenarios-failures",
    title: "Failure Simulation",
    description:
      "Simulating upstream HTTP errors, 504 timeouts, and immediate connection resets.",
  },
  {
    id: "api-key-authentication",
    groupId: "security-observability",
    title: "API Key Authentication",
    description:
      "Optional per-endpoint sh_live_ keys, expiration, revocation, and header rules.",
  },
  {
    id: "cors-configuration",
    groupId: "security-observability",
    title: "CORS Configuration",
    description:
      "Per-endpoint origin allowlists, credentials rules, and OPTIONS preflight handling.",
  },
  {
    id: "request-history",
    groupId: "security-observability",
    title: "Request History & 7-Day Retention",
    description:
      "Best-effort metadata-only execution logs, filters, and seven-day retention.",
  },
  {
    id: "monthly-quotas",
    groupId: "security-observability",
    title: "Monthly Quotas & Usage Limits",
    description:
      "UTC monthly request quotas, default rate limits, and resource boundaries.",
  },
  {
    id: "request-tester",
    groupId: "security-observability",
    title: "Built-in Request Tester",
    description:
      "Authenticated workbench for executing mock requests and inspecting outcomes.",
  },
  {
    id: "limitations",
    groupId: "reference",
    title: "Limitations & Implementation Details",
    description:
      "Deferred matching rules, best-effort history guarantees, and operational constraints.",
  },
];

/**
 * Verified platform defaults and resource limits sourced from `apps/api` and `apps/web`.
 */
export const DOCS_LIMITS = {
  endpointNameMinLength: 3,
  endpointNameMaxLength: 50,
  maxProjectsPerUser: 50,
  maxEndpointsPerProject: 100,
  maxRoutesPerEndpoint: 100,
  maxApiKeysPerEndpoint: 50,
  maxCorsRulesPerEndpoint: 50,
  maxScenariosPerRoute: 20,
  maxConditionalScenariosPerRoute: 19,
  maxConditionsPerScenario: 20,
  priorityMin: 1,
  priorityMax: 1000,
  maxDelayMs: 30_000,
  defaultSimulatedTimeoutMs: 5_000,
  maxMockRequestBodyBytes: 1_048_576,
  maxResponseBodyBytes: 1_048_576,
  maxResponseHeadersCount: 50,
  maxTesterResponseBytes: 2_097_152,
  historyRetentionDays: 7,
  historyDefaultPageSize: 50,
  historyMaxPageSize: 100,
  defaultMonthlyQuota: 10_000,
  defaultMockRateLimitPerMinutePerIp: 240,
  defaultManagementRateLimitPerMinutePerUser: 600,
} as const;

export const DOCS_EXAMPLES = {
  publicMockCall: `curl -i https://<your-api-host>/mock/ep_9xK2mP4qR8tV1wYz/users`,

  conditionalScenario: `{
  "name": "authorized-usd",
  "priority": 10,
  "statusCode": 201,
  "delayMs": 0,
  "failureType": null,
  "responseHeaders": {
    "x-mock-source": "shadowapi"
  },
  "responseBody": "{\\"invoiceId\\":\\"inv_8821\\",\\"status\\":\\"authorized\\"}",
  "conditions": [
    {
      "source": "body",
      "property": "currency",
      "operator": "equals",
      "value": "USD"
    },
    {
      "source": "header",
      "property": "x-idempotency-key",
      "operator": "exists"
    }
  ]
}`,

  failureAndDelay: `{
  "name": "upstream-timeout",
  "priority": 5,
  "statusCode": 504,
  "delayMs": 0,
  "failureType": "timeout",
  "conditions": [
    {
      "source": "query",
      "property": "simulate",
      "operator": "equals",
      "value": "timeout"
    }
  ]
}`,

  apiKeyHeaders: `# Option 1: x-api-key header
curl -i \\
  -H "x-api-key: sh_live_example_key_value" \\
  https://<your-api-host>/mock/ep_9xK2mP4qR8tV1wYz/orders

# Option 2: Authorization Bearer header
curl -i \\
  -H "Authorization: Bearer sh_live_example_key_value" \\
  https://<your-api-host>/mock/ep_9xK2mP4qR8tV1wYz/orders`,

  corsPreflight: `curl -i -X OPTIONS \\
  -H "Origin: https://app.example.com" \\
  -H "Access-Control-Request-Method: POST" \\
  -H "Access-Control-Request-Headers: content-type, x-api-key" \\
  https://<your-api-host>/mock/ep_9xK2mP4qR8tV1wYz/orders`,
} as const;
