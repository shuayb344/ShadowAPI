import Link from "next/link";
import { ArrowUpRight, BookOpen, ShieldCheck, Terminal } from "lucide-react";

import { AuthCtaButton } from "../components/public/AuthCtaButton";
import { FailureSimulatorPreview } from "../components/public/FailureSimulatorPreview";
import { HeroEntrance } from "../components/public/HeroEntrance";
import { HeroWorkbench } from "../components/public/HeroWorkbench";
import { InteractiveFlowBackdrop } from "../components/public/InteractiveFlowBackdrop";
import { InteractiveWorkflowRail } from "../components/public/InteractiveWorkflowRail";
import { McpClientMarquee } from "../components/public/McpClientMarquee";
import { McpWorkflowPreview } from "../components/public/McpWorkflowPreview";
import { ProductDemoStage } from "../components/public/ProductDemoStage";
import { PublicFooter } from "../components/public/PublicFooter";
import {
  GITHUB_REPO_URL,
  GitHubIcon,
  PublicHeader,
} from "../components/public/PublicHeader";
import { RevealOnScroll } from "../components/public/RevealOnScroll";
import { ScenarioEvaluatorPreview } from "../components/public/ScenarioEvaluatorPreview";
import { TesterHistoryPreview } from "../components/public/TesterHistoryPreview";

export default function HomePage() {
  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <PublicHeader />

      <main className="flex-1">
        {/* 1. Hero — Unified warm-white in light mode, warm charcoal in dark mode */}
        <section
          id="hero"
          className="relative overflow-hidden border-b border-border bg-[#FAF7F3] text-foreground dark:border-[#2C2521] dark:bg-[#161311] dark:text-[#F5F1EC]"
        >
          <InteractiveFlowBackdrop variant="hero" />

          <div className="relative mx-auto w-full max-w-7xl px-4 py-16 sm:px-6 lg:px-8 lg:py-24">
            <HeroEntrance className="grid items-center gap-12 lg:grid-cols-12 lg:gap-14">
              <div className="space-y-6 lg:col-span-5">
                <p
                  data-hero-stagger=""
                  className="text-sm font-medium text-accent dark:text-[#D97757]"
                >
                  Your API playground for the unpredictable.
                </p>

                <h1
                  data-hero-stagger=""
                  className="font-display text-3xl font-semibold tracking-tight text-foreground sm:text-4xl lg:text-[3.2rem] lg:leading-[1.06] dark:text-[#FAF7F3]"
                >
                  Build against APIs that don&apos;t exist yet. Test against
                  failures that eventually will.
                </h1>

                <p
                  data-hero-stagger=""
                  className="max-w-xl text-base leading-relaxed text-muted-foreground dark:text-[#C7BEB5]"
                >
                  Create mock endpoints with custom JSON responses, simulate
                  delays, timeouts, and connection resets, and connect AI
                  development workflows through ShadowAPI&apos;s remote MCP
                  server.
                </p>

                <div
                  data-hero-stagger=""
                  className="flex flex-wrap items-center gap-3 pt-2"
                >
                  <AuthCtaButton />

                  <Link
                    href="/docs"
                    className="inline-flex h-10 items-center justify-center gap-2 border border-border-strong bg-surface px-4 text-sm font-medium text-foreground transition-colors duration-150 hover:bg-surface-hover dark:border-[#3B322C] dark:bg-[#211C18] dark:text-[#F5F1EC] dark:hover:border-[#4F433B] dark:hover:bg-[#2A231E]"
                  >
                    <BookOpen className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>Documentation</span>
                  </Link>

                  <a
                    href={GITHUB_REPO_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex h-10 items-center justify-center gap-2 px-3 text-sm font-medium text-muted-foreground transition-colors duration-150 hover:text-foreground dark:text-[#D2C9C0] dark:hover:text-[#FAF7F3]"
                  >
                    <GitHubIcon className="h-4 w-4 shrink-0" />
                    <span>GitHub</span>
                  </a>
                </div>
              </div>

              <div data-hero-stagger="" className="min-w-0 lg:col-span-7">
                <HeroWorkbench />
              </div>
            </HeroEntrance>
          </div>
        </section>

        {/* 2. Interactive Product Demonstration */}
        <section
          id="product-demo"
          className="border-b border-border bg-[#FAF7F3] dark:bg-surface"
        >
          <div className="mx-auto w-full max-w-7xl px-4 py-16 sm:px-6 lg:px-8 lg:py-24">
            <div className="max-w-2xl">
              <h2 className="font-display text-2xl font-semibold tracking-tight text-foreground sm:text-3xl lg:text-4xl">
                See what ShadowAPI can do.
              </h2>
              <p className="type-body mt-3 text-muted-foreground sm:text-base">
                From your first mock endpoint to realistic failure testing —
                explore the workflow.
              </p>
            </div>

            <div className="mt-10">
              <ProductDemoStage />
            </div>
          </div>
        </section>

        {/* 3. How ShadowAPI Works — Connected workflow rail */}
        <section
          id="how-it-works"
          className="border-b border-border bg-[#FAF7F3] dark:bg-background"
        >
          <div className="mx-auto w-full max-w-7xl px-4 py-12 sm:px-6 lg:px-8 lg:py-16">
            <RevealOnScroll>
              <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
                <div className="max-w-2xl">
                  <h2 className="font-display text-2xl font-semibold tracking-tight text-foreground sm:text-3xl lg:text-4xl">
                    From new project to live mock endpoint in five steps
                  </h2>
                  <p className="type-body mt-2.5 text-muted-foreground">
                    Every route starts with a working HTTP 200 JSON default
                    scenario and a public URL ready for requests.
                  </p>
                </div>
                <p className="type-code self-start border border-border bg-surface px-3 py-1.5 text-muted-foreground lg:self-auto">
                  Ready in under 60 seconds
                </p>
              </div>

              <InteractiveWorkflowRail />
            </RevealOnScroll>
          </div>
        </section>

        {/* 4. API Mocking Capabilities — Engineering showcase */}
        <section
          id="capabilities"
          className="border-b border-border bg-[#FAF7F3] dark:bg-surface"
        >
          <div className="mx-auto w-full max-w-7xl px-4 py-12 sm:px-6 lg:px-8 lg:py-16">
            <RevealOnScroll>
              <div className="max-w-2xl">
                <p className="text-sm font-medium text-accent">
                  Build the API you wish you had.
                </p>
                <h2 className="mt-2 font-display text-2xl font-semibold tracking-tight text-foreground sm:text-3xl lg:text-4xl">
                  Full control over every route, header, and scenario
                </h2>
                <p className="type-body mt-2.5 text-muted-foreground">
                  Deterministic scenario matching, strict HTTP protocol
                  semantics, and metadata-only call history.
                </p>
              </div>

              <div className="mt-9 space-y-10 lg:space-y-12">
                {/* Band 1: Deterministic Scenario Engine */}
                <div className="grid items-start gap-8 lg:grid-cols-12 lg:gap-12">
                  <div className="space-y-4 lg:col-span-5">
                    <h3 className="font-display text-xl font-semibold text-foreground">
                      Deterministic Scenario Engine
                    </h3>
                    <p className="type-body text-muted-foreground">
                      Evaluate incoming{" "}
                      <code className="type-code text-foreground">header</code>,{" "}
                      <code className="type-code text-foreground">query</code>,
                      and dot-notation JSON{" "}
                      <code className="type-code text-foreground">body</code>{" "}
                      fields with{" "}
                      <code className="type-code text-foreground">equals</code>,{" "}
                      <code className="type-code text-foreground">
                        not_equals
                      </code>
                      ,{" "}
                      <code className="type-code text-foreground">exists</code>,
                      and{" "}
                      <code className="type-code text-foreground">
                        not_exists
                      </code>
                      .
                    </p>
                    <p className="type-body text-muted-foreground">
                      Conditions within a scenario use strict{" "}
                      <code className="type-code text-foreground">AND</code>{" "}
                      logic (OR groups and path-parameter matching are not
                      supported). Candidates sort by{" "}
                      <code className="type-code text-foreground">
                        priority DESC
                      </code>
                      ,{" "}
                      <code className="type-code text-foreground">
                        createdAt ASC
                      </code>
                      , and{" "}
                      <code className="type-code text-foreground">id ASC</code>,
                      falling back to the route&apos;s default scenario when no
                      rule matches.
                    </p>
                  </div>

                  <div className="min-w-0 lg:col-span-7">
                    <ScenarioEvaluatorPreview />
                  </div>
                </div>

                {/* Band 2: Runtime Controls & Protocol Precision */}
                <div className="border-y border-border py-8">
                  <div className="grid gap-8 lg:grid-cols-3 lg:gap-0 lg:divide-x lg:divide-border">
                    <div className="space-y-2.5 lg:pr-8">
                      <h3 className="font-display text-base font-semibold text-foreground">
                        Access Control
                      </h3>
                      <p className="type-supporting leading-relaxed">
                        Enforce endpoint-scoped API keys via{" "}
                        <code className="type-code text-foreground">
                          x-api-key
                        </code>{" "}
                        or{" "}
                        <code className="type-code text-foreground">
                          Authorization: Bearer
                        </code>{" "}
                        with revocation and expiration, alongside per-endpoint
                        CORS origin allowlists and{" "}
                        <code className="type-code text-foreground">
                          OPTIONS
                        </code>{" "}
                        preflight responses.
                      </p>
                    </div>

                    <div className="space-y-2.5 border-t border-border pt-6 lg:border-t-0 lg:px-8 lg:pt-0">
                      <h3 className="font-display text-base font-semibold text-foreground">
                        HTTP Correctness
                      </h3>
                      <p className="type-supporting leading-relaxed">
                        Canonicalize paths per ADR-019, fall back{" "}
                        <code className="type-code text-foreground">HEAD</code>{" "}
                        to{" "}
                        <code className="type-code text-foreground">GET</code>{" "}
                        when no explicit{" "}
                        <code className="type-code text-foreground">HEAD</code>{" "}
                        route exists, return{" "}
                        <code className="type-code text-foreground">405</code>{" "}
                        with{" "}
                        <code className="type-code text-foreground">Allow</code>{" "}
                        headers, and enforce bodyless{" "}
                        <code className="type-code text-foreground">204</code>,{" "}
                        <code className="type-code text-foreground">205</code>,
                        and{" "}
                        <code className="type-code text-foreground">304</code>{" "}
                        responses.
                      </p>
                    </div>

                    <div className="space-y-2.5 border-t border-border pt-6 lg:border-t-0 lg:pl-8 lg:pt-0">
                      <h3 className="font-display text-base font-semibold text-foreground">
                        Resource Protection
                      </h3>
                      <p className="type-supporting leading-relaxed">
                        Enforce project-isolated ownership and atomic monthly
                        request quotas in PostgreSQL, returning{" "}
                        <code className="type-code text-foreground">
                          429 Too Many Requests
                        </code>{" "}
                        once a project&apos;s monthly allowance is exhausted.
                      </p>
                    </div>
                  </div>
                </div>

                {/* Band 3: Built-in Tester & Privacy-Safe History */}
                <div className="grid items-start gap-8 lg:grid-cols-12 lg:gap-12">
                  <div className="order-2 space-y-4 lg:order-1 lg:col-span-5">
                    <h3 className="font-display text-xl font-semibold text-foreground">
                      Built-in Tester &amp; Privacy-Safe History
                    </h3>
                    <p className="type-body text-muted-foreground">
                      Send configurable{" "}
                      <code className="type-code text-foreground">GET</code>–
                      <code className="type-code text-foreground">OPTIONS</code>{" "}
                      requests with custom query parameters, headers, and bodies
                      in the Built-in Request Tester to inspect full response
                      headers, formatted bodies, and duration.
                    </p>
                    <p className="type-body text-muted-foreground">
                      Request History stores a 14-field metadata record only
                      (method, query-stripped path, status, scenario name,
                      duration, matched flag, and failure type) and retains
                      entries for 7 days. Request/response bodies, headers,
                      cookies, query parameters, and auth secrets are never
                      persisted.
                    </p>
                  </div>

                  <div className="order-1 min-w-0 lg:order-2 lg:col-span-7">
                    <TesterHistoryPreview />
                  </div>
                </div>
              </div>
            </RevealOnScroll>
          </div>
        </section>

        {/* 5. Failure Simulation — Unified warm-white in light mode, deep near-black charcoal in dark mode */}
        <section
          id="failure-simulation"
          className="relative overflow-hidden border-b border-border bg-[#FAF7F3] text-foreground dark:border-[#211C19] dark:bg-[#0B0908] dark:text-[#F5F1EC]"
        >
          <InteractiveFlowBackdrop variant="failure" />

          <div className="relative mx-auto w-full max-w-7xl px-4 py-16 sm:px-6 lg:px-8 lg:py-24">
            <RevealOnScroll>
              <div className="max-w-2xl">
                <p className="text-sm font-medium text-accent dark:text-[#D97757]">
                  Make failure part of your testing.
                </p>
                <h2 className="mt-2 font-display text-2xl font-semibold tracking-tight text-foreground sm:text-3xl lg:text-4xl dark:text-[#FAF7F3]">
                  Reproduce latency, errors, timeouts, and dropped sockets on
                  demand
                </h2>
                <p className="mt-3 text-base leading-relaxed text-muted-foreground dark:text-[#C7BEB5]">
                  Verify loading states, retry backoff, timeout cancellation,
                  and network error handling before your code ever hits
                  production.
                </p>
              </div>

              <div className="mt-10">
                <FailureSimulatorPreview />
              </div>
            </RevealOnScroll>
          </div>
        </section>

        {/* 6. MCP & AI Integration */}
        <section
          id="mcp-integration"
          className="border-b border-border bg-[#FAF7F3] dark:bg-background"
        >
          <div className="mx-auto w-full max-w-7xl px-4 py-16 sm:px-6 lg:px-8 lg:py-24">
            <RevealOnScroll>
              <div className="grid items-start gap-10 lg:grid-cols-12 lg:gap-12">
                <div className="space-y-6 lg:col-span-5">
                  <div>
                    <p className="text-sm font-medium text-accent">
                      Bring your API workflows into AI.
                    </p>
                    <h2 className="mt-2 font-display text-2xl font-semibold tracking-tight text-foreground sm:text-3xl lg:text-4xl">
                      Your AI tools. Your APIs. One connection.
                    </h2>
                    <p className="type-body mt-3 text-muted-foreground">
                      ShadowAPI exposes a remote Streamable HTTP MCP server so
                      compatible AI clients can discover projects, provision mock
                      endpoints, update routes, configure scenarios, and inspect
                      request history using 14 scoped tools.
                    </p>
                  </div>

                  <div className="space-y-3 border border-border bg-surface p-5">
                    <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                      <ShieldCheck
                        className="h-4 w-4 text-accent"
                        aria-hidden="true"
                      />
                      <span>OAuth 2.1 + PKCE + RFC 8693 Token Exchange</span>
                    </div>
                    <p className="type-supporting leading-relaxed">
                      Clients request explicit scopes such as{" "}
                      <code className="type-code text-foreground">
                        projects:read
                      </code>
                      ,{" "}
                      <code className="type-code text-foreground">
                        endpoints:write
                      </code>
                      ,{" "}
                      <code className="type-code text-foreground">
                        routes:write
                      </code>
                      ,{" "}
                      <code className="type-code text-foreground">
                        scenarios:write
                      </code>
                      , and{" "}
                      <code className="type-code text-foreground">
                        history:read
                      </code>
                      . The MCP server exchanges tokens for short-lived 60s
                      delegated API JWTs with zero direct database access.
                    </p>
                  </div>

                  <div className="flex items-center gap-3">
                    <Link
                      href="/docs/mcp"
                      className="inline-flex h-10 items-center justify-center gap-2 border border-border-strong bg-surface px-4 text-sm font-medium text-foreground transition-colors duration-150 hover:bg-surface-hover"
                    >
                      <Terminal
                        className="h-4 w-4 shrink-0"
                        aria-hidden="true"
                      />
                      <span>Read MCP Docs</span>
                      <ArrowUpRight
                        className="h-4 w-4 shrink-0"
                        aria-hidden="true"
                      />
                    </Link>
                  </div>
                </div>

                <div className="min-w-0 lg:col-span-7">
                  <McpWorkflowPreview />
                </div>
              </div>

              <McpClientMarquee />
            </RevealOnScroll>
          </div>
        </section>

        {/* 7. Final CTA — Centered architectural closing invitation */}
        <section className="bg-[#FAF7F3] dark:bg-surface">
          <div className="mx-auto w-full max-w-7xl px-4 py-20 sm:px-6 sm:py-24 lg:px-8 lg:py-28">
            <RevealOnScroll>
              <div className="mx-auto max-w-3xl text-center">
                <p className="text-sm font-medium text-accent">
                  Start building
                </p>
                <h2 className="mt-3 font-display text-3xl font-semibold tracking-tight text-foreground sm:text-4xl lg:text-[2.75rem] lg:leading-[1.1]">
                  Spin up your first mock endpoint today
                </h2>
                <p className="mx-auto mt-4 max-w-xl text-base leading-relaxed text-muted-foreground">
                  Create a public mock URL in seconds, simulate realistic
                  delays and failures, or explore the open-source codebase.
                </p>

                <div className="mt-8 flex flex-col items-center justify-center gap-4">
                  <AuthCtaButton className="inline-flex h-11 w-full items-center justify-center gap-2 bg-primary px-8 text-sm font-semibold text-primary-foreground transition-colors duration-150 select-none hover:bg-primary-hover active:bg-primary-hover sm:w-auto clip-angular-sm" />

                  <Link
                    href="/docs"
                    className="inline-flex min-h-[36px] items-center gap-1.5 text-sm font-medium text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline"
                  >
                    <span>Read the Documentation</span>
                    <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                </div>
              </div>
            </RevealOnScroll>
          </div>
        </section>
      </main>

      {/* 8. Public Footer (includes InteractiveWordmark before bottom strip) */}
      <PublicFooter />
    </div>
  );
}
