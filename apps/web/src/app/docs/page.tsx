import type { Metadata } from "next";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";

import { DocsCallout } from "../../components/docs/DocsCallout";
import { DocsCodeBlock } from "../../components/docs/DocsCodeBlock";
import { DocsSidebar } from "../../components/docs/DocsSidebar";
import {
  DOCS_EXAMPLES,
  DOCS_LIMITS,
} from "../../components/docs/docs-content";
import { PublicFooter } from "../../components/public/PublicFooter";
import { PublicHeader } from "../../components/public/PublicHeader";

export const metadata: Metadata = {
  title: "Documentation — ShadowAPI",
  description:
    "Developer documentation for ShadowAPI: mock endpoints, route normalization, conditional scenarios, delays, failure simulation, API keys, CORS, request history, and quotas.",
};

function SectionHeading({ id, title }: { id: string; title: string }) {
  return (
    <h2
      id={`${id}-heading`}
      className="group type-section-title flex items-baseline text-foreground"
    >
      <span>{title}</span>
      <a
        href={`#${id}`}
        aria-label={`Link to ${title}`}
        className="ml-2 font-mono text-sm font-normal text-muted-foreground/70 opacity-0 transition-opacity hover:text-accent focus-visible:opacity-100 group-hover:opacity-100"
      >
        #
      </a>
    </h2>
  );
}

const LIMITS_ROWS: ReadonlyArray<{
  resource: string;
  limit: string;
  notes: string;
}> = [
  {
    resource: "Monthly project quota (default)",
    limit: `${DOCS_LIMITS.defaultMonthlyQuota.toLocaleString("en-US")} requests / UTC month`,
    notes: "Atomic accounting; exhausted quotas return HTTP 429.",
  },
  {
    resource: "Public /mock rate limit (default)",
    limit: `${DOCS_LIMITS.defaultMockRateLimitPerMinutePerIp} requests / minute / IP`,
    notes: "Applies per client IP on public mock traffic.",
  },
  {
    resource: "Management API rate limit (default)",
    limit: `${DOCS_LIMITS.defaultManagementRateLimitPerMinutePerUser} requests / minute / user`,
    notes: "Applies per authenticated user across management routes.",
  },
  {
    resource: "Projects per user",
    limit: String(DOCS_LIMITS.maxProjectsPerUser),
    notes: "Enforced atomically on creation (HTTP 409 at cap).",
  },
  {
    resource: "Endpoints per project",
    limit: String(DOCS_LIMITS.maxEndpointsPerProject),
    notes: "Endpoint names must be 3–50 characters.",
  },
  {
    resource: "Routes per endpoint",
    limit: String(DOCS_LIMITS.maxRoutesPerEndpoint),
    notes: "7 HTTP methods; unique (method, normalized path) per endpoint.",
  },
  {
    resource: "Scenarios per route",
    limit: `${DOCS_LIMITS.maxScenariosPerRoute} total`,
    notes: "1 required default scenario + up to 19 conditional scenarios.",
  },
  {
    resource: "Conditions per scenario",
    limit: `${DOCS_LIMITS.maxConditionsPerScenario} max`,
    notes: "64 KiB max per value; 256 KiB aggregate; depth 32; 4,096 nodes.",
  },
  {
    resource: "Request & response bodies",
    limit: "1 MiB max (mock) / 2 MiB (tester response)",
    notes: "Mock requests accept application/json and application/*+json.",
  },
  {
    resource: "Response headers per scenario",
    limit: `${DOCS_LIMITS.maxResponseHeadersCount} headers max`,
    notes: "256 B name, 8 KiB value, 256 KiB aggregate; hop-by-hop headers rejected.",
  },
  {
    resource: "API keys & CORS rules per endpoint",
    limit: `${DOCS_LIMITS.maxApiKeysPerEndpoint} keys / ${DOCS_LIMITS.maxCorsRulesPerEndpoint} CORS rules`,
    notes: "Key cap includes revoked keys until deleted.",
  },
];

export default function DocsPage() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <PublicHeader />

      <main id="main-content" className="mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="lg:grid lg:grid-cols-[16rem_minmax(0,1fr)] lg:gap-12">
          <DocsSidebar />

          <article className="min-w-0 max-w-3xl py-8 sm:py-12">
            <div className="border-b border-border pb-8">
              <p className="text-sm font-medium text-accent">Documentation</p>
              <h1 className="type-page-title mt-2 text-foreground">
                ShadowAPI Product Documentation
              </h1>
              <p className="mt-3 text-base leading-relaxed text-muted-foreground">
                Create hosted mock HTTP endpoints, match request conditions,
                simulate latency and downstream failures, and inspect request
                history without writing custom server code.
              </p>
            </div>

            <div className="divide-y divide-border">
              {/* 1. Introduction */}
              <section
                id="introduction"
                aria-labelledby="introduction-heading"
                className="scroll-mt-28 space-y-4 py-10"
              >
                <SectionHeading id="introduction" title="Introduction" />
                <p className="text-sm leading-relaxed text-muted-foreground">
                  ShadowAPI separates authenticated endpoint management from
                  public mock execution. You configure projects, routes,
                  scenarios, API keys, and CORS rules in the dashboard, then
                  call your endpoint&apos;s public{" "}
                  <code className="type-code text-foreground">/mock</code> URL
                  directly from any frontend app, backend service, or HTTP
                  client.
                </p>
                <p className="text-sm leading-relaxed text-muted-foreground">
                  Public mock callers do not need a ShadowAPI account unless
                  you attach API keys to that endpoint. If you want to manage
                  ShadowAPI from an AI client, see the{" "}
                  <Link
                    href="/docs/mcp"
                    className="font-medium text-accent underline-offset-4 hover:underline"
                  >
                    MCP documentation
                  </Link>
                  .
                </p>
              </section>

              {/* 2. Core Concepts */}
              <section
                id="core-concepts"
                aria-labelledby="core-concepts-heading"
                className="scroll-mt-28 space-y-4 py-10"
              >
                <SectionHeading id="core-concepts" title="Core Concepts" />
                <p className="text-sm leading-relaxed text-muted-foreground">
                  Every resource in ShadowAPI follows a strict ownership
                  hierarchy:
                </p>
                <ul className="space-y-2 border border-border bg-surface p-4 text-sm text-muted-foreground">
                  <li>
                    <strong className="font-semibold text-foreground">
                      Projects
                    </strong>{" "}
                    group related endpoints and own the monthly request quota.
                  </li>
                  <li>
                    <strong className="font-semibold text-foreground">
                      Endpoints
                    </strong>{" "}
                    expose a stable public identifier (
                    <code className="type-code text-foreground">ep_...</code>)
                    and optional API key and CORS policies.
                  </li>
                  <li>
                    <strong className="font-semibold text-foreground">
                      Routes
                    </strong>{" "}
                    bind an HTTP method and normalized path under an endpoint.
                    Creating a route atomically creates its required default{" "}
                    <code className="type-code text-foreground">success</code>{" "}
                    scenario (HTTP 200).
                  </li>
                  <li>
                    <strong className="font-semibold text-foreground">
                      Scenarios
                    </strong>{" "}
                    define the response status, headers, body, delay, and
                    optional failure simulation. Conditional scenarios evaluate
                    up to {DOCS_LIMITS.maxConditionsPerScenario} request
                    conditions.
                  </li>
                </ul>
              </section>

              {/* 3. Creating & Configuring Endpoints */}
              <section
                id="creating-endpoints"
                aria-labelledby="creating-endpoints-heading"
                className="scroll-mt-28 space-y-4 py-10"
              >
                <SectionHeading
                  id="creating-endpoints"
                  title="Creating & Configuring Endpoints"
                />
                <p className="text-sm leading-relaxed text-muted-foreground">
                  Endpoints belong to a project and require a trimmed name
                  between {DOCS_LIMITS.endpointNameMinLength} and{" "}
                  {DOCS_LIMITS.endpointNameMaxLength} characters. New endpoints
                  start enabled.
                </p>
                <p className="text-sm leading-relaxed text-muted-foreground">
                  You can toggle an endpoint&apos;s{" "}
                  <code className="type-code text-foreground">isEnabled</code>{" "}
                  state at any time. Disabled endpoints (and disabled routes)
                  stop serving mock traffic immediately and return a generic
                  HTTP <code className="type-code text-foreground">404</code>.
                </p>
              </section>

              {/* 4. Public Endpoint IDs */}
              <section
                id="public-endpoint-ids"
                aria-labelledby="public-endpoint-ids-heading"
                className="scroll-mt-28 space-y-4 py-10"
              >
                <SectionHeading
                  id="public-endpoint-ids"
                  title="Public Endpoint IDs"
                />
                <p className="text-sm leading-relaxed text-muted-foreground">
                  Each endpoint receives a backend-generated{" "}
                  <code className="type-code text-foreground">publicId</code>{" "}
                  prefixed with{" "}
                  <code className="type-code text-foreground">ep_</code>. Public
                  identifiers are unpredictable, URL-safe, and remain unchanged
                  when you rename or reconfigure the endpoint.
                </p>
                <DocsCodeBlock
                  code={DOCS_EXAMPLES.publicMockCall}
                  label="bash"
                />
                <DocsCallout variant="note" title="Mock Base URL">
                  <p>
                    Replace{" "}
                    <code className="type-code text-foreground">
                      https://&lt;your-api-host&gt;
                    </code>{" "}
                    with your API server origin (for local development,{" "}
                    <code className="type-code text-foreground">
                      http://127.0.0.1:3001
                    </code>
                    ).
                  </p>
                </DocsCallout>
              </section>

              {/* 5. Route & Path Normalization */}
              <section
                id="route-path-normalization"
                aria-labelledby="route-path-normalization-heading"
                className="scroll-mt-28 space-y-4 py-10"
              >
                <SectionHeading
                  id="route-path-normalization"
                  title="Route & Path Normalization"
                />
                <p className="text-sm leading-relaxed text-muted-foreground">
                  Routes support seven HTTP methods:{" "}
                  <code className="type-code text-foreground">GET</code>,{" "}
                  <code className="type-code text-foreground">POST</code>,{" "}
                  <code className="type-code text-foreground">PUT</code>,{" "}
                  <code className="type-code text-foreground">PATCH</code>,{" "}
                  <code className="type-code text-foreground">DELETE</code>,{" "}
                  <code className="type-code text-foreground">HEAD</code>, and{" "}
                  <code className="type-code text-foreground">OPTIONS</code>.
                  Paths must start with{" "}
                  <code className="type-code text-foreground">/</code> and are
                  matched by exact normalized string.
                </p>
                <ul className="list-disc space-y-1.5 pl-5 text-sm text-muted-foreground">
                  <li>
                    Repeated slashes are collapsed (
                    <code className="type-code text-foreground">
                      {"//users///1"}
                    </code>{" "}
                    →{" "}
                    <code className="type-code text-foreground">/users/1</code>
                    ) and trailing slashes are removed except for root{" "}
                    <code className="type-code text-foreground">/</code>.
                  </li>
                  <li>
                    Path matching is case-sensitive and strips query strings
                    from route identity.
                  </li>
                  <li>
                    Percent-encoding hex digits are normalized to uppercase;
                    encoded slashes (
                    <code className="type-code text-foreground">%2F</code>) do
                    not split segments. Malformed escapes or control characters
                    return HTTP{" "}
                    <code className="type-code text-foreground">400</code>.
                  </li>
                  <li>
                    Calling an unsupported method on a known path returns HTTP{" "}
                    <code className="type-code text-foreground">405</code> with
                    an <code className="type-code text-foreground">Allow</code>{" "}
                    header. <code className="type-code text-foreground">HEAD</code>{" "}
                    prefers an explicit{" "}
                    <code className="type-code text-foreground">HEAD</code>{" "}
                    route or falls back to{" "}
                    <code className="type-code text-foreground">GET</code> with
                    the response body suppressed.
                  </li>
                  <li>
                    Mock request bodies accept{" "}
                    <code className="type-code text-foreground">
                      application/json
                    </code>{" "}
                    and{" "}
                    <code className="type-code text-foreground">
                      application/*+json
                    </code>{" "}
                    up to 1 MiB (non-empty unsupported media types return{" "}
                    <code className="type-code text-foreground">415</code>;
                    oversized bodies return{" "}
                    <code className="type-code text-foreground">413</code>;
                    malformed JSON returns{" "}
                    <code className="type-code text-foreground">400</code>).
                  </li>
                </ul>
              </section>

              {/* 6. Conditional Scenarios & Priority */}
              <section
                id="conditional-scenarios"
                aria-labelledby="conditional-scenarios-heading"
                className="scroll-mt-28 space-y-4 py-10"
              >
                <SectionHeading
                  id="conditional-scenarios"
                  title="Conditional Scenarios & Priority"
                />
                <p className="text-sm leading-relaxed text-muted-foreground">
                  Each route supports up to {DOCS_LIMITS.maxScenariosPerRoute}{" "}
                  scenarios: 1 protected default scenario (which cannot be
                  deleted) and up to {DOCS_LIMITS.maxConditionalScenariosPerRoute}{" "}
                  conditional scenarios. Conditional scenarios use an integer
                  priority from {DOCS_LIMITS.priorityMin} to{" "}
                  {DOCS_LIMITS.priorityMax}—the highest-priority match wins, with
                  ties broken deterministically by creation time and ID.
                </p>
                <p className="text-sm leading-relaxed text-muted-foreground">
                  All conditions in a scenario must pass (strict{" "}
                  <code className="type-code text-foreground">AND</code> logic).
                  Supported condition sources are{" "}
                  <code className="type-code text-foreground">header</code>{" "}
                  (case-insensitive),{" "}
                  <code className="type-code text-foreground">query</code>, and{" "}
                  <code className="type-code text-foreground">body</code>{" "}
                  (dot-notation JSON traversal), using operators{" "}
                  <code className="type-code text-foreground">equals</code>,{" "}
                  <code className="type-code text-foreground">not_equals</code>,{" "}
                  <code className="type-code text-foreground">exists</code>, and{" "}
                  <code className="type-code text-foreground">not_exists</code>.
                  If no conditional scenario matches, ShadowAPI falls back to
                  the route&apos;s default scenario.
                </p>
                <DocsCodeBlock
                  code={DOCS_EXAMPLES.conditionalScenario}
                  label="json"
                />
                <DocsCallout variant="warning" title="path_param is deferred">
                  <p>
                    Parameterized path matching is not implemented at runtime.
                    Newly submitted{" "}
                    <code className="type-code text-foreground">path_param</code>{" "}
                    conditions are rejected by API and MCP validation, and any
                    legacy stored{" "}
                    <code className="type-code text-foreground">path_param</code>{" "}
                    condition evaluates to{" "}
                    <code className="type-code text-foreground">false</code>{" "}
                    (including{" "}
                    <code className="type-code text-foreground">not_exists</code>
                    ).
                  </p>
                </DocsCallout>
              </section>

              {/* 7. Configured Delays */}
              <section
                id="configured-delays"
                aria-labelledby="configured-delays-heading"
                className="scroll-mt-28 space-y-4 py-10"
              >
                <SectionHeading
                  id="configured-delays"
                  title="Configured Delays"
                />
                <p className="text-sm leading-relaxed text-muted-foreground">
                  Scenarios accept an optional{" "}
                  <code className="type-code text-foreground">delayMs</code>{" "}
                  between 0 and{" "}
                  {DOCS_LIMITS.maxDelayMs.toLocaleString("en-US")} ms (30
                  seconds). The delay is applied before writing response headers
                  and body, and is cancelled automatically if the caller
                  disconnects early.
                </p>
                <p className="text-sm leading-relaxed text-muted-foreground">
                  Artificial delay works with normal responses,{" "}
                  <code className="type-code text-foreground">http_error</code>{" "}
                  simulations, <code className="type-code text-foreground">HEAD</code>{" "}
                  requests, and bodyless status codes (204, 205, 304). It does
                  not apply to{" "}
                  <code className="type-code text-foreground">timeout</code> or{" "}
                  <code className="type-code text-foreground">
                    connection_reset
                  </code>{" "}
                  simulations.
                </p>
              </section>

              {/* 8. Failure Simulation */}
              <section
                id="failure-simulation"
                aria-labelledby="failure-simulation-heading"
                className="scroll-mt-28 space-y-4 py-10"
              >
                <SectionHeading
                  id="failure-simulation"
                  title="Failure Simulation"
                />
                <p className="text-sm leading-relaxed text-muted-foreground">
                  Set{" "}
                  <code className="type-code text-foreground">failureType</code>{" "}
                  on any default or conditional scenario to test downstream
                  error handling:
                </p>
                <ul className="list-disc space-y-1.5 pl-5 text-sm text-muted-foreground">
                  <li>
                    <code className="type-code text-foreground">http_error</code>{" "}
                    — returns the scenario&apos;s configured status code (200–599),
                    headers, body, and optional{" "}
                    <code className="type-code text-foreground">delayMs</code>.
                  </li>
                  <li>
                    <code className="type-code text-foreground">timeout</code> —
                    waits for the simulated timeout duration (
                    {DOCS_LIMITS.defaultSimulatedTimeoutMs.toLocaleString(
                      "en-US",
                    )}{" "}
                    ms by default) and responds with HTTP{" "}
                    <code className="type-code text-foreground">504</code>{" "}
                    Gateway Timeout, ignoring{" "}
                    <code className="type-code text-foreground">delayMs</code>{" "}
                    and configured body.
                  </li>
                  <li>
                    <code className="type-code text-foreground">
                      connection_reset
                    </code>{" "}
                    — terminates the underlying response connection immediately
                    without sending HTTP headers or a body.
                  </li>
                </ul>
                <DocsCodeBlock
                  code={DOCS_EXAMPLES.failureAndDelay}
                  label="json"
                />
              </section>

              {/* 9. API Key Authentication */}
              <section
                id="api-key-authentication"
                aria-labelledby="api-key-authentication-heading"
                className="scroll-mt-28 space-y-4 py-10"
              >
                <SectionHeading
                  id="api-key-authentication"
                  title="API Key Authentication"
                />
                <p className="text-sm leading-relaxed text-muted-foreground">
                  Endpoints with zero API keys remain public. Once at least one
                  API key exists on an endpoint, incoming{" "}
                  <code className="type-code text-foreground">/mock</code>{" "}
                  requests must present an active, unexpired key prefixed with{" "}
                  <code className="type-code text-foreground">sh_live_</code>{" "}
                  via <code className="type-code text-foreground">x-api-key</code>{" "}
                  or{" "}
                  <code className="type-code text-foreground">
                    Authorization: Bearer
                  </code>
                  .
                </p>
                <p className="text-sm leading-relaxed text-muted-foreground">
                  Raw keys are shown once at creation and can be revoked
                  immediately or configured with a UTC expiration timestamp.
                  Missing, invalid, revoked, or expired keys return HTTP{" "}
                  <code className="type-code text-foreground">401</code> (and
                  conflicting duplicate auth headers return HTTP{" "}
                  <code className="type-code text-foreground">400</code>)
                  without consuming monthly quota or writing request history.
                </p>
                <DocsCodeBlock
                  code={DOCS_EXAMPLES.apiKeyHeaders}
                  label="bash"
                />
              </section>

              {/* 10. CORS Configuration */}
              <section
                id="cors-configuration"
                aria-labelledby="cors-configuration-heading"
                className="scroll-mt-28 space-y-4 py-10"
              >
                <SectionHeading
                  id="cors-configuration"
                  title="CORS Configuration"
                />
                <p className="text-sm leading-relaxed text-muted-foreground">
                  Configure per-endpoint origin allowlists (exact{" "}
                  <code className="type-code text-foreground">
                    https://...
                  </code>{" "}
                  or <code className="type-code text-foreground">http://...</code>{" "}
                  origins, or wildcard{" "}
                  <code className="type-code text-foreground">*</code> when{" "}
                  <code className="type-code text-foreground">
                    allowCredentials
                  </code>{" "}
                  is false). Preflight{" "}
                  <code className="type-code text-foreground">OPTIONS</code>{" "}
                  requests short-circuit with HTTP{" "}
                  <code className="type-code text-foreground">204</code> before
                  quota admission and history recording.
                </p>
                <DocsCodeBlock
                  code={DOCS_EXAMPLES.corsPreflight}
                  label="bash"
                />
              </section>

              {/* 11. Request History & 7-Day Retention */}
              <section
                id="request-history"
                aria-labelledby="request-history-heading"
                className="scroll-mt-28 space-y-4 py-10"
              >
                <SectionHeading
                  id="request-history"
                  title="Request History & 7-Day Retention"
                />
                <p className="text-sm leading-relaxed text-muted-foreground">
                  Admitted mock requests are recorded asynchronously using
                  metadata only: project/endpoint/route/scenario references,
                  scenario name, HTTP method, path (without query strings),
                  status code, total duration, configured delay, match flag,
                  failure type, and timestamp.
                </p>
                <p className="text-sm leading-relaxed text-muted-foreground">
                  Request and response bodies, query strings, headers, cookies,
                  and API keys are never stored. History entries are retained
                  for {DOCS_LIMITS.historyRetentionDays} days and pruned
                  automatically in the background. You can inspect paginated
                  history on the endpoint details page (filtering by HTTP
                  method, status code, or failure type) or query{" "}
                  <code className="type-code [overflow-wrap:anywhere] text-foreground">
                    GET /api/projects/:projectId/endpoints/:endpointId/history
                  </code>{" "}
                  (default {DOCS_LIMITS.historyDefaultPageSize}, max{" "}
                  {DOCS_LIMITS.historyMaxPageSize} per page).
                </p>
              </section>

              {/* 12. Monthly Quotas & Usage Limits */}
              <section
                id="monthly-quotas"
                aria-labelledby="monthly-quotas-heading"
                className="scroll-mt-28 space-y-4 py-10"
              >
                <SectionHeading
                  id="monthly-quotas"
                  title="Monthly Quotas & Usage Limits"
                />
                <p className="text-sm leading-relaxed text-muted-foreground">
                  Projects use calendar-month quotas measured in UTC. Only
                  admitted mock executions (including admitted failure
                  simulations) consume quota; rejected API keys, CORS
                  preflights, rate-limit rejections, and{" "}
                  <code className="type-code text-foreground">404</code>/
                  <code className="type-code text-foreground">405</code>/
                  <code className="type-code text-foreground">413</code>/
                  <code className="type-code text-foreground">415</code>{" "}
                  responses do not. Exhausted quotas return HTTP{" "}
                  <code className="type-code text-foreground">429</code> Too
                  Many Requests.
                </p>

                <div className="overflow-x-auto border border-border bg-surface">
                  <table className="w-full min-w-[32rem] border-collapse text-left text-sm">
                    <thead className="border-b border-border bg-surface-elevated">
                      <tr>
                        <th className="px-4 py-2.5 font-display text-xs font-semibold text-foreground">
                          Limit / Default
                        </th>
                        <th className="px-4 py-2.5 font-display text-xs font-semibold text-foreground">
                          Value
                        </th>
                        <th className="px-4 py-2.5 font-display text-xs font-semibold text-foreground">
                          Behavior
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {LIMITS_ROWS.map((row) => (
                        <tr key={row.resource}>
                          <td className="px-4 py-2.5 font-medium text-foreground">
                            {row.resource}
                          </td>
                          <td className="px-4 py-2.5 font-mono text-xs text-foreground">
                            {row.limit}
                          </td>
                          <td className="px-4 py-2.5 text-muted-foreground">
                            {row.notes}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>

              {/* 13. Built-in Request Tester */}
              <section
                id="request-tester"
                aria-labelledby="request-tester-heading"
                className="scroll-mt-28 space-y-4 py-10"
              >
                <SectionHeading
                  id="request-tester"
                  title="Built-in Request Tester"
                />
                <p className="text-sm leading-relaxed text-muted-foreground">
                  The{" "}
                  <Link
                    href="/tester"
                    className="font-medium text-accent underline-offset-4 hover:underline"
                  >
                    Request Tester
                  </Link>{" "}
                  (<code className="type-code text-foreground">/tester</code>)
                  lets you send requests to your owned endpoints directly from
                  the dashboard and inspect response status, repeated headers,
                  formatted JSON or raw text bodies, total measured duration,
                  and failure simulation outcomes.
                </p>
                <DocsCallout variant="note" title="Authentication required">
                  <p>
                    <code className="type-code text-foreground">/tester</code>{" "}
                    requires an authenticated ShadowAPI session; unauthenticated
                    visitors are redirected to{" "}
                    <Link
                      href="/sign-in"
                      className="font-medium text-accent underline-offset-4 hover:underline"
                    >
                      Sign in
                    </Link>
                    . The tester enforces a 2 MiB upstream response cap and
                    blocks browser-restricted headers such as{" "}
                    <code className="type-code text-foreground">cookie</code>{" "}
                    and <code className="type-code text-foreground">host</code>.
                    Project-scoped{" "}
                    <code className="type-code text-foreground">
                      sessionStorage
                    </code>{" "}
                    drafts preserve endpoint, method, path, query parameters,
                    and non-sensitive header names/values, while sensitive
                    header values and request bodies are never persisted.
                  </p>
                </DocsCallout>
              </section>

              {/* 14. Limitations & Implementation Details */}
              <section
                id="limitations"
                aria-labelledby="limitations-heading"
                className="scroll-mt-28 space-y-4 py-10"
              >
                <SectionHeading
                  id="limitations"
                  title="Limitations & Implementation Details"
                />
                <ul className="list-disc space-y-2 pl-5 text-sm text-muted-foreground">
                  <li>
                    <strong className="font-semibold text-foreground">
                      Best-effort request history:
                    </strong>{" "}
                    History is recorded asynchronously after responses are
                    prepared, so entries may be lost on unexpected process
                    crashes or database outages.
                  </li>
                  <li>
                    <strong className="font-semibold text-foreground">
                      Declarative responses only:
                    </strong>{" "}
                    ShadowAPI does not execute custom user-supplied JavaScript
                    templates.
                  </li>
                  <li>
                    <strong className="font-semibold text-foreground">
                      Exact path matching:
                    </strong>{" "}
                    Wildcard routes and runtime{" "}
                    <code className="type-code text-foreground">path_param</code>{" "}
                    condition matching are not implemented.
                  </li>
                  <li>
                    <strong className="font-semibold text-foreground">
                      Connection resets across proxies:
                    </strong>{" "}
                    <code className="type-code text-foreground">
                      connection_reset
                    </code>{" "}
                    closes the socket from Express directly; behavior across
                    intermediate hosting proxies may vary by platform.
                  </li>
                  <li>
                    <strong className="font-semibold text-foreground">
                      Remote MCP documentation:
                    </strong>{" "}
                    For OAuth 2.1 + PKCE and remote MCP client setup, see{" "}
                    <Link
                      href="/docs/mcp"
                      className="inline-flex items-center gap-1 font-medium text-accent underline-offset-4 hover:underline"
                    >
                      <span>MCP Documentation</span>
                      <ArrowUpRight
                        className="h-3.5 w-3.5 shrink-0"
                        aria-hidden="true"
                      />
                    </Link>
                    .
                  </li>
                </ul>
              </section>
            </div>
          </article>
        </div>
      </main>

      <PublicFooter />
    </div>
  );
}
