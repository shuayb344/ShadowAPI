import type { Metadata } from "next";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";

import { DocsCallout } from "../../../components/docs/DocsCallout";
import { DocsCodeBlock } from "../../../components/docs/DocsCodeBlock";
import { DocsSidebar } from "../../../components/docs/DocsSidebar";
import {
  MCP_CLIENT_COMPATIBILITY,
  MCP_DOCS_EXAMPLES,
  MCP_DOCS_GROUPS,
  MCP_DOCS_LIMITS,
  MCP_DOCS_SECTIONS,
  MCP_SCOPES,
  MCP_TOOLS,
  MCP_TROUBLESHOOTING_GUIDE,
} from "../../../components/docs/mcp-docs-content";
import { PublicFooter } from "../../../components/public/PublicFooter";
import { PublicHeader } from "../../../components/public/PublicHeader";

export const metadata: Metadata = {
  title: "MCP Documentation — ShadowAPI",
  description:
    "Remote MCP server documentation for ShadowAPI: stateless Streamable HTTP, OAuth 2.1 with PKCE and CIMD, RFC 8693 token exchange, 9 scopes, and 14 management tools.",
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

export default function McpDocsPage() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <PublicHeader />

      <main
        id="main-content"
        className="mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8"
      >
        <div className="lg:grid lg:grid-cols-[16rem_minmax(0,1fr)] lg:gap-12">
          <DocsSidebar
            groups={MCP_DOCS_GROUPS}
            sections={MCP_DOCS_SECTIONS}
            crossLink={{ href: "/docs", label: "Product Documentation →" }}
          />

          <article className="min-w-0 max-w-3xl py-8 sm:py-12">
            <div className="border-b border-border pb-8">
              <p className="text-sm font-medium text-accent">
                MCP Integration
              </p>
              <h1 className="type-page-title mt-2 text-foreground">
                ShadowAPI Remote MCP Documentation
              </h1>
              <p className="mt-3 text-base leading-relaxed text-muted-foreground">
                Connect OAuth 2.1 MCP clients to ShadowAPI over stateless
                Streamable HTTP to inspect and manage projects, mock endpoints,
                routes, scenarios, and request history.
              </p>
            </div>

            <div className="divide-y divide-border">
              {/* 1. Overview & Architecture */}
              <section
                id="overview"
                aria-labelledby="overview-heading"
                className="scroll-mt-28 space-y-4 py-10"
              >
                <SectionHeading
                  id="overview"
                  title="Overview & Architecture"
                />
                <p className="text-sm leading-relaxed text-muted-foreground">
                  ShadowAPI exposes a dedicated remote Model Context Protocol
                  (MCP) service over stateless Streamable HTTP at{" "}
                  <code className="type-code text-foreground">
                    {MCP_DOCS_LIMITS.mcpEndpointPath}
                  </code>
                  . The MCP server has no direct database access; every tool
                  call authenticates via OAuth 2.1, exchanges the client&apos;s
                  MCP token for a short-lived delegated API token, and invokes
                  ShadowAPI&apos;s management REST API on behalf of the
                  authenticated user.
                </p>
                <p className="text-sm leading-relaxed text-muted-foreground">
                  Because all operations go through the management REST API,
                  existing ownership checks, input validation, and rate limits
                  apply identically. For general endpoint, scenario, and mock
                  execution concepts, see the{" "}
                  <Link
                    href="/docs"
                    className="font-medium text-accent underline-offset-4 hover:underline"
                  >
                    Product Documentation
                  </Link>
                  .
                </p>
              </section>

              {/* 2. Requirements & Client Compatibility */}
              <section
                id="compatibility"
                aria-labelledby="compatibility-heading"
                className="scroll-mt-28 space-y-4 py-10"
              >
                <SectionHeading
                  id="compatibility"
                  title="Requirements & Client Compatibility"
                />
                <p className="text-sm leading-relaxed text-muted-foreground">
                  Compatible MCP clients must support:
                </p>
                <ul className="list-disc space-y-1.5 pl-5 text-sm text-muted-foreground">
                  <li>
                    Remote{" "}
                    <strong className="font-semibold text-foreground">
                      Streamable HTTP
                    </strong>{" "}
                    transport (stateless per-request execution).
                  </li>
                  <li>
                    <strong className="font-semibold text-foreground">
                      OAuth 2.1
                    </strong>{" "}
                    authorization code flow with{" "}
                    <strong className="font-semibold text-foreground">
                      PKCE
                    </strong>
                    .
                  </li>
                  <li>
                    RFC 9728 Protected Resource Metadata discovery and{" "}
                    <strong className="font-semibold text-foreground">
                      Client ID Metadata Documents (CIMD)
                    </strong>{" "}
                    (<code className="type-code text-foreground">mcp-2026-07-28</code>
                    ).
                  </li>
                </ul>
                <DocsCallout variant="note" title="Client Compatibility & Protocol Support">
                  <p>
                    ShadowAPI&apos;s remote MCP server is deployed on Render at{" "}
                    <code className="type-code text-foreground">
                      {MCP_DOCS_LIMITS.hostedMcpUrl}
                    </code>{" "}
                    and verified across automated unit, Streamable HTTP, and
                    two-server OAuth 2.1 + PKCE + CIMD + RFC 8693 integration
                    tests. Configuration guides for compatible MCP clients are
                    provided below.
                  </p>
                </DocsCallout>

                <div className="space-y-3 pt-2">
                  <h3 className="type-card-title text-foreground">
                    Client Support &amp; Setup Guides
                  </h3>
                  <ul className="list-disc space-y-2 pl-5 text-sm text-muted-foreground">
                    {MCP_CLIENT_COMPATIBILITY.map((entry) => (
                      <li key={entry.client}>
                        <strong className="font-semibold text-foreground">
                          {entry.client} — {entry.classification}:
                        </strong>{" "}
                        {entry.summary}
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="space-y-3 pt-2">
                  <h3 className="type-card-title text-foreground">
                    Unsupported Clients &amp; Authentication Flows
                  </h3>
                  <ul className="list-disc space-y-1.5 pl-5 text-sm text-muted-foreground">
                    <li>
                      <strong className="font-semibold text-foreground">
                        stdio-only clients:
                      </strong>{" "}
                      ShadowAPI only exposes remote stateless Streamable HTTP at{" "}
                      <code className="type-code text-foreground">/mcp</code>.
                    </li>
                    <li>
                      <strong className="font-semibold text-foreground">
                        Static bearer tokens, PATs, or API keys:
                      </strong>{" "}
                      <code className="type-code text-foreground">/mcp</code>{" "}
                      rejects static tokens and requires OAuth 2.1{" "}
                      <code className="type-code text-foreground">at+jwt</code>{" "}
                      tokens.
                    </li>
                    <li>
                      <strong className="font-semibold text-foreground">
                        Clients without CIMD support or interactive browser
                        sign-in:
                      </strong>{" "}
                      Dynamic Client Registration (DCR) is disabled, so clients
                      that cannot use CIMD or complete browser{" "}
                      <code className="type-code text-foreground">/sign-in</code>{" "}
                      and{" "}
                      <code className="type-code text-foreground">/consent</code>{" "}
                      cannot authenticate.
                    </li>
                  </ul>
                </div>
              </section>

              {/* 3. Connection & Discovery */}
              <section
                id="connection-discovery"
                aria-labelledby="connection-discovery-heading"
                className="scroll-mt-28 space-y-4 py-10"
              >
                <SectionHeading
                  id="connection-discovery"
                  title="Connection & Discovery"
                />
                <p className="text-sm leading-relaxed text-muted-foreground">
                  Point your MCP client at the remote Streamable HTTP endpoint:
                </p>
                <DocsCodeBlock
                  code={MCP_DOCS_EXAMPLES.remoteEndpointUrl}
                  label="url"
                />
                <p className="text-sm leading-relaxed text-muted-foreground">
                  The MCP server also exposes{" "}
                  <code className="type-code text-foreground">
                    GET {MCP_DOCS_LIMITS.metadataEndpointPath}
                  </code>{" "}
                  (RFC 9728 Protected Resource Metadata, with public{" "}
                  <code className="type-code text-foreground">GET</code>/
                  <code className="type-code text-foreground">OPTIONS</code>{" "}
                  CORS) and an unauthenticated{" "}
                  <code className="type-code text-foreground">
                    GET {MCP_DOCS_LIMITS.healthEndpointPath}
                  </code>{" "}
                  liveness probe returning{" "}
                  <code className="type-code text-foreground">
                    {`{ "status": "ok", "service": "shadowapi-mcp" }`}
                  </code>
                  .
                </p>
                <DocsCodeBlock
                  code={MCP_DOCS_EXAMPLES.protectedResourceDiscovery}
                  label="bash"
                />
                <DocsCodeBlock
                  code={MCP_DOCS_EXAMPLES.protectedResourceResponse}
                  label="json"
                />

                <div className="space-y-3 pt-2">
                  <h3 className="type-card-title text-foreground">
                    Client Configuration Guides
                  </h3>
                  <p className="text-sm leading-relaxed text-muted-foreground">
                    Configure your client to connect to the hosted Streamable
                    HTTP endpoint{" "}
                    <code className="type-code text-foreground">
                      {MCP_DOCS_LIMITS.hostedMcpUrl}
                    </code>
                    :
                  </p>
                  <DocsCodeBlock
                    code={MCP_DOCS_EXAMPLES.vscodeMcpConfig}
                    label="VS Code GitHub Copilot (.vscode/mcp.json)"
                  />
                  <DocsCodeBlock
                    code={MCP_DOCS_EXAMPLES.claudeCodeCommand}
                    label="Claude Code CLI"
                  />
                  <DocsCodeBlock
                    code={MCP_DOCS_EXAMPLES.codexConfig}
                    label="OpenAI Codex (~/.codex/config.toml)"
                  />
                  <DocsCodeBlock
                    code={MCP_DOCS_EXAMPLES.antigravityConfig}
                    label="Google Antigravity (~/.gemini/config/mcp_config.json)"
                  />
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    <strong className="font-semibold text-foreground">
                      Claude Desktop:
                    </strong>{" "}
                    Add{" "}
                    <code className="type-code text-foreground">
                      {MCP_DOCS_LIMITS.hostedMcpUrl}
                    </code>{" "}
                    as a remote custom connector in Settings rather than a
                    local <code className="type-code text-foreground">stdio</code>{" "}
                    entry, then complete OAuth sign-in and consent when
                    prompted.
                  </p>
                </div>
              </section>

              {/* 4. Authentication, CIMD & Consent */}
              <section
                id="authentication-consent"
                aria-labelledby="authentication-consent-heading"
                className="scroll-mt-28 space-y-4 py-10"
              >
                <SectionHeading
                  id="authentication-consent"
                  title="Authentication, CIMD & Consent"
                />
                <p className="text-sm leading-relaxed text-muted-foreground">
                  ShadowAPI separates the client-facing MCP access token from
                  the internal delegated API token used to call management
                  endpoints:
                </p>
                <ol className="list-decimal space-y-2 pl-5 text-sm text-muted-foreground">
                  <li>
                    <strong className="font-semibold text-foreground">
                      Metadata discovery:
                    </strong>{" "}
                    The client fetches{" "}
                    <code className="type-code [overflow-wrap:anywhere] text-foreground">
                      {MCP_DOCS_LIMITS.metadataEndpointPath}
                    </code>{" "}
                    to discover the authorization server, canonical{" "}
                    <code className="type-code text-foreground">resource</code>{" "}
                    URL, and supported scopes.
                  </li>
                  <li>
                    <strong className="font-semibold text-foreground">
                      CIMD &amp; PKCE authorization:
                    </strong>{" "}
                    Dynamic Client Registration (DCR) is disabled. Clients
                    identify themselves via Client ID Metadata Documents (CIMD)
                    and complete OAuth 2.1 authorization with PKCE.
                  </li>
                  <li>
                    <strong className="font-semibold text-foreground">
                      Sign-in &amp; consent:
                    </strong>{" "}
                    The user signs in at{" "}
                    <code className="type-code text-foreground">/sign-in</code>{" "}
                    and approves the requested scopes on{" "}
                    <code className="type-code text-foreground">/consent</code>.
                  </li>
                  <li>
                    <strong className="font-semibold text-foreground">
                      MCP access token verification:
                    </strong>{" "}
                    The authorization server issues an{" "}
                    <code className="type-code text-foreground">EdDSA</code> (
                    <code className="type-code text-foreground">at+jwt</code>)
                    MCP access token (default lifetime{" "}
                    {MCP_DOCS_LIMITS.defaultMcpAccessTokenTtlSeconds} seconds;
                    configurable{" "}
                    {MCP_DOCS_LIMITS.minMcpAccessTokenTtlSeconds}–
                    {MCP_DOCS_LIMITS.maxMcpAccessTokenTtlSeconds} seconds),
                    which the MCP server verifies via JWKS with{" "}
                    {MCP_DOCS_LIMITS.clockToleranceSeconds}s clock tolerance.
                  </li>
                  <li>
                    <strong className="font-semibold text-foreground">
                      RFC 8693 token exchange:
                    </strong>{" "}
                    For each tool call, after validating input and checking the
                    tool&apos;s required scope, the MCP server exchanges the
                    MCP token for a{" "}
                    {MCP_DOCS_LIMITS.delegatedApiAccessTokenTtlSeconds}-second
                    single-scope delegated API token bound to the REST API
                    resource. The original MCP token is never forwarded to{" "}
                    <code className="type-code text-foreground">/api/*</code>,
                    and delegated tokens are never cached across requests.
                  </li>
                </ol>
              </section>

              {/* 5. OAuth Scopes & Permissions */}
              <section
                id="scopes"
                aria-labelledby="scopes-heading"
                className="scroll-mt-28 space-y-4 py-10"
              >
                <SectionHeading
                  id="scopes"
                  title="OAuth Scopes & Permissions"
                />
                <p className="text-sm leading-relaxed text-muted-foreground">
                  ShadowAPI defines {MCP_DOCS_LIMITS.scopeCount} resource
                  scopes. Each tool requires exactly one scope, and{" "}
                  <code className="type-code text-foreground">openid</code> and{" "}
                  <code className="type-code text-foreground">
                    offline_access
                  </code>{" "}
                  are excluded.
                </p>

                <div className="overflow-x-auto border border-border bg-surface">
                  <table className="w-full min-w-[28rem] border-collapse text-left text-sm">
                    <thead className="border-b border-border bg-surface-elevated">
                      <tr>
                        <th className="px-4 py-2.5 font-display text-xs font-semibold text-foreground">
                          Scope
                        </th>
                        <th className="px-4 py-2.5 font-display text-xs font-semibold text-foreground">
                          Permitted Operations
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {MCP_SCOPES.map((item) => (
                        <tr key={item.scope}>
                          <td className="px-4 py-2.5 font-mono text-xs text-foreground">
                            {item.scope}
                          </td>
                          <td className="px-4 py-2.5 text-muted-foreground">
                            {item.description}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>

              {/* 6. Available Tools Reference */}
              <section
                id="tools-reference"
                aria-labelledby="tools-reference-heading"
                className="scroll-mt-28 space-y-4 py-10"
              >
                <SectionHeading
                  id="tools-reference"
                  title="Available Tools Reference"
                />
                <p className="text-sm leading-relaxed text-muted-foreground">
                  All {MCP_DOCS_LIMITS.toolCount} MCP tools validate inputs with
                  strict schemas before checking scopes or performing token
                  exchange.
                </p>

                <div className="overflow-x-auto border border-border bg-surface">
                  <table className="w-full min-w-[38rem] border-collapse text-left text-sm">
                    <thead className="border-b border-border bg-surface-elevated">
                      <tr>
                        <th className="px-4 py-2.5 font-display text-xs font-semibold text-foreground">
                          Tool
                        </th>
                        <th className="px-4 py-2.5 font-display text-xs font-semibold text-foreground">
                          Scope
                        </th>
                        <th className="px-4 py-2.5 font-display text-xs font-semibold text-foreground">
                          Confirmation
                        </th>
                        <th className="px-4 py-2.5 font-display text-xs font-semibold text-foreground">
                          Behavior &amp; Parameters
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {MCP_TOOLS.map((tool) => (
                        <tr key={tool.name}>
                          <td className="px-4 py-2.5 align-top font-mono text-xs font-medium text-foreground">
                            {tool.name}
                          </td>
                          <td className="px-4 py-2.5 align-top font-mono text-xs text-muted-foreground">
                            {tool.scope}
                          </td>
                          <td className="px-4 py-2.5 align-top text-xs text-muted-foreground">
                            {tool.confirmation}
                          </td>
                          <td className="px-4 py-2.5 align-top text-xs leading-relaxed text-muted-foreground">
                            <p>{tool.notes}</p>
                            <p className="mt-1 font-mono text-[11px] text-muted-foreground/80 [overflow-wrap:anywhere]">
                              {tool.restOperation}
                            </p>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>

              {/* 7. Pagination & Response Behavior */}
              <section
                id="pagination-responses"
                aria-labelledby="pagination-responses-heading"
                className="scroll-mt-28 space-y-4 py-10"
              >
                <SectionHeading
                  id="pagination-responses"
                  title="Pagination & Response Behavior"
                />
                <p className="text-sm leading-relaxed text-muted-foreground">
                  List tools (
                  <code className="type-code text-foreground">
                    list_projects
                  </code>
                  ,{" "}
                  <code className="type-code text-foreground">
                    list_endpoints
                  </code>
                  ,{" "}
                  <code className="type-code text-foreground">list_routes</code>
                  , and{" "}
                  <code className="type-code text-foreground">
                    get_request_history
                  </code>
                  ) accept{" "}
                  <code className="type-code text-foreground">limit</code>{" "}
                  (default {MCP_DOCS_LIMITS.defaultPageLimit}, max{" "}
                  {MCP_DOCS_LIMITS.maxPageLimit}) and{" "}
                  <code className="type-code text-foreground">offset</code>{" "}
                  (0 to{" "}
                  {MCP_DOCS_LIMITS.maxPageOffset.toLocaleString("en-US")}).
                </p>
                <DocsCodeBlock
                  code={MCP_DOCS_EXAMPLES.paginationInput}
                  label="json"
                />
                <p className="text-sm leading-relaxed text-muted-foreground">
                  To keep list responses compact,{" "}
                  <code className="type-code text-foreground">
                    list_scenarios
                  </code>{" "}
                  strips{" "}
                  <code className="type-code text-foreground">
                    responseBody
                  </code>{" "}
                  from every returned summary item. Call{" "}
                  <code className="type-code text-foreground">
                    get_scenario
                  </code>{" "}
                  when you need the full scenario payload including{" "}
                  <code className="type-code text-foreground">
                    responseBody
                  </code>{" "}
                  and conditions.
                </p>
              </section>

              {/* 8. Mutation Safety (confirm: true) */}
              <section
                id="mutation-safety"
                aria-labelledby="mutation-safety-heading"
                className="scroll-mt-28 space-y-4 py-10"
              >
                <SectionHeading
                  id="mutation-safety"
                  title="Mutation Safety (confirm: true)"
                />
                <p className="text-sm leading-relaxed text-muted-foreground">
                  Certain mutations can interrupt live mock traffic or alter
                  default fallback responses and require{" "}
                  <code className="type-code text-foreground">
                    confirm: true
                  </code>{" "}
                  after genuine user approval:
                </p>
                <ul className="list-disc space-y-1.5 pl-5 text-sm text-muted-foreground">
                  <li>
                    <code className="type-code text-foreground">
                      update_endpoint
                    </code>{" "}
                    — requires{" "}
                    <code className="type-code text-foreground">
                      confirm: true
                    </code>{" "}
                    when{" "}
                    <code className="type-code text-foreground">
                      isEnabled: false
                    </code>
                    .
                  </li>
                  <li>
                    <code className="type-code text-foreground">
                      update_route
                    </code>{" "}
                    — requires{" "}
                    <code className="type-code text-foreground">
                      confirm: true
                    </code>{" "}
                    when{" "}
                    <code className="type-code text-foreground">
                      isEnabled: false
                    </code>
                    .
                  </li>
                  <li>
                    <code className="type-code text-foreground">
                      update_scenario
                    </code>{" "}
                    — always requires{" "}
                    <code className="type-code text-foreground">
                      confirm: true
                    </code>
                    .
                  </li>
                </ul>
                <DocsCodeBlock
                  code={MCP_DOCS_EXAMPLES.confirmDisableEndpoint}
                  label="json"
                />
                <DocsCodeBlock
                  code={MCP_DOCS_EXAMPLES.confirmUpdateScenario}
                  label="json"
                />
                <DocsCallout variant="warning" title="Server-side validation">
                  <p>
                    Confirmation checks run before scope verification and token
                    exchange, and{" "}
                    <code className="type-code text-foreground">confirm</code>{" "}
                    is stripped before forwarding the{" "}
                    <code className="type-code text-foreground">PATCH</code>{" "}
                    body to the REST API.
                  </p>
                </DocsCallout>
              </section>

              {/* 9. Errors, Rate Limits & Troubleshooting */}
              <section
                id="errors-rate-limits"
                aria-labelledby="errors-rate-limits-heading"
                className="scroll-mt-28 space-y-4 py-10"
              >
                <SectionHeading
                  id="errors-rate-limits"
                  title="Errors, Rate Limits & Troubleshooting"
                />
                <p className="text-sm leading-relaxed text-muted-foreground">
                  Tool failures return normalized, secret-safe JSON error
                  payloads (redacting{" "}
                  <code className="type-code text-foreground">Bearer</code>/
                  <code className="type-code text-foreground">Basic</code>{" "}
                  credentials and JWTs) with{" "}
                  <code className="type-code text-foreground">isError: true</code>
                  . Rate-limit rejections (<code className="type-code text-foreground">429</code>)
                  surface <code className="type-code text-foreground">retryAfterSeconds</code>{" "}
                  when provided.
                </p>
                <DocsCodeBlock
                  code={MCP_DOCS_EXAMPLES.normalizedError}
                  label="json"
                />
                <ul className="list-disc space-y-1.5 pl-5 text-sm text-muted-foreground">
                  <li>
                    <strong className="font-semibold text-foreground">
                      MCP IP rate limit (default):
                    </strong>{" "}
                    {MCP_DOCS_LIMITS.defaultIpRateLimitPerMinute} requests /
                    minute / IP (separate buckets for metadata discovery and{" "}
                    <code className="type-code text-foreground">/mcp</code>).
                  </li>
                  <li>
                    <strong className="font-semibold text-foreground">
                      MCP user rate limit (default):
                    </strong>{" "}
                    {MCP_DOCS_LIMITS.defaultUserRateLimitPerMinute} requests /
                    minute / authenticated user.
                  </li>
                  <li>
                    <strong className="font-semibold text-foreground">
                      Request body cap (default):
                    </strong>{" "}
                    4 MiB (
                    {MCP_DOCS_LIMITS.defaultMaxBodyBytes.toLocaleString(
                      "en-US",
                    )}{" "}
                    bytes).
                  </li>
                  <li>
                    <strong className="font-semibold text-foreground">
                      Upstream timeouts:
                    </strong>{" "}
                    {MCP_DOCS_LIMITS.tokenExchangeTimeoutMs.toLocaleString(
                      "en-US",
                    )}{" "}
                    ms for RFC 8693 token exchange;{" "}
                    {MCP_DOCS_LIMITS.apiClientTimeoutMs.toLocaleString("en-US")}{" "}
                    ms for management REST API calls.
                  </li>
                </ul>

                <div className="space-y-3 pt-4">
                  <h3 className="type-card-title text-foreground">
                    OAuth &amp; Connection Troubleshooting
                  </h3>
                  <div className="overflow-x-auto border border-border bg-surface">
                    <table className="w-full min-w-[34rem] border-collapse text-left text-sm">
                      <thead className="border-b border-border bg-surface-elevated">
                        <tr>
                          <th className="px-4 py-2.5 font-display text-xs font-semibold text-foreground">
                            Issue
                          </th>
                          <th className="px-4 py-2.5 font-display text-xs font-semibold text-foreground">
                            Symptom
                          </th>
                          <th className="px-4 py-2.5 font-display text-xs font-semibold text-foreground">
                            Resolution
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {MCP_TROUBLESHOOTING_GUIDE.map((item) => (
                          <tr key={item.issue}>
                            <td className="px-4 py-2.5 align-top font-medium text-foreground">
                              {item.issue}
                            </td>
                            <td className="px-4 py-2.5 align-top text-xs leading-relaxed text-muted-foreground">
                              {item.symptom}
                            </td>
                            <td className="px-4 py-2.5 align-top text-xs leading-relaxed text-muted-foreground">
                              {item.resolution}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </section>

              {/* 10. Limitations & Deferred Features */}
              <section
                id="limitations"
                aria-labelledby="limitations-heading"
                className="scroll-mt-28 space-y-4 py-10"
              >
                <SectionHeading
                  id="limitations"
                  title="Limitations & Deferred Features"
                />
                <DocsCallout
                  variant="limitation"
                  title="Transport & Authentication Boundaries"
                >
                  <p>
                    ShadowAPI exposes remote Streamable HTTP with OAuth 2.1 +
                    PKCE + CIMD on Render. Local{" "}
                    <code className="type-code text-foreground">stdio</code>{" "}
                    transport, static personal access tokens, and Dynamic Client
                    Registration are not supported.
                  </p>
                </DocsCallout>
                <ul className="list-disc space-y-2 pl-5 text-sm text-muted-foreground">
                  <li>
                    <strong className="font-semibold text-foreground">
                      No local stdio transport:
                    </strong>{" "}
                    Only remote stateless Streamable HTTP at{" "}
                    <code className="type-code text-foreground">/mcp</code> is
                    implemented; local <code className="type-code text-foreground">stdio</code>{" "}
                    transport is deferred.
                  </li>
                  <li>
                    <strong className="font-semibold text-foreground">
                      No personal access tokens (PATs):
                    </strong>{" "}
                    MCP authentication requires OAuth 2.1 access tokens; static
                    PATs are deferred.
                  </li>
                  <li>
                    <strong className="font-semibold text-foreground">
                      Dynamic Client Registration disabled:
                    </strong>{" "}
                    Clients must use CIMD (<code className="type-code text-foreground">mcp-2026-07-28</code>)
                    or pre-configured client metadata.
                  </li>
                  <li>
                    <strong className="font-semibold text-foreground">
                      Management scope boundary:
                    </strong>{" "}
                    Destructive delete operations, API key management, CORS
                    management, and mock execution are not exposed as MCP
                    tools.
                  </li>
                  <li>
                    <strong className="font-semibold text-foreground">
                      Product documentation:
                    </strong>{" "}
                    Return to{" "}
                    <Link
                      href="/docs"
                      className="inline-flex items-center gap-1 font-medium text-accent underline-offset-4 hover:underline"
                    >
                      <span>Product Documentation</span>
                      <ArrowUpRight
                        className="h-3.5 w-3.5 shrink-0"
                        aria-hidden="true"
                      />
                    </Link>{" "}
                    for endpoint, scenario, API key, CORS, and quota guides.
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
