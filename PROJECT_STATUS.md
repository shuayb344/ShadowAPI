# ShadowAPI — Project Status

> **Evidence rule.** This file records only work that has actually been done and verified.
> Preparing documentation is not implementation testing. Implementation, local testing,
> deployment, and production verification are tracked separately: services are deployed
> (Next.js on Vercel at `https://shadowapi-phi.vercel.app`, Express REST API on Render at `https://shadowapi-yhav.onrender.com`, MCP server on Render at `https://shadowapi-mcp.onrender.com`, PostgreSQL on Neon).
> Initial production smoke verification and Google OAuth MCP acceptance in VS Code Copilot passed on 2026-12-27 (14/14 tools discovered, 14/14 tool types exercised under Google OAuth with read-back persistence verified; existing production resources untouched), and Google Antigravity MCP OAuth discovered all 14 tools with project listing and detail retrieval verified. On 2026-12-27, standalone production Google OAuth in Firefox (`/sign-in` -> `/api/auth/callback/google` -> `/dashboard` with post-refresh persistence) and Stage 1A & Stage 1B failure-simulation acceptance (`502` `http_error`, `504` `timeout`, `connection_reset`, and `5000 ms` `delayMs` via direct Render API and Web `/tester`) passed. On 2026-12-28, portfolio presentation commit `c7e5c02` was pushed to `origin/main`, GitHub Actions CI passed all four jobs (`api`, `web`, `mcp`, `e2e`), `README.md` was rewritten with four genuine screenshots under `docs/images/` (MCP screenshot redacted/reviewed and verified on GitHub), and GitHub repository description, homepage, and topics were configured. Broader production security testing, OAuth edge cases, `30,000 ms` max delay vs. host timeouts, signed client-IP forwarding across Vercel → Render, API-key/CORS production probes, other MCP clients, and cleanup of temporary acceptance projects remain pending.

## Current phase

**Phase 0 — Discovery and architecture**, **Phase 1 — Foundation** (partially complete: ESLint 9, E2E lint/typecheck, and GitHub Actions CI on `59d757a183abff703d7c6f0ec997ded811b18646` and `c7e5c02` verified; `actionlint` validation outstanding), **Phase 2 — Authentication and projects** (email/password E2E-1 & E2E-2 locally and CI verified; Google OAuth MCP authentication production-verified via VS Code Copilot and Antigravity; standalone web Google OAuth production-verified in Firefox), **Phase 3 — Endpoints and scenarios** (implemented and locally/CI tested), **Phase 4 — Request history, failure simulation, and quotas** (implemented, locally/CI tested, and Stage 1A/1B production-verified), **Phase 5 — Hardening and documentation** (CI on `59d757a183abff703d7c6f0ec997ded811b18646` and `c7e5c02` passed; `actionlint` validation outstanding), **Phase 6 — Remote MCP integration** (implemented, locally & CI tested, deployed on Render, and production-verified with VS Code Copilot [14/14 tools discovered and exercised, persistence verified] and Google Antigravity [all 14 tools discovered; project listing and detail retrieval verified]; broader security/OAuth edge-case/other-client testing remains pending), **Phase 7 — Production readiness & deployment** (deployed: Vercel frontend, Render API & MCP, Neon PostgreSQL; Google OAuth MCP, standalone web Google OAuth, Stage 1A/1B failure-simulation acceptance, and portfolio presentation `c7e5c02` passed; remaining security/edge-case checks, `30,000 ms` delay boundary, signed client-IP forwarding across Vercel → Render, API-key/CORS production probes, and temporary test-project cleanup pending), and **Phase 8 — Public landing page experience** (implemented and locally/CI tested, with `/docs` and `/docs/mcp` pushed in `d83c751`).

- **Latest portfolio & CI milestone (2026-12-28 — `c7e5c02`):**
  - **Portfolio commit & push:** Latest portfolio commit `c7e5c02` (`docs: add portfolio screenshots to README`) pushed to `origin/main`.
  - **GitHub Actions CI (`c7e5c02`):** Workflow passed all four jobs (`api`, `web`, `mcp`, `e2e`).
  - **Portfolio presentation & GitHub metadata:** `README.md` rewritten for portfolio presentation; four genuine screenshots added under `docs/images/` (`dashboard.png`, `scenario-builder.png`, `request-tester.png`, `mcp-integration.png`); `mcp-integration.png` redacted and reviewed; README screenshots verified on GitHub; GitHub repository description, homepage, and topics configured.

- **Latest production acceptance milestones (2026-12-27):**
  - **Standalone Web Google OAuth (Firefox):** Sign-in through `https://shadowapi-phi.vercel.app/sign-in` succeeded in Firefox, completed `/api/auth/callback/google` and redirected to `/dashboard`, and persisted the authenticated session across a page refresh. *(Note: Chrome crashed with `SIGILL` on `accounts.google.com` on the test machine.)*
  - **Stage 1A & Stage 1B Failure-Simulation Acceptance (`Prod Failure Acceptance 2026-12-27`, Endpoint `failure-sim-acceptance` [`f56c8527-88d6-425b-ae34-e3de3670c505`], Public ID `ep_u4ozRZITx6SQoBxjajFCaQ` — kept intact, existing resources untouched):**
    - **Stage 1A — `http_error` (`502`) & `timeout` (`504`):**
      - Direct Render API (`GET /mock/ep_u4ozRZITx6SQoBxjajFCaQ/fail-502?trigger=502`): `HTTP/2 502`, `x-failure-sim: http-error-502`, JSON body `{"error":"Bad Gateway","source":"shadowapi-acceptance"}`, `time_total=0.365905s`.
      - Direct Render API (`GET /mock/ep_u4ozRZITx6SQoBxjajFCaQ/fail-504?trigger=timeout`): `HTTP/2 504`, JSON body `{"error":"Gateway Timeout","message":"Gateway Timeout"}`, `time_total=5.336874s`.
      - Web Request Tester (`/tester`): `502` (`HTTP Error` badge, `171 ms`, exact JSON body); `504` (`HTTP Error` badge per `test-runner.ts` `status >= 400` classification, `5,159 ms`, exact `Gateway Timeout` JSON body).
    - **Stage 1B — `connection_reset` & `5,000 ms` `delayMs`:**
      - Direct Render API (`GET /mock/ep_u4ozRZITx6SQoBxjajFCaQ/fail-reset?trigger=reset`): Render/Cloudflare edge proxy intercepted the Express socket close and returned `HTTP/2 502` with `content-length: 0` and no Express headers (`x-powered-by` / `x-request-id` absent), `time_total=0.577478s`.
      - Web Request Tester (`/tester` on `/fail-reset?trigger=reset`): `HTTP Error` badge, status `502`, `219 ms`, empty body (`0 bytes`), proxy headers only.
      - Direct Render API (`GET /mock/ep_u4ozRZITx6SQoBxjajFCaQ/delay-5s?trigger=delay`): `HTTP/2 200`, `content-length: 0`, Express headers present, `time_total=5.522899s`.
      - Web Request Tester (`/tester` on `/delay-5s?trigger=delay`): `Success` badge, status `200`, `5,135 ms`, empty body.
    - **Request History & Monthly Usage Read-Back:** 9 total `request_history` entries confirmed (`sim-delay-5s` `200` `5007 ms` / `5009 ms` with `+5000 ms delay`; `sim-connection-reset` `No response` / `statusCode: null` `6 ms` / `9 ms` / `187 ms` — 3 origin hits from 2 client probes, consistent with an edge/client retry on `GET` after socket reset; `sim-timeout-504` `504` `5007 ms` / `5004 ms`; `sim-http-502` `502` `4 ms` / `5 ms`). Monthly usage confirmed at `9 / 10,000` (`0.1% used`, `9,991 remaining`).
  - **GitHub Actions CI (`59d757a183abff703d7c6f0ec997ded811b18646`):** Workflow passed with all four jobs passing (`api`, `web`, `mcp`, `e2e`).

- **Latest production acceptance milestone (2026-12-27 — Google OAuth MCP in VS Code Copilot):**
  - **Tool discovery:** 14/14 expected MCP tools discovered via `https://shadowapi-mcp.onrender.com/mcp` (`list_projects`, `create_project`, `get_project_usage`, `list_endpoints`, `create_endpoint`, `update_endpoint`, `list_routes`, `create_route`, `update_route`, `list_scenarios`, `get_scenario`, `create_scenario`, `update_scenario`, `get_request_history`).
  - **Tool execution:** 14/14 tool types exercised under Google OAuth without authentication or authorization errors — 6 read-only tool types passed in the earlier Google-authenticated run (10 calls across multiple endpoints), and all 8 remaining tools (7 write-capable tools plus `get_scenario`) passed on 2026-12-27.
  - **Persistence verification:** Project, endpoint, route, and scenario create/update operations succeeded and read-back confirmed persistence without modifying existing production resources. Isolated test project left in production (no MCP deletion tool): `Google OAuth MCP Write Acceptance Test 2026-12-27` (Project ID `96d24d0d-b552-435f-89cf-9eca9c296c50`, Endpoint ID `552731ff-9d6a-4150-ac46-8f3b6223e256`, Route ID `fbb7215c-097d-422a-8e0f-b56a30b5e379`, Scenario ID `86ba95e6-fb25-4347-8548-4e1248713c63`).
  - **Broader security testing (still pending):** This acceptance run does not cover broader production security testing, OAuth edge cases, or failure-mode testing.

- **Additional hosted MCP client interoperability check (2026-12-27 — Google Antigravity):**
  - **Authentication & discovery:** Connected Google Antigravity to `https://shadowapi-mcp.onrender.com/mcp`, completed OAuth authentication, and discovered all 14 MCP tools.
  - **Tool checks:** `list_projects` and detailed project retrieval succeeded; not all 14 tools were individually executed, and the other three documented clients (Claude Desktop, Claude Code, OpenAI Codex) remain unverified against the hosted endpoint.

- **CI and test coverage hardening (originally verified locally at `dd78508`, subsequently committed and pushed through `c7e5c02`):**
  - **CI (`.github/workflows/ci.yml`):** Added job timeouts (`20` minutes for workspace jobs, `30` for E2E); pinned actions to commit SHAs; added an explicit `TEST_DATABASE_URL` guard (plus a CI-only fail-fast check in `apps/api/vitest.config.ts` so database suites cannot skip silently); added a Drizzle migration drift check (`db:generate` must leave `apps/api/drizzle` unchanged); added E2E lint and typecheck steps; set `E2E_WEB_MODE=production` so E2E serves the compiled Next.js build; always generate the Playwright HTML report in CI.
  - **E2E tooling:** Added root `tsconfig.e2e.json`, root `eslint.config.mjs`, and root `lint:e2e` / `typecheck:e2e` scripts; root `lint` and `typecheck` now include E2E files. Extracted shared E2E port/origin constants (`e2e/helpers/constants.ts`).
  - **New E2E specs:** `e2e/cors-workflow.spec.ts`, `e2e/authenticated-mobile-nav.spec.ts`, and `e2e/route-lifecycle.spec.ts`. Existing specs wait for network idle before sign-up to reduce development-server hydration flakes.
  - **API tests:** Added `getTokenExchangeRateLimitConfig` default/override/invalid tests (`apps/api/src/server-config.test.ts`) and password-change security integration coverage (`apps/api/src/auth/auth.integration.test.ts`: unauthenticated rejection, wrong current password rejection, other-session revocation, old password rejection, new password acceptance). Widened tight wall-clock upper bounds in `apps/api/src/mock/mock.integration.test.ts`.
  - **MCP tests:** Added an official `@modelcontextprotocol/sdk` client compatibility test (initialize + `tools/list` discovery of all 14 tools) in `apps/mcp/src/server.test.ts`; widened a shutdown timing bound.
  - **Web tests:** Removed class-name-only style assertions in `AppShell.test.tsx`, `Navigation.test.tsx`, and `settings/page.test.tsx`; replaced the Navigation style test with a behavior test for active navigation state and the collapsed sidebar tooltip.
  - **Verified locally:** `npm run lint` passed (0 errors; 96 existing warnings); `npm run typecheck` passed (API, MCP, Web, E2E); API **68 files / 2,004 tests passed**; Web **83 files / 904 tests passed**; MCP **10 files / 92 tests passed**; API and MCP production builds passed; Web production build passed as part of `E2E_WEB_MODE=production npm run test:e2e`, which passed **6/6 Playwright specs** against the compiled build and local test services; `git diff --check` passed.
  - **Not verified:** `actionlint` is not installed locally (the CI workflow itself subsequently passed all four jobs in GitHub Actions on `59d757a`, `cad67dc`, and `c7e5c02`).
- **Latest local verification (mobile navigation & `OverflowMenu` refinements `03edaca`..`a9ad9e0`):**
  - **Commits:** `03edaca` (`style(web): simplify overflow menu triggers` — transparent borderless default, `surface-hover` hover/open states, preserved 40×40px touch target and disabled precedence) and `a9ad9e0` (`fix(web): restore mobile navigation interactions` — added `pointer-events-auto` to `PublicHeader` mobile `<dialog>` so it remains interactive when `<header>` has `pointer-events-none` while scrolled, added background scroll locking with cleanup, and wired `AuthCtaButton` `onClick` dismissal).
  - **Verified in this milestone:** Frontend Vitest (**83/83 test files passed**, **909/909 tests passed**), frontend TypeScript typecheck (`tsc --noEmit`, **passed**), and Playwright mobile navigation E2E (`e2e/landing-mobile-nav.spec.ts`, **1/1 passed** in Chromium touch-enabled mobile viewport).
  - **Pending:** Physical-device mobile browser verification; full production build (`npm run build`) and full multi-spec E2E run (`npm run test:e2e`) were not re-run after `03edaca`..`a9ad9e0`.
- **Previous frontend refinement milestone (`fdd514d`..`415b7fd`):**
  - **Commits:** `fdd514d` (shared design-system tokens, control borders, and row hover behavior), `a1d9a5a` (shared `MobileNavIcon`), `20d04ed` (branded `AppInitScreen`), `afd52c0` (shared responsive `OverflowMenu`), `2cf2dbf` (simplified endpoint and route row actions), `eba3f4d` (refined API key, CORS, and scenario rows), and `415b7fd` (Route Detail mobile header refinements).
  - **Verified in that milestone:** Frontend Vitest (**83/83 test files passed**, **907/907 tests passed**), TypeScript typecheck (**passed**), `PasswordField` accessibility test (**2/2 passed**), and `git diff --check` (**passed**).
- **Previous baseline verification (`59baed9`, pushed on `main`):** `@shadowapi/api` (68 test files, 1,990 tests), `@shadowapi/mcp` (10 test files, 90 tests), `@shadowapi/web` (82 test files, 891 tests), `npm run typecheck`, `npm run build`, and `npm run test:e2e` (2/2 Playwright specs: `auth-lifecycle.spec.ts` and `core-workflow.spec.ts`).
  and `DECISIONS.md` (including ADR-018 through ADR-021 for routing, scenarios, quotas, and CORS).
  Technical validation items remain open:
  host proxy behavior for connection resets, production Neon pooling, and production deployment verification of signed client-IP forwarding (implemented and locally verified under ADR-023).
- **Phase 1:** Core application foundation, local PostgreSQL setup, Drizzle ORM connectivity, and
  migration step 1 (`auth` schema applied to `shadowapi_dev`) and migration step 2 (`public` schema
  applied to `shadowapi_dev`) are complete. CI workflow at `.github/workflows/ci.yml` (`api`, `web`,
  `mcp`, and `e2e` jobs) passed in GitHub Actions run #23 on commit `67960c1`; `actionlint` validation
  and linting/formatting tooling remain outstanding.
- **Phase 2:** Backend authentication integration (Better Auth mounted on Express, session
  middleware, PostgreSQL integration tests), frontend authentication flows (Better Auth client,
  sign-up, sign-in, and protected dashboard with sign-out), the complete application database
  schema (projects, endpoints, routes, scenarios, scenario_conditions, api_keys, endpoint_cors,
  usage_records, request_history) with the cross-schema `projects.owner_id -> auth.user.id` foreign
  key, backend project management CRUD (`POST /api/projects`, `GET /api/projects`,
  `GET /api/projects/:projectId`, `PATCH /api/projects/:projectId`, `DELETE /api/projects/:projectId`)
  with strict session authentication, parameter validation, and user ownership isolation (39 integration tests),
  and backend account deletion cascade (`DELETE /api/account`) with strict session authentication, scoping
  exclusively to `req.user.id`, PostgreSQL foreign-key cascades across all 11 user-dependent tables, and
  immediate session invalidation, verified with 8 integration tests against PostgreSQL. On the frontend,
  Task 30 (design system foundation in `bd08af9`, reusable `Button`/`Input`/`Select`/`Badge`/`Dialog`/`Drawer`
  components in `33c75f7`, `119c0d0`, `b2eb23e`, typed same-origin API client in `9d50ba1`, and
  authenticated `(app)` shell in `afd717b`) and Task 31 (project CRUD mutations in `ProjectProvider` [`136d454`],
  `CreateProjectDialog`/`RenameProjectDialog`/`DeleteProjectDialog`/`EmptyProjectsState` [`97b19cc`],
  shell `ProjectSwitcher` integration [`fed2cba`], and dashboard loading/error/empty/populated states [`bedacc0`])
  are implemented and verified in `happy-dom` tests, `tsc`, and `next build`. Google OAuth end-to-end and
  live browser-to-proxy-to-Express testing remain outstanding.
- **Phase 3:** Backend endpoint creation (`POST /api/projects/:projectId/endpoints`), endpoint listing
  (`GET /api/projects/:projectId/endpoints`), individual endpoint retrieval
  (`GET /api/projects/:projectId/endpoints/:endpointId`), endpoint updating
  (`PATCH /api/projects/:projectId/endpoints/:endpointId`), and endpoint deletion
  (`DELETE /api/projects/:projectId/endpoints/:endpointId`) are implemented and locally verified with 77
  integration tests against PostgreSQL (22 creation tests + 9 listing tests + 10 retrieval tests + 23 update tests + 13 deletion tests).
  Route path normalization utility (`apps/api/src/routes/routes.utils.ts`) is implemented and verified with 45 unit tests.
  Route creation (`POST /api/projects/:projectId/endpoints/:endpointId/routes`) [41 integration tests], route listing
  (`GET /api/projects/:projectId/endpoints/:endpointId/routes`) [15 integration tests], route retrieval
  (`GET /api/projects/:projectId/endpoints/:endpointId/routes/:routeId`) [16 integration tests], route updating
  (`PATCH /api/projects/:projectId/endpoints/:endpointId/routes/:routeId`) [28 integration tests], and route deletion
  (`DELETE /api/projects/:projectId/endpoints/:endpointId/routes/:routeId`) [18 integration tests] are implemented and locally verified
  with 118 integration tests against PostgreSQL. Route management (creation, listing, retrieval, updating, deletion) is complete (118 total route integration tests).
  Scenario listing (`GET /api/projects/:projectId/endpoints/:endpointId/routes/:routeId/scenarios`) [24 integration tests],
  scenario creation (`POST /api/projects/:projectId/endpoints/:endpointId/routes/:routeId/scenarios`) [68 integration tests],
  scenario retrieval (`GET /api/projects/:projectId/endpoints/:endpointId/routes/:routeId/scenarios/:scenarioId`) [25 integration tests],
  scenario updating (`PATCH /api/projects/:projectId/endpoints/:endpointId/routes/:routeId/scenarios/:scenarioId`) [33 integration tests and 32 schema unit tests, including atomic condition collection replacement], and
  scenario deletion (`DELETE /api/projects/:projectId/endpoints/:endpointId/routes/:routeId/scenarios/:scenarioId`) [25 integration tests]
  are implemented in a dedicated module (`apps/api/src/scenarios/`) and locally verified with 207 scenario tests: 175 PostgreSQL integration tests plus 32 schema unit tests.
  Mock route resolution, HTTP method matching, streaming request body parsing, conditional scenario evaluation, artificial response delay, failure simulation, and response dispatch are implemented in `apps/api/src/mock/`
  and locally verified with 43 evaluator unit tests (`mock.evaluator.test.ts`) and 87 integration tests against PostgreSQL (`mock.integration.test.ts`) (130 mock tests). All 10 Phase 3 exit criteria are satisfied.
- **Phase 4:** Atomic monthly quota admission (`apps/api/src/quota/`) is implemented in `quota.service.ts` and verified with 21 tests (10 unit tests in `quota.test.ts` and 11 PostgreSQL integration tests in `quota.integration.test.ts`), handling UTC calendar months, stored `quota_limit` preservation on conflict, zero-quota rejection, and concurrency safety. Quota admission is integrated into public mock serving (`apps/api/src/mock/mock.router.ts`), executing after HTTP method matching and returning HTTP 429 Too Many Requests (`{ error: "Too Many Requests", message: "Monthly request quota exhausted" }`) with HEAD response body suppression, verified with 6 integration tests in Suite 11 of `mock.integration.test.ts`. Best-effort asynchronous metadata-only request history recording (`apps/api/src/history/`) is implemented in `history.service.ts` and verified with 11 tests (6 unit tests in `history.test.ts` and 5 PostgreSQL integration tests in `history.integration.test.ts`), registering monotonic high-resolution timing (`process.hrtime.bigint()`) and dual `finish`/`close` single-invocation response listeners immediately after quota admission, recording metadata only without request/response bodies, query strings, headers, or cookies, and logging database write failures to stderr without blocking or altering responses, verified with 8 integration tests in Suite 12 of `mock.integration.test.ts`. Authenticated request-history retrieval (`GET /api/projects/:projectId/endpoints/:endpointId/history`) is implemented in `history.router.ts` and `history.service.ts`, enforcing Better Auth session authentication, verifying endpoint ownership and parent project membership in a single join query, masking missing or unauthorized resources with generic HTTP 404s (`Project not found`), enforcing strict query validation (limit 1–100 [default 50], offset >= 0, 5 optional filters), deterministic `createdAt DESC, id DESC` tie-breaking, and metadata-only projection (14 fields), verified with 37 PostgreSQL integration tests in `history.router.integration.test.ts`. Seven-day request-history retention cleanup (`apps/api/src/history/history.retention.ts`) is implemented and verified with 18 tests (10 unit tests in `history.retention.test.ts` and 8 PostgreSQL integration tests in `history.retention.integration.test.ts`), executing out-of-band on a background scheduler with bounded batching (500 records per batch, max 10 batches per run), transaction-level advisory locks (`pg_try_advisory_xact_lock`), exact cutoff boundary math, and graceful server shutdown integration in `apps/api/src/shutdown.ts`. Stage 1 of the built-in request tester (`POST /api/test-mock` and `apps/web/src/lib/test-runner.ts`) is implemented, **Task 2A security hardening** (`apps/web/src/app/api/test-mock/route.ts`, `apps/web/src/lib/test-runner.ts`, `apps/web/src/lib/api/test-mock.ts`, and `apps/web/src/lib/api/types.ts`) is **committed in `8fc92e6`**, and **Task 2B (Request Tester UI)** (`apps/web/src/components/shell/Sidebar.tsx`, `apps/web/src/components/dashboard/DashboardOverviewStats.tsx`, `apps/web/src/components/tester/RequestBuilder.tsx`, `apps/web/src/components/tester/ResponseInspector.tsx`, and `apps/web/src/app/(app)/tester/page.tsx`) is **completed and committed in `0611690` on top of `8fc92e6`**: `/tester` provides a responsive two-panel workbench reusing `validateAndBuildTestMockRequest` and `api.testMock.execute()`, supporting `?endpointId=` preselection, repeatable query/header rows, `GET`/`HEAD` body disabling, real `AbortController` cancellation, project-switch stale-response protection, and inspection of all 7 `TestMockOutcome` states without backend/schema changes or invented configured delay values. Authenticated project monthly usage and quota retrieval (`GET /api/projects/:projectId/usage`) is implemented in `apps/api/src/quota/` and `apps/api/src/projects/` (committed in `9fe0897`). Per-endpoint CORS rule management (`POST`, `GET`, `DELETE` under `/api/projects/:projectId/endpoints/:endpointId/cors`) is implemented in `apps/api/src/cors/` (committed in `e614e2c`), verified with 68 dedicated tests. Per-endpoint CORS runtime middleware and mock preflight handling (`/mock`) is implemented in `apps/api/src/mock/mock.router.ts` and `apps/api/src/cors/cors.utils.ts` (Task 4B, committed in `5e0b14b`), verified with 23 PostgreSQL integration tests in Suite 13 of `mock.integration.test.ts` and 43 unit tests in `cors.utils.test.ts`. Per-endpoint API key management (`POST /`, `GET /`, `POST /:apiKeyId/revoke`, `DELETE /:apiKeyId` under `/api/projects/:projectId/endpoints/:endpointId/api-keys`) is implemented in `apps/api/src/api-keys/` (Task 5A, committed in `e03390e`), verified with 53 dedicated tests (13 utils unit tests, 19 schema unit tests, and 21 PostgreSQL integration tests), featuring 256-bit CSPRNG key generation (`sh_live_...`), SHA-256 hash-only storage, display prefixing, one-time raw key disclosure, optional future expiration validation, idempotent revocation, atomic deletion, and multi-tenant isolation. Public mock API key authentication runtime middleware (`apps/api/src/mock/mock.router.ts` and `apps/api/src/api-keys/api-keys.utils.ts`) is implemented (Task 5B, committed in `acc7f2f`), verified with 44 dedicated tests (14 unit tests in `api-keys.utils.test.ts` and 30 integration tests in Suite 14 of `mock.integration.test.ts`), featuring raw HTTP header inspection (`rawHeaders`) preventing duplicate header merging or dropping, single-statement PostgreSQL snapshot evaluation of endpoint protection and credential match, complete public endpoint immunity for zero-key endpoints, strict rejection of missing, invalid, revoked, and expired credentials, revocation precedence over expiration, duplicate header handling (identical accepted, conflicting rejected with 400), cross-endpoint key isolation, pre-route / pre-quota / pre-history execution (zero quota consumed and zero history written on rejection), and CORS header preservation on authentication failures. Backend account deletion cascade (`DELETE /api/account`) is implemented (Task 6, committed in `9bc947e`), verified with 8 dedicated integration tests in `apps/api/src/account/account.integration.test.ts`, featuring strict `req.user.id` scoping, 204 No Content empty responses, atomic deletion cascading across all 11 user-dependent database tables, immediate session invalidation, multi-user isolation, and client-supplied parameter immunity. Subsequent backend hardening commits standardized `{ project }` / `{ endpoint }` response envelopes (`a32feec`), standardized nested-resource 404 messages to `Resource not found` (`Scenario not found` on scenario deletion) with a JSON 404 fallback (`Route not found`) for unknown `/api/*` routes (`c43bfc2`), rejected blank/whitespace-only numeric history query parameters (`3b7af8c`), validated `PORT` at startup (`ffede45`), rejected/filtered the 8 prohibited hop-by-hop/framing response headers plus `Connection`-nominated headers (`8ff95bf`, `d712eaf`), and added pending history-write tracking and draining during graceful shutdown (`34fcaae`). On the frontend, the endpoint detail page includes a read-only, paginated request-history view (`apps/web/src/components/endpoints/RequestHistorySection.tsx`, committed in `c1b5dc9`), **Dashboard Task 1 (Overview Statistics)** (`apps/web/src/components/dashboard/DashboardOverviewStats.tsx` integrated into `apps/web/src/app/(app)/dashboard/page.tsx`, committed in `cdb5fbf`), and **Dashboard Task 2 (Recent Projects + Endpoints Summary)** (`apps/web/src/components/dashboard/RecentProjectsPanel.tsx`, `apps/web/src/components/dashboard/DashboardEndpointsPanel.tsx`, `apps/web/src/app/(app)/dashboard/page.tsx`, `apps/web/src/app/(app)/dashboard/page.test.tsx`, committed in `2f938df`). Task 2B local verification passed with **445 passing frontend tests across 37 test files**, TypeScript typecheck (`tsc -p tsconfig.json`), production build (`next build` including static `/tester`), and `git diff --check`. The Recent Requests dashboard panel (`f12541b`), API Keys UI (`7cebf8e`), CORS UI (`5679bd1`), and Settings / account deletion UI (`cf3a742`) are implemented, unit/component tested, covered by the 6-spec Playwright E2E suite, and deployed; Stage 1A/1B failure-simulation acceptance passed in production on 2026-12-27, while API-key/CORS production probes and `30,000 ms` delay boundary checks remain pending.

## Verified accomplishments

### 1. Requirements, architecture, and planning
- Requirements consolidated into `PRODUCT_BRIEF.md`, with approved requirements distinguished
  from proposed technical choices.
- A phased plan with testable exit criteria documented in `ROADMAP.md`.
- Architecture decisions and proposals recorded in `DECISIONS.md`.
- Point-in-time inspection of vendor documentation for Better Auth, Neon, Render, and Vercel
  (see the Validation log in `DECISIONS.md`).

### 2. Application foundation and database setup
- Monorepo skeleton: npm-workspace monorepo (`apps/web`, `apps/api`), Express 5 + TypeScript API
  with `GET /health`, Next.js 16 App Router frontend, shared TypeScript configuration, root scripts
  (`dev:api`, `dev:web`, `build`, `typecheck`, `test`), and `.gitignore` (`d04dfd3`).
- Local PostgreSQL development environment with a separate test database (`34cd4ab`).
- Database configuration validation: required PostgreSQL URLs, the `_test` name suffix, and a
  local-host allowlist (`localhost`, `127.0.0.1`, `::1`). Remote test databases are refused unless
  `ALLOW_REMOTE_TEST_DATABASE=true` (`23d6753`).
- Connection management: single startup `pg` pool with graceful, bounded shutdown on `SIGINT`/`SIGTERM`
  (`23d6753`).
- Drizzle ORM query layer and Drizzle Kit migration workflow: `auth` schema tables (`user`, `session`,
  `account`, `verification`) defined in `apps/api/src/db/auth-schema.ts` with UUID keys defaulting to
  `pg_catalog.gen_random_uuid()`, timezone-aware timestamps (`timestamptz`), foreign-key cascades, and
  standard Drizzle 0.x relations (`1be4096`).
- Migration step 1 applied: `apps/api/drizzle/0000_wide_enchantress.sql` reviewed and applied to
  `shadowapi_dev`, with tables, indexes, constraints, and cascades confirmed in PostgreSQL (`1be4096`).
- Migration step 2 applied: `apps/api/src/db/app-schema.ts` defines all nine application tables in the
  `public` schema (`projects`, `endpoints`, `routes`, `scenarios`, `scenario_conditions`, `api_keys`,
  `endpoint_cors`, `usage_records`, `request_history`) and the cross-schema foreign key referencing
  `auth.user.id` (`ON DELETE cascade`). Migration `apps/api/drizzle/0001_loving_harry_osborn.sql` was
  reviewed and applied to `shadowapi_dev`. All 9 tables, 12 foreign keys, unique constraints, partial unique
  index (`scenarios_route_default_idx`), 17 check constraints, and 11 supporting indexes were confirmed in
  PostgreSQL. Re-exported via `apps/api/src/db/schema.ts`.

### 3. Backend authentication (Express + Better Auth + PostgreSQL)
- **Configuration & factory:** `apps/api/src/auth/config.ts` validates `BETTER_AUTH_URL`,
  `BETTER_AUTH_SECRET`, and optional Google credentials (`c8c3741`). `apps/api/src/auth/auth.ts`
  implements `createAuth(db, config)` using dependency injection and Better Auth 1.7.15 with the Drizzle
  adapter (`1be4096`).
- **Express HTTP mounting:** `createApp` in `apps/api/src/app.ts` mounts Better Auth on
  `/api/auth/*splat` via `toNodeHandler(options.auth)` ahead of any body-parsing middleware, preserving
  the raw request stream (`8191500`).
- **Session middleware:** `requireAuth` in `apps/api/src/auth/middleware.ts` extracts incoming headers
  via `fromNodeHeaders`, validates sessions with `auth.api.getSession`, attaches `req.user` and
  `req.session`, and rejects missing or invalid sessions with HTTP 401 (`be14469`).
- **PostgreSQL integration tests:** `apps/api/src/auth/auth.integration.test.ts` executes 13 integration
  tests against the local PostgreSQL test database (`994c768`, `e733d01`), verifying:
  1. Registration (`POST /api/auth/sign-up/email`) issues session token and cookie.
  2. User and hashed account records persist in PostgreSQL.
  3. Active session record persists in PostgreSQL immediately after registration (automatic sign-in).
  4. Session retrieval via `GET /api/auth/get-session` returns user and session from registration cookie.
  5. Protected endpoint access using registration cookie succeeds.
  6. Separate sign-in (`POST /api/auth/sign-in/email`) issues distinct session token.
  7. Second session record persists in PostgreSQL.
  8. Session retrieval via `GET /api/auth/get-session` returns user and session from sign-in cookie.
  9. Protected endpoint access using sign-in cookie succeeds.
  10. Rejection of unauthenticated requests (HTTP 401).
  11. Rejection of invalid session cookies (HTTP 401).
  12. Sign-out (`POST /api/auth/sign-out`) invalidates the session.
  13. Rejection of invalidated session cookies (HTTP 401).
  Cleanup verifies cascading deletion of accounts and sessions when the user is deleted.

### 4. Frontend authentication (Next.js + Better Auth Client)
- **Same-origin proxy route:** `apps/web/src/app/api/auth/[...path]/route.ts` (core in
  `apps/web/src/lib/auth-proxy.ts`) forwards `GET`, `POST`, and `OPTIONS` to the server-only
  `API_BASE_URL` origin, preserving path, query, separate `Set-Cookie` headers, and an explicit request
  header allowlist, with 64 KiB body buffering (`ada3db7`).
- **Shared Better Auth client:** `apps/web/src/lib/auth-client.ts` initializes `createAuthClient()`
  without explicit `baseURL` so requests target the same-origin `/api/auth/*` proxy route (`5c3ab11`).
- **Sign-up page:** `apps/web/src/app/sign-up/page.tsx` provides accessible name, email, and password
  fields, client-side trimming, error handling, loading state, duplicate submission prevention, and
  redirects to `/dashboard` upon successful registration (`5c3ab11`).
- **Sign-in page:** `apps/web/src/app/sign-in/page.tsx` provides email and password inputs, validation,
  error handling, loading state, duplicate submission prevention, link to `/sign-up`, and redirects to
  `/dashboard` upon successful sign-in (`05d567a`).
- **Protected dashboard:** `apps/web/src/app/dashboard/page.tsx` verifies session state with
  `useSession()`, shows loading status, redirects unauthenticated users to `/sign-in` without flashing
  protected content, displays user account overview, and provides a sign-out action protected by a
  synchronous `useRef` lock and loading state, redirecting to `/sign-in` upon sign-out (`a130a92`).

### 5. Backend project management (Express + Drizzle + PostgreSQL)
- **Project CRUD router:** `createProjectsRouter` in `apps/api/src/projects/projects.router.ts` mounted
  on `/api/projects` in `apps/api/src/app.ts`, protected by `requireAuth` session middleware.
  Implements five operations with strict user ownership isolation derived exclusively from `req.user.id`:
  1. `POST /api/projects`: creates user-owned project with Zod-validated name (trimmed, 1–100 chars,
     strict object rejecting unexpected properties such as `ownerId`), returning HTTP 201 (`94c12b9`).
  2. `GET /api/projects`: returns `{ projects: [...] }` containing all projects owned by the authenticated
     user, ordered deterministically by `createdAt DESC, id DESC`, returning HTTP 200 (`7229d1a`).
  3. `GET /api/projects/:projectId`: validates UUID path parameter via `projectParamsSchema`, filters by
     project ID and owner ID, returning `{ project: ... }` (HTTP 200; originally unwrapped in `8f2f177` and standardized to `{ project }` in `a32feec`) or HTTP 404 for nonexistent/foreign projects.
  4. `PATCH /api/projects/:projectId`: validates UUID parameter and update body (trimmed, 1–100 chars, strict object),
     updates name and advances `updatedAt: new Date()` in an atomic statement, returning `{ project: ... }` (HTTP 200; originally unwrapped in `daa73bc` and standardized to `{ project }` in `a32feec`)
     or HTTP 404.
  5. `DELETE /api/projects/:projectId`: validates UUID parameter, executes single atomic delete filtered by project ID
     and owner ID returning deleted ID, returning HTTP 204 No Content with empty body, or HTTP 404 (`beb186c`).
- **PostgreSQL integration tests:** `apps/api/src/projects/projects.integration.test.ts` executes 39 integration
  tests against the local PostgreSQL test database, verifying unauthenticated rejection (401), invalid session rejection (401),
  malformed UUID parameter rejection (400), body validation and whitespace trimming (400 / 200), cross-tenant ownership
  isolation across GET, PATCH, and DELETE (404), empty 204 response on deletion, database removal, subsequent 404s, and
  complete cascading deletion across all 8 dependent application tables (`endpoints`, `routes`, `scenarios`,
  `scenario_conditions`, `api_keys`, `endpoint_cors`, `usage_records`, `request_history`).

### 6. Backend endpoint management (Express + Drizzle + PostgreSQL)
- **Endpoint creation operation:** `createEndpointsRouter` in `apps/api/src/endpoints/endpoints.router.ts` mounted
  on `/api/projects/:projectId/endpoints` in `apps/api/src/app.ts`, protected by `requireAuth` session middleware. Implements:
  1. `POST /api/projects/:projectId/endpoints`: validates `:projectId` as a UUID (`endpointProjectParamsSchema`) and `name`
     (trimmed, 3–50 characters, strict object rejecting additional or server-managed properties such as `id`, `projectId`,
     `publicId`, `isEnabled`, `createdAt`, `updatedAt`, `ownerId`) via `createEndpointSchema`.
  2. **Ownership & concurrency:** executes a short Drizzle transaction selecting the parent project with
     `id = projectId AND owner_id = userId` using a PostgreSQL `FOR KEY SHARE` row-level lock. Nonexistent and
     foreign-owned projects produce identical HTTP 404 responses (`{ error: "Not Found", message: "Project not found" }`).
  3. **Server-generated public ID:** backend generates `ep_` followed by 16 cryptographically random bytes encoded as Base64URL.
  4. **Collision handling:** bounded retry loop (up to 3 total attempts) detecting PostgreSQL SQLSTATE `23505` specifically
     for constraint `endpoints_public_id_unique` through driver `cause`, regenerating a fresh ID on collision. Unrelated
     database errors and collision exhaustion are forwarded immediately to Express error handling (HTTP 500).
  5. **Injectable public ID generator:** supports dependency injection in router factory (`EndpointsRouterOptions.generatePublicId`)
     for deterministic collision testing.
  6. Returns HTTP 201 with the complete inserted endpoint entity (`id`, `projectId`, `name`, `publicId`, `isEnabled: true`, `createdAt`, `updatedAt`).
- **Endpoint listing operation:**
  1. `GET /api/projects/:projectId/endpoints`: validates `:projectId` as a UUID (`endpointProjectParamsSchema`).
  2. **Ownership verification:** selects parent project with `id = projectId AND owner_id = userId`. Nonexistent and
     foreign-owned projects produce identical HTTP 404 responses (`{ error: "Not Found", message: "Project not found" }`).
  3. **Query scoping & projection:** queries `endpoints` scoped strictly to `projectId = projectId`, projecting exactly the seven
     required fields: `id`, `projectId`, `name`, `publicId`, `isEnabled`, `createdAt`, `updatedAt`.
  4. **Deterministic ordering:** orders results by `createdAt DESC`, then `id DESC` (`orderBy(desc(endpoints.createdAt), desc(endpoints.id))`).
  5. **Empty collections & pagination:** returns HTTP 200 with `{ endpoints: [], pagination: { limit: 50, offset: 0, total: 0, hasMore: false } }` when the project has zero endpoints. Accepts `limit` (1–100, default 50) and `offset` (0–1,000,000, default 0) and adds a `pagination` block.
- **Endpoint retrieval operation:**
  1. `GET /api/projects/:projectId/endpoints/:endpointId`: validates both `:projectId` and `:endpointId` as UUIDs (`endpointParamsSchema`).
  2. **Ownership verification & query scoping:** joins `endpoints` and `projects` (`endpoints.projectId = projects.id`) scoped by
     `endpoints.id = endpointId AND endpoints.projectId = projectId AND projects.ownerId = userId`. Access is never authorized on endpoint ID alone.
  3. **Not-found masking:** nonexistent projects, foreign-owned projects, nonexistent endpoints, and cross-project endpoints all produce
     the identical generic HTTP 404 response (`{ error: "Not Found", message: "Project not found" }`), leaking no existence information.
  4. **Projection & response:** returns HTTP 200 with `{ "endpoint": { ... } }`, explicitly projecting the seven required fields:
     `id`, `projectId`, `name`, `publicId`, `isEnabled`, `createdAt`, `updatedAt`.
- **Endpoint update operation:**
  1. `PATCH /api/projects/:projectId/endpoints/:endpointId`: validates both `:projectId` and `:endpointId` as UUIDs (`endpointParamsSchema`).
  2. **Request body validation:** strictly validates update body via `updateEndpointSchema` (requiring at least one supported field: optional trimmed `name` 3–50 chars, optional boolean `isEnabled`; rejecting empty objects, nulls, incorrect types, and server-managed or unknown properties).
  3. **Atomic ownership-scoped update:** executes a single PostgreSQL update query modifying `name` (if provided), `isEnabled` (if provided), and advancing `updatedAt: new Date()` in an atomic operation where `endpoints.id = endpointId AND endpoints.projectId = projectId AND endpoints.projectId IN (SELECT id FROM projects WHERE id = projectId AND owner_id = userId)`. Access is never authorized on endpoint ID alone.
  4. **Not-found masking:** nonexistent projects, foreign-owned projects, nonexistent endpoints, and cross-project endpoints all produce the identical generic HTTP 404 response (`{ error: "Not Found", message: "Project not found" }`), leaking no existence information.
  5. **Projection & response:** returns HTTP 200 with `{ "endpoint": { ... } }`, explicitly projecting the seven required fields: `id`, `projectId`, `name`, `publicId`, `isEnabled`, `createdAt`, `updatedAt`.
- **Endpoint deletion operation:**
  1. `DELETE /api/projects/:projectId/endpoints/:endpointId`: validates both `:projectId` and `:endpointId` as UUIDs (`endpointParamsSchema`).
  2. **Authentication & authorization:** requires an authenticated session (`req.user.id`).
  3. **Atomic ownership-scoped deletion:** executes a single atomic PostgreSQL delete query scoped by endpoint ID, project ID, and an owner ID subquery (`endpoints.id = endpointId AND endpoints.projectId = projectId AND endpoints.projectId IN (SELECT id FROM projects WHERE id = projectId AND owner_id = userId)`). Access is never authorized on endpoint ID alone.
  4. **Success response:** returns HTTP 204 No Content with an empty body (`res.status(204).end()`).
  5. **Not-found masking:** nonexistent projects, foreign-owned projects, nonexistent endpoints, and cross-project endpoints all produce the identical generic HTTP 404 response (`{ error: "Not Found", message: "Project not found" }`), leaking no existence information.
  6. **Cascade behavior:** PostgreSQL `ON DELETE CASCADE` automatically removes all endpoint-owned routes, scenarios, scenario conditions, API keys, CORS configurations, and request history.
  7. **Preservation:** sibling endpoints and project-level usage records are preserved intact upon endpoint deletion.
  8. **No schema changes:** relies entirely on the existing database schema, requiring no migrations or dependencies.
- **PostgreSQL integration tests:** `apps/api/src/endpoints/endpoints.integration.test.ts` executes 77 integration
  tests (22 creation tests + 9 listing tests + 10 retrieval tests + 23 update tests + 13 deletion tests) against the local PostgreSQL test database, verifying:
  - Authentication rejection (401 for missing session and invalid token across POST, GET list, GET individual, PATCH, and DELETE).
  - Project ownership isolation (400 for malformed UUID, 404 for nonexistent project, identical 404 for foreign-owned project,
    verifying 0 records inserted on creation, empty/isolated on listing, masked 404 on retrieval, update, and delete, and database persistence on rejected delete requests).
  - Validation rules (missing, empty, whitespace-only, non-string, <3 chars, >50 chars, exact 50 chars, trimmed whitespace,
    extra properties rejected on POST; malformed UUID rejected on GET list; invalid project or endpoint UUID rejected on GET individual, PATCH, and DELETE;
    empty object, short name, long name, non-string name, non-boolean isEnabled, and extra properties rejected on PATCH).
  - Successful creation (201, UUID id, `ep_` format, `isEnabled: true`, timestamps, DB record matches, no auto-created routes or scenarios, distinct public IDs).
  - Collision handling (genuine 23505 detection helper, retry success on second attempt after collision, 500 error forwarding on 3 collisions exhausted, non-retry of unrelated errors).
  - Concurrency and PostgreSQL row locking: observable synchronization using `pg_stat_activity`, `wait_event_type = 'Lock'`, and `pg_blocking_pids()` verifying:
    1. Creation holding `FOR KEY SHARE` blocks concurrent project deletion until commit, cascading deletion cleanly with 0 orphaned endpoints.
    2. Uncommitted project deletion holding exclusive lock blocks creation route's `SELECT ... FOR KEY SHARE`; upon deletion commit, creation unblocks and returns HTTP 404 with 0 records inserted. Both tests await pending operations settling before releasing connections.
  - Endpoint listing retrieval (9 tests):
    1. Unauthenticated request rejected with HTTP 401.
    2. Invalid session token rejected with HTTP 401.
    3. Malformed project UUID rejected with HTTP 400 and validation issues.
    4. Nonexistent project returns HTTP 404 ("Project not found").
    5. Foreign-owned project returns identical HTTP 404 ("Project not found").
    6. Empty endpoint collection returns HTTP 200 with `{ endpoints: [] }`.
    7. Multiple endpoints belonging to the project are listed successfully with length 3 and exact seven fields verified (`id`, `projectId`, `name`, `publicId`, `isEnabled`, `createdAt`, `updatedAt`).
    8. Exclusion: endpoints belonging to other projects of the same user or other users are strictly excluded.
    9. Deterministic ordering: verifies results are strictly ordered by `createdAt DESC`, then `id DESC` across timestamps and timestamp ties.
  - Endpoint individual retrieval (10 tests):
    1. Unauthenticated request rejected with HTTP 401.
    2. Invalid session token rejected with HTTP 401.
    3. Invalid project UUID rejected with HTTP 400 ("Invalid project ID format").
    4. Invalid endpoint UUID rejected with HTTP 400 ("Invalid endpoint ID format").
    5. Nonexistent project returns HTTP 404 ("Project not found").
    6. Foreign-owned project returns identical HTTP 404 ("Project not found").
    7. Nonexistent endpoint returns HTTP 404 ("Project not found").
    8. Endpoint belonging to another project of the same user returns HTTP 404 ("Project not found").
    9. Endpoint belonging to another user's project returns HTTP 404 ("Project not found").
    10. Successful retrieval returns HTTP 200 with `{ endpoint: { ... } }` projecting exactly the seven required fields.
  - Endpoint updating (23 tests):
    1. Unauthenticated request rejected with HTTP 401.
    2. Invalid session token rejected with HTTP 401.
    3. Invalid project UUID rejected with HTTP 400 ("Invalid project ID format").
    4. Invalid endpoint UUID rejected with HTTP 400 ("Invalid endpoint ID format").
    5. Empty object payload rejected with HTTP 400 ("At least one field (name or isEnabled) must be provided").
    6. Endpoint name shorter than 3 characters rejected with HTTP 400 ("Endpoint name must be at least 3 characters").
    7. Endpoint name longer than 50 characters rejected with HTTP 400 ("Endpoint name must be at most 50 characters").
    8. Explicitly empty endpoint name `{ "name": "" }` rejected with HTTP 400 ("Endpoint name must be at least 3 characters").
    9. Endpoint name that is empty or whitespace-only rejected with HTTP 400 ("Endpoint name must be at least 3 characters").
    10. Non-string endpoint name rejected with HTTP 400 ("Endpoint name must be a string").
    11. Non-boolean isEnabled rejected with HTTP 400 ("isEnabled must be a boolean").
    12. Unexpected or server-managed properties rejected with HTTP 400.
    13. Nonexistent project returns HTTP 404 ("Project not found").
    14. Foreign-owned project returns identical HTTP 404 ("Project not found").
    15. Nonexistent endpoint returns HTTP 404 ("Project not found").
    16. Endpoint belonging to another project of the same user returns HTTP 404 ("Project not found").
    17. Endpoint belonging to another user's project returns HTTP 404 ("Project not found").
    18. Name-only update succeeds while preserving `isEnabled`, `publicId`, `createdAt`, and projecting exact 7 fields.
    19. Disabling an enabled endpoint (`isEnabled: false`) succeeds and persists in PostgreSQL.
    20. Re-enabling a disabled endpoint (`isEnabled: true`) succeeds and persists in PostgreSQL.
    21. Simultaneous update of both `name` and `isEnabled` succeeds and persists in PostgreSQL.
    22. Unchanged values advance `updatedAt` timestamp in PostgreSQL, and response matches database timestamp.
    23. Sibling endpoints in same project and endpoints in other projects/users remain untouched.
  - Endpoint deletion (13 tests):
    1. Unauthenticated request rejected with HTTP 401.
    2. Invalid session token rejected with HTTP 401.
    3. Invalid project UUID rejected with HTTP 400 ("Invalid project ID format").
    4. Invalid endpoint UUID rejected with HTTP 400 ("Invalid endpoint ID format").
    5. Nonexistent project returns generic HTTP 404 ("Project not found") and preserves endpoint in PostgreSQL.
    6. Foreign-owned project returns identical generic HTTP 404 ("Project not found") and preserves endpoint in PostgreSQL.
    7. Nonexistent endpoint returns generic HTTP 404 ("Project not found").
    8. Endpoint belonging to another project of the same user returns generic HTTP 404 ("Project not found") and preserves endpoint in PostgreSQL.
    9. Endpoint belonging to another user's project returns generic HTTP 404 ("Project not found") and preserves endpoint in PostgreSQL.
    10. Owner deletes endpoint, returning HTTP 204 with empty body, and removes endpoint from PostgreSQL.
    11. Subsequent GET, PATCH, and DELETE requests for the deleted endpoint return generic HTTP 404 ("Project not found").
    12. Excludes deleted endpoint from endpoint collection listing while preserving sibling endpoints.
    13. Cascades deletion across routes, scenarios, conditions, API keys, CORS, and request history, while preserving sibling endpoints and project usage records.

### 7. Backend route management (Express + Drizzle + PostgreSQL)

- **Route path normalization utility (`apps/api/src/routes/routes.utils.ts`):**
  1. **ADR-019 path semantics:** pure normalization utility executing before route persistence.
  2. **Structure:** requires the incoming path to have a leading `/` (rejecting paths without one), collapses repeated slashes (`///` -> `/`), and removes trailing slashes while preserving root `/` (`/users/` -> `/users`, `/` -> `/`).
  3. **Query string handling:** strips query strings cleanly before segment validation (`/users?filter=admin` -> `/users`). Malformed query-string encodings do not prevent valid path normalization.
  4. **Segment-by-segment percent-encoding validation:** decodes each segment individually to validate byte sequences without mutating path structure or encoded slash boundaries (`%2F` and `%2f` remain `%2F` uppercase).
  5. **Hex normalization:** normalizes all valid percent-encoding hex pairs to uppercase (`%c3%a9` -> `%C3%A9`).
  6. **Rejection:** throws `RoutePathError` on malformed percent sequences (`%ZZ`, truncated `%`), null bytes (`%00`), and control characters (ASCII 0x00–0x1F, 0x7F).
  7. **Unit tests:** 45 tests in `apps/api/src/routes/routes.utils.test.ts`.
- **Route creation operation:**
  1. `POST /api/projects/:projectId/endpoints/:endpointId/routes`: validates both `:projectId` and `:endpointId` as UUIDs (`routeParamsSchema`).
  2. **Authentication & authorization:** requires an authenticated session (`req.user.id`).
  3. **Request body validation:** strictly validates request body via `createRouteSchema` using `z.strictObject`, accepting only `method` (uppercase, one of `GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `HEAD`, `OPTIONS`) and `path` (normalized via `normalizeRoutePath()`). Client-supplied `isEnabled`, server-managed fields, nulls, invalid types, and any unrecognized properties are strictly rejected.
  4. **Atomic parent row locking:** executes a single database transaction acquiring `FOR KEY SHARE` lock joining `endpoints` and `projects` scoped by endpoint ID, project ID, and owner ID (`endpoints.id = endpointId AND endpoints.projectId = projectId AND projects.ownerId = userId`).
  5. **Transactional default scenario creation:** within the same transaction, inserts the route (`isEnabled: true`) and its default scenario (`name: "success"`, `isDefault: true`, `priority: null`, `statusCode: 200`, `responseBody: null`, `responseHeaders: null`, `delayMs: 0`, `failureType: null`).
  6. **Duplicate route handling:** catches PostgreSQL unique constraint violation (`23505`) on `routes_endpoint_method_path_unique` and returns HTTP 409 Conflict (`{ error: "Conflict", message: "Route already exists for this method and path" }`).
  7. **Not-found masking:** nonexistent projects, foreign-owned projects, nonexistent endpoints, and cross-project endpoints return the identical generic HTTP 404 response (`{ error: "Not Found", message: "Project not found" }`), leaking no existence information.
  8. **Projection & response:** returns HTTP 201 Created with `{ "route": { ... } }`, explicitly projecting the seven required fields: `id`, `endpointId`, `method`, `path`, `isEnabled`, `createdAt`, `updatedAt`.
  9. **No schema changes:** relies entirely on the existing database schema, requiring no migrations or dependencies.
- **Route listing operation:**
  1. `GET /api/projects/:projectId/endpoints/:endpointId/routes`: validates both `:projectId` and `:endpointId` as UUIDs (`routeParamsSchema`).
  2. **Authentication & authorization:** requires an authenticated session (`req.user.id`).
  3. **Parent resource ownership verification:** executes an `INNER JOIN` between `endpoints` and `projects` (`endpoints.id = endpointId AND endpoints.projectId = projectId AND projects.ownerId = userId`). Access is never authorized on endpoint ID alone.
  4. **Not-found masking:** nonexistent projects, foreign-owned projects, nonexistent endpoints, and cross-project endpoints return the identical generic HTTP 404 response (`{ error: "Not Found", message: "Project not found" }`), leaking no existence information.
  5. **Read-only execution:** performs two standard queries without transactions or row locks, operating safely under default Read Committed snapshot isolation.
  6. **Empty collection handling:** returns HTTP 200 with `{ "routes": [] }` for an existing endpoint with no routes.
  7. **Deterministic ordering:** orders results by `createdAt DESC, id DESC` across timestamps and timestamp ties.
  8. **Projection & response:** returns HTTP 200 with `{ "routes": [ ... ] }`, explicitly projecting the seven required fields: `id`, `endpointId`, `method`, `path`, `isEnabled`, `createdAt`, `updatedAt`.
  9. **Cross-resource isolation:** strictly excludes routes belonging to sibling endpoints, other projects of the same user, or other users.
  10. **No schema changes:** relies entirely on the existing database schema, requiring no migrations or dependencies.
- **Route retrieval operation:**
  1. `GET /api/projects/:projectId/endpoints/:endpointId/routes/:routeId`: validates `:projectId`, `:endpointId`, and `:routeId` as UUIDs (`singleRouteParamsSchema`).
  2. **Authentication & authorization:** requires an authenticated session (`req.user.id`).
  3. **Parent-child resource & ownership verification:** executes a single Drizzle query joining `routes → endpoints → projects` (`routes.id = routeId AND routes.endpointId = endpointId AND endpoints.projectId = projectId AND projects.ownerId = userId`). Access is never authorized on route ID or endpoint ID alone.
  4. **Not-found masking:** nonexistent projects, foreign-owned projects, nonexistent endpoints, cross-project endpoints, nonexistent routes, cross-endpoint routes, cross-project routes, and foreign-owned routes return the identical generic HTTP 404 response (`{ error: "Not Found", message: "Project not found" }`), leaking no existence information.
  5. **Read-only execution:** performs a single standard query without transactions or row locks, operating safely under default Read Committed snapshot isolation.
  6. **Projection & response:** returns HTTP 200 with `{ "route": { ... } }`, explicitly projecting the seven required fields: `id`, `endpointId`, `method`, `path`, `isEnabled`, `createdAt`, `updatedAt`.
  7. **No schema changes:** relies entirely on the existing database schema, requiring no migrations or dependencies.
- **Route updating operation:**
  1. `PATCH /api/projects/:projectId/endpoints/:endpointId/routes/:routeId`: validates `:projectId`, `:endpointId`, and `:routeId` as UUIDs (`singleRouteParamsSchema`).
  2. **Authentication & authorization:** requires an authenticated session (`req.user.id`).
  3. **Request body validation:** strictly validates request body via `updateRouteSchema` using `z.strictObject`, accepting optional `method` (one of the 7 supported HTTP verbs), optional `path` (normalized via `normalizeRoutePath()`), and optional `isEnabled` (boolean). Requires at least one supported field; empty bodies, unknown properties, and server-managed fields (`id`, `endpointId`, `createdAt`, `updatedAt`) are strictly rejected.
  4. **Single-statement atomic execution:** executes a single atomic PostgreSQL UPDATE statement scoped by route ID, endpoint ID, and a parent project ownership subquery (`inArray(routes.endpointId, endpointOwnerSubquery)`), avoiding separate authorization queries.
  5. **Not-found masking:** nonexistent projects, foreign-owned projects, nonexistent endpoints, cross-project endpoints, nonexistent routes, cross-endpoint routes, cross-project routes, and foreign-owned routes return the identical generic HTTP 404 response (`{ error: "Not Found", message: "Project not found" }`), leaking no existence information.
  6. **Duplicate route conflict handling:** catches PostgreSQL unique constraint violation (`23505`) on `routes_endpoint_method_path_unique` via `isRouteUniqueViolation()` and returns HTTP 409 Conflict (`{ error: "Conflict", message: "Route already exists for this method and path" }`). Self-updates to identical method/path and updates matching routes under different endpoints succeed without conflict.
  7. **Monotonic timestamp advancement:** guarantees strictly advancing `updatedAt` on every accepted update (including no-op updates and rapid consecutive requests) using PostgreSQL-side `GREATEST(clock_timestamp(), routes.updated_at + interval '1 millisecond')`.
  8. **Immutability & scenario preservation:** `id`, `endpointId`, and `createdAt` remain strictly immutable; all child scenarios remain attached and intact.
  9. **Projection & response:** returns HTTP 200 with `{ "route": { ... } }`, explicitly projecting the seven required fields: `id`, `endpointId`, `method`, `path`, `isEnabled`, `createdAt`, `updatedAt`.
  10. **No schema changes:** relies entirely on the existing database schema, requiring no migrations or dependencies.
- **Route deletion operation:**
  1. `DELETE /api/projects/:projectId/endpoints/:endpointId/routes/:routeId`: validates `:projectId`, `:endpointId`, and `:routeId` as UUIDs (`singleRouteParamsSchema`).
  2. **Authentication & authorization:** requires an authenticated session (`req.user.id`).
  3. **Single-statement atomic execution:** executes a single atomic PostgreSQL DELETE statement scoped by route ID, endpoint ID, and a parent project ownership subquery (`inArray(routes.endpointId, endpointOwnerSubquery)`), avoiding separate authorization queries.
  4. **Not-found masking:** nonexistent projects, foreign-owned projects, nonexistent endpoints, cross-project endpoints, nonexistent routes, cross-endpoint routes, cross-project routes, and foreign-owned routes return the identical generic HTTP 404 response (`{ error: "Not Found", message: "Project not found" }`), leaking no existence information.
  5. **Cascading deletion:** relies on PostgreSQL foreign keys to automatically cascade-delete attached child scenarios and scenario conditions (`ON DELETE CASCADE`).
  6. **Request-history retention:** preserves historical `request_history` records by setting `route_id` and `scenario_id` to `NULL` (`ON DELETE SET NULL`) while leaving all logging metadata and execution metrics intact.
  7. **Resource preservation:** sibling routes under the same endpoint, sibling endpoints under the same project, and project-level usage records remain completely unaffected.
  8. **Response:** returns HTTP 204 No Content with an empty response body on success.
  9. **No schema changes:** relies entirely on the existing database schema, requiring no migrations, dependencies, manual child deletion, or unnecessary transactions.
- **PostgreSQL integration tests:** `apps/api/src/routes/routes.integration.test.ts` executes 118 integration tests against the local PostgreSQL test database (41 creation tests + 15 listing tests + 16 retrieval tests + 28 updating tests + 18 deletion tests), verifying:
  - **Route creation (41 tests):**
    - Authentication rejection (HTTP 401 for missing session and invalid session cookie).
    - Parameter validation (HTTP 400 for malformed project UUID and malformed endpoint UUID).
    - Authorization & scoping isolation (generic HTTP 404 for nonexistent project, nonexistent endpoint, foreign project, cross-user endpoint, and cross-project endpoint, verifying 0 records inserted).
    - Request validation (HTTP 400 for unsupported HTTP methods, lowercase method, missing method, missing path, non-string path, malformed percent-encoding, encoded control characters, missing leading slash, client-supplied `isEnabled`, server-managed fields, and unknown extra properties).
    - Successful creation & normalization (HTTP 201 Created with `{ "route": { ... } }`, UUID id, correct endpointId, uppercase method, path normalization collapsing repeated slashes and stripping trailing slashes, query string stripping, encoded slash preservation, root `/` preservation, default `isEnabled: true`, timestamps, and database record verification).
    - Default scenario creation (atomically creates exactly one default scenario with `name: "success"`, `isDefault: true`, `priority: null`, `statusCode: 200`, `responseBody: null`, `responseHeaders: null`, `delayMs: 0`, and `failureType: null`).
    - Duplicate route handling (HTTP 409 Conflict on duplicate method and path within the same endpoint; normalized duplicate path detection; distinct methods allowed on same path; distinct endpoints allowed on same method and path; constraint error helper verification).
    - Transaction atomicity rollback (intentional default scenario insertion failure verifies complete transaction rollback with 0 route and scenario records persisted).
    - Concurrency and PostgreSQL row locking (observable synchronization with `pg_stat_activity` verifying route creation with `FOR KEY SHARE` row locks blocks or cleanly synchronizes with concurrent parent project and endpoint deletion).
  - **Route listing (15 tests):**
    - Authentication rejection (HTTP 401 for missing session and invalid session token).
    - Parameter validation (HTTP 400 for malformed project UUID and malformed endpoint UUID).
    - Ownership isolation and not-found masking (generic HTTP 404 `Project not found` for nonexistent project, foreign-owned project, nonexistent endpoint, cross-project endpoint of same user, and foreign user endpoint).
    - Empty collection retrieval (HTTP 200 with `{ "routes": [] }` for an existing endpoint with no routes).
    - Collection retrieval (HTTP 200 with array of multiple routes belonging to the endpoint).
    - Projection and field types (explicitly verifies exact seven permitted fields: `id`, `endpointId`, `method`, `path`, `isEnabled`, `createdAt`, `updatedAt` with expected property types).
    - Deterministic ordering and tie-breaking (verifies results ordered by `createdAt DESC`, with `id DESC` breaking timestamp ties).
    - Cross-resource exclusion (verifies routes belonging to sibling endpoints, foreign-user endpoints, and other projects of the same user are strictly excluded).
  - **Route retrieval (16 tests):**
    - Successful retrieval (HTTP 200 returning route object matching persisted database values).
    - Authentication rejection (HTTP 401 for missing session and invalid session token).
    - Parameter validation (HTTP 400 for malformed project UUID, malformed endpoint UUID, and malformed route UUID).
    - Resource scoping and isolation (generic HTTP 404 `Project not found` for nonexistent project, foreign-owned project, nonexistent endpoint, endpoint belonging to another project, nonexistent route, route belonging to another endpoint, route belonging to another project, and route owned by another user).
    - Exact seven-field projection and data types (`id`, `endpointId`, `method`, `path`, `isEnabled`, `createdAt`, `updatedAt`, with internal/scenario fields strictly omitted).
    - Read-only database verification (asserting route and scenario records and timestamps remain strictly unmodified in PostgreSQL before and after retrieval).
  - **Route updating (28 tests):**
    - Authentication rejection (HTTP 401 for missing session and invalid session token).
    - Parameter validation (HTTP 400 for malformed project UUID, malformed endpoint UUID, and malformed route UUID).
    - Request body validation (HTTP 400 for empty JSON body, no supported update fields, unknown/extraneous properties, server-managed/immutable properties `id`, `endpointId`, `createdAt`, `updatedAt`).
    - Value validation (HTTP 400 for invalid/lowercase HTTP method, non-boolean `isEnabled`, missing leading slash, empty path, malformed percent-encoding).
    - Database preservation after failed validation (verifying route record and timestamps remain unmodified).
    - Resource scoping & generic 404 masking (generic HTTP 404 `Project not found` for nonexistent project, foreign-owned project, nonexistent endpoint, cross-project endpoint, foreign-owned endpoint, nonexistent route, sibling endpoint route, cross-project route, and foreign-owned route).
    - Successful updates (toggling `isEnabled` true/false, updating `path` with automatic slash collapsing, trailing slash stripping, and percent-encoding hex normalization to uppercase, updating `method`, and simultaneous three-field update).
    - Exact response projection and field types (`id`, `endpointId`, `method`, `path`, `isEnabled`, `createdAt`, `updatedAt`, with server/internal fields strictly omitted).
    - Timestamp advancement and scenario preservation (asserting `updatedAt` advances, `createdAt` and `id` remain immutable, and default scenario values remain intact).
    - Strictly advancing `updatedAt` without delay (asserting monotonic `updatedAt.getTime()` advancement across no-op updates and rapid back-to-back updates without artificial delay).
    - Duplicate route conflict handling (HTTP 409 Conflict on collision within the same endpoint; self-update to identical method/path permitted without false conflict; identical method/path permitted across different endpoints).
  - **Route deletion (18 tests):**
    - Authentication rejection (HTTP 401 for missing session and invalid session token).
    - Parameter validation (HTTP 400 for malformed project UUID, malformed endpoint UUID, and malformed route UUID).
    - Ownership isolation and not-found masking (generic HTTP 404 `Project not found` for nonexistent project, foreign-owned project, nonexistent endpoint, endpoint belonging to another project, nonexistent route, route belonging to a sibling endpoint, route belonging to another project, and route owned by another user).
    - Successful deletion & idempotency (HTTP 204 No Content with empty body and verification that route row is removed from PostgreSQL; generic HTTP 404 on repeated deletion of the same route).
    - Post-deletion accessibility (verifying deleted route is no longer retrievable via GET, no longer updatable via PATCH, and is excluded from endpoint route collection listing).
    - Cascades across scenarios and conditions (verifying PostgreSQL automatically cascade-deletes all child scenarios and scenario conditions upon route deletion).
    - Request-history retention (verifying complete request-history record is preserved, with `route_id` and `scenario_id` set to `NULL` via `ON DELETE SET NULL`, while all execution metrics and metadata remain intact).
    - Sibling preservation (verifying dedicated route deletion leaves sibling routes under the same endpoint, sibling endpoints under the same project, and routes belonging to sibling endpoints completely unaffected).

### 8. Backend scenario management (Express + Drizzle + PostgreSQL)

- **Scenario listing operation:**
  1. `GET /api/projects/:projectId/endpoints/:endpointId/routes/:routeId/scenarios`: validates `:projectId`, `:endpointId`, and `:routeId` as UUIDs (`scenarioParamsSchema` reusing `singleRouteParamsSchema`).
  2. **Authentication & authorization:** requires an authenticated session (`req.user.id`) enforced via `requireAuth(auth)` at the router level.
  3. **Parent-child resource & ownership verification:** executes an `INNER JOIN` traversing `routes → endpoints → projects` scoped by `routes.id = routeId AND routes.endpointId = endpointId AND endpoints.projectId = projectId AND projects.ownerId = userId`. Access is never authorized on route ID alone.
  4. **Not-found masking:** nonexistent projects, foreign-owned projects, nonexistent endpoints, cross-project endpoints, nonexistent routes, and cross-endpoint routes return the identical generic HTTP 404 response (`{ error: "Not Found", message: "Project not found" }`), leaking no existence information.
  5. **Three-query batch retrieval strategy:** avoids N+1 queries by executing three explicit queries:
     - Query 1: Parent route ownership verification.
     - Query 2: Retrieve all scenario records for `routeId`.
     - Query 3: Batch retrieve all condition records for the returned scenario IDs (`inArray(scenarioConditions.scenarioId, scenarioIds)`).
     Critically, separating scenario retrieval from condition retrieval prevents wire-amplification of large response bodies (up to 1 MiB `responseBody` per scenario) that would occur with a single `LEFT JOIN`.
  6. **Empty collection handling:** returns HTTP 200 with `{ "scenarios": [] }` for a valid route with zero scenarios, cleanly distinguished from missing routes (which return HTTP 404).
  7. **Deterministic ordering:**
     - **Scenarios:** 1. Default scenarios first (`isDefault DESC`); 2. Priority descending with nulls placed last (`sql\`${priority} DESC NULLS LAST\``); 3. Creation timestamp ascending (`createdAt ASC`); 4. ID ascending (`id ASC`).
     - **Conditions:** 1. Creation timestamp ascending (`createdAt ASC`); 2. ID ascending (`id ASC`).
  8. **In-memory aggregation & default representation:** groups conditions by `scenarioId` using an in-memory `Map`. Scenarios with no conditions (such as the default scenario) return `conditions: []` rather than `null`.
  9. **Exact projection:**
     - Scenarios explicitly project 12 fields: `id`, `routeId`, `name`, `isDefault`, `priority`, `statusCode`, `responseBody`, `responseHeaders`, `delayMs`, `failureType`, `createdAt`, `updatedAt`, plus the `conditions` array.
     - Conditions explicitly project 7 fields: `id`, `scenarioId`, `source`, `property`, `operator`, `value`, `createdAt`.
  10. **PostgreSQL JSONB semantics:** preserves scalar types (numbers, booleans, strings), nested JSON objects/arrays, and distinguishes PostgreSQL JSON `null` (`'null'::jsonb`) from SQL `NULL` storage while serializing both as JSON `null` over HTTP.
  11. **Read-only execution:** performs pure read-only queries without transactions or row locks, operating safely under default Read Committed snapshot isolation.
  12. **No schema changes:** relies entirely on the existing database schema, requiring no migrations or dependencies.
- **Scenario creation operation:**
  1. `POST /api/projects/:projectId/endpoints/:endpointId/routes/:routeId/scenarios`: validates `:projectId`, `:endpointId`, and `:routeId` as UUIDs (`scenarioParamsSchema`).
  2. **Authentication & authorization:** requires an authenticated session (`req.user.id`) enforced via `requireAuth(auth)`.
  3. **Parent-child resource & ownership verification:** verifies full 4-tier ownership across `routes → endpoints → projects` scoped by `routes.id = routeId AND routes.endpointId = endpointId AND endpoints.projectId = projectId AND projects.ownerId = userId`. Missing, foreign-owned, or mismatched resources return the generic HTTP 404 response (`Project not found`), leaking no existence information.
  4. **Pessimistic route-level locking protocol:** executes within an atomic database transaction acquiring a row-level lock on the parent route (`FOR UPDATE OF routes`). This serializes concurrent scenario additions, eliminates race conditions, and strictly enforces the maximum cap of 20 scenarios per route (1 default + up to 19 conditional).
  5. **Atomic scenario and condition insertion:** within the same transaction, inserts the conditional scenario (`isDefault: false`, `priority: 1–1000`) and all accompanying conditions. If any condition insertion or constraint check fails, the transaction rolls back completely with zero rows inserted.
  6. **Duplicate scenario name handling:** catches PostgreSQL unique constraint violation (`23505`) on `scenarios_route_name_unique` via `isScenarioUniqueViolation()` and returns HTTP 409 Conflict (`{ error: "Conflict", message: "Scenario with this name already exists for this route" }`).
  7. **Strict input validation & resource limits:**
     - **Name:** trimmed string, 1–100 characters.
     - **Priority:** integer between 1 and 1000.
     - **Default status:** client-supplied `isDefault: true` is strictly rejected; creation is restricted to conditional scenarios (`isDefault: false`).
     - **Status code:** integer between 200 and 599. Bodyless status codes (204, 205, 304) strictly require `responseBody: null`.
     - **Response body:** optional string limited to 1 MiB (1,048,576 UTF-8 bytes).
     - **Artificial delay:** integer `delayMs` between 0 and 30,000 ms.
     - **Failure simulation:** nullable `failureType`, restricted to `http_error`, `timeout`, or `connection_reset`.
     - **Response headers:** maximum 50 headers. Header names are limited to 256 bytes and must conform to RFC 7230 token syntax (`^[a-zA-Z0-9!#$%&'*+\-.^_`|~]+$`). Duplicate header names (compared case-insensitively) are rejected. Header values are limited to 8 KiB (8,192 bytes) each and must match the Node.js HTTP character set (`^[\t\x20-\x7E\x80-\xFF]*$`). Aggregate size of all header names and values combined is limited to 256 KiB (262,144 bytes).
     - **Conditions:** 1–20 conditions evaluated with AND logic. Supported sources (`query`, `body`, `header`, `path`) and operators (`equals`, `not_equals`, `exists`, `not_exists`). For `exists` and `not_exists`, `value` must be omitted or `null`. For `equals` and `not_equals`, `value` is required.
     - **Condition values:** individual condition values are limited to 64 KiB (65,536 bytes) of serialized JSON UTF-8 bytes; aggregate condition values across the scenario are limited to 256 KiB (262,144 bytes). Maximum nesting depth is bounded to 32, and maximum JSON nodes per condition value is bounded to 4,096. Evaluated via recursive, stack-safe inspection before any serialization is attempted, strictly rejecting non-finite numbers (`NaN`, `Infinity`), non-JSON-compatible types (functions, symbols, undefined, circular references), and prototype pollution properties. Each value is inspected and serialized only once.
     - **Dedicated route-scoped transport limit:** Express JSON parser limit for scenario creation is configured to 8 MiB (8,388,608 bytes) to accommodate worst-case JSON control-character escaping (up to 6 bytes per character, e.g. `\u0001`) alongside metadata and condition payloads. Payloads exceeding this transport envelope receive HTTP 413.
  8. **Projection & response:** returns HTTP 201 Created with `{ "scenario": { ... } }`, explicitly projecting 12 scenario fields (`id`, `routeId`, `name`, `isDefault`, `priority`, `statusCode`, `responseBody`, `responseHeaders`, `delayMs`, `failureType`, `createdAt`, `updatedAt`) and an array of 7-field condition objects (`id`, `scenarioId`, `source`, `property`, `operator`, `value`, `createdAt`).
  9. **No schema changes:** relies entirely on the existing database schema, requiring no migrations or dependencies.
- **Scenario retrieval operation:**
  1. `GET /api/projects/:projectId/endpoints/:endpointId/routes/:routeId/scenarios/:scenarioId`: validates `:projectId`, `:endpointId`, `:routeId`, and `:scenarioId` as UUIDs (`singleScenarioParamsSchema` extending `scenarioParamsSchema`).
  2. **Authentication & authorization:** requires an authenticated session (`req.user.id`) enforced via `requireAuth(auth)`.
  3. **Parent-child resource & ownership verification:** verifies full 4-tier ownership across `scenarios → routes → endpoints → projects` scoped by `scenarios.id = scenarioId AND scenarios.routeId = routeId AND routes.endpointId = endpointId AND endpoints.projectId = projectId AND projects.ownerId = userId`. Missing, foreign-owned, or mismatched resources return the generic HTTP 404 response (`Project not found`), leaking no existence information.
  4. **Repeatable-read snapshot isolation:** executes within a single read-only database transaction (`isolationLevel: "repeatable read", accessMode: "read only"`). Query 1 retrieves the scenario through the ownership join, and query 2 retrieves all matching conditions, guaranteeing both queries observe one consistent point-in-time database snapshot without acquiring row locks.
  5. **Exact field projections:** returns HTTP 200 with `{ "scenario": { ... } }`, explicitly projecting 12 scenario fields (`id`, `routeId`, `name`, `isDefault`, `priority`, `statusCode`, `responseBody`, `responseHeaders`, `delayMs`, `failureType`, `createdAt`, `updatedAt`) and a `conditions` array where each condition explicitly projects 7 fields (`id`, `scenarioId`, `source`, `property`, `operator`, `value`, `createdAt`). Internal and parent identifiers (`projectId`, `endpointId`, `ownerId`) are strictly omitted.
  6. **Deterministic condition ordering:** conditions are ordered by creation timestamp ascending (`createdAt ASC`), with ID ascending (`id ASC`) breaking ties when timestamps are identical.
  7. **JSON scalar type preservation:** preserves strings, numbers (integers, floats), booleans, arrays, nested objects, and custom response headers, while distinguishing PostgreSQL JSON `null` (`'null'::jsonb`) from SQL `NULL` storage and serializing both as JSON `null` over HTTP.
  8. **Read-only guarantees:** performs read-only queries with zero mutations to scenarios, conditions, or parent route rows, preserving row counts and `updatedAt` timestamps.
  9. **No schema changes:** relies entirely on the existing database schema, requiring no migrations or dependencies.
- **Scenario test coverage:** The scenario test coverage comprises 207 tests: 175 PostgreSQL integration tests (24 listing + 68 creation + 25 retrieval + 33 updating + 25 deletion) and 32 schema unit tests in `apps/api/src/scenarios/scenarios.integration.test.ts`. The integration tests execute against the local PostgreSQL test database, verifying:
  - **Scenario listing (24 tests):**
    - Authentication rejection (HTTP 401 for missing session and invalid session token).
    - Parameter validation (HTTP 400 for malformed project UUID, malformed endpoint UUID, and malformed route UUID).
    - Resource scoping and isolation (generic HTTP 404 `Project not found` for nonexistent project, foreign-owned project, nonexistent endpoint, mismatched endpoint, nonexistent route, and mismatched route).
    - Default scenario retrieval (HTTP 200 with default `success` scenario and `conditions: []` for freshly created route).
    - Exact scenario projection (verifying exact 12 fields + `conditions` without leaking internal columns).
    - Multiple scenarios and conditions (correctly nesting condition records under their parent scenarios).
    - Exact condition projection (verifying exact 7 fields without leaking internal columns).
    - Deterministic scenario ordering (default first, priority DESC, createdAt ASC, id ASC tie-breaking).
    - Deterministic condition ordering (createdAt ASC, id ASC tie-breaking).
    - JSONB values and type preservation (scalars, booleans, numbers, nested objects, and distinct SQL NULL vs JSON null storage).
    - Empty scenario collections (HTTP 200 with `{ "scenarios": [] }` for route with 0 scenarios).
    - Sibling route isolation (scenarios belonging to sibling routes under the same endpoint are strictly excluded).
    - Read-only guarantees (asserting all scenario rows, condition rows, and route rows remain completely unmodified before and after request).
  - **Scenario creation (68 tests):**
    - Authentication rejection (HTTP 401 for missing session and invalid session token).
    - Parameter validation (HTTP 400 for malformed project UUID, endpoint UUID, and route UUID).
    - Parent ownership isolation and generic 404 masking (for nonexistent or foreign projects, endpoints, and routes).
    - Body validation: rejection of client-supplied `isDefault: true`, missing required fields (`name`, `priority`, `statusCode`, `conditions`), empty condition arrays, more than 20 conditions, invalid priority ranges (<1 or >1000), bodyless status codes (204, 205, 304) with non-null bodies, invalid failure types, and unknown extra properties.
    - Response headers validation: rejection of >50 headers, invalid RFC 7230 header names, header names >256 bytes, header values >8 KiB, invalid characters in header values outside Node.js HTTP character set, aggregate header size >256 KiB, and case-insensitive duplicate header names.
    - Condition value validation: individual condition value >64 KiB, aggregate condition values >256 KiB, condition nesting depth >32, condition nodes >4,096, non-finite numbers (`NaN`, `Infinity`), functions, symbols, undefined, circular references, and prototype pollution.
    - Transport parser limit: route-scoped 8 MiB limit enforcement returning HTTP 413 for oversized raw JSON requests.
    - Concurrency and route-level row locking: `FOR UPDATE OF routes` locking blocks concurrent additions, serializes access, and prevents exceeding the 20-scenario cap under race conditions.
    - Scenario cap enforcement: rejecting attempts to create a 21st scenario on a route (exceeding 1 default + 19 conditional scenarios).
    - Duplicate scenario name conflict: HTTP 409 Conflict when creating a scenario with a name that already exists on the route.
    - Transaction atomicity & rollback: verifying that failure during condition insertion rolls back the scenario record, leaving 0 orphan records.
    - Successful scenario creation: HTTP 201 Created with `{ "scenario": { ... } }`, valid UUIDs, correct route ID, `isDefault: false`, verified timestamps, exact projection of 12 scenario fields and 7 condition fields, and persistence of all scenario and condition records in PostgreSQL.
  - **Scenario retrieval (25 tests):**
    - Authentication rejection: HTTP 401 on missing session and invalid session cookie.
    - Parameter validation: HTTP 400 on malformed project UUID, endpoint UUID, route UUID, and scenario UUID (`Invalid scenario ID format`).
    - Complete 4-tier ownership verification and generic 404 masking (`Project not found`): nonexistent project, foreign-owned project, nonexistent endpoint, mismatched endpoint under another project, nonexistent route, mismatched route under another endpoint, nonexistent scenario, mismatched scenario under another route, cross-project scenario, and foreign-owned scenario.
    - Default scenario retrieval: HTTP 200 with default `success` scenario and `conditions: []`.
    - Conditional scenario retrieval: HTTP 200 with matching conditions array.
    - Exact 13-key scenario object projection (12 scenario fields plus the conditions array) and strict omission of internal parent fields (`projectId`, `endpointId`, `ownerId`).
    - Exact 7-field condition projection and strict omission of internal columns (`routeId`, `endpointId`, `projectId`).
    - Deterministic condition ordering: `createdAt ASC` and `id ASC` tie-breaking when timestamps are identical using inverted insertion order.
    - JSON value preservation: strings, integers, floats, booleans, arrays, nested objects, and custom response headers.
    - SQL NULL vs. JSON null: verifies distinct database storage (`valIsNull: true` vs. `jsonb_typeof = 'null'`) and JSON serialization to `null`.
    - Read-only guarantees: asserts identical before-and-after database snapshots with zero row additions/deletions and unchanged timestamps.
  - **Scenario updating (33 tests):**
    - Authentication rejection: HTTP 401 on missing session and invalid session cookie.
    - Parameter validation: HTTP 400 on malformed project UUID, endpoint UUID, route UUID, and scenario UUID (`Invalid scenario ID format`).
    - Complete 4-tier ownership verification and generic 404 masking (`Project not found`): nonexistent project, foreign-owned project, nonexistent endpoint, mismatched endpoint under another project, nonexistent route, mismatched route under another endpoint, nonexistent scenario, and mismatched scenario under another route.
    - Default scenario protection: updating scalar fields succeeds while preserving `isDefault: true`; attempting to update `priority` or `conditions` on a default scenario is rejected with HTTP 400.
    - Partial update semantics: omitted fields are preserved; explicit `null` clears nullable fields (`responseBody`, `responseHeaders`, `failureType`).
    - Status code and response body compatibility: rejecting statusCode update to 204 when existing scenario has a non-null responseBody (HTTP 400); accepting 204 when `responseBody: null` is provided; rejecting updating responseBody to string when existing scenario has statusCode 204; accepting responseBody string when statusCode is simultaneously updated to 200.
    - Duplicate scenario name conflicts: HTTP 409 Conflict when renaming a scenario to an existing name on the same route; allowing updates when keeping the scenario's own current name.
    - Atomic condition replacement: replaces existing conditions with new conditions atomically and orders them deterministically (`createdAt ASC, id ASC`), distinguishing SQL NULL from JSONB null in PostgreSQL storage.
    - Condition-only updates: verifies that updating exclusively conditions replaces the collection atomically, preserving all scalar fields, advancing `updatedAt` strictly monotonically, and assigning newly generated condition IDs.
    - Transaction rollback: completely rolls back scenario scalar updates if condition replacement fails, leaving 0 partial mutations.
    - Monotonic `updatedAt` advancement: strictly advances `updatedAt` on update and on immediate consecutive updates via PostgreSQL `GREATEST(clock_timestamp(), scenarios.updated_at + interval '1 millisecond')`.
    - Sibling resource isolation: preserves sibling scenarios on the same route and sibling routes unmodified.
    - Concurrency and row-level locking: synchronizes concurrent updates on the same scenario with `FOR UPDATE OF scenarios`, with safe rollback and connection cleanup.
  - **Scenario update schema validation (32 tests):**
    - Accepts partial updates for individual fields (`name`, `priority`, `statusCode`, `responseBody`, `responseHeaders`, `delayMs`, `failureType`, `conditions`).
    - Accepts updating all supported fields simultaneously.
    - Distinguishes explicit `null` for nullable fields (`responseBody`, `responseHeaders`, `failureType`) while preserving undefined for omitted fields.
    - Strictly rejects explicit `null` for non-nullable fields (`name`, `priority`, `statusCode`, `delayMs`).
    - Strictly rejects empty update object (`{}`).
    - Strictly rejects unknown properties (strict object).
    - Validates name formatting (empty, whitespace-only, >100 characters).
    - Validates ranges for `priority` (1–1000), `statusCode` (200–599), and `delayMs` (0–30000).
    - Validates `failureType` enum values.
    - Rejects `responseBody` exceeding 1 MiB.
    - Rejects explicit bodyless status codes (204, 205, 304) with non-null response body.
    - Validates `conditions` array: rejects empty array (minimum 1 condition), rejects exceeding 20 conditions, accepts exactly 20 valid conditions, enforces aggregate serialized byte limit of 256 KiB.
    - `responseHeadersSchema`: accepts null, accepts valid header records, rejects invalid header names or values, rejects duplicate header names case-insensitively, and verifies `createScenarioSchema` preserves approved defaults when optional fields are omitted.
  - **Scenario deletion (25 tests):**
    - Authentication rejection: HTTP 401 on missing session and invalid session cookie.
    - Parameter validation: HTTP 400 on malformed project UUID, endpoint UUID, route UUID, and scenario UUID (`Invalid scenario ID format`).
    - Complete 4-tier ownership verification and generic 404 masking (`Project not found`): nonexistent project, foreign-owned project, nonexistent endpoint, mismatched endpoint under another project, nonexistent route, mismatched route under another endpoint, nonexistent scenario, mismatched scenario under another route, cross-project scenario, and foreign-owned scenario.
    - Default scenario protection: attempting to delete default scenario is rejected with HTTP 400 (`"Default scenario cannot be deleted"`), leaving default scenario and parent route unmodified in PostgreSQL.
    - Conditional scenario deletion: successfully deletes conditional scenario, returning HTTP 204 No Content with empty body, and verifies row is removed from PostgreSQL.
    - Idempotency & subsequent deletion: subsequent deletion of the already deleted scenario returns generic HTTP 404 (`Project not found`).
    - Cascade to conditions: verifies PostgreSQL foreign key automatically cascades and deletes all associated condition records upon scenario deletion (`ON DELETE CASCADE`).
    - Request-history audit retention: verifies historical `request_history` records are preserved, with `scenario_id` set to SQL `NULL` via `ON DELETE SET NULL`, while `scenario_name` and all execution metrics/metadata remain intact.
    - Sibling preservation: dedicated scenario deletion leaves sibling scenarios on the same route, sibling routes under the same endpoint, and sibling endpoints completely unaffected.
    - Concurrency and row-level locking: verifies transactional locking sequence where parent route lock (`FOR UPDATE OF routes`) serializes concurrent creation and scenario lock (`FOR UPDATE OF scenarios`) serializes concurrent update/delete operations, with safe rollback and connection cleanup.

### 9. Public mock serving: route resolution, HTTP method matching, streaming request body parsing, conditional scenario evaluation, and response dispatch (Express + Drizzle + PostgreSQL)
- **Mounting & URL extraction:** Mounted at `/mock` ahead of management middleware and Better Auth (`apps/api/src/app.ts`), ensuring public mock requests bypass management authentication. Express strips the mount prefix, so `req.url` is treated as mount-relative. Paths are parsed into `:publicId` (1–255 characters) and `:path` (defaulting to `/` when omitted or root).
- **Safe path normalization:** Route paths are normalized using `normalizeRoutePath` (`apps/api/src/routes/routes.utils.ts`). Safely decodes characters segment by segment, collapses repeated slashes, normalizes trailing slashes, protects `%2F` segment boundaries, and rejects malformed percent-encoding or control characters with HTTP 400 Bad Request (`RoutePathError`).
- **Endpoint resolution:** Queries `endpoints` where `endpoints.publicId = publicId AND endpoints.isEnabled = true`. Nonexistent endpoints and disabled endpoints (`isEnabled = false`) return identical generic HTTP 404 responses (`{ error: "Not Found", message: "Endpoint not found" }`), preventing information leakage.
- **Route resolution:** Queries enabled routes for the resolved endpoint matching the normalized path (`routes.endpointId = endpoint.id AND routes.isEnabled = true AND routes.path = normalizedPath`) joined to `scenarios` on `scenarios.routeId = routes.id AND scenarios.isDefault = true`. Nonexistent paths and disabled routes (`isEnabled = false`) return identical generic HTTP 404 responses (`{ error: "Not Found", message: "Route not found" }`). Route matching is exact (parameterized paths and wildcards are out of scope).
- **Supported HTTP methods:** Supports `GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `HEAD`, and `OPTIONS`.
- **Method matching & 405 Method Not Allowed:** If no route matches the requested HTTP method:
  - If the method is `HEAD` and an enabled `GET` route exists, the request matches via GET fallback (`matchType: "head_fallback"`).
  - Otherwise, returns HTTP 405 Method Not Allowed with a deterministic `Allow` header listing configured methods (and automatically including `HEAD` if `GET` is enabled) and response body `{ error: "Method Not Allowed", message: "Method <METHOD> not allowed for this route" }`.
- **HEAD handling:** Explicit enabled HEAD route takes precedence (`matchType: "exact"`). When no explicit HEAD route exists, falls back to GET (`matchType: "head_fallback"`). Response bodies are strictly suppressed for all HEAD requests, and `Content-Length` is calculated based on the configured response body length if not already set.
- **Public request body parsing (Task 2A):** Mounted dedicated `express.json({ limit: "1mb", strict: false })` parser immediately before the mock router in `apps/api/src/app.ts`:
  - 1 MiB incoming request stream limit enforced during streaming (via `raw-body`). Oversized requests return HTTP 413 Payload Too Large and are aborted before full buffering or dispatch.
  - Malformed JSON payloads return HTTP 400 Bad Request.
  - Requests without bodies or with empty bodies continue normally without error.
  - JSON primitives (numbers, booleans, strings, null) are preserved.
  - Aborted client requests are caught cleanly and do not reach mock dispatch.
- **Pure scenario evaluator (Task 1):** Implemented in `apps/api/src/mock/mock.evaluator.ts` as a pure, dependency-free domain evaluation module:
  - Condition sources: request headers, query parameters, and JSON body properties.
  - Dot-notation traversal: safe own-property resolution (`Object.hasOwn`) for nested body properties, strictly rejecting prototype pollution segments (`__proto__`, `prototype`, `constructor`).
  - Condition operators: `equals`, `not_equals`, `exists`, `not_exists`. Distinguishes explicit JSON `null` from missing properties; primitive equality matches scalar values only (objects and arrays do not match).
  - Repeated query parameters and headers: array semantics supported.
  - Deferred source: `path_param` conditions always evaluate to `false` for every operator (including `not_exists`).
  - Condition evaluation: strict AND logic (all conditions in a scenario must match).
  - Scenario selection (`selectMatchingScenario`): evaluates an immutable copy of candidates sorted by `priority DESC`, then `createdAt ASC`, then `id ASC`.
- **Router integration (Task 2B):** Integrates conditional scenario evaluation into mock serving in `apps/api/src/mock/mock.router.ts`:
  - Candidate scenarios queried only after successful route and method matching, strictly scoped to the resolved route (`isDefault = false`).
  - Batch condition loading: exactly one query loads all conditions across candidate scenarios via `inArray`, grouped into an in-memory `Map<string, ScenarioConditionRecord[]>` with zero N+1 queries.
  - All 10 scenario context fields (`id`, `name`, `isDefault`, `priority`, `createdAt`, `statusCode`, `responseHeaders`, `responseBody`, `delayMs`, `failureType`) are preserved in `MockScenarioContext` and forwarded to dispatch.
  - Fallback logic: if no conditional scenario matches, falls back to the default scenario.
  - Missing-default tolerance: a matching conditional scenario dispatches successfully even if the default scenario is missing. If neither matches, returns generic HTTP 500 (`{ error: "Internal Server Error", message: "An unexpected error occurred" }`).
- **Response dispatch:** Dispatches the selected or default scenario within `defaultMockDispatchHandler`:
  - Returns the configured `statusCode` (200–599).
  - Applies configured `responseHeaders` when present.
  - Returns the configured `responseBody`, preserving SQL `NULL` (empty body) versus empty string `""`.
  - Bodyless status codes (204, 205, 304) and all HEAD requests strictly suppress response bodies.
- **Artificial response delay:** Implemented in `defaultMockDispatchHandler` via cancellable `delayWithAbort(delayMs, res)`:
  - Supports configurable delays from 0 to 30,000 ms (`scenario.delayMs`), applied before writing response headers or body.
  - Applies to both default and conditional scenarios across all supported HTTP methods, including HEAD (where body suppression and Content-Length header calculation are preserved) and bodyless statuses (204, 205, 304).
  - Zero delay (`delayMs = 0` or omitted) introduces no artificial wait.
  - Disconnect cancellation: listens to `res.once("close")` and cancels pending timers if `!res.writableEnded`. Relies strictly on the `ServerResponse` lifecycle to avoid false cancellations caused by `IncomingMessage` destruction after `express.json` consumes request bodies.
  - Invariant errors (missing default scenario HTTP 500) and routing errors (HTTP 404, HTTP 405) remain immediate.
  - Required zero database schema changes or migrations (`delay_ms` was already present in the schema and projected).
- **Failure simulation:** Implemented in `defaultMockDispatchHandler` supporting all three failure behaviors via `failureType`:
  - `http_error`: Returns the scenario's configured HTTP status code (200–599), response headers, and response body. Configured `delayMs` is applied. HEAD requests and bodyless statuses (204, 205, 304) suppress response bodies.
  - `timeout`: Uses a default simulated timeout of 5,000 ms, configurable through `MockRouterOptions.simulatedTimeoutMs`. Returns HTTP 504 Gateway Timeout (`{ "error": "Gateway Timeout", "message": "Gateway Timeout" }`), ignoring scenario `delayMs`, status, headers, and body. HEAD requests return HTTP 504 with body suppression. Pending timers are cancelled immediately if the client disconnects prematurely via the `ServerResponse` lifecycle.
  - `connection_reset`: Immediately terminates the underlying response connection by destroying the underlying socket when available, otherwise destroying the response, without sending an HTTP response and ignoring configured `delayMs`.
  - Parity: Applies to both default and conditional scenarios. A null `failureType` preserves normal response behavior.
  - Error immediacy: Missing-scenario invariant errors (HTTP 500) and routing errors (HTTP 404, HTTP 405) remain immediate.
  - Required zero database schema changes or migrations (`failure_type` column and check constraint already existed).
- **Extensible dispatch architecture:** Attaches `req.mockContext = { endpoint, route, matchType, normalizedPath, defaultScenario, selectedScenario }` to `MockResolvedRequest` and delegates response handling to an injectable `MockDispatchHandler`.
- **Unit and integration test suites:** 130 tests total across the mock test suite:
  - `apps/api/src/mock/mock.evaluator.test.ts`: 43 unit tests verifying pure property resolution, prototype safety, condition operator semantics, repeated parameters, strict AND evaluation, deterministic priority sorting, and deferred `path_param` handling.
  - `apps/api/src/mock/mock.integration.test.ts`: 87 integration tests against the local PostgreSQL test database across 10 test suites:
    1. Endpoint resolution & mount-relative URL parsing (6 tests).
    2. Endpoint isolation & enablement (3 tests).
    3. Route matching & normalization (5 tests).
    4. HTTP method matching & Allow headers (7 tests).
    5. HEAD request handling & body suppression (5 tests).
    6. Default scenario response dispatch (11 tests).
    7. Public /mock JSON request body parsing & stream limits (16 tests).
    8. Conditional scenario evaluation (10 tests: headers, query, nested body, strict AND logic, priority ranking, createdAt tie-breaking, deferred path_param fallback, missing-default orphan dispatch, route isolation, and 10-field preservation).
    9. Artificial response delay (10 tests: default scenario delay, conditional scenario delay, zero delay immediacy, HEAD delay with body suppression, 204 No Content delay, delayed POST with parsed JSON body, delayed PATCH with parsed JSON body, premature disconnect during GET, premature disconnect during POST with body, immediate 404/405/500 invariant error routing).
    10. Failure simulation (14 tests: default scenario http_error with status/headers/body, conditional scenario http_error with priority override, http_error with delayMs, http_error HEAD body suppression, default scenario timeout with 504 and delayMs bypass, conditional scenario timeout, timeout HEAD body suppression, timeout cancellation on premature client disconnect over real HTTP socket, timeout cancellation on premature disconnect during POST with body, default scenario connection_reset socket destruction over real HTTP socket, conditional scenario connection_reset, connection_reset bypasses delayMs, null failureType normal dispatch preservation, and missing-scenario invariant error immediacy).
    11. Quota admission & enforcement (6 tests: exhausted quota returns 429 Too Many Requests, HEAD quota rejection suppresses response body, rejected requests bypass scenario evaluation, admitted normal requests increment quota, admitted failure simulations consume quota, and database admission failure fails closed with 500).
    12. Request history recording (8 tests: normal request records history, simulated http_error records history with failureType, simulated timeout records 504 and durationMs, simulated connection_reset records statusCode null, premature client disconnect records statusCode null, invariant resolution error records 500 and matched false, history write failure does not block or alter 200 response, and query string is stripped from path).
  - Security: no internal UUIDs (`endpoints.id`, `routes.id`, `scenarios.id`) leaked in responses or diagnostic headers.

### 10. Atomic monthly quota admission service (Express + Drizzle + PostgreSQL)
- **Domain service:** Implemented in `apps/api/src/quota/quota.service.ts` with types in `apps/api/src/quota/quota.types.ts`.
- **Atomic admission logic (`admitProjectRequest`):**
  - Calculates UTC calendar-month period boundaries (`calculateUtcMonthlyPeriod(now)`): `periodStart` (first millisecond of the month, `YYYY-MM-01T00:00:00.000Z`) and `periodEnd` (first millisecond of the following month).
  - Uses default quota limit of 10,000 requests per project per billing period when not explicitly specified, configurable via `AdmitProjectRequestOptions.defaultQuotaLimit`.
  - Atomic PostgreSQL upsert execution:
    ```sql
    INSERT INTO usage_records (project_id, period_start, period_end, quota_limit, requests_used)
    VALUES ($1, $2, $3, $4, 1)
    ON CONFLICT (project_id, period_start)
    DO UPDATE SET
      requests_used = usage_records.requests_used + 1,
      updated_at = NOW()
    WHERE usage_records.requests_used < usage_records.quota_limit
    RETURNING *;
    ```
  - Preserves the stored `quota_limit` on conflict (never overwrites stored quota limits with `defaultQuotaLimit`).
  - Zero-quota handling:
    - If `defaultQuotaLimit = 0` for a new project record, admission is rejected immediately without inserting an admitted record, or inserts a record with `requests_used = 0` and `admitted: false`.
    - Existing records are evaluated authoritatively against their stored `quota_limit`, even if a subsequent request provides `defaultQuotaLimit = 0`.
  - Preserves current usage without incrementing when quota has been reduced below current usage.
  - Concurrency safety: anchored by PostgreSQL unique constraint on `(project_id, period_start)`. Concurrent first requests cannot create duplicate usage records or lose increments; concurrent requests at the quota threshold cannot exceed the limit.
  - On admission rejection (zero rows returned from the conditional upsert), executes a follow-up query to return the current authoritative database usage state (`admitted: false`, `requestsUsed`, `quotaLimit`).
- **Test coverage (21 tests in `apps/api/src/quota/`):**
  - `quota.test.ts` (10 unit tests): UTC calendar month calculation (start/end boundaries, leap years, year boundaries, February non-leap year, daylight saving safety, invalid date rejection, validation of input types and bounds).
  - `quota.integration.test.ts` (11 PostgreSQL integration tests): initial request admission creating month record with `requestsUsed = 1`, subsequent request incrementing `requestsUsed = 2`, boundary admission reaching exact quota limit, rejection when quota is exhausted without incrementing usage, rejection when quota is reduced below current usage, zero-quota rejection for new project (`defaultQuotaLimit = 0`), zero-quota caller evaluated against stored quota for existing project, stored `quota_limit` preservation across distinct callers, concurrent first requests under high concurrency (10 concurrent requests cleanly initializing and incrementing to exact count without collisions), concurrent requests at quota boundary strictly preventing over-admission, and transaction isolation.

### 11. Public mock serving quota admission integration (Express + Drizzle + PostgreSQL)
- **Lifecycle integration:** Mounted in `apps/api/src/mock/mock.router.ts` at step 7, immediately following successful HTTP method matching (step 6) and before scenario extraction and evaluation (step 9).
- **Execution semantics:**
  - Passes `endpoint.projectId` to `admitProjectRequest`.
  - If quota is exhausted (`admitted === false`), halts execution and returns HTTP 429 Too Many Requests:
    ```json
    {
      "error": "Too Many Requests",
      "message": "Monthly request quota exhausted"
    }
    ```
  - Suppresses response body for `HEAD` requests returning HTTP 429 while preserving standard headers.
  - Bypasses scenario queries, conditional evaluation, artificial response delay, and response dispatch entirely for rejected requests.
  - Requests failing client-side validation (malformed path HTTP 400, disabled endpoint/route HTTP 404, method mismatch HTTP 405, oversized body HTTP 413) short-circuit before quota admission and never consume quota.
  - Admitted failure simulations (`http_error`, `timeout`, `connection_reset`) consume exactly one quota unit.
  - Database admission errors fail closed: caught by `try/catch` and passed to `next(err)` for standard Express error handling (HTTP 500), preventing unlimited free requests on database outages.
- **Test coverage (Suite 11 in `apps/api/src/mock/mock.integration.test.ts`, 6 tests):**
  - Exhausted quota returns HTTP 429 with standard JSON payload.
  - HEAD requests on exhausted quota return HTTP 429 with suppressed response body.
  - Rejected requests bypass scenario evaluation, delays, and dispatch, and leave database usage unmodified.
  - Admitted normal requests increment usage count in PostgreSQL.
  - Admitted failure simulations (`http_error`, `timeout`, `connection_reset`) consume exactly one quota unit.
  - Database admission error fails closed, returning HTTP 500 without executing the mock.

### 12. Best-effort asynchronous request history recording (Express + Drizzle + PostgreSQL)
- **Domain service:** Implemented in `apps/api/src/history/history.service.ts` with types in `apps/api/src/history/history.types.ts`.
- **Metadata-only persistence:** Reuses existing `request_history` PostgreSQL table. Records only:
  `id`, `projectId`, `endpointId`, `routeId`, `scenarioId`, `scenarioName`, `method`, `path` (sanitized to remove query strings and fragments via `sanitizeHistoryPath`), `statusCode`, `durationMs`, `delayMs`, `matched`, `failureType`, `createdAt`.
  Strictly excludes request bodies, response bodies, query strings, headers, cookies, and API keys.
- **Asynchronous fire-and-forget lifecycle:**
  - Begins high-resolution monotonic timing (`process.hrtime.bigint()`) immediately after successful quota admission.
  - Registers dual response completion listeners: `res.once("finish")` and `res.once("close")`.
  - Guarded by a single-invocation boolean flag (`historyRecorded = true`) to prevent duplicate history records across normal completion, socket closure, and aborts.
  - Background database insertion is not awaited in the Express pipeline, ensuring zero latency penalty for mock clients.
  - Database write errors are caught with `.catch(...)` and logged to `console.error` without causing unhandled promise rejections or altering the HTTP response.
- **Status code and event capture:**
  - Captures `statusCode: null` for `connection_reset` before headers, and for premature client disconnects before headers.
  - Captures configured status codes for normal responses and simulated `http_error`.
  - Captures HTTP 504 for simulated `timeout`.
  - Captures `statusCode: 500, matched: false` for missing-scenario invariant violations.
  - Duration is measured monotonically: `Math.max(0, Math.round(Number(end - start) / 1_000_000))`.
- **Test coverage (19 tests across `history/` and `mock/`):**
  - `history.test.ts` (6 unit tests): `sanitizeHistoryPath` strips query strings, strips fragments, strips both, preserves clean paths, handles root path `/`, handles paths without leading slashes.
  - `history.integration.test.ts` (5 PostgreSQL integration tests): successful record insertion with exact metadata, foreign key cascade handling when route/scenario deleted (`ON DELETE SET NULL`), isolation between projects, polling helper verification (`waitForHistoryRecord`), and error handling verification.
  - `mock.integration.test.ts` (8 integration tests in Suite 12): normal request records history with matched true and duration, simulated `http_error` records configured failureType, simulated `timeout` records 504 and duration >= timeout, simulated `connection_reset` records `statusCode: null`, premature client disconnect records `statusCode: null`, missing scenario invariant violation records 500 with `matched: false`, history write failure does not block or alter 200 mock response, and request query string is stripped from history path.

### 13. Backend authenticated request history retrieval endpoint (Express + Drizzle + PostgreSQL)
- **Mounting & routing:** Mounted at `/api/projects/:projectId/endpoints/:endpointId/history` in `apps/api/src/app.ts` ahead of `/routes` and `/endpoints`. Implemented in `apps/api/src/history/history.router.ts` using `Router({ mergeParams: true })`.
- **Authentication & authorization:** Protected by `router.use(requireAuth(auth))`. Missing sessions or invalid session cookies are rejected immediately with HTTP 401 (`{ error: "Unauthorized", message: "Authentication required" }`).
- **Path parameter validation:** `historyParamsSchema` validates `:projectId` and `:endpointId` as valid UUIDs via `z.strictObject`. Malformed UUIDs return HTTP 400 Bad Request.
- **Single-query ownership and membership verification:**
  - Verifies that the endpoint exists, belongs to `:projectId`, and that `:projectId` is owned by `req.user.id` in a single SQL query:
    ```sql
    SELECT endpoints.id FROM endpoints
    INNER JOIN projects ON endpoints.project_id = projects.id
    WHERE endpoints.id = $1 AND endpoints.project_id = $2 AND projects.owner_id = $3
    LIMIT 1;
    ```
- **Generic HTTP 404 masking:**
  - Nonexistent projects, foreign-owned projects, nonexistent endpoints, endpoints belonging to other projects of the same user (cross-project mismatch), and endpoints belonging to other users return the identical generic HTTP 404 response (`{ error: "Not Found", message: "Resource not found" }`, updated from `"Project not found"` in `c43bfc2`), leaking no resource existence data.
- **Strict query parameter validation:**
  - `historyQuerySchema` uses `z.strictObject(...)` to strictly reject any unrecognized query parameters with HTTP 400 Bad Request, and rejects blank or whitespace-only numeric query parameters (`limit`, `offset`, `statusCode`) via `rejectBlankString` (`3b7af8c`).
  - `limit`: optional integer, 1 to 100, default 50. Values < 1, > 100, or non-integers return HTTP 400.
  - `offset`: optional integer, 0–1,000,000, default 0. Negative values, non-integers, and values above 1,000,000 return HTTP 400.
  - Filters: optional `routeId` (UUID), `scenarioId` (UUID), `statusCode` (integer 100–599), `httpMethod` (one of the 7 supported route methods), and `failureType` (one of the 3 supported scenario failure types). Malformed filter values return HTTP 400.
- **Domain retrieval service (`getEndpointHistory` in `apps/api/src/history/history.service.ts`):**
  - Scopes queries strictly to `endpointId` with identical `whereConditions` applied to both the `count(*)::int` total query and the paginated records query.
  - Deterministic stable ordering: `ORDER BY created_at DESC, id DESC`.
  - Pagination envelope: returns `{ history: records, pagination: { limit, offset, total, hasMore } }` where `hasMore = offset + records.length < total`.
  - Reuses existing compound index on `(endpoint_id, created_at DESC)` (`request_history_endpoint_created_at_idx`) with zero schema changes or migrations.
- **Privacy & metadata projection:**
  - Explicitly projects only the 14 approved metadata fields: `id`, `projectId`, `endpointId`, `routeId`, `scenarioId`, `scenarioName`, `httpMethod`, `path`, `statusCode`, `durationMs`, `delayMs`, `matched`, `failureType`, `createdAt`.
  - Strictly prevents exposure of request bodies, response bodies, query strings, headers, cookies, API keys, or credentials.
  - Preserves `routeId: null` and `scenarioId: null` while retaining `scenarioName` and execution metrics for historical records whose parent route or scenario was deleted (`ON DELETE SET NULL`).
- **Test coverage (37 PostgreSQL integration tests in `apps/api/src/history/history.router.integration.test.ts`):**
  - Authentication rejection (HTTP 401 for unauthenticated request and invalid session cookie).
  - Parameter validation (HTTP 400 for malformed project UUID and malformed endpoint UUID).
  - Ownership isolation and generic 404 masking (generic HTTP 404 for nonexistent project, foreign-owned project, nonexistent endpoint, cross-project endpoint mismatch, and cross-user endpoint mismatch).
  - Query parameter validation (HTTP 400 for limit < 1, limit > 100, non-integer limit, negative offset, non-integer offset, malformed routeId UUID, malformed scenarioId UUID, statusCode outside 100–599, unsupported httpMethod, unsupported failureType, and unknown query parameters).
  - Empty history handling (HTTP 200 with empty array, total 0, and hasMore false).
  - Data shape, projection, and privacy (exact 14 fields with expected types, null statusCode and null failureType preservation, and zero exposure of request/response bodies, query strings, or headers).
  - Pagination and stable ordering (default 50/0, custom limit/offset across pages, disjoint page checks, and deterministic tie-breaking on identical timestamps via `id DESC`).
  - Query filtering (filtering by routeId, scenarioId, statusCode, httpMethod, failureType, combined AND filters, and non-matching filters returning empty history).
  - Cross-resource isolation (strictly excludes records from sibling endpoints, other projects, and other users).
  - Preserved historical records (verifies records retain routeId: null, scenarioId: null, and original scenarioName after route deletion).

### 14. Seven-day request-history retention cleanup service & scheduler (Express + Drizzle + PostgreSQL)
- **Domain service:** Implemented in `apps/api/src/history/history.retention.ts` with types in `apps/api/src/history/history.types.ts`.
- **Exact 7-day boundary:** Computes `cutoffDate = now - (retentionDays * 86,400,000 ms)`. Deletes records where `createdAt < cutoffDate` strictly. Records created at or after the cutoff are preserved.
- **Bounded batch deletion:** Deletes stale records in configurable batches (default 500 records), up to `maxBatches` (default 10 batches, maximum 5,000 records per run), to avoid long row locks, transaction log spikes, or connection monopolization.
- **Index-backed deletion:** Queries oldest stale record IDs using the existing `request_history_created_at_idx` index on `created_at`, then deletes by primary key IDs (`WHERE id IN (...)`).
- **PostgreSQL advisory locking & overlap prevention:**
  - In-process boolean flag (`running`) prevents overlapping scheduled runs within a single instance.
  - Cross-process transaction-level PostgreSQL advisory lock (`pg_try_advisory_xact_lock(6001099688407487316::bigint)`) guarantees single-worker execution across clustered instances or zero-downtime deployments.
  - Because transaction-level advisory locks are held inside `db.transaction`, the lock is bound to the single checked-out connection and automatically released by PostgreSQL on commit or rollback, preventing connection pool leaks.
- **In-process scheduler (`createRetentionScheduler`):**
  - Runs completely out-of-band; never called in the public mock request path.
  - Initial delay: executes once after server startup (10,000 ms default), mitigating Render Free spin-down wakeups.
  - Recurring interval: runs hourly (3,600,000 ms default).
  - Unref'd timers allow the Node.js event loop to exit naturally without timer leaks.
  - Integrated into graceful shutdown in `apps/api/src/shutdown.ts`: `stopBackgroundJobs` cancels active timers and awaits in-flight retention execution, and `drainPendingWork` (`apps/api/src/history/history.tracker.ts`, `34fcaae`) awaits all pending mock history writes between HTTP server closure and database pool termination.
- **Fail-safe logging:** Cleanup errors are caught and logged to stderr (`console.error`) without crashing the API or creating unhandled promise rejections.
- **Zero migrations:** Operates on the existing `request_history` table and existing `request_history_created_at_idx` index.
- **Test coverage (18 tests in `apps/api/src/history/`):**
  - `history.retention.test.ts` (10 unit tests): exact 7-day cutoff calculation, custom retention days (1, 30), invalid date rejection, non-positive retention days rejection, default constants export, disabled scheduler timer bypass, start idempotency, stop timer cancellation, in-process overlap skipping, and error catching/logging.
  - `history.retention.integration.test.ts` (8 PostgreSQL integration tests): exact 7-day boundary verification (1ms before cutoff deleted, 8 days old deleted, exact cutoff preserved, 1ms after cutoff preserved, 1 hour old preserved), explicit cutoffDate support, multi-batch deletion (12 stale records in 3 batches of 5), maxBatches execution cap with `hasMore: true`, zero stale records handling, concurrent advisory lock contention (verifying clean skip while secondary connection holds lock, and successful subsequent run after lock release), preservation of unrelated tables (`projects`, `endpoints`, `routes`, `scenarios`, `usage_records`), and live scheduler background execution with clean stop.

### 15. Built-in request tester — Stage 1 server execution route (Next.js + Test Runner)
- **Architecture:** Browser client communicates with a secure Next.js server route (`POST /api/test-mock`), which delegates execution to an isolated server-side runner (`executeTestRequest` in `apps/web/src/lib/test-runner.ts`) forwarding requests to the Express mock API (`/mock/:publicId/:path`).
- **Server-only origin validation:** Resolves upstream destination exclusively from server environment variable `API_BASE_URL` (`resolveApiBaseUrl`). Rejects missing URL, unsupported protocols (must be `http:` or `https:`), embedded user credentials, subpaths, query strings, and fragments.
- **Strict path traversal & encoding safety:**
  - `validateEndpointPublicId` strictly validates format: `/^ep_[A-Za-z0-9_-]{16,64}$/`.
  - `validateAndNormalizePath` bounds path size to 2,048 UTF-8 bytes (`MAX_PATH_BYTES`).
  - Rejects literal `?` and `#` (query parameters must be supplied exclusively through the `query` object).
  - Rejects literal backslashes `\` and control characters (ASCII 0x00–0x1F, 0x7F).
  - Rejects encoded percent signs (`%25`) in path segments to prevent nested/double percent-encoding traversal attacks.
  - Rejects malformed percent-encoding (`%(?![0-9a-fA-F]{2})`).
  - Decodes remaining path segments exactly once via `decodeURIComponent`.
  - Rejects decoded `.` and `..` traversal segments, decoded slashes (`/`), decoded backslashes (`\`), and decoded control characters.
  - Normalizes multiple consecutive slashes into a single slash and normalizes percent-hex sequences to uppercase.
  - Pins destination URL strictly to `${baseUrl.origin}/mock/${publicId}${normalizedPath}`.
- **Request forwarding & header sanitization:**
  - `validateAndFilterHeaders` automatically strips cookies (`cookie`, `set-cookie`) and hop-by-hop headers (`host`, `connection`, `content-length`, `transfer-encoding`, `keep-alive`, `upgrade`, `proxy-authorization`, `proxy-authenticate`). Note that `te` is not in this list and is not filtered.
  - Validates header names against RFC 7230 token rules and values against safe character sets, strictly rejecting CR/LF injection (`/[\r\n]/`).
  - Enforces entry and aggregate size limits (max 50 headers, max 256 bytes per name, max 8 KiB per value, max 256 KiB total).
  - Validates query parameters (`validateAndBuildQuery`): max 50 entries, max 256 bytes per key, max 4,096 bytes (4 KiB) per value, max 64 KiB total, serializing arrays safely via `URLSearchParams`.
  - Ambient session cookies and incoming browser headers are not forwarded; only explicit user-configured headers are transmitted.
- **HTTP method and request body bounds:**
  - `validateMethodAndBody` disallows bodies on `GET` and `HEAD` requests.
  - Permitted methods: `GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `OPTIONS`, `HEAD`.
  - Request body payload is limited to 1 MiB (`MAX_REQUEST_BODY_BYTES = 1_048_576`), matching Express `/mock`'s 1 MiB streaming limit.
- **Streaming size limits & early rejection:**
  - `POST /api/test-mock` streams the incoming HTTP request stream chunk-by-chunk with an active 8 MiB byte budget (`MAX_INCOMING_ENVELOPE_BYTES = 8_388_608`), cancelling the reader and returning HTTP 413 Payload Too Large before `JSON.parse` if exceeded.
  - Upstream response body is streamed chunk-by-chunk with an active 2 MiB ceiling (`MAX_UPSTREAM_RESPONSE_BYTES = 2_097_152`). If exceeded, cancels the stream immediately (`reader.cancel()`) and returns `outcome: "response_too_large"`.
  - `HEAD` requests and bodyless status codes (204, 205, 304, or null body) return `body: null` immediately without streaming.
- **Repeated response headers & Set-Cookie:**
  - Iterates over WHATWG Fetch `headers.entries()` in `formatResponseHeaders`. In Node Fetch, `headers.entries()` yields separate entries for each `Set-Cookie` header, so repeated `Set-Cookie` headers are preserved as individual `{ name: "set-cookie", value }` objects. All other multi-value response headers of the same name are combined by Node Fetch into a single comma-delimited string per RFC 9110 / Fetch Standard.
- **Cancellation, timeouts & outcome classification:**
  - High-resolution execution duration is measured via `performance.now()`.
  - Upstream request timeout defaults to 35 seconds (`DEFAULT_UPSTREAM_TIMEOUT_MS = 35_000`).
  - Client cancellation via incoming `request.signal` propagates upstream to cancel in-flight requests, and returns structured `TestMockExecutionResult` with HTTP 499 preserving duration and cancellation error details.
  - Connection resets and socket hangups (`ECONNRESET`, `UND_ERR_SOCKET`, `EPIPE`) are classified as `outcome: "connection_reset"`, preserving any status code and headers received before reset.
  - OS-level `ETIMEDOUT` errors are classified as `outcome: "network_error"` unless the runner's own timeout timer has fired (which yields `outcome: "timeout"`).
  - Upstream HTTP 429 and HTTP 504 status codes are classified as `outcome: "http_error"`.
- **Next.js Route Configuration:**
  - `export const runtime = "nodejs"`
  - `export const dynamic = "force-dynamic"`
  - `export const maxDuration = 60`
- **Frontend UI status:** Task 2B / Stage 2 (the Request Tester UI at `/tester`, sidebar/mobile navigation entry points, Dashboard `Test Request` link, `RequestBuilder`, and `ResponseInspector`) is implemented and committed in `0611690` on top of `8fc92e6`; live multi-process integration is verified locally by E2E-2 (`e2e/core-workflow.spec.ts`).
- **Test coverage (51 tests in `apps/web`):**
  - `apps/web/src/app/api/test-mock/route.test.ts` (10 tests): exports validation (`nodejs`, `force-dynamic`, `maxDuration = 60`, `POST` only), empty body (400), envelope limit (413), malformed JSON (400), non-object JSON (400), validation errors (400), decoded body limit (413), unconfigured `API_BASE_URL` (500), successful execution (200), and client cancellation with structured result (499).
  - `apps/web/src/lib/test-runner.test.ts` (41 tests): `API_BASE_URL` resolution and origin validation (5 tests), public ID validation (2 tests), path safety and traversal (9 tests), method and body compatibility (4 tests), headers filtering and size limits (4 tests), query parameters validation and serialization (3 tests), connection reset detection (2 tests), and upstream execution (12 tests covering duration, 429 as http_error, 504 as http_error, bodyless status codes, oversized response streaming cap with cancellation, pre-header reset, mid-stream reset with header preservation, runner timeout, client cancellation propagation, generic network errors, untimed `ETIMEDOUT` as network error, and timed `ETIMEDOUT` as timeout).

### 16. Next.js Management API Proxy (Backend Completion Audit — Task 2)
- **Architecture:** Browser client interacts with Next.js same-origin management API proxy route (`/api/projects/[[...path]]`), which securely forwards authenticated requests to the Express API (`/api/projects/*`), keeping Better Auth session cookies first-party and preventing cross-origin/third-party cookie restrictions (ADR-004). Implemented in `apps/web/src/app/api/projects/[[...path]]/route.ts` and isolated core handler in `apps/web/src/lib/management-proxy.ts`.
- **Server-only origin validation:** Resolves upstream destination exclusively from server environment variable `API_BASE_URL` (`resolveApiBaseUrl`). Rejects missing URL, unsupported protocols (must be `http:` or `https:`), embedded user credentials, subpaths, query strings, and fragments with HTTP 500 without leaking config or URL fragments.
- **Strict path traversal & safety:**
  - Validates path segments against safe character regex (`/^[A-Za-z0-9._~!$&'()*+,;=:@-]+$/`).
  - Explicitly rejects `.` and `..` traversal segments, embedded slashes, backslashes, percent-encoded separators (`%2F`, `%2e`), and control characters with HTTP 400 (`invalid management path`).
  - Preserves incoming query parameters directly on the forwarded upstream request.
- **HTTP method routing & body rules:**
  - Forwards `GET`, `POST`, `PATCH`, `DELETE`, `HEAD`, `OPTIONS`. Rejects unsupported methods with HTTP 405 Method Not Allowed and `Allow: GET, POST, PATCH, DELETE, HEAD, OPTIONS`.
  - Disallows request bodies on `GET` and `HEAD` requests (returns HTTP 400 if `content-length` or body stream is provided).
- **8 MiB request body limit:**
  - Validates declared `Content-Length` upfront, rejecting malformed values with HTTP 400 and declared sizes exceeding 8 MiB (`MANAGEMENT_PROXY_MAX_REQUEST_BODY_BYTES = 8_388_608`) with HTTP 413.
  - Enforces byte budget on chunked streams chunk-by-chunk, cancelling the incoming reader upon budget overflow and returning HTTP 413.
- **Direct response streaming & bodyless statuses:**
  - Streams upstream response bodies directly to the browser (`new Response(upstream.body, ...)`) without buffering the full response in memory.
  - Bodyless responses (HTTP 204, 205, 304, and method `HEAD`) cancel the upstream body stream and return `body: null`.
- **Header & cookie handling:**
  - Request header allowlist: `accept`, `accept-language`, `content-type`, `cookie`, `origin`, `referer`, `user-agent` (strips `host`, `x-forwarded-*`, and arbitrary client headers).
  - Response header allowlist: `allow`, `cache-control`, `content-language`, `content-type`, `expires`, `location`, `pragma`, `vary` (defaults `cache-control` to `no-store` if missing, preserves upstream cache headers).
  - Preserves multiple `Set-Cookie` headers individually via `upstream.headers.getSetCookie()`.
- **Timeouts, cancellation & error mapping:**
  - Combines browser `request.signal` with a 30-second upstream timeout signal (`MANAGEMENT_PROXY_UPSTREAM_TIMEOUT_MS = 30_000`) via `AbortSignal.any`.
  - Browser disconnect propagates upstream abort to cancel in-flight work and exits cleanly with HTTP 499 without error logging.
  - Upstream timeout before response headers returns HTTP 504 Gateway Timeout. Upstream connection failure before headers returns HTTP 502 Bad Gateway. Upstream timeout during response streaming terminates the readable stream.
- **Next.js Route Configuration:**
  - `export const runtime = "nodejs"`
  - `export const dynamic = "force-dynamic"`
  - Exports `GET`, `POST`, `PATCH`, `DELETE`, `HEAD`, `OPTIONS`.
- **Test coverage (51 tests in `apps/web`):**
  - `apps/web/src/app/api/projects/[[...path]]/route.test.ts` (8 tests): exports validation (`nodejs`, `force-dynamic`, all 6 methods), root `/api/projects` GET, POST creation, PATCH updating, DELETE, HEAD bodyless response, and OPTIONS.
  - `apps/web/src/lib/management-proxy.test.ts` (43 tests): root and nested subpaths with query preservation, POST/PATCH/DELETE body forwarding, OPTIONS allow headers, HEAD bodyless handling, 405 method rejection, GET/HEAD body rejection, request header allowlist & cookie forwarding, hop-by-hop header stripping, response header allowlist, individual Set-Cookie preservation, path traversal defense (9 test cases), 8 MiB Content-Length and chunked body limits with reader cancellation, malformed Content-Length rejection, stream read error handling, direct response body streaming, bodyless status cancellation (204, 205, 304), 30s default timeout verification, 504 pre-header timeout, mid-stream body timeout abort, 502 network failure, client cancellation with 499, already-aborted client request handling, and invalid `API_BASE_URL` rejection (8 test cases).

### 17. Project Monthly Usage & Quota Retrieval (Backend Completion Audit — Task 3)
- **Endpoint:** `GET /api/projects/:projectId/usage` implemented in `apps/api/src/projects/projects.router.ts` and core retrieval logic in `apps/api/src/quota/quota.service.ts` (`getProjectUsage`).
- **Authentication & ownership:** Enforces Better Auth session authentication (`requireAuth`), validates `projectId` as a UUID, and verifies project ownership via `projects.id = projectId AND projects.ownerId = userId`, returning HTTP 404 (`Project not found`) for nonexistent, foreign-owned, or mismatched projects.
- **Strictly read-only:** Computes the current UTC calendar-month billing period (`calculateMonthlyQuotaPeriod`) without incrementing `requests_used` and without inserting empty usage rows.
- **Default and stored quota preservation:** Uses `DEFAULT_QUOTA_LIMIT` (10,000) when no record exists for the month; preserves the database-stored `quota_limit` when an existing usage record is present.
- **Derived calculations:** Calculates `remainingRequests` (clamped to 0 if over quota or zero limit) and `percentUsed` (0 to 100+, handled safely if quota is 0).
- **Committed:** Committed in `9fe0897` (`feat(api): add project usage retrieval`). Verified with 21 quota tests and 49 project integration tests.

### 18. Per-Endpoint CORS Management API (Backend Completion Audit — Task 4A)
- **Endpoints:**
  - `POST /api/projects/:projectId/endpoints/:endpointId/cors`
  - `GET /api/projects/:projectId/endpoints/:endpointId/cors`
  - `DELETE /api/projects/:projectId/endpoints/:endpointId/cors/:corsId`
  Mounted in `apps/api/src/app.ts` under `/api/projects/:projectId/endpoints/:endpointId/cors` using `Router({ mergeParams: true })`.
- **Authentication & multi-tenant isolation:** All endpoints require Better Auth session authentication (`requireAuth`). Verifies parent project ownership and endpoint linkage in a single join query (`endpoints.id = endpointId AND endpoints.projectId = projectId AND projects.ownerId = userId`). Nonexistent, mismatched, or foreign resources return HTTP 404 (`Resource not found`, updated from `Project not found` in `c43bfc2`).
- **Strict origin canonicalization (`cors.utils.ts`):** Canonicalizes allowed origins using the standard WHATWG URL API. Normalizes scheme and host casing to lowercase, strips default ports (`:80` for HTTP, `:443` for HTTPS), preserves non-default ports (`:3000`, `:8080`), supports IPv4 and IPv6 bracketed origins, preserves literal `*` as the only wildcard, and strictly rejects control characters (`[\x00-\x1F\x7F]`) prior to trimming, backslashes, userinfo (including empty userinfo `@`), query strings, fragments, trailing slashes, paths, port 0, and non-HTTP(S) schemes with descriptive error messages (HTTP 400).
- **Wildcard & credentials invariant:** Rejects wildcard `*` with `allowCredentials: true` at the schema level with HTTP 400 (`Credentials cannot be enabled when origin is '*'`) and at the database level via PostgreSQL check constraint `endpoint_cors_wildcard_credentials_check`. `allowCredentials` defaults to `false`.
- **Concurrency & conflict handling:**
  - Creation executes within an atomic transaction acquiring `FOR KEY SHARE` row locks on `endpoints` and `projects`.
  - Catches PostgreSQL unique constraint violations (`endpoint_cors_endpoint_origin_unique`, code `23505`) and maps them deterministically to HTTP 409 Conflict (`Origin already configured for this endpoint`).
- **Deterministic ordering & projection:**
  - `GET /` orders results deterministically by `asc(endpointCors.createdAt), asc(endpointCors.id)`.
  - Projections explicitly include all five schema fields: `id`, `endpointId`, `origin`, `allowCredentials`, `createdAt`.
- **Atomic deletion:**
  - `DELETE /:corsId` executes an atomic single-statement DELETE scoped by owner ID and parent endpoint linkage (`inArray(endpointCors.endpointId, endpointOwnerSubquery)`), returning HTTP 204 No Content with an empty body on success and HTTP 404 for missing or mismatched resources.
  - Cascades cleanly on parent endpoint deletion via database foreign key `ON DELETE cascade`.
- **Dedicated CORS tests (68 tests):**
  - `apps/api/src/cors/cors.utils.test.ts` (21 unit tests): origin canonicalization, casing, default/non-default ports, IPv4/IPv6, control characters, userinfo, backslashes, paths, and rejected schemes.
  - `apps/api/src/cors/cors.schema.test.ts` (12 unit tests): UUID parameter validation, strict object validation, default credentials, wildcard invariant, and parsing transforms.
  - `apps/api/src/cors/cors.integration.test.ts` (35 PostgreSQL integration tests): unauthenticated requests (401), invalid cookies (401), parameter and body validation (400), parent hierarchy isolation across tenants (404), successful creation (201), duplicate origin conflict (409), canonically equivalent duplicate conflict (409), rule listing with ordering (200), rule deletion (204/404), and database cascade deletion.
- **Status:** Implemented, tested, code-reviewed, and approved. **Committed in e614e2c** (`feat(api): add per-endpoint CORS management`).

### 19. Per-Endpoint CORS Runtime Middleware & Preflight Handling (Backend Completion Audit — Task 4B)
- **Runtime middleware (`apps/api/src/mock/mock.router.ts`):**
  - Executed at Step 3.5 immediately following enabled public endpoint resolution and prior to route matching, quota admission, or history recording.
  - Skips database query entirely if `Origin` header is absent on incoming request.
  - Queries `endpointCors` scoped strictly to `endpoint.id` (`eq(endpointCors.endpointId, endpoint.id)`).
- **Origin matching & precedence (`apps/api/src/cors/cors.utils.ts`):**
  - Canonicalizes incoming `Origin` using `tryCanonicalizeOrigin` (reusing the WHATWG URL canonicalizer from Task 4A).
  - Deterministic evaluation: exact canonical match takes precedence over wildcard `*`.
  - Wildcard `*` match sets `origin: "*"` and guarantees `allowCredentials: false`.
  - Exact match sets `Access-Control-Allow-Credentials: true` only if configured on that exact rule; wildcard matches never enable credentials.
  - Malformed or unmatched origins return `null` and fail closed (receive zero CORS response headers).
- **Preflight OPTIONS interception:**
  - Evaluates `req.method === 'OPTIONS'`, `Origin` present, and non-empty `Access-Control-Request-Method` (safely handling string and string array values, rejecting whitespace-only methods).
  - For matched origins:
    - Sets `Access-Control-Allow-Origin: <origin>`.
    - Sets `Access-Control-Allow-Methods: GET, POST, PUT, PATCH, DELETE, HEAD, OPTIONS`.
    - Sets `Access-Control-Max-Age: 86400`.
    - Sets `Vary: Origin`.
    - Validates `Access-Control-Request-Headers` against RFC 9110 token grammar (`/^[a-zA-Z0-9!#$%&'*+\-.^_`|~]+$/`). Reflects valid headers in `Access-Control-Allow-Headers`; omits header if absent/empty; returns HTTP 400 Bad Request (`Malformed Access-Control-Request-Headers`) with CORS headers attached if malformed.
    - Early-returns HTTP 204 No Content with empty body.
    - Operates completely outside route resolution, quota admission, and history recording: consumes zero quota and writes zero history records. Succeeds with 204 even when monthly quota is exhausted.
  - For unmatched origins:
    - Preflight fallthrough: proceeds to route resolution without CORS headers (returns HTTP 405 Method Not Allowed if no OPTIONS route is configured).
- **Scenario response headers protection & Vary merging:**
  - In `defaultMockDispatchHandler`, iterates scenario `responseHeaders` and case-insensitively suppresses any header starting with `access-control-`, as well as the eight prohibited hop-by-hop/framing headers (`content-length`, `transfer-encoding`, `connection`, `keep-alive`, `proxy-connection`, `te`, `trailer`, `upgrade`) and any headers nominated by `Connection` (`apps/api/src/scenarios/response-headers.ts`, `8ff95bf`, `d712eaf`).
  - Merges scenario `Vary` tokens using `mergeVaryHeaders`: detects wildcard `*` among parsed tokens and normalizes to `*`, preserves existing tokens including system `Origin`, and deduplicates case-insensitively without allowing scenario headers to strip `Origin`.
- **Error response persistence:**
  - System CORS headers set at Step 3.5 survive downstream HTTP 404 (Route not found), HTTP 405 (Method Not Allowed), HTTP 429 (Quota exhausted), and HTTP 500 (Internal Server Error) responses. Missing or disabled endpoints reject before Step 3.5 and receive zero CORS headers.
- **Dedicated CORS runtime tests (23 integration tests, 22 new unit tests):**
  - `apps/api/src/cors/cors.utils.test.ts` (43 tests total, +22 tests): RFC 9110 token validation, request header parsing, malformed header list rejection, Vary appending and deduplication, wildcard Vary normalization, exact-over-wildcard origin matching, and credential suppression.
  - `apps/api/src/mock/mock.integration.test.ts` Suite 13 (23 tests): preflight 204 response, quota/history bypass, exhausted quota behavior, requested headers reflection, malformed requested headers 400 rejection, credentials handling, exact-over-wildcard precedence, wildcard matching, unmatched origin fallthrough, whitespace-only request method rejection, actual request headers, 404/405/429/500 error persistence, missing/disabled endpoint isolation, scenario header protection, and scenario Vary merging.
- **Status:** Implemented, tested, code-reviewed, and approved. **Committed in 5e0b14b** (`feat(api): enforce per-endpoint CORS at runtime`).

### 20. Per-Endpoint API Key Management API (Backend Completion Audit — Task 5A)
- **Endpoints:**
  - `POST /api/projects/:projectId/endpoints/:endpointId/api-keys`
  - `GET /api/projects/:projectId/endpoints/:endpointId/api-keys`
  - `POST /api/projects/:projectId/endpoints/:endpointId/api-keys/:apiKeyId/revoke`
  - `DELETE /api/projects/:projectId/endpoints/:endpointId/api-keys/:apiKeyId`
  Mounted in `apps/api/src/app.ts` under `/api/projects/:projectId/endpoints/:endpointId/api-keys` using `Router({ mergeParams: true })`.
- **Authentication & multi-tenant isolation:**
  - All endpoints require Better Auth session authentication (`requireAuth(auth)`).
  - Verifies parent project ownership and endpoint linkage in a single join query or subquery (`endpoints.id = endpointId AND endpoints.projectId = projectId AND projects.ownerId = userId`).
  - Missing, unauthorized, cross-tenant, or mismatched resources fail closed with generic HTTP 404 (`Resource not found`, updated from `Project not found` in `c43bfc2`) to avoid leaking resource existence.
- **Cryptographic key generation & one-time disclosure:**
  - Generates 256 bits (32 bytes) of cryptographically secure random entropy via `crypto.randomBytes(32)` (`generateRawApiKey`).
  - Formatted as `sh_live_${entropy.toString("base64url")}` (51 characters total: 8 prefix + 43 base64url characters).
  - Returned exactly once in the response body of `POST /` (`{ apiKey: { ...metadata, key: rawKey } }`).
  - Raw secret is never retrievable or exposed again.
- **Hash-only persistence & display prefix:**
  - Computes deterministic SHA-256 digest (`hashApiKey`) stored in `api_keys.key_hash`.
  - Raw key is never stored in the database.
  - Generates a safe display prefix (`createKeyPrefix`) stored in `api_keys.key_prefix` (`sh_live_8F1aBc9d...`, first 16 characters plus `...`) for UI identification without exposing credentials.
  - Projections for `GET /`, `POST /:apiKeyId/revoke`, and `DELETE /:apiKeyId` strictly omit `key` and `keyHash`.
- **Expiration validation & boundaries:**
  - `expiresAt`: optional, nullable ISO 8601 string accepting UTC `Z` or explicit timezone offsets (`offset: true`).
  - Validates that the timestamp represents a future date/time relative to validation time (`.superRefine`), transforming into `Date | null`. Past timestamps or invalid date strings fail validation with HTTP 400.
  - Expiration boundary helper (`isApiKeyExpired`) evaluates `expiry.getTime() <= now.getTime()`, cleanly handling `null`/`undefined`/invalid inputs without throwing.
- **Concurrency & row locking:**
  - Key creation (`POST /`) executes inside a database transaction (`db.transaction`) acquiring `FOR KEY SHARE` row locks on the parent `endpoints` and `projects` records, preventing concurrent parent deletion while allowing parallel key creations.
- **Idempotent revocation:**
  - `POST /:apiKeyId/revoke` updates `revoked_at` using `sql`COALESCE(${apiKeys.revokedAt}, NOW())``.
  - First invocation sets `revoked_at` to current timestamp; subsequent invocations return HTTP 200 with the exact same original revocation timestamp preserved.
- **Atomic deletion & cascade:**
  - `DELETE /:apiKeyId` executes an atomic single-statement DELETE scoped by owner ID and parent endpoint subquery (`inArray(apiKeys.endpointId, endpointOwnerSubquery)`), returning HTTP 204 No Content with an empty body on success and HTTP 404 for missing or mismatched resources.
  - Cascades cleanly on parent endpoint deletion via PostgreSQL foreign key `ON DELETE cascade`.
- **Dedicated API key tests (53 tests):**
  - `apps/api/src/api-keys/api-keys.utils.test.ts` (13 unit tests): prefix format, 51-char length, base64url charset, CSPRNG uniqueness, SHA-256 digest determinism/test vectors, display prefix slicing, and expiration boundary checks.
  - `apps/api/src/api-keys/api-keys.schema.test.ts` (19 unit tests): UUID parameter validation, name trimming, length bounds (1–100), future expiration date validation with `Z` and offsets, past date rejection, invalid date rejection, and extraneous field rejection.
  - `apps/api/src/api-keys/api-keys.integration.test.ts` (21 PostgreSQL integration tests): unauthenticated requests (401), invalid sessions (401), malformed parameters and validation failures (400), tenant isolation across all endpoints (404), successful creation with raw key and hash verification (201), expiring key creation (201), listing with ordering and secret omission (200), idempotent revocation (200), hard deletion (204/404), and parent endpoint cascade deletion.
- **Status:** Implemented, tested, independently reviewed, and approved. **Committed in e03390e** (`feat(api): add per-endpoint API key management`).

### 21. Mock Runtime API Key Authentication (Backend Completion Audit — Task 5B)
- **Runtime middleware placement (Step 3.6):**
  - Integrated into `apps/api/src/mock/mock.router.ts` immediately after enabled endpoint resolution and CORS preflight handling (Step 3.5), and before route resolution (Step 4), quota admission, and request history listener registration.
  - CORS preflight requests (`OPTIONS` with `Origin` and `Access-Control-Request-Method`) bypass API key authentication entirely, returning HTTP 204 No Content without credentials.
  - Early-rejection responses return immediately via Express, guaranteeing that unauthenticated or invalid requests consume zero quota and generate zero request history log entries.
- **Raw HTTP header extraction (`apps/api/src/api-keys/api-keys.utils.ts`):**
  - Implements `extractMockApiKeyCredentials(req.rawHeaders)` operating pairwise on Node.js `req.rawHeaders` (`i += 2`).
  - Completely avoids Node.js HTTP parser pitfalls where duplicate `x-api-key` headers are merged into comma-separated strings or duplicate `Authorization` headers are discarded.
  - Case-insensitively matches `x-api-key` and `authorization`.
  - Trims header values and ignores whitespace-only strings.
  - Identical duplicate header lines are accepted; conflicting duplicate header lines return `conflicting_duplicates` (HTTP 400).
  - Parses Bearer tokens case-insensitively (`/^bearer(\s+.*)?$/i`). Multi-token strings, missing tokens, and unsupported schemes are classified as `malformed_authorization` (HTTP 400 if `x-api-key` is also provided, HTTP 401 if standalone).
  - Conflicting credentials between `x-api-key` and `Authorization` headers are detected and rejected with `conflicting_headers` (HTTP 400).
  - Error result variants (`MockApiKeyExtractionResult`) never carry raw credential values, eliminating the risk of accidental secret leakage or logging.
- **Single-statement PostgreSQL snapshot evaluation:**
  - Evaluates both endpoint key configuration status and credential hash match in a single atomic SQL statement:
    ```sql
    SELECT
      EXISTS (SELECT 1 FROM api_keys WHERE endpoint_id = ${endpoint.id}::uuid) AS "hasKeys",
      k.id,
      k.key_hash AS "keyHash",
      k.revoked_at AS "revokedAt",
      (k.expires_at IS NOT NULL AND k.expires_at <= NOW()) AS "isExpired"
    FROM (SELECT 1) AS _d
    LEFT JOIN api_keys k
      ON k.endpoint_id = ${endpoint.id}::uuid AND k.key_hash = ${candidateKeyHash};
    ```
  - Evaluates both existence and credential match against the exact same database snapshot, eliminating race conditions between key creation/revocation and authentication.
  - Relies on PostgreSQL `NOW()` for consistent time-of-check evaluation of `expires_at`.
- **Public endpoint immunity:**
  - Endpoints with zero configured API key records (`hasKeys === false`) are completely immune to authentication checks.
  - Requests to public endpoints succeed normally despite missing credentials, invalid keys, revoked keys, expired keys, malformed authorization schemes, conflicting credentials, or conflicting duplicate headers.
- **Protected endpoint decision matrix:**
  - When `hasKeys === true`:
    - No credentials supplied: HTTP 401 Unauthorized (`{"error": "API key required"}`).
    - Conflicting duplicate headers or conflicting headers: HTTP 400 Bad Request (`{"error": "Conflicting API key headers provided"}`).
    - Malformed Authorization with non-empty `x-api-key`: HTTP 400 Bad Request (`{"error": "Conflicting API key headers provided"}`).
    - Malformed Authorization without `x-api-key`: HTTP 401 Unauthorized (`{"error": "Invalid API key format"}`).
    - Key not found / candidate hash mismatch: HTTP 401 Unauthorized (`{"error": "Invalid API key"}`).
    - Revoked key (`revokedAt !== null`): HTTP 401 Unauthorized (`{"error": "API key has been revoked"}`).
    - Expired key (`isExpired === true`): HTTP 401 Unauthorized (`{"error": "API key has expired"}`).
- **Revocation precedence over expiration:**
  - Revocation is checked before expiration. A key that is both revoked and expired is deterministically rejected with `401 {"error": "API key has been revoked"}`.
- **Cross-endpoint isolation:**
  - SQL join condition scopes key lookup strictly to `k.endpoint_id = ${endpoint.id}::uuid`. API keys created for Endpoint A cannot authenticate requests for Endpoint B.
- **CORS preservation:**
  - System CORS headers set during Step 3.5 are preserved on all 400 and 401 authentication rejection responses.
- **Dedicated Task 5B tests (44 tests):**
  - `apps/api/src/api-keys/api-keys.utils.test.ts` (14 new unit tests; 27 unit tests total): verifies pairwise extraction, case-insensitivity, whitespace trimming, whitespace-only ignoring, identical duplicate acceptance, conflicting duplicate rejection, Bearer token extraction, multi-token rejection, unsupported scheme rejection, cross-header conflict detection, matching cross-header resolution, and zero credential leakage on error variants.
  - `apps/api/src/mock/mock.integration.test.ts` Suite 14 (30 integration tests; 154 integration tests total): public endpoint immunity across all 7 malformed/conflicting scenarios, protected endpoint rejection matrix, identical duplicate header acceptance, Bearer authorization, cross-endpoint isolation, revocation precedence over expiration, quota and history recording bypass, CORS preflight functionality, and CORS header preservation on 400/401 responses.
- **Status:** Implemented, tested, independently code-reviewed, and approved (Verdict: APPROVE, 0 findings). Committed in `acc7f2f`.

### 22. Backend Account Deletion Cascade Endpoint (Backend Completion Audit — Task 6)
- **Module & mounting:**
  - `createAccountRouter` implemented in dedicated module `apps/api/src/account/account.router.ts`.
  - Mounted under `/api/account` in `apps/api/src/app.ts` when database is available.
- **Authentication & identity scoping:**
  - Protected by `requireAuth(auth)` middleware.
  - Target user identity is derived strictly and exclusively from the authenticated session (`req.user.id`).
  - Never accepts client-supplied user IDs from request body, query parameters, or URL path parameters.
- **Deletion mechanics & response:**
  - Single atomic statement executes `DELETE FROM auth.user WHERE id = req.user.id RETURNING id`.
  - Missing or already deleted accounts return HTTP 404 Not Found (`{"error": "Not Found", "message": "Account not found"}`).
  - Successful deletion returns HTTP 204 No Content with an empty response body (`res.status(204).end()`).
- **PostgreSQL cascade across all 11 dependent tables:**
  - Relies entirely on database-level `ON DELETE CASCADE` foreign keys across all 11 user-dependent tables:
    1. `auth.user` (deleted directly by statement)
    2. `auth.account` (`user_id -> auth.user.id ON DELETE CASCADE`)
    3. `auth.session` (`user_id -> auth.user.id ON DELETE CASCADE`)
    4. `public.projects` (`owner_id -> auth.user.id ON DELETE CASCADE`)
    5. `public.endpoints` (`project_id -> projects.id ON DELETE CASCADE`)
    6. `public.routes` (`endpoint_id -> endpoints.id ON DELETE CASCADE`)
    7. `public.scenarios` (`route_id -> routes.id ON DELETE CASCADE`)
    8. `public.scenario_conditions` (`scenario_id -> scenarios.id ON DELETE CASCADE`)
    9. `public.api_keys` (`endpoint_id -> endpoints.id ON DELETE CASCADE`)
    10. `public.endpoint_cors` (`endpoint_id -> endpoints.id ON DELETE CASCADE`)
    11. `public.usage_records` (`project_id -> projects.id ON DELETE CASCADE`)
    12. `public.request_history` (`project_id -> projects.id ON DELETE CASCADE`, `endpoint_id -> endpoints.id ON DELETE CASCADE`)
- **Immediate session invalidation:**
  - Deleting `auth.user` immediately cascade-deletes all active session records in `auth.session`.
  - Per ADR-016, session cookie caching is disabled; subsequent requests using the deleted session token query PostgreSQL and immediately receive HTTP 401 Unauthorized.
- **Dedicated Task 6 integration tests (8 tests in `apps/api/src/account/account.integration.test.ts`):**
  - **Suite 1: Authentication and Session Rejection (401):**
    - `1.1`: Rejects unauthenticated deletion request with HTTP 401.
    - `1.2`: Rejects deletion request with non-existent session cookie with HTTP 401.
    - `1.3`: Rejects deletion request with expired session timestamp with HTTP 401, verifying user data is not deleted.
  - **Suite 2: Complete Account Deletion and Cascade Verification (204 + empty response):**
    - `2.1`: Deletes account returning HTTP 204 with empty body, and verifies targeted primary key removal across all 11 dependent tables.
  - **Suite 3: Multi-User Data Isolation:**
    - `3.1`: Deletes User A while leaving User B and all User B's resources across all 11 tables completely intact, and confirms User B can still successfully make authenticated requests.
  - **Suite 4: Immediate Session Invalidation After Account Deletion:**
    - `4.1`: Reusing User A's previously valid session cookie after deletion fails immediately with HTTP 401 across both `DELETE /api/account` and `GET /api/projects`.
  - **Suite 5: Client-Supplied Parameter Immunity:**
    - `5.1`: Ignores client-supplied `userId` in request body and only deletes the authenticated caller.
    - `5.2`: Ignores client-supplied `userId` in query parameters and only deletes the authenticated caller.
- **Status:** Implemented, tested, independently code-reviewed, and approved (Verdict: APPROVE, 0 findings). Committed in `9bc947e`.

### 23. Continuous Integration Pipeline (Backend Completion Audit — Task 7)
- **Workflow configuration:**
  - Authored at `.github/workflows/ci.yml`.
  - Configured with top-level `permissions: contents: read`.
  - Triggers on `push` to `main`, `pull_request` targeting `main`, and manual dispatch (`workflow_dispatch`).
  - Concurrency control via `group: ${{ github.workflow }}-${{ github.ref }}` with `cancel-in-progress: ${{ github.event_name == 'pull_request' }}` cancels redundant PR runs while preserving main branch pushes.
- **Two independent parallel jobs (`api` and `web`):**
  - **API job (`jobs.api`):**
    - Runs on `ubuntu-latest` with Node.js 22 (`actions/setup-node@v4` with `cache: "npm"`) and clean installation (`npm ci`).
    - Uses full git history checkout (`fetch-depth: 0`).
    - Validates commit range whitespace via `git diff --check` (`origin/${{ github.base_ref }}...HEAD` for PRs, `${{ github.event.before }}..${{ github.sha }}` for pushes).
    - Prevents V8 GC SIGSEGV under Node 22 via `NODE_OPTIONS: "--max-old-space-size=4096"`.
    - Provisions a dedicated PostgreSQL 17 service container (`postgres:17-alpine`) with health checks (`pg_isready`) on host port `5432:5432`.
    - Configures `DATABASE_URL` and `TEST_DATABASE_URL` both pointing to local `shadowapi_test`, satisfying database safety checks in `apps/api/src/db/config.ts`.
    - Applies reviewed Drizzle migrations (`npm run db:migrate --workspace=@shadowapi/api`) before running tests.
    - Executes API typecheck (`npm run typecheck --workspace=@shadowapi/api`), API production build (`npm run build --workspace=@shadowapi/api`), and the full API test suite (`npm test --workspace=@shadowapi/api`, 30 test files, 1,235 tests).
  - **Web job (`jobs.web`):**
    - Runs on `ubuntu-latest` with Node.js 22 (`actions/setup-node@v4` with `cache: "npm"`).
    - Configures `API_BASE_URL: "http://127.0.0.1:3001"` and `BETTER_AUTH_URL: "http://localhost:3000"`.
    - Executes Web typecheck (`npm run typecheck --workspace=@shadowapi/web`), Web test suite (`npm test --workspace=@shadowapi/web`, 10 test files, 161 tests), and Web production build (`npm run build --workspace=@shadowapi/web`, `next build`).
- **Validation status & limitations:**
  - Workflow YAML syntax, structure, step order, and expressions validated locally via Python YAML parser (`yaml.safe_load`).
  - Whitespace check validated with `git add -N .github/workflows/ci.yml && git diff --check` (clean, 0 errors).
  - Database safety check validated directly against `apps/api/src/db/config.ts`.
  - **Remote GitHub Actions execution has not yet been verified on GitHub.**
  - **actionlint was not installed on the system, so actionlint validation remains outstanding.**
- **Status:** Implemented, locally validated, and committed (historical). Remote GitHub Actions execution on the current working tree and `actionlint` validation remain unverified. **Update (CI hardening, uncommitted):** workflow now includes job timeouts, SHA-pinned actions, a `TEST_DATABASE_URL` fail-fast guard, a migration drift check, E2E lint/typecheck steps, `E2E_WEB_MODE=production` for E2E, and an always-generated Playwright HTML report. Verified locally only; see the latest local verification entry at the top of this document.

### 24. Relevant commit history
- `34fcaae` `fix(api): drain pending history writes during shutdown` *(unpushed on `main`)*
- `d712eaf` `fix(api): filter unsafe mock response headers at runtime` *(unpushed on `main`)*
- `8ff95bf` `fix(api): reject prohibited mock response headers` *(unpushed on `main`)*
- `9bc947e` `feat(api): add authenticated account deletion cascade`
- `acc7f2f` `feat(api): enforce mock endpoint API key authentication`
- `e03390e` `feat(api): add per-endpoint API key management`
- `5e0b14b` `feat(api): enforce per-endpoint CORS at runtime`
- `e614e2c` `feat(api): add per-endpoint CORS management`
- `9fe0897` `feat(api): add project usage retrieval`
- `37d297f` `feat(web): add management API proxy`
- `b644d93` `feat(web): add secure mock request execution route`
- `18ef63e` `feat(api): add seven-day request history retention`
- `e8dafaa` `feat(api): add quota enforcement and request history`
- `69edb13` `feat(api): add mock failure simulation`
- `fa658d8` `feat(api): add artificial mock response delay`
- `d3b19e6` `docs: document conditional mock serving`
- `853f14e` `feat(api): implement conditional mock serving`
- `0c738e4` `feat(api): add public mock serving`
- `24fd844` `docs: document scenario condition editing`
- `8bd482e` `test(api): verify condition-only scenario updates`
- `071c2fb` `docs: document scenario deletion`
- `0c6cdec` `feat(api): add scenario deletion`
- `4405571` `docs: document scenario updating`
- `6ccc467` `feat(api): add scenario updating`
- `655d9b4` `docs: document scenario retrieval`
- `17bdd8e` `feat(api): add scenario retrieval`
- `1af231f` `feat(api): add conditional scenario creation`
- `e960839` `docs: document scenario listing`
- `885051e` `feat(api): add scenario listing`
- `faf81a5` `feat(api): add route deletion`
- `df8cc88` `docs: reconcile route updating status`
- `90f23c1` `feat(api): add route updating`
- `531b283` `docs: reconcile route retrieval status`
- `66d533c` `feat(api): add route retrieval`
- `cdee81d` `docs: reconcile route listing status`
- `3cc3c75` `feat(api): add route listing`
- `6867bc0` `docs: reconcile route creation status`
- `e107333` `feat(api): add route creation`
- `4247f6e` `feat(api): add route path normalization`
- `c423b5a` `feat(api): add endpoint deletion`
- `faadc5a` `feat(api): add endpoint updating`
- `09b65e1` `feat(api): add endpoint retrieval`
- `972a65d` `feat(api): add endpoint listing`
- `b0c29d5` `feat(api): add endpoint creation`
- `75feca2` `docs: reconcile project CRUD implementation status`
- `beb186c` `feat(api): add project deletion endpoint`
- `daa73bc` `feat(api): add project update endpoint`
- `8f2f177` `feat(api): add project retrieval endpoint`
- `7229d1a` `feat(api): add project listing endpoint`
- `94c12b9` `feat(api): add project creation endpoint`
- `bdd8965` `feat(db): add application database schema`
- `a130a92` `feat(web): add protected dashboard and session handling`
- `05d567a` `feat(web): add Better Auth sign-in page`
- `5c3ab11` `feat(web): add Better Auth sign-up page`
- `e733d01` `test(api): verify automatic sign-in after registration`
- `994c768` `test(api): add Better Auth PostgreSQL integration tests`
- `8191500` `feat(api): integrate Better Auth with Express`
- `be14469` `feat(api): add Better Auth session middleware`
- `1be4096` `feat(api): add Better Auth persistence foundation`
- `c8c3741` `feat(api): add Better Auth configuration foundation`
- `ada3db7` `feat(web): add hardened authentication proxy`
- `23d6753` `feat(api): add PostgreSQL database foundation`
- `34cd4ab` `feat: add local PostgreSQL development setup`
- `d04dfd3` `feat: establish initial application foundation`

### 25. Verification and test execution results
- **CI and test coverage hardening local verification (subsequently committed in `39546b3` and pushed through `c7e5c02`):**
  - Root lint passed (`npm run lint`, 0 errors, 96 existing warnings), including `lint:e2e`.
  - Root typecheck passed (`npm run typecheck`), including `typecheck:e2e`.
  - API: **68/68 files, 2,004/2,004 tests passed** (`npm test --workspace=@shadowapi/api`).
  - Web: **83/83 files, 904/904 tests passed** (`npm test --workspace=@shadowapi/web`).
  - MCP: **10/10 files, 92/92 tests passed** (`npm test --workspace=@shadowapi/mcp`).
  - API build (`npm run build --workspace=@shadowapi/api`) and MCP build (`npm run build --workspace=@shadowapi/mcp`) passed; Web production build passed inside the E2E production web-server command.
  - Playwright E2E: **6/6 specs passed** via `E2E_WEB_MODE=production npm run test:e2e` against local test services and the compiled Next.js build.
  - `git diff --check`: passed.
  - **CI status:** Subsequently committed (`39546b3`), pushed to `origin/main`, and passed all four GitHub Actions jobs (`api`, `web`, `mcp`, `e2e`) on `59d757a`, `cad67dc`, and `c7e5c02`.
- **Latest Task 1B local verification (Authentication Proxy Client-IP Signing & Express Auth Rate Limiting — before commit):**
  - **Tasks completed:** Task 1B-1 (shared client-IP canonicalization & HMAC-SHA256 signing utilities), Task 1B-2 (Next.js `/api/auth/*` proxy signing & rate-limit response header forwarding), Task 1B-3A (Express client-IP verification middleware, startup secret validation, and local socket-IP fallback), and Task 1B-3B (category-based Express authentication rate limiting replacing Better Auth's built-in rate limiter, `/64` IPv6 bucketing, and Better Auth integration test correction in `apps/api/src/app.test.ts` preserving the real `auth.handler(req)` response).
  - **Independent review:** Completed across Tasks 1B-1, 1B-2, 1B-3A, 1B-3B, and the full Task 1B integration audit.
  - **Web (`@shadowapi/web`):**
    - `npm test --workspace=@shadowapi/web`: **38 test files passed (38), 478 tests passed (478)**, 0 failed (including `src/lib/auth-proxy.test.ts` [42], `src/lib/client-ip-signature.test.ts` [7], `src/app/api/auth/[...path]/route.test.ts` [4]).
    - `npm run typecheck --workspace=@shadowapi/web`: passed (`0` errors).
    - `npm run build --workspace=@shadowapi/web`: passed (`next build`).
  - **API (`@shadowapi/api`):**
    - `npm test --workspace=@shadowapi/api`: **36 test files passed (36), 1,374 tests passed (1374)**, 0 failed (including `src/auth/client-ip-signature.test.ts` [12], `src/auth/client-ip-middleware.test.ts` [7], `src/auth/auth-rate-limit.test.ts` [7], `src/app.test.ts` [19 — including the corrected Better Auth integration test], `src/auth/auth.test.ts` [8], `src/auth/auth.integration.test.ts` [14], `src/server-config.test.ts` [63]).
    - `npm run typecheck --workspace=@shadowapi/api`: passed (`0` errors).
    - `npm run build --workspace=@shadowapi/api`: passed (`tsc -p tsconfig.build.json`).
  - **Git & deployment state:** `git diff --check` clean. These results were verified before commit; the Task 1B changes are now committed in `7cb468f`, `40c96fb`, `b277e1d`, and `a78a54d` and are not deployed. Production deployment verification on Vercel + Render remains outstanding.

Executed and observed during the earlier Backend Completion Audit inspection (historical baseline):
- **Command:** `npm test --workspace=@shadowapi/api` (full API test suite):
  - **API:** 30 test files, 1,235 passed in full API verification run (0 failures):
    - `src/account/account.integration.test.ts` (8 tests)
    - `src/api-keys/api-keys.integration.test.ts` (21 tests)
    - `src/api-keys/api-keys.schema.test.ts` (19 tests)
    - `src/api-keys/api-keys.utils.test.ts` (27 tests: 13 for Task 5A + 14 for Task 5B)
    - `src/cors/cors.integration.test.ts` (35 tests)
    - `src/cors/cors.schema.test.ts` (12 tests)
    - `src/cors/cors.utils.test.ts` (43 tests)
    - `src/endpoints/endpoints.integration.test.ts` (77 tests: 22 creation + 9 listing + 10 retrieval + 23 update + 13 deletion)
    - `src/routes/routes.integration.test.ts` (118 tests: 41 creation + 15 listing + 16 retrieval + 28 update + 18 deletion)
    - `src/scenarios/scenarios.integration.test.ts` (207 tests: 24 listing + 68 creation + 25 retrieval + 33 update + 25 deletion + 32 schema unit tests)
    - `src/mock/mock.integration.test.ts` (154 tests: 37 route/method/default + 16 streaming body + 10 conditional evaluation + 10 delay + 14 failure simulation + 6 quota admission + 8 history recording + 23 CORS runtime & preflight + 30 API key runtime authentication)
    - `src/mock/mock.evaluator.test.ts` (43 unit tests)
    - `src/quota/quota.test.ts` (10 unit tests)
    - `src/quota/quota.integration.test.ts` (11 integration tests)
    - `src/history/history.test.ts` (6 unit tests)
    - `src/history/history.integration.test.ts` (5 integration tests)
    - `src/history/history.router.integration.test.ts` (37 integration tests)
    - `src/history/history.retention.test.ts` (10 unit tests)
    - `src/history/history.retention.integration.test.ts` (8 integration tests)
    - `src/routes/routes.utils.test.ts` (45 tests)
    - `src/projects/projects.integration.test.ts` (49 tests: 39 CRUD + 10 usage retrieval)
    - `src/validation/mock-endpoint-config.test.ts` (192 tests)
    - `src/db/config.test.ts` (31 tests)
    - `src/auth/config.test.ts` (20 tests)
    - `src/auth/auth.integration.test.ts` (13 tests)
    - `src/auth/auth.test.ts` (7 tests)
    - `src/auth/middleware.test.ts` (5 tests)
    - `src/shutdown.test.ts` (7 tests)
    - `src/app.test.ts` (3 tests)
    - `src/db/client.test.ts` (1 test)
  - **Sequential execution & database concurrency fix:** Configured with `fileParallelism: false` in `apps/api/vitest.config.ts`. API test files execute sequentially against the shared local PostgreSQL test database (`shadowapi_test`), preventing the identified cross-file cleanup race caused by parallel execution. Executed under Node 22 LTS, passing all 1,235 tests across 30 test files with 0 worker errors and 0 failures.
- **Command:** `npm test --workspace=@shadowapi/web` (full Web test suite):
  - **Web:** 10 test files, 161 passed in full Web verification run (0 failures):
    - `src/lib/management-proxy.test.ts` (43 tests)
    - `src/lib/test-runner.test.ts` (41 tests)
    - `src/lib/auth-proxy.test.ts` (26 tests)
    - `src/app/api/test-mock/route.test.ts` (10 tests)
    - `src/app/sign-up/page.test.tsx` (9 tests)
    - `src/app/sign-in/page.test.tsx` (9 tests)
    - `src/app/dashboard/page.test.tsx` (8 tests)
    - `src/app/api/projects/[[...path]]/route.test.ts` (8 tests)
    - `src/app/api/auth/[...path]/route.test.ts` (4 tests)
    - `src/lib/auth-client.test.ts` (3 tests)
- **Monorepo test baseline:**
  - The monorepo passed 1,396 tests total across 40 test files (1,235 API tests across 30 test files + 161 Web tests across 10 test files) with 0 failures.
- **Command:** `npm run typecheck` (complete TypeScript typecheck across workspaces):
  - `@shadowapi/api`: passed (`tsc -p tsconfig.json` with 0 errors).
  - `@shadowapi/web`: passed (`tsc -p tsconfig.json` with 0 errors).
- **Command:** `npm run build --workspace=@shadowapi/api` (API TypeScript production build):
  - `apps/api`: compiled successfully (`tsc -p tsconfig.build.json` with 0 errors).
- **Command:** `npm run build --workspace=@shadowapi/web` (Web Next.js Turbopack production build):
  - `apps/web`: compiled successfully (`next build` with 6 static and dynamic routes generated).
- **Command:** `git diff --check`:
  - Clean; 0 whitespace or formatting errors.
- **Independent Task 1 (Quota Admission Service) Code Review:**
  - APPROVE: Atomic upsert SQL handles first request and increments, UTC calendar month boundary calculation, stored quota_limit preservation on conflict, zero-quota rejection, follow-up query on conflict rejection, and 21 unit and PostgreSQL integration tests verified.
- **Independent Task 2 (Quota Mock Router Integration) Code Review:**
  - APPROVE: Quota admission correctly placed after HTTP method matching and before scenario extraction, 429 response with HEAD body suppression, rejected requests bypass execution/delay and leave usage unmodified, admitted failure simulations consume quota, fail-closed handling on DB error, and 6 authentic PostgreSQL integration tests verified.
- **Independent Task 3 (Request History Recording) Code Review:**
  - APPROVE: Dual finish/close listeners registered immediately after quota admission, single-invocation boolean guard prevents duplicate insertion, metadata-only schema strictly excludes bodies/headers/cookies, fire-and-forget async insert catches and logs write errors without blocking response, monotonic duration measurement, and 19 unit and integration tests verified.
- **Independent Built-in Request Tester Stage 1 Code Review:**
  - APPROVE: Safe upstream URL construction preventing traversal and double percent-encoding (`%25`), streaming pre-parse envelope cap (8 MiB), decoded body cap (1 MiB), streamed response cap (2 MiB) with stream cancellation, header sanitization excluding cookies and hop-by-hop headers, client cancellation propagation with structured HTTP 499 response, untimed `ETIMEDOUT` classified as `network_error`, timed out requests classified as `timeout`, and 51 automated tests verified.
- **Backend Completion Audit — Task 1 (API Test Runner Concurrency Fix):**
  - VERIFIED: Configured `apps/api/vitest.config.ts` with `fileParallelism: false`. API test files execute sequentially against the shared local PostgreSQL test database (`shadowapi_test`), preventing cross-file cleanup race. Committed in `b644d93`.
- **Backend Completion Audit — Task 2 (Next.js Management API Proxy):**
  - VERIFIED: Implemented same-origin Next.js management API proxy in `apps/web/src/app/api/projects/[[...path]]/route.ts` and `apps/web/src/lib/management-proxy.ts`. Verified 43 proxy unit tests and 8 route tests pass. Committed in `37d297f`.
- **Backend Completion Audit — Task 3 (Project Usage & Quota Retrieval):**
  - VERIFIED & COMMITTED: Implemented `GET /api/projects/:projectId/usage` in `apps/api/src/projects/projects.router.ts` and `apps/api/src/quota/quota.service.ts`. Strictly read-only UTC calendar-month period retrieval preserving stored limits. Verified with 49 project integration tests. Committed in `9fe0897`.
- **Backend Completion Audit — Task 4A (Per-Endpoint CORS Management API):**
  - VERIFIED & COMMITTED: Implemented `POST`, `GET`, `DELETE` under `/api/projects/:projectId/endpoints/:endpointId/cors` in `apps/api/src/cors/`. Strict origin canonicalization, wildcard/credential checks, atomic `FOR KEY SHARE` locking, 409 conflict mapping, and multi-tenant isolation. Verified with 68 dedicated tests (21 utils unit + 12 schema unit + 35 PostgreSQL integration). Committed in `e614e2c`.
- **Backend Completion Audit — Task 4B (Per-Endpoint CORS Runtime Middleware & Preflight Handling):**
  - VERIFIED & COMMITTED: Implemented mock runtime CORS middleware and preflight handling in `apps/api/src/mock/mock.router.ts` and `apps/api/src/cors/cors.utils.ts`. Step 3.5 execution after endpoint resolution, exact-over-wildcard precedence, credential suppression on wildcard, preflight short-circuit (204 No Content, zero quota/history) with allowed methods and max-age, RFC 9110 token validation of requested headers, 400 rejection with CORS headers on malformed requested headers, safe handling of string/array request method headers, scenario header protection case-insensitively, Vary merging and wildcard normalization, and error status survival (404, 405, 429, 500). Verified with 23 integration tests and 43 utils unit tests. Committed in `5e0b14b`.
- **Independent Task 5A (Per-Endpoint API Key Management API) Code Review:**
  - APPROVE WITH MINOR RECOMMENDATIONS: Implemented per-endpoint API key CRUD endpoints (`POST /`, `GET /`, `POST /:apiKeyId/revoke`, `DELETE /:apiKeyId`) mounted at `/api/projects/:projectId/endpoints/:endpointId/api-keys`. Verified Better Auth session enforcement, multi-tenant isolation with 404 masking, CSPRNG 256-bit key generation (`sh_live_...`), SHA-256 hash storage, display prefixes (`sh_live_8F1aBc9d...`), one-time raw secret disclosure, optional future expiration validation, `COALESCE` revocation idempotency, atomic deletion, parent cascade deletion, and `FOR KEY SHARE` row locking. Verified with 53 tests (13 utils unit, 19 schema unit, 21 PostgreSQL integration). Committed in `e03390e`.
- **Independent Task 5B (Mock Runtime API Key Authentication) Code Review:**
  - APPROVE: Runtime authentication placed at Step 3.6 after CORS preflight, raw HTTP header extraction via `req.rawHeaders` preventing duplicate header merging/dropping, single-statement PostgreSQL snapshot query evaluating protection status and candidate hash match, complete public endpoint immunity for zero-key endpoints, protected endpoint rejection matrix (401 missing/invalid/revoked/expired, 400 conflicting/duplicates), revocation precedence over expiration, cross-endpoint isolation, CORS header survival on auth errors, zero quota consumed and zero history written on rejection, zero credential leakage in error variants, and 44 automated tests (14 utils unit + 30 mock integration) verified. 0 Critical, 0 High, 0 Medium, 0 Low findings.

### 26. PostgreSQL connection resilience (Task 1D)
- **Stage 1 — validated configuration (`apps/api/src/db/config.ts`):** `DATABASE_URL` and
  `TEST_DATABASE_URL` are validated before any pool exists. Non-local hosts must carry exactly one
  `sslmode=verify-full` (`uselibpqcompat=true` rejected); `localhost` and `127.0.0.1` stay exempt for
  local Docker. The host must be in the URL authority (an empty authority is rejected instead of
  falling back to `PGHOST`/`localhost`), IPv6 literal hosts such as `[::1]` are rejected because pg
  forwards the bracketed form to the resolver and the connection fails with `ENOTFOUND`, and
  `?host=`, `?port=`, `?statement_timeout=`, `?idle_in_transaction_session_timeout=` are rejected
  because `pg-connection-string` copies URL parameters over the pool options (measured: a URL
  `statement_timeout=0` disabled the timeout). Bounded settings: `DATABASE_CONNECTION_TIMEOUT_MS`
  (1000–2147483647, default 10000), `DATABASE_STATEMENT_TIMEOUT_MS` and
  `DATABASE_IDLE_IN_TRANSACTION_TIMEOUT_MS` (1–2147483647, defaults 15000 / 30000), and
  `DATABASE_POOL_MAX` (1–50, default 10).
- **Stage 2 — pool wiring (`apps/api/src/db/client.ts`, `apps/api/src/server.ts`):** One
  process-wide `pg` pool shared by Drizzle and Better Auth, configured with
  `connectionTimeoutMillis`, `statement_timeout`, `idle_in_transaction_session_timeout`, `max`,
  `idleTimeoutMillis` 30000, and `application_name` `shadowapi-api`. Migrations stay separate
  (Drizzle Kit via `getDatabaseUrl()`), never part of API startup. Existing graceful shutdown closes
  the pool with `pool.end()`.
- **Pool error handling:** Exactly one `pool.on("error", …)` listener handles idle-client failures
  that pg-pool re-emits. It logs the SQLSTATE or socket code only — never the URL, credentials,
  host, query parameters, or SQL — and performs no `process.exit()`, no `pool.end()`, and no manual
  reconnection; pg-pool discards the failed client and opens a new one on demand.
- **Failure classification (`apps/api/src/db/errors.ts`, wired in `apps/api/src/app.ts`):** A request
  that fails because the database is unreachable, restarting, out of connection slots, or whose
  socket was lost returns HTTP `503` with
  `{ error: "Service Unavailable", message: "Database temporarily unavailable" }`. Classified:
  SQLSTATE class `08`, `57P01`, `57P02`, `57P03`, `53300` (only from errors carrying the server's
  `severity` field), Node socket/DNS codes (`ECONNREFUSED`, `ECONNRESET`, `ETIMEDOUT`,
  `ECONNABORTED`, `EPIPE`, `EHOSTUNREACH`, `EHOSTDOWN`, `ENETUNREACH`, `ENETDOWN`, `ENOTFOUND`,
  `EAI_AGAIN`, `EAI_FAIL`) only when Node attached `syscall`/`errno`, Node 22's dual-stack
  `AggregateError` only when every nested failure is itself a socket/DNS error, and pg's codeless
  connection-loss errors, including the pg-pool `Connection terminated due to connection timeout`
  wrapper, `timeout expired`, and `Connection terminated unexpectedly`. Constraint violations (`23505`), invalid SQL
  (`42601`), missing relations (`42P01`), statement timeouts (`57014`), serialization failures
  (`40001`), and programming errors remain the generic `500`. No automatic retries, and no internal
  detail (code, host, SQL, constraint, driver message) reaches the client.
- **Verification (local only, before commit):** focused database config tests (123), pool construction
  tests (13), pool error-listener tests (4), classifier/sanitization tests (42), and `app.test.ts`
  middleware tests (36, including 17 database-availability cases); full API suite **39 files /
  1,542 tests passed**; `tsc` typecheck and `tsc -p tsconfig.build.json` build passed;
  `git diff --check` clean. The work is now committed in `9dbb578` and pushed; no migration or
  deployment occurred.

### 27. Health and readiness probes (Task 1E)
- **Liveness (`GET /health`, `apps/api/src/app.ts`):** unchanged body
  `{"status":"ok","service":"shadowapi-api"}` with HTTP `200`, plus `Cache-Control: no-store`. It
  never touches PostgreSQL and stays successful during a database outage.
- **Readiness (`GET /ready`):** uses an injected `readinessProbe` (`AppOptions.readinessProbe`).
  `createDatabaseReadinessCheck()` (`apps/api/src/health/readiness.ts`) uses the existing
  process-wide pool, acquires one client, runs `SELECT 1`, and applies a fixed 2,000 ms deadline to
  both acquisition and query execution. It returns HTTP `200` with `{"status":"ready"}`, or HTTP
  `503` with `{"status":"not_ready"}` on failure or when no probe is configured. Responses set
  `Cache-Control: no-store` and never include the error, host, SQL, or SQLSTATE.
- **Timeout cleanup and single-flight:** a deadline before acquisition sends the response at once;
  a client acquired later is released without a query. A query that exceeds the deadline releases
  the connection with an error, which destroys it in pg-pool, so no query remains attached to a
  pooled connection. Concurrent callers share one in-flight check. Timers are `unref`'ed and
  cleared in every path.
- **Logging:** only state transitions (`unknown`/`ready`/`unready`) are logged. Error lines use
  `describeDatabaseError()` and therefore contain only a SQLSTATE or socket code.
- **Deployment guidance:** use `/health` as the Render health-check path so a database outage
  cannot restart the API or block a deploy; use `/ready` for external monitoring. No deployment
  configuration was changed.
- **Verification (local only, before commit):** focused probe and HTTP tests **53 passed** (12 probe
  unit tests + 41 `app.test.ts` tests, including 5 new `/ready` tests and the updated `/health`
  test); full API suite **40 files / 1,559 tests passed**; `tsc` typecheck and
  `tsc -p tsconfig.build.json` build passed; `git diff --check` clean. The readiness tests use a
  fake pool; the probe has not been exercised against a live PostgreSQL instance. The work is now
  committed in `f82263a` and pushed; no migration or deployment occurred.

### 28. Production environment validation (Task 1F)
- **API mode:** `getNodeEnv()` accepts only `development`, `test`, or `production`; missing, blank,
  and unknown values fail before the database pool is created. The development entry
  (`apps/api/src/dev.ts`) applies `development` only when the value is absent. Production keeps
  `AUTH_PROXY_CLIENT_IP_SECRET` mandatory and signed client-IP verification enabled. Retention
  behavior is unchanged.
- **Auth configuration:** `BETTER_AUTH_SECRET` requires at least 32 UTF-8 bytes, no surrounding
  whitespace, and rejects known example placeholders. `BETTER_AUTH_URL` requires HTTPS in production.
  Error messages name variables only. The stale Google-validation comment was corrected.
- **Web runtime validation:** `apps/web/src/instrumentation.ts` validates the Node.js runtime through
  the pure `apps/web/src/lib/env.ts` validator at runtime startup. Production
  (`NODE_ENV=production` or `VERCEL=1`) requires an HTTPS `API_BASE_URL` and a 32-byte
  `AUTH_PROXY_CLIENT_IP_SECRET` configured in both environments. The auth proxy uses the same
  `isProductionWebEnv()` rule to sign requests in Vercel and self-hosted production. The build phase
  is skipped; runtime validation still runs after a successful build. Invalid settings cause affected
  requests to return HTTP 500; the Next.js process is not guaranteed to exit. Edge and test
  environments remain safe.
- **Contract documentation:** `.env.example`, `README.md` (local, Render, Vercel, self-hosted
  production, tests/CI, migrations, probes, rotation, and `PG*` warning), and ADR-025 define the
  environment contract. No Render or Vercel configuration file was added, no dashboard setting is
  claimed as verified, and nothing was deployed.
- **Verification (local only, before commit):** focused API tests **158 passed**; full API suite
  **41 files / 1,585 tests passed**; focused web environment, instrumentation, and proxy tests
  **122 passed**; full web suite **40 files / 507 tests passed** with `--maxWorkers=2` after one
  unrelated clipboard UI test timed out and passed alone and in the rerun; typecheck for both
  workspaces passed; `next build` and the API production build passed; the browser bundle contains no
  configured `DATABASE_URL`, `BETTER_AUTH_SECRET`, or `AUTH_PROXY_CLIENT_IP_SECRET` value; a
  production `next start` with an invalid HTTP API origin returned HTTP 500 for all tested routes
  and logged the variable error; `git diff --check` passed. The work is now committed in `b81f5ee`
  and pushed; no migration or deployment occurred.

### 29. Structured logging, request correlation, and redaction (Task 1H)
- **Modules:** `apps/api/src/logging/logger.ts`, `redaction.ts`, `request-id.middleware.ts`, and
  `request-log.middleware.ts`. No logging dependency was added.
- **Logger:** one JSON record per line with `time`, `level`, `service` (`shadowapi-api`), `event`,
  `requestId` when available, and the supplied safe fields. Levels are `debug`, `info`, `warn`, and
  `error`; `LOG_LEVEL` sets the minimum and defaults to `info`. Error records go to stderr, all other
  levels to stdout. The clock, writers, and level are injectable for deterministic tests.
- **Request IDs:** an incoming `X-Request-Id` is reused only when it matches
  `^[A-Za-z0-9._-]{1,128}$`, otherwise a UUID is generated. The ID is attached to `req.id` and returned
  in the `X-Request-Id` response header, including on `404`, `413`, `429`, `500`, and `503` responses.
  It never influences authentication, authorization, rate limiting, routing, or trust.
- **Completion logging:** one `request_completed` record per request with request ID, method, path
  without query string, status code, and duration. The logged path is percent-decoded and then redacted,
  including when another part of the path is malformed (malformed escapes stay literal); the routing
  URL is never changed. `/health` is skipped. `finish` and `close` are both observed, so an aborted connection is recorded once with
  `aborted: true`.
- **Redaction:** sensitive key values become `[REDACTED]` at any depth, and free text is scrubbed for
  PostgreSQL connection URLs, URL credentials, bearer tokens, `sh_live_`/`sk_live_` API keys, JSON Web
  Tokens, and `password=`/`token=` assignments. Inputs are never mutated. Redaction is best-effort and
  does not detect every possible secret format.
- **Error handling:** the final handler still returns `503` for database-unavailable errors (logged as
  `database_unavailable` with `describeDatabaseError()` code only) and the same generic `500` for every
  other error (logged as `request_failed` with request ID, error name, redacted message, and
  server-side stack). No stack trace or internal message is returned to a client.
- **Converted call sites:** `server.ts`, `dev.ts`, `app.ts`, `db/client.ts`, `health/readiness.ts`,
  `history/history.tracker.ts`, `history/history.retention.ts` (raw `Error` removed),
  `auth/client-ip-middleware.ts` (request ID plus optional `suppressedCount`; throttle timing
  unchanged), and `mock/mock.router.ts` (the missing-default-scenario invariant is now logged). The
  injectable `log`/`logError` seams are preserved.
- **Server lifecycle:** the startup message logs the configured port and mode and no longer claims the
  API listens on localhost. Startup, bind, shutdown, and initialization failures are structured
  records. Shutdown behavior is unchanged.
- **Configuration and documentation:** `LOG_LEVEL` is validated in `getLogLevel()`; an invalid value
  fails startup and the error names the variable only. `.env.example`, README, and ADR-026 document the
  fields, levels, request-ID rules, redaction policy, and the no-logging rules.
- **Verification (local only, before commit):** focused logging tests passed (6 files / 155 tests); the
  full API suite passed **48 files / 1,755 tests**; API typecheck passed; the API production build
  passed; `git diff --check` passed. The work is now committed in `964994a` and pushed; no migration,
  deployment, or environment change occurred. Render and Vercel log handling is not verified.

### 30. Concurrency, timeouts, pagination, and resource protection (Task 1I)
- **Modules:** `apps/api/src/http/server-timeouts.ts`, `rate-limit/management-rate-limit.middleware.ts`,
  `pagination/pagination.ts`, `limits/resource-limits.ts`, plus router, `app.ts`, `server.ts`,
  `server-config.ts`, and `db/errors.ts` changes. No dependency and no migration were added.
- **HTTP timeouts:** `server.ts` applies `headersTimeout` 10,000 ms, `requestTimeout` 30,000 ms, and
  `keepAliveTimeout` 5,000 ms after `app.listen`, validates them, rejects a header timeout above the request
  timeout, and logs the applied values at startup. These bound request receipt, not response execution, so
  mock delays are unaffected. Node's 30-second connection-check interval can delay enforcement.
- **Scenario parser order:** the 8 MiB JSON parser moved from `app.ts` into the scenarios router after
  `requireAuth` and the limiter. Unauthenticated oversized requests get 401 without parsing; authenticated
  oversized requests keep 413; the rest of `/api` stays at 1 MiB.
- **Management rate limiting:** one per-user fixed-window limiter is created in `app.ts` and mounted after
  `requireAuth` in eight management routers. Default 600 requests per 60-second window per user, configured
  by `MANAGEMENT_RATE_LIMIT_WINDOW_MS` and `MANAGEMENT_RATE_LIMIT_MAX` (validated, defaulted). It sends
  `RateLimit-Limit`, `RateLimit-Remaining`, `RateLimit-Reset`, and `Retry-After`, and rejects with 429 and
  `{ error: "Too Many Requests", message: "Too many management requests, please try again later" }`.
  Identity is the authenticated user ID only; `req.ip`, forwarding headers, and body values are never used.
  Storage is bounded (10,000 keys, lazy expiry, FIFO eviction). `/api/auth/*`, `/health`, `/ready`, and
  `/mock` are unaffected. **Limitations:** unauthenticated management requests are not covered by the per-user
  management limiter and still incur authentication/session lookup work; client-IP-based rate limiting remains
  deferred because proxy trust has not yet been verified; and in-process limiter state is per instance and
  resets on restart.
- **Pagination:** projects, endpoints, routes, API keys, and CORS rules accept `limit` (1–100, default 50) and
  `offset` (0–1,000,000, default 0), reject unknown or invalid values with 400, keep their array key, and add
  `pagination: { limit, offset, total, hasMore }`. `total` comes from a parent-scoped `count(*)::int`; ordering
  stays `createdAt DESC, id DESC`. History pagination uses the same shared limit and offset validation rules,
  including the 1,000,000 maximum offset. The web client loads all pages at page
  size 100, so existing views still receive complete arrays.
- **Creation caps:** 50 projects per user, 100 endpoints per project, 100 routes per endpoint, 50 API keys per
  endpoint, 50 CORS rules per endpoint. Each create locks its parent row with `FOR UPDATE` in the existing
  transaction, counts children, returns 409 `{ error: "Conflict", message: "Limit reached: at most N …" }` at
  the cap, and otherwise inserts. Concurrent creates at the boundary were tested and cannot overshoot.
- **Database classification:** the pg-pool acquire timeout is now 503 (existing body), SQLSTATE `57014` with a
  server shape is 504 `{ error: "Gateway Timeout", message: "The request timed out" }` with a `request_timed_out`
  log record, and lock conflicts, deadlocks, constraint violations, and ordinary SQL errors stay 500.
- **History tracker:** no cap added. Its size is bounded in practice by the pool and the request path, records
  are never dropped, and shutdown still drains.
- **Documentation:** ADR-027, `.env.example`, `README.md`, `PRODUCT_BRIEF.md` (§4.14), and this section.
- **Verification (local only, before commit; not rerun during the documentation cleanup):** focused API tests passed — pagination (17),
  resource limits (3), server timeouts (9), management limiter (8), management config (8), timeout
  classification (7), and resource-protection integration (15). The full API suite passed **55 files /
  1,823 tests** (0 failures); the web suite passed **40 files / 508 tests** (0 failures) after two runs were
  disturbed by CPU contention from a simultaneous API suite (one timing-sensitive endpoint-detail test
  failed in each; it passed alone and in the final clean run); both TypeScript typechecks, both production
  builds, and `git diff --check` passed. The work is now committed in `6d7bc6f` and pushed; no migration,
  deployment, or environment change occurred.

### 31. Database migration safety and recovery (Task 1J)
- **Modules:** `apps/api/src/db/migrate.ts` (locked runner), `apps/api/src/db/migrate-cli.ts` (CLI entry that always runs and converts unexpected failures into exit code `1`), `apps/api/scripts/drizzle-kit.mjs` (Drizzle Kit launcher that lets Node load the root `.env`), `apps/api/package.json` scripts, and `MIGRATIONS.md` (runbook). No dependency and no migration were added.
- **Direct connection:** the runner opens one direct `pg` `Client` with `application_name` `shadowapi-migrate`; it never uses the application pool. It sets no `statement_timeout` or `idle_in_transaction_session_timeout`, so a long migration is not aborted, and only `DATABASE_CONNECTION_TIMEOUT_MS` bounds the connect. `DATABASE_URL` still passes `getDatabaseUrl()`, so the TLS policy and rejected URL parameters are unchanged. Test-database safeguards (`_test` suffix, local-host allowlist) are untouched.
- **Lock protocol:** a session-level advisory lock with key `760120260101` is taken with `pg_try_advisory_lock` before Drizzle's migrator runs. The connection stays open for the whole run. Contention returns exit code `2` and applies nothing. The lock is released with `pg_advisory_unlock` after success and after failure, and closing the session releases it in every remaining case (crash, signal).
- **Exit codes and signals:** `0` success, `1` configuration/connection/lock/migration/cleanup failure, `2` lock busy, `130` `SIGINT`, `143` `SIGTERM`. An unexpected runner rejection becomes `1` with a fixed message and no error detail. On a termination signal the runner terminates its own backend session with `pg_terminate_backend`, so a running statement cannot keep the lock and the interrupted migration rolls back; the signal code overrides the interrupted migration's failure code. A five-second force-exit deadline bounds shutdown. Child-process exit codes propagate to the caller.
- **Environment loading:** `db:generate` and `db:migrate` run `node --env-file-if-exists=../../.env`, matching the development and test scripts. Values already present in the environment take precedence, so CI and production keep passing variables explicitly and need no `.env` file.
- **Logging:** the target is logged as host, port, and database name only. Failures report a SQLSTATE or socket code through `describeDatabaseError()`; credentials, the full URL, SQL, and driver messages are never logged.
- **Documentation:** `MIGRATIONS.md` (local, CI, and production workflow; pre-migration checklist; backup and restore-point rules; lock and timeout behavior; large-table risks; expand-and-contract; backfills; `CREATE INDEX CONCURRENTLY` limits; failure investigation and recovery), an ADR-003 update, and README links.
- **Verification (local only, uncommitted):** 17 unit tests, 4 PostgreSQL integration tests, and 3 PostgreSQL recovery tests passed (same backend session for lock and migration; `SIGINT` and `SIGTERM` interruption with exit `130`/`143`, rollback, and prompt lock release on isolated databases); `db:generate` reported no schema changes; `db:migrate` reported a successful no-op run against local `shadowapi_dev`; API typecheck, API production build, and `git diff --check` passed. No production migration or deployment occurred.

## Implementation status classification

1. **Implemented in source code:**
   - Liveness (`GET /health`) and readiness (`GET /ready`) probes (`apps/api/src/health/readiness.ts`, `apps/api/src/app.ts`).
   - Structured JSON logging, request-ID correlation, request completion records, and central
     redaction (`apps/api/src/logging/`), mounted first in `apps/api/src/app.ts`.
   - Express Better Auth mounting (`/api/auth/*splat`).
   - Session validation middleware (`requireAuth`).
   - Backend project CRUD router (`apps/api/src/projects/projects.router.ts`) and validation schemas (`apps/api/src/projects/projects.schema.ts`).
   - Authenticated project monthly usage and quota retrieval endpoint (`GET /api/projects/:projectId/usage`).
   - Backend endpoint router (`apps/api/src/endpoints/endpoints.router.ts`) implementing creation (`POST`), listing (`GET`), individual retrieval (`GET /:endpointId`), updating (`PATCH /:endpointId`), and deletion (`DELETE /:endpointId`), with parameter and body validation schemas (`apps/api/src/endpoints/endpoints.schema.ts`).
   - Backend per-endpoint CORS management router (`apps/api/src/cors/cors.router.ts`), schema (`apps/api/src/cors/cors.schema.ts`), and strict origin canonicalization utilities (`apps/api/src/cors/cors.utils.ts`), mounted at `/api/projects/:projectId/endpoints/:endpointId/cors`.
   - Backend per-endpoint CORS runtime middleware and mock preflight handling (`apps/api/src/mock/mock.router.ts` and `apps/api/src/cors/cors.utils.ts`).
   - Backend per-endpoint API key management router (`apps/api/src/api-keys/api-keys.router.ts`), schema (`apps/api/src/api-keys/api-keys.schema.ts`), and utilities (`apps/api/src/api-keys/api-keys.utils.ts`), mounted at `/api/projects/:projectId/endpoints/:endpointId/api-keys`.
   - Backend mock runtime API key extraction utility `extractMockApiKeyCredentials(req.rawHeaders)` and discriminated types (`apps/api/src/api-keys/api-keys.utils.ts`).
   - Route path normalization utility (`apps/api/src/routes/routes.utils.ts`).
   - Backend route router (`apps/api/src/routes/routes.router.ts`) implementing route creation (`POST`), route listing (`GET`), route retrieval (`GET /:routeId`), route updating (`PATCH /:routeId`), and route deletion (`DELETE /:routeId`), with parameter and body validation schemas (`apps/api/src/routes/routes.schema.ts`), mounted at `/api/projects/:projectId/endpoints/:endpointId/routes` in `apps/api/src/app.ts`.
   - Backend scenario router (`apps/api/src/scenarios/scenarios.router.ts`) implementing scenario listing (`GET`), scenario creation (`POST`), scenario retrieval (`GET /:scenarioId`), scenario updating (`PATCH /:scenarioId`), and scenario deletion (`DELETE /:scenarioId`) with parameter and body validation schemas (`apps/api/src/scenarios/scenarios.schema.ts`), mounted at `/api/projects/:projectId/endpoints/:endpointId/routes/:routeId/scenarios` in `apps/api/src/app.ts`.
   - Backend pure scenario evaluator (`apps/api/src/mock/mock.evaluator.ts`) implementing property resolution, safe dot-notation body traversal, strict AND condition logic, and deterministic priority ordering.
   - Backend public mock router (`apps/api/src/mock/mock.router.ts`) and types (`apps/api/src/mock/mock.types.ts`) implementing mock route resolution, HTTP method matching, HEAD fallback, conditional scenario evaluation, default scenario fallback, artificial response delay, failure simulation, monthly quota admission enforcement, asynchronous request history recording, per-endpoint CORS processing and preflight handling, per-endpoint runtime API key authentication with single-statement PostgreSQL snapshot evaluation, public endpoint immunity, and response dispatch, mounted at `/mock` in `apps/api/src/app.ts`.
   - Backend atomic monthly quota admission service (`apps/api/src/quota/quota.service.ts`) and types (`apps/api/src/quota/quota.types.ts`).
   - Backend best-effort request history recording service (`apps/api/src/history/history.service.ts`) and types (`apps/api/src/history/history.types.ts`).
   - Backend authenticated request history retrieval router (`apps/api/src/history/history.router.ts`), schema (`apps/api/src/history/history.schema.ts`), and service (`apps/api/src/history/history.service.ts`), mounted at `/api/projects/:projectId/endpoints/:endpointId/history` in `apps/api/src/app.ts`.
   - Backend seven-day request-history retention cleanup service and scheduler (`apps/api/src/history/history.retention.ts`) and types (`apps/api/src/history/history.types.ts`).
   - Dedicated streaming JSON request-body parser (`express.json({ limit: "1mb", strict: false })`) mounted ahead of mock router in `apps/api/src/app.ts`.
   - Drizzle application schema definitions (`apps/api/src/db/app-schema.ts`) and root re-export (`apps/api/src/db/schema.ts`).
   - Drizzle Kit migration `0001_loving_harry_osborn.sql` and snapshot (`apps/api/drizzle/`).
   - Locked migration runner and environment-loading Drizzle Kit launcher (`apps/api/src/db/migrate.ts`, `apps/api/scripts/drizzle-kit.mjs`).
   - Next.js `/api/auth/*` proxy route (`apps/web/src/app/api/auth/[...path]/route.ts`, `apps/web/src/lib/auth-proxy.ts`, and `apps/web/src/lib/client-ip-signature.ts` — Task 1B-2 HMAC-SHA256 client-IP signing and rate-limit response header forwarding).
   - Express authentication client-IP verification (`apps/api/src/auth/client-ip-signature.ts`, `apps/api/src/auth/client-ip-middleware.ts`, `apps/api/src/server-config.ts`, `apps/api/src/server.ts` — Task 1B-3A) and category-based Express authentication rate limiting (`apps/api/src/auth/auth-rate-limit.middleware.ts`, `apps/api/src/auth/auth.ts`, `apps/api/src/app.ts` — Task 1B-3B).
   - Frontend auth client (`apps/web/src/lib/auth-client.ts`).
   - Frontend design system tokens (`apps/web/src/app/globals.css`, `apps/web/src/app/layout.tsx`) and reusable UI primitives (`apps/web/src/components/ui/`: `Button`, `Input`, `Select`, `Badge`, `Dialog`, `Drawer`, `useDialogController`).
   - Typed frontend management API client (`apps/web/src/lib/api/`).
   - Authenticated application shell (`apps/web/src/components/shell/`: `AppShell`, `ProjectProvider`, `ProjectSwitcher`, `Sidebar`, `Topbar`, `UserMenu`, `MobileNav`), dashboard components (`apps/web/src/components/dashboard/`: `DashboardOverviewStats`, `RecentProjectsPanel`, `DashboardEndpointsPanel`), and `(app)` route group (`apps/web/src/app/(app)/layout.tsx`, `(app)/dashboard/page.tsx`).
   - Frontend project management dialogs and empty state (`apps/web/src/components/projects/`: `CreateProjectDialog`, `RenameProjectDialog`, `DeleteProjectDialog`, `EmptyProjectsState`).
   - Frontend public pages (`/`, `/sign-up`, `/sign-in`).
   - Next.js built-in request tester execution route (`apps/web/src/app/api/test-mock/route.ts`).
   - Built-in request tester execution runner (`apps/web/src/lib/test-runner.ts`).
   - Next.js same-origin management API proxy route (`apps/web/src/app/api/projects/[[...path]]/route.ts`).
   - Management API proxy forwarding handler (`apps/web/src/lib/management-proxy.ts`).
2. **Covered by automated tests:**
   - Backend database and auth integration tests (including real PostgreSQL session flows).
   - Backend project management integration tests (49 tests in `apps/api/src/projects/projects.integration.test.ts` verifying all 5 CRUD endpoints, ownership isolation, foreign-key cascades across all 8 dependent tables, and usage retrieval).
   - Backend endpoint management integration tests (77 tests in `apps/api/src/endpoints/endpoints.integration.test.ts` verifying endpoint creation, listing, individual retrieval, updating, deletion, validation, ownership isolation, unique collision retries, deterministic ordering, cascading deletes, and PostgreSQL row-locking concurrency).
   - Backend per-endpoint CORS management tests (90 tests in `apps/api/src/cors/`: 43 unit tests in `cors.utils.test.ts`, 12 unit tests in `cors.schema.test.ts`, and 35 PostgreSQL integration tests in `cors.integration.test.ts`).
   - Backend per-endpoint API key management tests (67 tests in `apps/api/src/api-keys/`: 27 unit tests in `api-keys.utils.test.ts` [13 for 5A + 14 for 5B], 19 unit tests in `api-keys.schema.test.ts`, and 21 PostgreSQL integration tests in `api-keys.integration.test.ts`).
   - Route path normalization unit tests (45 tests in `apps/api/src/routes/routes.utils.test.ts`).
   - Route management integration tests (118 tests in `apps/api/src/routes/routes.integration.test.ts` verifying route creation [41 tests], route listing [15 tests], route retrieval [16 tests], route updating [28 tests], and route deletion [18 tests]).
   - Backend scenario management tests (207 tests in `apps/api/src/scenarios/scenarios.integration.test.ts`: 175 PostgreSQL integration tests verifying scenario listing [24 tests], scenario creation [68 tests], scenario retrieval [25 tests], scenario updating [33 tests], and scenario deletion [25 tests], plus 32 schema unit tests).
   - Backend pure evaluator unit tests (43 tests in `apps/api/src/mock/mock.evaluator.test.ts` verifying property resolution, prototype safety, condition operator semantics, repeated parameters, strict AND evaluation, deterministic priority sorting, and deferred `path_param` handling).
   - Backend public mock serving integration tests (154 tests in `apps/api/src/mock/mock.integration.test.ts` verifying public ID parsing, exact normalized path matching, enabled endpoint/route filtering, supported HTTP method matching, 405 with deterministic Allow headers, explicit HEAD and GET fallback with body suppression, streaming JSON body limits [16 tests], conditional scenario evaluation [10 tests], artificial response delay [10 tests], failure simulation [14 tests], monthly quota admission enforcement [6 tests], asynchronous request history recording [8 tests], per-endpoint CORS runtime middleware & preflight handling [23 tests], per-endpoint runtime API key authentication [30 tests in Suite 14], default scenario dispatch, bodyless status codes 204/205/304, and generic 500 error on missing scenarios).
   - Backend monthly quota admission tests (21 tests in `apps/api/src/quota/`: 10 unit tests in `quota.test.ts` and 11 PostgreSQL integration tests in `quota.integration.test.ts`).
   - Backend request history tests (66 tests in `apps/api/src/history/`: 6 unit tests in `history.test.ts`, 5 PostgreSQL integration tests in `history.integration.test.ts`, 37 PostgreSQL integration tests in `history.router.integration.test.ts`, 10 unit tests in `history.retention.test.ts`, and 8 PostgreSQL integration tests in `history.retention.integration.test.ts`).
   - Backend unit tests for configuration, shutdown, and validation (7 tests in `shutdown.test.ts`).
   - Frontend proxy unit and route tests.
   - Frontend UI component, typed API client, authenticated shell, `ProjectProvider`, project dialog, sign-up, sign-in, endpoint/route/scenario/history, dashboard, and Request Tester UI/client tests (40 test files, 508 tests in `apps/web`; the earlier Request Tester Task 2B baseline was 37 files / 445 tests).
   - Next.js request tester execution route tests (16 tests in `apps/web/src/app/api/test-mock/route.test.ts`), typed tester API client tests (18 tests in `apps/web/src/lib/api/__tests__/test-mock.test.ts`), `RequestBuilder` component tests (7 tests in `apps/web/src/components/tester/__tests__/RequestBuilder.test.tsx`), `ResponseInspector` component tests (4 tests in `apps/web/src/components/tester/__tests__/ResponseInspector.test.tsx`), and `/tester` page integration tests (7 tests in `apps/web/src/app/(app)/tester/page.test.tsx`).
   - Request tester execution runner unit tests (42 tests in `apps/web/src/lib/test-runner.test.ts`).
   - Next.js management API proxy route tests (8 tests in `apps/web/src/app/api/projects/[[...path]]/route.test.ts`).
   - Management API proxy unit tests (47 tests in `apps/web/src/lib/management-proxy.test.ts`).
   - Migration runner tests (24 tests in `apps/api/src/db/`: 17 unit tests in `migrate.test.ts`, 4 PostgreSQL integration tests in `migrate.integration.test.ts`, and 3 PostgreSQL recovery tests in `migrate.recovery.integration.test.ts`), covering lock acquisition, lock contention, lock release after success and failure, exit-code propagation from a child process, connection cleanup, credential-free target logging, unexpected-error conversion, the npm CLI entry guard, same-backend-session verification, and `SIGINT`/`SIGTERM` interruption with rollback and lock release.
   - Database schema, table existence, foreign keys, unique/check constraints, and indexes verified in `shadowapi_dev`.
3. **Tests actually executed and verified:**
   - **Latest mobile navigation & `OverflowMenu` refinement verification (`03edaca`..`a9ad9e0`):**
     - Frontend Vitest (`@shadowapi/web`): **83/83 test files passed, 909/909 tests passed**.
     - TypeScript typecheck (`@shadowapi/web`, `tsc --noEmit`): **passed**.
     - Playwright mobile navigation E2E (`npx playwright test e2e/landing-mobile-nav.spec.ts`): **1/1 passed** (`390×844` touch-enabled Chromium viewport).
     - `git diff --check`: **passed**.
     - **Pending:** Physical-device mobile browser verification; production build and full multi-spec E2E suite were not re-run.
   - **Latest frontend refinement verification (`fdd514d`..`415b7fd`):**
     - Frontend Vitest (`@shadowapi/web`): **83/83 test files passed, 907/907 tests passed**.
     - TypeScript typecheck (`@shadowapi/web`): **passed**.
     - `PasswordField` accessibility test: **2/2 passed**.
     - `git diff --check`: **passed**.
     - **NOT verified in this session:** Production build, Playwright E2E suite, and complete authenticated browser visual review.
   - **Latest documentation verification (`/docs` and `/docs/mcp`, committed and pushed in `d83c751`):**
     - Focused docs & landing-page Vitest suite (`npm test --workspace=@shadowapi/web -- --pool=threads --maxWorkers=1 "src/app/docs/mcp/page.test.tsx" "src/app/docs/page.test.tsx" "src/components/docs/__tests__" "src/app/page.test.tsx"`): **8 test files passed, 34 tests passed** (0 failed).
     - Isolated `node:22` Docker verification: `tsc -p tsconfig.json` and `next build` passed, with both `○ /docs` and `○ /docs/mcp` statically prerendered (`12/12` static pages).
     - `git diff --check`: passed; all 7 JSON documentation examples validated with `JSON.parse` against implementation schemas.
     - Local headless Chromium inspection (`1440px` desktop and `375px` mobile, light & dark themes): 0 console/page errors, 0 horizontal overflow, copy controls, anchor navigation, `IntersectionObserver` tracking, and mobile dropdown keyboard navigation verified.
   - **Latest CI verification (GitHub Actions run #23 on commit `67960c1`):** All four jobs passed (`api`, `web`, `mcp`, and `e2e`). The `api` job reported **68/68 test files passed and 1,990/1,990 tests passed**; `web`, `mcp`, and `e2e` (`e2e/auth-lifecycle.spec.ts` Playwright suite) also passed.
   - **Latest isolated Docker verification (`node:22` `v22.23.5`):** `npm ci`, `npm run typecheck`, and `npm run build` passed across `@shadowapi/api`, `@shadowapi/mcp`, and `@shadowapi/web`.
   - **Latest Task 1J local verification (committed in `29e9ba2`):** 12 unit tests and 4 PostgreSQL integration tests passed; `db:generate` reported no schema changes; `db:migrate` reported a successful no-op run against local `shadowapi_dev`; API typecheck, API production build, and `git diff --check` passed. No production migration or deployment occurred.
   - **Latest Task 1B local verification (historical baseline, post-Better-Auth test correction; later committed):**
     - Web (`npm test --workspace=@shadowapi/web`, `typecheck`, `build`): **38 test files passed, 478 tests passed** (0 failed), `tsc` passed, `next build` passed.
     - API (`npm test --workspace=@shadowapi/api`, `typecheck`, `build`): **36 test files passed, 1,374 tests passed** (0 failed, including the corrected `apps/api/src/app.test.ts` Better Auth rate-limit replacement test), `tsc` passed, `tsc -p tsconfig.build.json` build passed.
     - `git diff --check`: **passed**. The work is now committed in `7cb468f`, `40c96fb`, `b277e1d`, and `a78a54d`; nothing is deployed.
   - **Latest Request Tester Task 2B Web verification (historical baseline, committed in `0611690` on top of `8fc92e6`):**
     - Frontend tests (`npm --workspace=@shadowapi/web test`): **37 test files passed, 445 tests passed** (0 failed, 0 skipped; executed in `happy-dom` / Vitest with mocked `api` and context providers, including 7 tests in `apps/web/src/components/tester/__tests__/RequestBuilder.test.tsx`, 4 tests in `apps/web/src/components/tester/__tests__/ResponseInspector.test.tsx`, 7 tests in `apps/web/src/app/(app)/tester/page.test.tsx`, 5 tests in `apps/web/src/components/shell/__tests__/Navigation.test.tsx`, and 17 tests in `apps/web/src/app/(app)/dashboard/page.test.tsx`).
     - TypeScript typecheck (`npm --workspace=@shadowapi/web run typecheck` via `tsc -p tsconfig.json`): **passed**.
     - Production build (`npm --workspace=@shadowapi/web run build` via `next build`): **passed** (`○ /tester` generated).
     - `git diff --check`: **passed**.
   - **Latest Request Tester Task 2A Web baseline (`8fc92e6`, historical baseline):**
     - Frontend tests (`npm --workspace=@shadowapi/web test`): **34 test files passed, 426 tests passed** (16 route tests, 42 runner tests, 18 client tests), `tsc -p tsconfig.json`, `next build`, and `git diff --check`.
   - **Latest Dashboard Task 2 Web baseline (`2f938df`, historical baseline):**
     - `npm --workspace=@shadowapi/web test`: 34 Web test files, 419 passing Web tests (including 17 dashboard tests), `tsc -p tsconfig.json`, and `next build`.
   - **Latest Dashboard Task 1 Web baseline (`cdb5fbf`, historical baseline):**
     - `npm --workspace=@shadowapi/web test`: 34 Web test files, 412 passing Web tests (including 10 dashboard tests), `tsc -p tsconfig.json`, and `next build`.
   - **Latest Task 31 Web baseline (`bedacc0`, historical baseline):**
     - `npm --workspace=@shadowapi/web test`: 24 Web test files, 262 passing Web tests.
   - **Latest Task 4B.2 API baseline (historical verification result):**
     - `npm test --workspace=@shadowapi/api`: **32 API test files, 1,273 passing API tests** (0 failures), including `src/history/history.tracker.test.ts` and `src/scenarios/response-headers.ts` coverage.
     - `npm run typecheck --workspace=@shadowapi/api` and `npm run build --workspace=@shadowapi/api`: passed inside a clean **Node 22.23.5 Docker** container (local host `tsc` crashes with SIGSEGV exit code 139).
4. **Committed & pushed:**
   - `origin/main` is at `c7e5c02` (`docs: add portfolio screenshots to README`), including the foundation, backend, MCP, landing page, `/docs` (`d83c751`), UI polish, E2E-2, CI hardening (`39546b3`), production release verification (`cad67dc`), and portfolio presentation (`c7e5c02`) commits.
   - GitHub Actions CI passed all four jobs (`api`, `web`, `mcp`, `e2e`) on `c7e5c02`.
5. **Deployed:**
   - **Deployment is live** (Phase 7): Next.js frontend on Vercel (`https://shadowapi-phi.vercel.app`), Express REST API on Render (`https://shadowapi-yhav.onrender.com`), MCP server on Render (`https://shadowapi-mcp.onrender.com`), and PostgreSQL on Neon. Initial production smoke verification, Google OAuth MCP acceptance in VS Code Copilot (14/14 tools discovered and exercised, persistence verified) and Google Antigravity (all 14 tools discovered; project listing and detail retrieval verified), standalone production Google OAuth in Firefox, Stage 1A/1B failure-simulation acceptance (`502`, `504`, `connection_reset`, `5,000 ms` `delayMs`), portfolio presentation (`c7e5c02`), and GitHub Actions CI on `59d757a183abff703d7c6f0ec997ded811b18646` and `c7e5c02` (`api`, `web`, `mcp`, `e2e`) all passed; broader production security testing, OAuth edge cases, `30,000 ms` delay boundary, signed client-IP forwarding across Vercel → Render, API-key/CORS production probes, other MCP clients, and temporary test-project cleanup remain pending.

## Not yet done (and not claimed)

- **Real-browser E2E workflows:** Six Playwright specs are verified locally and in CI on `59d757a183abff703d7c6f0ec997ded811b18646`: authentication lifecycle (`auth-lifecycle.spec.ts`), core product workflow including project/endpoint/route/scenario creation, tester, history, API keys, and account deletion (`core-workflow.spec.ts`), landing mobile navigation (`landing-mobile-nav.spec.ts`), CORS rule lifecycle (`cors-workflow.spec.ts`), authenticated mobile navigation (`authenticated-mobile-nav.spec.ts`), and route/scenario edit-delete lifecycle (`route-lifecycle.spec.ts`). Still not covered by automated E2E: failure simulations and tester error states (verified manually in production Stage 1A/1B), quota enforcement UI, MCP consent flow in a real browser, Google OAuth (verified manually in Firefox), scenario editing (only creation/deletion covered), password change, project/endpoint rename/delete via dedicated specs, and visual regression checks.
- **Tooling & deferred items:** `actionlint` validation on `.github/workflows/ci.yml`, runtime `path_param` matching (rejected for new submissions by API and MCP validation; legacy stored records evaluate to `false`; frontend must not present it as functioning), endpoint duplication, mock hot-path sequential DB query optimization, `auth.integration.test.ts` test isolation improvements, and client-IP-based management rate limiting (deferred until proxy trust is verified in deployment) remain pending or deferred.
- **Phase 7 hosted verification:** Broader production security testing, OAuth edge cases, `30,000 ms` max delay vs. host timeouts, signed client-IP forwarding across Vercel → Render, API-key/CORS production probes, other MCP clients (Claude Desktop, Claude Code, OpenAI Codex), and cleanup of temporary acceptance projects (`96d24d0d-b552-435f-89cf-9eca9c296c50` and `Prod Failure Acceptance 2026-12-27`) remain pending.

## Unresolved questions and items requiring validation

Product / design:
- None. (Verification of Better Auth's actual session/account cascade behavior on user deletion under ADR-016 has been verified in `apps/api/src/account/account.integration.test.ts`).

Architecture / technical:
- Local browser-to-proxy-to-Express validation (`auth-lifecycle.spec.ts`, `core-workflow.spec.ts`) and production standalone web Google OAuth in Firefox (`/sign-in` -> `/api/auth/callback/google` -> `/dashboard`) passed; Safari/ITP and broader OAuth edge cases remain pending (ADR-004).
- Production deployment verification of the accepted ADR-003 pooled connection architecture against
  Neon (pool limits, `sslmode=verify-full`, cold starts): implemented, locally verified, and deployed on Render + Neon (`/ready` passed in production); Neon cold-start and pooled-runtime scaling reassessment remains open.
- Production deployment verification of signed client-IP forwarding and per-IP authentication rate limiting behind Vercel and Render infrastructure (implemented and locally verified under ADR-023; hosted Vercel → Render header verification remains pending).
- Handling Render Free cold starts vs. 30-second maximum artificial delay (ADR-008, ADR-013; `5,000 ms` delay verified in Stage 1B, `30,000 ms` delay boundary vs. host timeouts remains pending).
- Connection reset simulation behavior across intermediate hosting proxies (ADR-020; Stage 1B production acceptance confirmed Express records `statusCode: null` while Render/Cloudflare edge proxy returns `HTTP/2 502` with `content-length: 0`).

## Accepted architecture not yet implemented

- Route path normalization (`apps/api/src/routes/routes.utils.ts`), route CRUD management (`apps/api/src/routes/routes.router.ts`), scenario CRUD management (`apps/api/src/scenarios/scenarios.router.ts`), public mock serving with conditional scenario evaluation, artificial response delay, and failure simulation (`apps/api/src/mock/`), atomic monthly quota admission (`apps/api/src/quota/`), best-effort asynchronous request history recording (`apps/api/src/history/`), authenticated request history retrieval (`GET /api/projects/:projectId/endpoints/:endpointId/history`), seven-day request history retention cleanup service & scheduler (`apps/api/src/history/history.retention.ts`), Stage 1 + Task 2A security hardening (`8fc92e6`) + Task 2B Request Tester UI (`apps/web/src/app/(app)/tester/page.tsx`, committed in `0611690`), the same-origin Next.js management API proxy (`apps/web/src/app/api/projects/[[...path]]/route.ts` and `apps/web/src/lib/management-proxy.ts`), authenticated project usage retrieval (`GET /api/projects/:projectId/usage`), per-endpoint CORS management API (`/api/projects/:projectId/endpoints/:endpointId/cors`), per-endpoint CORS runtime middleware & preflight handling (`/mock`), per-endpoint API key management API (`/api/projects/:projectId/endpoints/:endpointId/api-keys`), public mock runtime API key authentication (`/mock`), and backend account deletion cascade (`DELETE /api/account`), as well as the frontend API Keys UI (`EndpointApiKeysSection.tsx`, `ApiKeyDialogs.tsx`), CORS UI (`CorsRuleList.tsx`, `CreateCorsRuleDialog.tsx`, `DeleteCorsRuleDialog.tsx`), and account deletion UI (`DeleteAccountDialog.tsx`, `apps/web/src/app/(app)/settings/page.tsx`), are implemented, covered by unit/component tests, and exercised across the 6-spec Playwright E2E suite (remaining unverified production probes and E2E gaps are listed under *Not yet done*; ADR-007, ADR-014, ADR-016, ADR-020, ADR-021, ADR-022).
- 1 MiB stream-enforced request body cap on `/mock` is implemented; response body cap (1 MiB) is implemented in scenario management; 30,000 ms delay limits are implemented and verified in mock dispatch; monthly quota enforcement returning 429 is implemented and verified; history retrieval pagination limit (50 default / 100 maximum) is implemented and verified; seven-day history retention cleanup (bounded 500-item batches, transaction-level advisory locks) is implemented and verified; 8 MiB incoming envelope cap and 2 MiB upstream response streaming cap on `/api/test-mock` are implemented and verified; 8 MiB request limit and direct response streaming on `/api/projects/*` are implemented and verified (ADR-004, ADR-007, ADR-013, ADR-016, ADR-020, ADR-022).
- Read-only Better Auth `check schema` script/CI step (ADR-016).

## Still proposed

- None for ADR-003: the runtime driver (pooled TCP `pg`), pooling strategy, and migration connection
  strategy are accepted and implemented under Task 1D. Only production deployment verification of
  that accepted architecture remains outstanding (see “Unresolved questions”).

## Risks

| Risk | Impact | Mitigation |
|---|---|---|
| Render Free spins down after 15 min idle (~1 min cold start) | Public mock URLs feel unreliable; poor demo experience | Document as a known limitation; reassess backend hosting before the portfolio launch (no keep-alive infrastructure added) |
| Neon Free scales to zero after 5 min | First request after idle is slow | Accept/document; consider warm-up in demo |
| Free-tier limits may change | Deployment plan may need revision | Re-check vendor docs before Phase 7 |
| Better Auth cookie/ITP issues | Sign-in could fail in Safari | Self-hosted Better Auth accepted (ADR-016); same-origin proxy keeps session cookie first-party (ADR-004); live browser verification pending |
| Best-effort history loses entries | Incomplete history under failure | Log failures, enforce retention, document limitation |
| Scope creep into deferred features | Time lost on non-essential work | Keep deferred list in `PRODUCT_BRIEF.md`; require explicit approval |
| Unverified assumptions treated as facts | Misleading design | This log distinguishes Accepted / Proposed / Needs validation |

## Next small tasks

1. **Backend Completion Strategy:** All 7 backend completion tasks are complete.
   - **Task 1: API Test Runner Database Concurrency Fix:** Complete (`fileParallelism: false` configured in `apps/api/vitest.config.ts`; committed in `b644d93`).
   - **Task 2: Next.js Management API Proxy (`/api/projects/*`):** Complete (same-origin management proxy in `apps/web` forwarding session cookies, streaming responses, enforcing 8 MiB request limits, handling timeouts and cancellation; committed in `37d297f`).
   - **Task 3: Project Monthly Usage & Quota Retrieval Endpoint:** Complete (`GET /api/projects/:projectId/usage` strictly read-only, UTC calendar months; committed in `9fe0897`).
   - **Task 4A: Per-Endpoint CORS Management API (ADR-021):** Complete (`POST`, `GET`, `DELETE` under `/api/projects/:projectId/endpoints/:endpointId/cors`, strict origin canonicalization, 68 tests passing; committed in `e614e2c`).
   - **Task 4B: Per-Endpoint CORS Runtime Middleware & Mock Preflight Handling:** Complete (mock runtime CORS middleware, origin precedence, preflight OPTIONS 204 short-circuit, RFC 9110 token validation, scenario header protection, error persistence; verified with 23 integration and 43 utils tests; committed in `5e0b14b`).
   - **Task 5A: Per-Endpoint API Key Management API (ADR-021):** Complete (per-endpoint API key CRUD management endpoints, CSPRNG 256-bit key generation, SHA-256 hash storage, display prefixes, one-time raw key disclosure, future expiration validation, idempotent revocation, atomic deletion, and multi-tenant isolation; verified with 53 tests; committed in `e03390e`).
   - **Task 5B: Mock API Key Authentication Runtime Middleware (ADR-021):** Complete (mock runtime authentication middleware, raw HTTP header extraction, single PostgreSQL snapshot query, public endpoint immunity, protected endpoint rejection matrix, revocation precedence over expiration, CORS preservation, zero quota/history on auth errors; verified with 44 tests [14 utils unit + 30 mock integration]; committed in `acc7f2f`).
   - **Task 6: Account Deletion Cascade Endpoint (ADR-014, ADR-016):** Complete (authenticated `DELETE /api/account` endpoint, strict `req.user.id` scoping, HTTP 204 empty response body, atomic cascade across all 11 dependent tables, immediate session invalidation, multi-user isolation; verified with 8 integration tests in `account.integration.test.ts`; committed in `9bc947e`).
   - **Task 7: CI Configuration:** Complete (GitHub Actions pipeline committed at `.github/workflows/ci.yml` with parallel API and Web jobs, PostgreSQL 17 service container, migrations, typechecks, builds, and test runs; locally validated; remote GitHub Actions execution unverified).
2. **Frontend Development (In Progress):**
   - **Task 30 (Frontend Foundation & Authenticated Shell):** Complete (`bd08af9`, `33c75f7`, `119c0d0`, `9d50ba1`, `b2eb23e`, `afd717b`).
   - **Task 31 (Project Management UI):** Complete (`136d454`, `97b19cc`, `fed2cba`, `bedacc0`; verified with 262 frontend Vitest tests in `happy-dom`, `tsc`, and `next build`; real-browser verification and optional overlapping-mutation tests remain as minor follow-ups).
   - **Dashboard Task 1 (Overview Statistics — committed in `cdb5fbf`):** Complete (`apps/web/src/components/dashboard/DashboardOverviewStats.tsx`, `apps/web/src/app/(app)/dashboard/page.tsx`, `apps/web/src/app/(app)/dashboard/page.test.tsx`), delivering **Projects** (account-wide count via `useProjectContext()`), **Monthly Usage** (`api.projects.usage`), **Endpoints** (`api.endpoints.list` breakdown), and **Quick Actions** (`Create Project`, `Create Endpoint`, disabled `Test Request` `"Coming soon"`), verified with 412 passing Web tests (34 files), `tsc`, and `next build`.
   - **Dashboard Task 2 (Recent Projects + Endpoints Summary — committed in `2f938df`):** Complete (`apps/web/src/components/dashboard/RecentProjectsPanel.tsx`, `apps/web/src/components/dashboard/DashboardEndpointsPanel.tsx`, `apps/web/src/app/(app)/dashboard/page.tsx`, `apps/web/src/app/(app)/dashboard/page.test.tsx`, `apps/web/src/components/shell/__tests__/ShellProjectManagement.test.tsx`), adding the 5-item Recent Projects panel (active-project inclusion, `setActiveProjectId` switching, deterministic `updatedAt`/`createdAt` + descending-ID sorting, `"Date unavailable"` invalid-date fallback) and 6-item Endpoints Summary panel (reusing existing `useProjectContext()` and active-project `api.endpoints.list` data with no additional requests, lifecycle-protected Public ID copy feedback, and Routes/Request History navigation links). Verified in `2f938df` with 34 passing test files and 419 passing frontend tests, `tsc`, `next build`, and `git diff --check`.
   - **Dashboard Task 3 (Recent Requests panel — committed in `f12541b`):** Complete (`apps/web/src/components/dashboard/RecentRequestsPanel.tsx`, `apps/web/src/components/dashboard/__tests__/RecentRequestsPanel.test.tsx`, `apps/web/src/app/(app)/dashboard/page.tsx`, `apps/web/src/app/(app)/dashboard/page.test.tsx`), adding dashboard Section 04 as a presentational panel plus a page loader that samples the six most recently created endpoints, fetches up to five history records per endpoint with one shared `AbortController`, merges and deduplicates by record ID, sorts by `createdAt DESC, id DESC`, and displays the six newest records. Loading, empty, error/retry, endpoint-unavailable, and project-switch states, plus abort and stale-response protections, are implemented. Verified with 10 component tests and 29 dashboard page tests (39 focused), the full frontend suite of 530 passing tests across 41 files, TypeScript typecheck, production build, and `git diff --check`; real-browser visual verification remains outstanding and nothing is deployed.
   - **Request Tester Task 2A (Authenticated Ownership Hardening — committed in `8fc92e6`):** Complete (`apps/web/src/app/api/test-mock/route.ts`, `apps/web/src/lib/test-runner.ts`, `apps/web/src/lib/api/test-mock.ts`, `apps/web/src/lib/api/types.ts`), requiring `projectId` and `endpointId` on `POST /api/test-mock`, verifying session auth and endpoint/project ownership via Express `GET /api/projects/:projectId/endpoints/:endpointId`, and sourcing execution `publicId` strictly from Express without backend or schema changes (baseline: 426 passing frontend tests across 34 test files).
   - **Request Tester Task 2B (Request Tester UI — committed in `0611690` on top of `8fc92e6`):** Complete (`Sidebar.tsx`, `DashboardOverviewStats.tsx`, `RequestBuilder.tsx`, `ResponseInspector.tsx`, `apps/web/src/app/(app)/tester/page.tsx`), adding `/tester` navigation and Dashboard Quick Action `<Link href="/tester">`, two-panel request builder + response inspector workbench reusing `validateAndBuildTestMockRequest` and `api.testMock.execute()`, optional `?endpointId=` preselection, real `AbortController` cancellation, project-switch stale protection, and structured rendering for all 7 `TestMockOutcome` variants without backend changes or invented configured delay values. Verified locally with 445 passing frontend tests across 37 test files, TypeScript typecheck, production build, and `git diff --check`; live multi-process integration remains unverified.
   - **Task 1B (Authentication Proxy Client-IP Signing & Express Auth Rate Limiting — committed in `7cb468f`, `40c96fb`, `b277e1d`, and `a78a54d`):** Complete and independently reviewed across Tasks 1B-1, 1B-2, 1B-3A, and 1B-3B (ADR-023): HMAC-SHA256 client-IP signing in Next.js (`apps/web/src/lib/client-ip-signature.ts`, `auth-proxy.ts`), fail-closed verification in Express (`apps/api/src/auth/client-ip-signature.ts`, `client-ip-middleware.ts`, `server-config.ts`), secret rotation support (`AUTH_PROXY_CLIENT_IP_SECRET` / `AUTH_PROXY_CLIENT_IP_PREVIOUS_SECRET`), and category-based Express authentication rate limiting (`auth-rate-limit.middleware.ts`, replacing Better Auth's built-in limiter). Verified locally with **478 Web tests (38 files)**, **1,374 API tests (36 files)**, both workspace typechecks and production builds, and `git diff --check`. Committed and not deployed; deployment-specific verification remains outstanding.
   - **Status & next steps:** E2E-2 and the expanded 6-spec Playwright suite are complete and passing in CI (`c7e5c02`), services are deployed, and portfolio presentation is published (`c7e5c02`); remaining work is focused on pending Phase 7 production checks and cleanup of temporary acceptance projects.

3. **Phase 6 — Remote MCP Integration (C2.1–C2.2.5 — Implemented, locally/CI verified, deployed on Render, production-verified):**
   - **C2.1.1–C2.1.4.3 (MCP Foundation & OAuth):** `apps/mcp` workspace (`@shadowapi/mcp`), environment config (`apps/mcp/src/config.ts`), `EdDSA` `at+jwt` verifier (`apps/mcp/src/auth/verifier.ts`), RFC 9728 protected-resource metadata (`apps/mcp/src/auth/metadata.ts`), and stateless `StreamableHTTPServerTransport` (`apps/mcp/src/server.ts`), alongside API Better Auth OAuth 2.1 + CIMD + service-client provisioning (`apps/api/src/auth/service-client.ts`) and RFC 8693 token exchange (`apps/api/src/auth/token-exchange.ts`).
   - **C2.2.1–C2.2.2.1 (Token Exchange & REST Client):** RFC 6749 §2.3.1 `client_secret_basic` encoding and RFC 8693 token exchange (`apps/mcp/src/auth/token-exchange.ts`), `ShadowApiClient` (`apps/mcp/src/api/client.ts`), and secret-safe error normalization (`apps/mcp/src/api/errors.ts`), with no cross-request token caching.
   - **C2.2.3 (14 MCP Tools):** Registered all 14 approved tools under `apps/mcp/src/tools/` (`list_projects`, `create_project`, `get_project_usage`, `list_endpoints`, `create_endpoint`, `update_endpoint`, `list_routes`, `create_route`, `update_route`, `list_scenarios`, `get_scenario`, `create_scenario`, `update_scenario`, `get_request_history`) with pre-exchange scope checks, `confirm: true` enforcement on sensitive updates, pagination defaults (`25` default / `100` max / `1,000,000` max offset), and `responseBody` stripping in `list_scenarios`.
   - **C2.2.4 (Full Two-Server E2E Integration):** Verified live `apps/mcp` ↔ `apps/api` ↔ `shadowapi_test` PostgreSQL flow in `apps/api/src/auth/mcp-e2e.integration.test.ts` (4 tests passing: full workflow, cross-user ownership `404`, consent revocation `400 invalid_grant`, and invalid/expired `401` rejection).
   - **C2.2.5 (ADR-028, Docs & CI):** Documented `ADR-028` in `DECISIONS.md`, developer guide in `apps/mcp/README.md`, and `@shadowapi/mcp` CI job in `.github/workflows/ci.yml`.
   - **Verified evidence:** Historical C2.2.5 snapshot passed MCP (`7` files, `76` tests) and API (`68` files, `1,989` tests, including `4` MCP E2E tests); current `apps/mcp` suite has `10` files and `92` tests (verified locally and in CI on `c7e5c02`), alongside MCP typecheck + build, API typecheck, Web typecheck, and independent security reviews approved through C2.2.4. In production on 2026-12-27, VS Code Copilot discovered and exercised `14/14` tools with persistence verified, and Google Antigravity discovered all 14 tools with project listing and detail retrieval verified; Claude Desktop, Claude Code, OpenAI Codex, and broader security/OAuth edge-case testing remain pending.

4. **Phase 7 — Production Readiness & Deployment (Deployed; core acceptance & portfolio presentation complete; remaining checks pending):**
   - **Deployed infrastructure:** Next.js frontend on Vercel (`https://shadowapi-phi.vercel.app`), Express REST API on Render (`https://shadowapi-yhav.onrender.com`), MCP server on Render (`https://shadowapi-mcp.onrender.com`), and PostgreSQL on Neon.
   - **Phase 7.4.2 (Neon Database Connection Strategy Audit):** Complete. Strategy A (`ADR-029`) approved: use Neon's direct PostgreSQL connection endpoint (`DATABASE_URL` with `sslmode=verify-full`, `DATABASE_POOL_MAX=10`) for both initial single-instance API runtime and migrations, with no application code changes required.
   - **Production smoke & acceptance verification (passed 2026-12-27):** Verified `200` on Vercel frontend (`/`, `/docs/mcp`, `/sign-in`, `/api/auth/ok`, `/api/auth/get-session`), `200` on Render API `/health` and `/ready` (confirming Neon database readiness), `200` on `/.well-known/oauth-authorization-server` and `/api/auth/jwks`, `200` on Render MCP `/health` and `/.well-known/oauth-protected-resource`, and `401` challenge discovery on `/mcp` with matching issuer/resource metadata; standalone web Google OAuth verified in Firefox; Stage 1A/1B failure-simulation acceptance passed via direct Render API and Web `/tester`; VS Code Copilot and Google Antigravity MCP OAuth verified.
   - **Portfolio presentation (completed 2026-12-28 in `c7e5c02`):** `README.md` rewritten for portfolio presentation, four genuine screenshots added under `docs/images/` (MCP screenshot redacted/reviewed) and verified on GitHub, and GitHub repository description, homepage, and topics configured.
   - **Remaining pending items:** Broader production security testing, OAuth edge cases, `30,000 ms` delay boundary vs. host timeouts, signed client-IP forwarding across Vercel → Render, API-key/CORS production probes, other MCP clients, Neon cold-start / backend hosting reassessment, and cleanup of the two temporary acceptance projects (`96d24d0d-b552-435f-89cf-9eca9c296c50` and `Prod Failure Acceptance 2026-12-27`).

5. **Phase 8 — Public Landing Page Experience Upgrade & Acceptance Audit (Complete, locally verified):**
   - Completed end-to-end acceptance audit across all 8 landing-page sections (`#hero`, `#product-demo`, `#how-it-works`, `#capabilities`, `#failure-simulation`, `#mcp-integration`, Final CTA, and `PublicFooter` + `InteractiveWordmark`), including Taste v2.6 visual/editorial refinements, WAI-ARIA automatic-activation tablist keyboard navigation (`tablist-keyboard.ts`), unified flush underline tabs, autoplay temporary pause vs. manual suspension/resume, and `HeroWorkbench` `"Replay flow"` touch-target refinement (`min-h-9 sm:min-h-8`).
   - **Verified evidence:** Full Web Vitest suite (`64` files, `806` tests passing), Web TypeScript typecheck, Next.js production build, `git diff --check`, and headless Chrome verification against production `next start` across `1440px` and `375px` in light/dark themes and `prefers-reduced-motion: reduce` (`0` console errors, `0` hydration warnings, `0` broken anchors/links, `0` horizontal overflow).

Each task requires approval before implementation begins.
