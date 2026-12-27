# ShadowAPI — Roadmap

> Phases are ordered, not dated. No scheduling estimates are given. Planned work is not
> completed work; see `PROJECT_STATUS.md` for verified progress.

## Phase 0 — Discovery and architecture

**Outcome:** An architecture review that confirms requirements and the stack, and records
decisions.

Tasks:

- Confirm requirements in `PRODUCT_BRIEF.md`.
- Validate or revise proposed technology choices.
- Design the same-origin proxy authentication boundary (ADR-004, accepted).
- Record the approved authentication persistence architecture (ADR-016).
- Record the approved data relationships and deletion semantics (ADR-014 and ADR-015);
  record agreed endpoint routing, path normalization (ADR-019), scenario evaluation rules (ADR-018),
  resource limits and quotas (ADR-013, ADR-020), and CORS / API key policies (ADR-021).
- Record architecture decisions in `DECISIONS.md`.
- Define local development and test strategy (monorepo layout, Docker Compose, separate test
  database).

**Exit criteria**

- [ ] All `[NEEDS VALIDATION]` items in `PRODUCT_BRIEF.md` are resolved or explicitly
      accepted as open with an owner (header count/aggregate limits, host proxy reset behavior,
      and deployment-time verification of the signed client-IP forwarding strategy recorded in ADR-023).
- [x] `DECISIONS.md` contains no unlabeled assumptions presented as accepted decisions.
- [x] Authentication boundary and mock URL convention are documented and reviewed.
- [x] Approved initial data-model direction and product-level decisions (resource hierarchy,
      internal project UUID, endpoint public_id routing, endpoint/route/scenario rules, metadata-only history, and deletion
      behavior) are documented in ADR-014, ADR-015, and ADR-018 through ADR-021.
- [x] Detailed schema-level questions for authentication resolved and verified before migrations
      (auth schema details, UUID default via pg_catalog.gen_random_uuid(), Drizzle 0.x relations,
      and timestamptz). Application schema details (path normalization, scenario rules, limits)
      are resolved; migration step 2 design is ready for review.
- [x] Approved initial deletion semantics are recorded as accepted in ADR-014 and ADR-015.
- [x] Approved authentication persistence architecture is recorded in ADR-016, including the
      `auth`/`public` schema split, seven-day retention, and the Drizzle Kit-only migration rule.
- [x] Resource limits (1 MiB payloads, 30s delay, 20 scenarios per route) and retention (7 days) are approved
      and recorded in ADR-013; remaining proposals are explicitly labeled.

## Phase 1 — Foundation

**Outcome:** A repository skeleton with conventions, connectivity, and guardrails.

> **Progress: partially implemented.** The npm-workspace monorepo, Express 5 backend with
> `GET /health`, minimal Next.js frontend, TypeScript configuration, root scripts, and test
> infrastructure are in place (`d04dfd3`). Local PostgreSQL with separate development and test
> databases is configured (`34cd4ab`). The database and authentication persistence foundation
> exists: validated configuration modules, single startup `pg` pool with graceful shutdown,
> Drizzle connection module, Better Auth factory with dependency injection (`createAuth`), and the
> `auth` schema (`user`, `session`, `account`, `verification`) defined with UUID keys,
> `timestamptz`, and standard Drizzle 0.x relations. Reviewed Drizzle Kit migrations
> (`0000_wide_enchantress.sql` for `auth` schema and `0001_loving_harry_osborn.sql` for `public` schema)
> have been generated and successfully applied to `shadowapi_dev`.
> Better Auth is mounted on Express ahead of body parsers (`apps/api/src/app.ts`). Continuous integration
> workflow (`.github/workflows/ci.yml`) with `api`, `web`, `mcp`, and `e2e` jobs passed in GitHub Actions
> run #23 on commit `67960c1` and subsequently passed all four jobs (`api`, `web`, `mcp`, `e2e`) on `main` commits `59d757a183abff703d7c6f0ec997ded811b18646` and `c7e5c02` with ESLint 9, E2E lint/typecheck, job timeouts, SHA-pinned actions, migration drift check, `TEST_DATABASE_URL` guard, and `E2E_WEB_MODE=production`; `actionlint` validation remains outstanding. Phase 1 is partially complete.

Tasks:

- Establish repository conventions and environment configuration.
- Set up the npm-workspace monorepo (`apps/web`, `apps/api`).
- Establish reviewed migrations on the existing database connectivity, in two steps:
  1. The `auth` schema tables (completed and applied via `0000_wide_enchantress.sql`).
  2. The `public` application tables and cross-schema foreign keys (completed and applied via `0001_loving_harry_osborn.sql`).
  Drizzle ORM is accepted as the query layer, and runtime database connectivity (`pg` driver,
  single startup pool, graceful shutdown) is implemented; production Neon connection pooling
  and the migration connection strategy remain to be finalized (ADR-003). Drizzle Kit is the
  sole migration workflow. Docker Compose PostgreSQL with separate development and test databases
  is already configured (`34cd4ab`).
- Establish validation, error handling, and test infrastructure.
- Add CI (workflow authored in `.github/workflows/ci.yml` with `api`, `web`, `mcp`, and `e2e` jobs, PostgreSQL 17 service container, migration step, typechecks, builds, and test suites; passing in GitHub Actions through `c7e5c02`).

**Exit criteria**

- [x] Frontend and backend build successfully in CI (GitHub Actions CI passed `api`, `web`, `mcp`, and `e2e` jobs on `67960c1`, `59d757a183abff703d7c6f0ec997ded811b18646`, and `c7e5c02`).
- [x] Linting/formatting and type checking run in CI and pass (ESLint 9 configured across workspaces and E2E files; lint and typecheck pass locally and in GitHub Actions CI through `c7e5c02`).
- [x] A migration runs against a local or disposable database (migrations 0000 and 0001 applied to `shadowapi_dev`).
- [x] A separate local PostgreSQL test database is available for integration tests (`34cd4ab`).
- [x] Health check endpoint responds.
- [x] Test infrastructure runs at least one real test unit and it is observed to pass.

## Phase 2 — Authentication and projects

**Outcome:** Users can register, sign in (including Google), and manage projects with enforced
ownership isolation.

> **Progress: partially implemented.** Backend authentication is mounted in Express with session
> middleware and full PostgreSQL integration test coverage for email/password registration,
> The Next.js frontend has a shared Better Auth client, functional `/sign-up` and `/sign-in` pages redirecting
> to `/dashboard`, an authenticated `(app)` application shell (`AppShell`, `Sidebar`, `MobileNav`, `Topbar`,
> `UserMenu`, `ProjectProvider`, `ProjectSwitcher`), reusable UI primitives, a typed same-origin API client,
> and full frontend project management UI (`CreateProjectDialog`, `RenameProjectDialog`, `DeleteProjectDialog`,
> `EmptyProjectsState`, and dashboard empty/loading/error states) committed through `bedacc0`. The application database schema (`projects`, `endpoints`, `routes`, `scenarios`, `scenario_conditions`,
> `api_keys`, `endpoint_cors`, `usage_records`, `request_history`) and cross-schema `public.projects.owner_id`
> foreign key referencing `auth.user.id` (`ON DELETE cascade`) are implemented and applied via migration 0001.
> Backend project management CRUD (`POST /api/projects`, `GET /api/projects`, `GET /api/projects/:projectId`,
> `PATCH /api/projects/:projectId`, `DELETE /api/projects/:projectId`) is implemented and verified with 39
> integration tests covering ownership isolation and full cascading deletions. Backend account deletion cascade
> (`DELETE /api/account`) is implemented and verified with 8 integration tests against PostgreSQL covering cascade
> deletion across all 11 dependent tables, multi-user isolation, immediate session invalidation, and parameter immunity.
> Google OAuth end-to-end flow (MCP via VS Code Copilot & Antigravity; standalone web Google OAuth in Firefox) and local/CI E2E browser-to-proxy-to-Express verification (`auth-lifecycle.spec.ts`, `core-workflow.spec.ts`) have passed; Safari/ITP and broader OAuth edge-case checks remain pending. Phase 2 is complete for core workflows, with broader production edge-case checks pending in Phase 7.

Tasks:

- Implement self-hosted Better Auth inside Express with the generated `auth` schema and the
  `public.projects.owner_id` foreign key (ADR-016) (auth schema, Express mounting, and cross-schema
  foreign key complete via migrations 0000 and 0001).
- Implement registration and sign-in (email/password registration, automatic sign-in, separate
  sign-in, frontend sign-up/sign-in pages, and protected dashboard complete; Google OAuth MCP flow
  production-verified via VS Code Copilot and Antigravity; standalone web Google OAuth
  production-verified in Firefox).
- Implement backend session middleware (`requireAuth` complete and tested).
- Validate the implemented `/api/auth/*` forwarding route and Better Auth with integration tests
  (Task 1B signed client-IP forwarding and Express authentication rate limiting implemented and
  verified locally in unit/integration tests; Google OAuth callback through `/api/auth/*`
  production-verified during MCP sign-in and standalone web Google sign-in in Firefox; signed
  client-IP forwarding across Vercel → Render remains pending in Phase 7).
- Integrate Google sign-in (configuration validation complete; Google OAuth MCP flow
  production-verified via VS Code Copilot and Antigravity; standalone web Google OAuth
  production-verified in Firefox).
- Implement authorization and ownership checks (session middleware complete; project resource
  ownership checks complete and verified in integration tests).
- Implement project management (create/list/view/rename/delete) (complete: backend POST, GET, GET /:id, PATCH, DELETE implemented and tested; frontend shell, `ProjectProvider`, dialogs, and dashboard empty state implemented and tested in `happy-dom` through `bedacc0`).
- Test ownership isolation (complete: verified across project endpoints in PostgreSQL integration tests).
- Implement authenticated account deletion cascade (`DELETE /api/account`) (complete: verified with 8 PostgreSQL integration tests in `apps/api/src/account/account.integration.test.ts`).

**Exit criteria**

- [x] Unauthenticated management requests are rejected.
- [x] A user cannot read or modify another user's projects (test observed).
- [x] Public mock requests do not require ShadowAPI authentication (mock router mounted at `/mock` before `requireAuth` middleware; verified with PostgreSQL integration tests).
- [x] Email/password and Google sign-in flows are verified end to end (email/password lifecycle verified in E2E-1 `e2e/auth-lifecycle.spec.ts` and CI; Google OAuth MCP flow production-verified in VS Code Copilot; standalone web Google OAuth production-verified in Firefox on `https://shadowapi-phi.vercel.app/sign-in` -> `/api/auth/callback/google` -> `/dashboard` with post-refresh persistence).
- [x] Better Auth is verified behind the same-origin proxy (session cookie verified in E2E-1 `e2e/auth-lifecycle.spec.ts` and CI; Google OAuth callback verified during production MCP sign-in and standalone web Google sign-in in Firefox).
- [x] Project deletion behavior for related records is implemented and tested.
- [x] Account deletion cascade behavior across all user-dependent tables is implemented and tested (test observed: verified in `apps/api/src/account/account.integration.test.ts`).

## Phase 3 — Endpoints and scenarios

**Outcome:** A user can create a project, define endpoints, routes, and scenarios, and receive
configured mock responses over stable URLs.

> **Progress: partially implemented.** Endpoint creation (`POST /api/projects/:projectId/endpoints`),
> endpoint listing (`GET /api/projects/:projectId/endpoints`), individual endpoint retrieval
> (`GET /api/projects/:projectId/endpoints/:endpointId`), endpoint updating
> (`PATCH /api/projects/:projectId/endpoints/:endpointId`), and endpoint deletion
> (`DELETE /api/projects/:projectId/endpoints/:endpointId`) are implemented and verified with 77
> PostgreSQL integration tests (22 creation tests + 9 listing tests + 10 retrieval tests + 23 update tests + 13 deletion tests).
> Route path normalization utility (`apps/api/src/routes/routes.utils.ts`) is implemented and verified with 45 unit tests.
> Route creation (`POST /api/projects/:projectId/endpoints/:endpointId/routes`) is implemented and verified with 41 PostgreSQL
> integration tests, validating UUID path parameters, enforcing supported HTTP methods, normalizing paths, acquiring `FOR KEY SHARE`
> row locks on parent resources, atomically inserting the route and its default `success` scenario (HTTP 200), handling duplicates with
> HTTP 409 (`routes_endpoint_method_path_unique`), and projecting `{ route: { ... } }`. Route listing
> (`GET /api/projects/:projectId/endpoints/:endpointId/routes`) is implemented and verified with 15 PostgreSQL
> integration tests, validating UUID path parameters, enforcing parent ownership via `INNER JOIN`, masking missing or foreign
> resources with generic 404s, returning `{ "routes": [] }` for empty collections, and projecting exact 7 fields in
> `createdAt DESC, id DESC` order without row locks or transactions. Route retrieval
> (`GET /api/projects/:projectId/endpoints/:endpointId/routes/:routeId`) is implemented and verified with 16 PostgreSQL
> integration tests, validating UUID path parameters, enforcing complete parent-child resource ownership in a single query
> across `routes → endpoints → projects`, masking missing or foreign resources with generic 404s, and projecting exact 7 fields
> in a read-only query without row locks or transactions. Route updating
> (`PATCH /api/projects/:projectId/endpoints/:endpointId/routes/:routeId`) is implemented and verified with 28 PostgreSQL
> integration tests, strictly validating request bodies with `updateRouteSchema`, enforcing parent-child ownership in a single
> atomic owner-scoped UPDATE, strictly advancing `updatedAt` via PostgreSQL `GREATEST(clock_timestamp(), routes.updated_at + interval '1 millisecond')`,
> handling duplicates with HTTP 409 (`routes_endpoint_method_path_unique`), preserving scenarios and immutable fields, and projecting
> exact 7 fields. Route deletion
> (`DELETE /api/projects/:projectId/endpoints/:endpointId/routes/:routeId`) is implemented and verified with 18 PostgreSQL
> integration tests, validating UUID path parameters, enforcing parent-child ownership via a single atomic owner-scoped
> DELETE statement, returning HTTP 204 with an empty body on success, cascading to scenarios and scenario conditions (`ON DELETE CASCADE`),
> preserving request-history records by nullifying route and scenario references (`ON DELETE SET NULL`), and leaving sibling resources
> unaffected. Route management (creation, listing, retrieval, updating, deletion) is complete (118 total route integration tests).
> Scenario listing (`GET /api/projects/:projectId/endpoints/:endpointId/routes/:routeId/scenarios`) [24 integration tests],
> scenario creation (`POST /api/projects/:projectId/endpoints/:endpointId/routes/:routeId/scenarios`) [68 integration tests],
> scenario retrieval (`GET /api/projects/:projectId/endpoints/:endpointId/routes/:routeId/scenarios/:scenarioId`) [25 integration tests],
> scenario updating (`PATCH /api/projects/:projectId/endpoints/:endpointId/routes/:routeId/scenarios/:scenarioId`) [33 integration tests and 32 schema unit tests, including atomic condition collection replacement], and
> scenario deletion (`DELETE /api/projects/:projectId/endpoints/:endpointId/routes/:routeId/scenarios/:scenarioId`) [25 integration tests; 207 scenario tests total: 175 integration + 32 schema unit; implemented and locally verified]
> are implemented in a dedicated module (`apps/api/src/scenarios/`) and verified against PostgreSQL. Scenario deletion enforces UUID path parameters,
> 4-tier ownership verification across `routes → endpoints → projects` (`projects.ownerId = userId`), generic 404 masking (`Resource not found` for missing/foreign/mismatched parent resources; `Scenario not found` when the parent route is owned but the scenario is missing),
> transactional execution following ADR-015's locking sequence (`FOR UPDATE OF routes` followed by `FOR UPDATE OF scenarios`), serializing concurrent route-level
> creations and scenario-level mutations, protection of default scenarios against deletion (HTTP 400 Bad Request with "Default scenario cannot be deleted"),
> atomic deletion of conditional scenarios returning HTTP 204 No Content with an empty response body, automatic cascading deletion of scenario conditions
> via PostgreSQL foreign key (`ON DELETE CASCADE`), audit preservation of `request_history` via `ON DELETE SET NULL` on `scenario_id` (verified as SQL `NULL` with intact metadata),
> and preservation of sibling scenarios and routes. Scenario updating enforces UUID path parameters,
> strict partial update payload validation (`updateScenarioSchema`), 4-tier ownership verification across `scenarios → routes → endpoints → projects`,
> generic 404 masking (`Resource not found`), transactional execution with exclusive row locking on the target scenario (`FOR UPDATE OF scenarios`),
> post-lock business rules (default scenarios reject priority and conditions updates; effective status codes 204/205/304 reject non-null response bodies),
> monotonic `updatedAt` advancement using `GREATEST(clock_timestamp(), scenarios.updated_at + interval '1 millisecond')`, atomic condition replacement (or preservation when omitted)
> with strict SQL `NULL` versus JSONB `'null'::jsonb` storage, deterministic condition ordering (`createdAt ASC, id ASC`), unique scenario name conflict mapping (HTTP 409 Conflict),
> and exact 13-key scenario object projection (12 scenario fields plus the conditions array). Scenario retrieval enforces UUID path parameters,
> complete 4-tier ownership verification across `scenarios → routes → endpoints → projects`, generic 404 masking (`Resource not found`), exact 13-key scenario object projection (12 scenario fields plus the conditions array) and 7-field condition projections,
> deterministic condition ordering (`createdAt ASC`, `id ASC`), JSON scalar type preservation (SQL `NULL` vs JSON `null`), and executes inside a read-only transaction with repeatable-read isolation without row locks.
> Scenario creation enforces UUID path parameters, 4-tier resource ownership, atomic scenario and condition insertion, route-level `FOR UPDATE OF routes` locking to protect the 20-scenario limit
> against concurrent creation, unique scenario name enforcement per route (HTTP 409 Conflict), and comprehensive resource limits (64 KiB individual
> condition value, 256 KiB aggregate condition values, max depth 32, max 4,096 nodes, 50 headers, 256 B header name, 8 KiB header value,
> 256 KiB aggregate headers, 1 MiB response body, and an 8 MiB route-scoped raw request JSON transport limit).
> Scenario management (listing, creation, retrieval, updating with atomic condition collection replacement, and deletion) is complete (207 scenario tests).
> Mock route resolution, HTTP method matching, streaming request body parsing, conditional scenario evaluation, prohibited response header filtering, and response dispatch are implemented in a dedicated module (`apps/api/src/mock/`)
> and initially verified with 43 evaluator unit tests (`mock.evaluator.test.ts`) and 87 PostgreSQL integration tests (`mock.integration.test.ts`) (130 tests across the mock suite; the latest Task 4B.2 verification baseline is 32 API test files and 1,273 passing API tests, with API typecheck and production build passing in Node 22.23.5 Docker).
> Scenario management and runtime dispatch also reject/strip the eight prohibited hop-by-hop/framing headers (`content-length`, `transfer-encoding`, `connection`, `keep-alive`, `proxy-connection`, `te`, `trailer`, `upgrade`) case-insensitively and strip `Connection`-nominated headers at runtime (`apps/api/src/scenarios/response-headers.ts`, `apps/api/src/mock/mock.router.ts`).
> The mock engine handles URL parsing under `/mock/:publicId/:path` (and `/mock/:publicId` for root `/`), segment-by-segment path normalization with 400 Bad Request
> on malformed encoding or control characters, exact normalized path matching, enabled endpoint and route resolution (returning generic 404 for disabled or nonexistent
> resources), deterministic HTTP 405 Method Not Allowed with `Allow` header (automatically including `HEAD` when `GET` is enabled), HEAD preference for explicit HEAD
> route and fallback to GET with body suppression, dedicated streaming JSON request body parsing under 1 MiB (returning 413 for oversized payloads and 400 for malformed JSON),
> conditional scenario evaluation (evaluating candidate non-default scenarios against request headers, query parameters, and JSON body properties with safe dot-notation traversal,
> strict AND logic across conditions, priority ordering with deterministic `createdAt ASC, id ASC` tie-breaking, deferred `path_param` conditions evaluating to false,
> fallback to default scenario when no conditional scenario matches, and successful dispatch of matching conditional scenarios even if the default scenario is missing),
> dispatch of configured status (200–599), headers, and body (preserving SQL NULL vs empty string `""` and all 10 scenario context fields), bodyless status code handling (204, 205, 304), artificial response delay
> (0–30,000 ms applied before headers and body are transmitted, for default and conditional scenarios, across all HTTP methods including HEAD and bodyless statuses, with zero delay introducing no wait and ServerResponse-driven disconnect cancellation),
> failure simulation (`http_error` preserving delay and bodyless rules, `timeout` using a default simulated timeout of 5,000 ms configurable through `MockRouterOptions.simulatedTimeoutMs` returning 504 and cancelling on premature disconnect, and immediate `connection_reset` destroying the underlying socket when available, otherwise destroying the response, bypassing delay), and generic HTTP 500
> (`{ error: "Internal Server Error", message: "An unexpected error occurred" }`) handling when neither scenario resolves without leaking database internals.
> Phase 3 exit criteria are satisfied; Phase 4 (quota admission and asynchronous request history recording) is partially implemented.

Tasks:

- Implement endpoint management with generated, unpredictable public identifiers (3–50 char names)
  (creation `POST /api/projects/:projectId/endpoints` [22 integration tests], listing `GET /api/projects/:projectId/endpoints`
  [9 integration tests], individual retrieval `GET /api/projects/:projectId/endpoints/:endpointId` [10 integration tests],
  updating `PATCH /api/projects/:projectId/endpoints/:endpointId` [23 integration tests], and deletion
  `DELETE /api/projects/:projectId/endpoints/:endpointId` [13 integration tests] implemented and tested; route management complete).
- Implement route path normalization (case-sensitive, trailing/repeated slash normalization, safe
  segment-by-segment decoding, malformed percent-encoding rejection; implemented in `apps/api/src/routes/routes.utils.ts` and verified with 45 unit tests).
- Implement route management: route creation (`POST /api/projects/:projectId/endpoints/:endpointId/routes`) [41 integration tests],
  route listing (`GET /api/projects/:projectId/endpoints/:endpointId/routes`) [15 integration tests], route retrieval
  (`GET /api/projects/:projectId/endpoints/:endpointId/routes/:routeId`) [16 integration tests], route updating
  (`PATCH /api/projects/:projectId/endpoints/:endpointId/routes/:routeId`) [28 integration tests], and route deletion
  (`DELETE /api/projects/:projectId/endpoints/:endpointId/routes/:routeId`) [18 integration tests] implemented and verified
  (118 total route integration tests); route management complete.
- Implement HTTP method matching and default scenario response dispatch (implemented in `apps/api/src/mock/`
  and verified with 37 PostgreSQL integration tests; covers 404 for unknown path/disabled endpoint/disabled route,
  405 with deterministic `Allow` header for method mismatch, explicit HEAD / GET fallback with response body suppression,
  default scenario dispatch for status 200–599, headers, and body, bodyless 204/205/304 status handling, and missing
  default scenario 500 error returning `{ error: "Internal Server Error", message: "An unexpected error occurred" }`).
- Implement scenario management: maximum 20 scenarios per route (exactly 1 default + up to 19 conditional). Scenario listing
  (`GET /api/projects/:projectId/endpoints/:endpointId/routes/:routeId/scenarios`) [24 integration tests], scenario creation
  (`POST /api/projects/:projectId/endpoints/:endpointId/routes/:routeId/scenarios`) [68 integration tests], scenario retrieval
  (`GET /api/projects/:projectId/endpoints/:endpointId/routes/:routeId/scenarios/:scenarioId`) [25 integration tests], scenario updating
  (`PATCH /api/projects/:projectId/endpoints/:endpointId/routes/:routeId/scenarios/:scenarioId`) [33 integration tests and 32 schema unit tests, including atomic condition collection replacement], and scenario deletion
  (`DELETE /api/projects/:projectId/endpoints/:endpointId/routes/:routeId/scenarios/:scenarioId`) [25 integration tests; 207 scenario tests total: 175 integration + 32 schema unit]
  are implemented and verified; condition editing is accomplished via scenario updating. Route management, scenario management, and public mock serving are complete.
- Implement scenario evaluation engine: AND condition matching, priority numbers (1–1000), default fallback,
  condition sources (query, body, headers; decoded path params deferred), and operators (`equals`, `not_equals`, `exists`, `not_exists`) (implemented in `apps/api/src/mock/mock.evaluator.ts` and `apps/api/src/mock/mock.router.ts`; verified with 43 evaluator unit tests and 10 conditional scenario integration tests).
- Implement response configuration and limits (1 MiB incoming request stream limit [413], 1 MiB configured
  response body [400], 0–30,000 ms delay, status codes 200–599 with bodyless rules; 1 MiB request body streaming limit returning 413, 1 MiB response body limit, bodyless status rules, 0–30,000 ms artificial response delay, and failure simulation [http_error, timeout, connection_reset] implemented and tested).
- Test status codes, JSON, headers, delays, and failure cases (verified with 43 evaluator unit tests and 87 mock integration tests; 130 tests across the mock suite).

**Exit criteria**

- [x] Endpoint public ID is generated, unpredictable, and stable across edits (unpredictable creation
      with `ep_` prefix, unique collision retry, stability across updates, and clean deletion tested).
- [x] Path normalization correctly handles slashes, safe segment decoding, and malformed encoding (implemented in `apps/api/src/routes/routes.utils.ts` and verified with 45 unit tests).
- [x] Method mismatch returns HTTP 405 with `Allow` header; HEAD never returns a body (test observed: verified across supported methods, deterministic Allow header generation, explicit HEAD route preference, and GET fallback in `apps/api/src/mock/mock.integration.test.ts`).
- [x] New routes receive a valid default scenario atomically (implemented in `POST /api/projects/:projectId/endpoints/:endpointId/routes` and verified with 41 PostgreSQL integration tests).
- [x] Scenario selection evaluates conditions with AND logic and selects highest-priority match,
      falling back to default scenario (test observed: verified with 43 evaluator unit tests and 87 mock integration tests; ties resolved deterministically by `priority DESC, createdAt ASC, id ASC`; newly submitted `path_param` conditions are rejected by API and MCP validation, while legacy stored `path_param` conditions evaluate to `false` — frontend must not present `path_param` as functioning).
- [x] Scenario limit per route (20 max: 1 default + 19 conditional) and condition limit (20 max) are enforced and tested (verified in scenario creation with PostgreSQL row locking and boundary integration tests).
- [x] Request body limit (1 MiB streaming cap returning 413) and response body limit (1 MiB) are enforced and tested (verified in mock streaming integration tests and scenario validation).
- [x] Artificial delay (0–30,000 ms) is applied as configured (test observed: verified with 10 integration tests in apps/api/src/mock/mock.integration.test.ts covering default and conditional scenario delays, zero-delay immediacy, HEAD requests, bodyless statuses 204/205/304, delayed POST/PATCH with parsed bodies, and premature disconnect cancellation via ServerResponse lifecycle).
- [x] Disabled endpoints do not serve configured responses (test observed: disabled endpoints and disabled routes return generic HTTP 404 Not Found in `apps/api/src/mock/mock.integration.test.ts`).
- [x] Invalid JSON and unsafe headers are rejected (tests observed: RFC 7230 header name tokens, Node.js HTTP character set, 50-header count cap, 256 B name / 8 KiB value / 256 KiB aggregate limits, 64 KiB / 256 KiB condition value limits, and HTTP 400 for malformed mock request JSON).

## Phase 4 — Request history, failure simulation, and quotas

**Outcome:** Best-effort bounded history is recorded and visible; failure simulations and concurrency-safe
quotas are enforced; the built-in tester executes and displays mock requests.

> **Progress: partially implemented.** Atomic monthly quota admission (`apps/api/src/quota/quota.service.ts`)
> is implemented and verified with 10 unit tests and 11 PostgreSQL integration tests, supporting calendar-month
> calculation in UTC, stored `quota_limit` preservation on conflict, zero-quota rejection, and concurrency safety.
> Quota admission is integrated into public mock serving (`apps/api/src/mock/mock.router.ts`), executing immediately
> after HTTP method matching and before scenario evaluation, returning HTTP 429 Too Many Requests
> (`{ error: "Too Many Requests", message: "Monthly request quota exhausted" }`) with HEAD body suppression,
> verified with 6 integration tests. Best-effort asynchronous metadata-only request history recording
> (`apps/api/src/history/history.service.ts`) is implemented and verified with 6 unit tests and 5 PostgreSQL
> integration tests, registering immediately after quota admission with monotonic timing (`process.hrtime.bigint()`),
> dual `finish`/`close` single-invocation listener, and fire-and-forget async persistence where database write
> failures are caught and logged to stderr without blocking or altering HTTP responses (verified with 8 integration tests).
> Authenticated request-history retrieval (`GET /api/projects/:projectId/endpoints/:endpointId/history`) is implemented
> in `apps/api/src/history/` (`history.service.ts`, `history.schema.ts`, `history.router.ts`), verifying Better Auth session
> authentication, single-query endpoint ownership and parent project membership verification, generic 404 masking (`Resource not found`),
> strict query validation (limit 1–100 [default 50], offset >= 0, rejecting blank/whitespace-only numeric params, 5 optional filters), deterministic `createdAt DESC, id DESC` tie-breaking,
> and metadata-only projection (14 fields), verified with 37 PostgreSQL integration tests (`history.router.integration.test.ts`).
> Seven-day request-history retention cleanup (`apps/api/src/history/history.retention.ts`) is implemented and verified with 10 unit tests
> and 8 PostgreSQL integration tests, executing out-of-band via background scheduler with initial startup delay (10s) and hourly recurring runs,
> bounded batching (500 records per batch, max 10 batches per run), transaction-level PostgreSQL advisory locks (`pg_try_advisory_xact_lock`),
> graceful shutdown integration in `apps/api/src/shutdown.ts` (including pending history-write tracking and draining via `apps/api/src/history/history.tracker.ts` between HTTP server closure and database pool closure), and exact boundary enforcement.
> Stage 1 execution infrastructure of the built-in request tester (`POST /api/test-mock`, `apps/web/src/lib/test-runner.ts`, and `apps/web/src/lib/api/test-mock.ts`) and **Task 2A security hardening** (committed in `8fc92e6`) are complete. **Task 2B (the Request Tester UI)** (`Sidebar.tsx`, `DashboardOverviewStats.tsx`, `RequestBuilder.tsx`, `ResponseInspector.tsx`, and `(app)/tester/page.tsx`) is implemented, locally verified, and committed in `0611690` on top of `8fc92e6` (445 passing frontend tests across 37 files, TypeScript typecheck, production build, and `git diff --check`; live multi-process integration remains unverified).
> The endpoint detail page's read-only, paginated request-history view is implemented and locally verified (`apps/web/src/components/endpoints/RequestHistorySection.tsx`, committed in `c1b5dc9`). Dashboard Task 1 (Overview Statistics: `DashboardOverviewStats.tsx`, committed in `cdb5fbf`) and Dashboard Task 2 (Recent Projects + Endpoints Summary: `RecentProjectsPanel.tsx`, `DashboardEndpointsPanel.tsx`, committed in `2f938df`) are complete. The Recent Requests dashboard panel (Section 04) is implemented in `apps/web/src/components/dashboard/RecentRequestsPanel.tsx` with its data loader in `apps/web/src/app/(app)/dashboard/page.tsx`: it samples the six most recently created endpoints, fetches up to five history records per endpoint, and displays the six newest merged, deduplicated records, with loading, empty, error/retry, endpoint-unavailable, and project-switch states plus abort and stale-response protections (verified with 10 component tests and 29 dashboard page tests, 39 focused tests in total, the full frontend suite of 530 tests across 41 files, frontend TypeScript typecheck, and a production build; browser visual verification remains outstanding). API Keys UI, CORS UI, and frontend account deletion are implemented; all 10 Phase 4 exit criteria are complete, services are deployed, and Stage 1A/1B failure-simulation acceptance passed in production on 2026-12-27 (`30,000 ms` delay boundary vs. host timeouts remains pending).

Tasks:

- Implement failure simulations (nullable failure_type: http_error, timeout, connection_reset) (complete: implemented in mock serving in Phase 3; history logging and quota enforcement of failure simulations verified in Phase 4).
- Implement request admission flow and atomic, concurrency-safe monthly quota accounting in PostgreSQL (complete: implemented in `apps/api/src/quota/` and integrated into `/mock` with HTTP 429).
- Implement bounded, best-effort asynchronous history recording (complete: implemented in `apps/api/src/history/` and integrated into `/mock` with dual finish/close listener and error logging).
- Implement authenticated request-history retrieval endpoint (complete: implemented in `apps/api/src/history/` and mounted at `GET /api/projects/:projectId/endpoints/:endpointId/history`, verified with 37 integration tests).
- Implement seven-day retention cleanup (complete: implemented in `apps/api/src/history/history.retention.ts` with bounded batch deletion, transaction-level advisory locking, and background scheduler; verified with 18 tests).
- Implement authenticated project monthly usage and quota retrieval endpoint (complete: implemented in `apps/api/src/quota/quota.service.ts` and `apps/api/src/projects/projects.router.ts` at `GET /api/projects/:projectId/usage`, verified with 49 integration tests; committed in `9fe0897`).
- Implement Dashboard Overview Statistics (Task 1) (`Projects`, `Monthly Usage`, `Endpoints`, and `Quick Actions` in `DashboardOverviewStats.tsx` and `dashboard/page.tsx`) (complete: committed in `cdb5fbf`, verified with 10 dashboard tests, full frontend suite of 34 files / 412 tests, frontend typecheck, and production build).
- Implement Dashboard Overview panels (Task 2) (`RecentProjectsPanel.tsx` for up to 5 recent projects with active-project inclusion, project switching, deterministic timestamp/ID sorting, and `"Date unavailable"` invalid-date fallback; `DashboardEndpointsPanel.tsx` for up to 6 active-project endpoints reusing existing APIs without additional requests, lifecycle-protected Public ID clipboard feedback, and Routes/Request History navigation) (complete: committed in `2f938df`, historical baseline: 34 passing test files, 419 passing frontend tests, TypeScript typecheck, production build, and `git diff --check`).
- Implement the Recent Requests dashboard panel (Section 04) (`RecentRequestsPanel.tsx` plus the dashboard loader) (complete: samples the six most recently created endpoints, fetches up to five history records per endpoint, and displays the six newest merged, deduplicated records; loading, empty, error/retry, endpoint-unavailable, and project-switch states; abort and stale-response protections; verified in `f12541b` with 10 component tests and 29 dashboard page tests [39 focused], 530 frontend tests across 41 files, frontend TypeScript typecheck, and production build; subsequently deployed and passing in CI).
- Implement the built-in request tester:
  - **Stage 1 (Execution infrastructure):** Complete (`POST /api/test-mock`, `apps/web/src/lib/test-runner.ts`, and `apps/web/src/lib/api/test-mock.ts`).
  - **Task 2A (Security hardening):** Complete (committed in `8fc92e6`; `POST /api/test-mock` requires UUID `projectId` and `endpointId`, forwards session cookie to Express `GET /api/projects/:projectId/endpoints/:endpointId`, enforces Better Auth session + endpoint/project ownership, and executes `/mock` strictly with Express's authoritative `endpoint.publicId` without Express or schema changes; baseline: 426 passing frontend tests across 34 files).
  - **Task 2B (Request Tester UI):** Complete (committed in `0611690` on top of `8fc92e6`; `Sidebar.tsx` + `DashboardOverviewStats.tsx` `/tester` navigation, `RequestBuilder.tsx`, `ResponseInspector.tsx`, and `(app)/tester/page.tsx` integrating `validateAndBuildTestMockRequest`, `api.testMock.execute()`, `?endpointId=` preselection with active-project fallback, real `AbortController` cancellation, project-switch stale protection, and all 7 `TestMockOutcome` displays without backend changes or invented configured delay values; verified with 445 passing frontend tests across 37 files, TypeScript typecheck, production build, and `git diff --check`; live multi-process integration remains unverified).
- Add frontend history dashboard views (complete: read-only, paginated history section integrated into the endpoint detail page; endpoint detail history verified in `c1b5dc9`; historical Task 1 suite baseline: 34 files / 412 tests).
- Test history failures, failure simulations, and quota correctness (complete: verified across unit, integration, and router suites; 66 tests in `src/history/`, 21 in `src/quota/`, and 101 in `src/mock/`).

**Exit criteria**

- [x] Only admitted mock executions consume monthly quota; rejected requests do not (test observed).
- [x] Admitted failure simulations (HTTP errors, timeouts, resets) consume quota and are logged in
      execution history (test observed).
- [x] Quota enforcement is atomic and concurrency-safe in PostgreSQL (test observed).
- [x] Simulated timeouts return HTTP 504 after configured duration; connection resets terminate connection
      (test observed).
- [x] Successful history writes contain expected metadata and exclude sensitive values/full bodies (test observed).
- [x] History-write failure does not prevent delivery of mock response (test observed).
- [x] History failures are observable through logging without unhandled promise rejections (test observed).
- [x] Approved seven-day history retention is enforced and tested (test observed: verified in `history.retention.test.ts` and `history.retention.integration.test.ts`).
- [x] Proposed page-size limits (50 default / 100 maximum) are enforced and tested (verified in `GET /api/projects/:projectId/endpoints/:endpointId/history`).
- [x] Tester displays status, body, headers, total duration, and errors (verified in `apps/web/src/components/tester/__tests__/ResponseInspector.test.tsx` and `/tester` integration tests; configured delay omitted per ADR-022 Task 2B).

## Phase 5 — Hardening and documentation

> **Progress note (Task 1I, committed in `6d7bc6f`):** management API hardening is implemented — explicit
> ingress timeouts, authenticated per-user management rate limiting, pagination on five collection
> endpoints, creation caps enforced transactionally, authentication before the 8 MiB scenario parser, and
> 503/504 classification for pool-acquisition and statement timeouts (ADR-027). Load testing, multi-instance
> rate-limit coordination, and deployment verification remain outstanding.
>
> **Frontend refinement milestone (`fdd514d`..`415b7fd`) & mobile navigation / `OverflowMenu` follow-up (`03edaca`..`a9ad9e0`):** shared design-system refinements,
> `MobileNavIcon`, branded `AppInitScreen`, shared responsive `OverflowMenu` (refined in `03edaca` to a transparent borderless default with `surface-hover` hover/open states), simplified/refined
> endpoint, route, API key, CORS, and scenario rows, Route Detail mobile header refinements, and landing page mobile navigation fix (`a9ad9e0`: `pointer-events-auto` on scrolled `PublicHeader` `<dialog>`, background scroll locking, and `AuthCtaButton` dismissal) are
> complete and verified with frontend Vitest (83/83 files, 909/909 tests), frontend typecheck,
> and Playwright mobile navigation E2E (`e2e/landing-mobile-nav.spec.ts`, 1/1). Physical-device mobile verification, production build, and full multi-spec E2E suite remain pending.

**Outcome:** Security limits reviewed, API keys and CORS enforced, critical workflows covered,
user-facing errors improved, and behavior documented.

Tasks:

- Implement API key authentication for mock endpoints:
  - Task 5A: Per-endpoint API key management API (`POST`, `GET`, `POST /:apiKeyId/revoke`, `DELETE` under `/api/projects/:projectId/endpoints/:endpointId/api-keys`) with 256-bit CSPRNG key generation (`sh_live_...`), SHA-256 hash storage, display prefixes, one-time raw key disclosure, optional future expiration validation, idempotent revocation, atomic deletion, and multi-tenant isolation (complete: verified with 53 tests; committed in `e03390e`).
  - Task 5B: Mock API key authentication runtime middleware (complete: Step 3.6 runtime authentication, raw header extraction via `req.rawHeaders` to prevent duplicate header merging/dropping, single-statement PostgreSQL snapshot evaluation, public endpoint immunity for zero-key endpoints, protected endpoint rejection matrix [401 missing/invalid/revoked/expired, 400 conflicting/duplicates], revocation precedence over expiration, cross-endpoint key isolation, CORS header preservation, and pre-quota / pre-history execution; verified with 44 tests [14 utils unit + 30 mock integration in Suite 14]; committed in `acc7f2f`).
- Implement account deletion:
  - Task 6: Account deletion cascade endpoint (complete: `DELETE /api/account` with 204 No Content empty responses, strict `req.user.id` scoping, atomic cascading deletion across all 11 user-dependent database tables, immediate session invalidation, and multi-user isolation; verified with 8 integration tests in `apps/api/src/account/account.integration.test.ts`; committed in `9bc947e`).
- Implement per-endpoint CORS configuration:
  - Task 4A: Per-endpoint CORS management API (`POST`, `GET`, `DELETE` under `/api/projects/:projectId/endpoints/:endpointId/cors`) with strict origin canonicalization, wildcard/credentials validation, and multi-tenant isolation (complete: committed in `e614e2c`).
  - Task 4B: Public mock runtime CORS middleware and preflight `OPTIONS` handling (complete: origin matching, preflight 204 short-circuit before quota/history, malformed header 400s, Vary merging, and scenario header protection verified with 23 integration and 43 unit tests; committed in `5e0b14b`).
- Review security limits (stream-enforced body caps, rate limits, headers):
  - Task 1B (Authentication proxy security & authentication rate limiting): Complete, independently reviewed, and committed in `7cb468f`, `40c96fb`, `b277e1d`, and `a78a54d` (ADR-023): HMAC-SHA256 client-IP signing in Next.js (`auth-proxy.ts`), fail-closed Express verification (`client-ip-middleware.ts`), secret rotation support, and category-based Express auth rate limiting (`auth-rate-limit.middleware.ts`) replacing Better Auth's built-in limiter. Production deployment and hosted header verification remain pending in Phase 7.
- Complete integration and end-to-end coverage for critical workflows.
- Improve user-facing errors.
- Document the API and configuration behavior.
- Migration safety and recovery (Task 1J): a dedicated runner (`apps/api/src/db/migrate.ts`) uses one direct `pg` connection and a session advisory lock, fails fast when another process holds the lock, releases the lock on success and failure, and returns distinct exit codes. `db:generate` and `db:migrate` load the local root `.env`. The runbook is `MIGRATIONS.md`. (complete and committed locally; verified with 17 unit tests, 4 PostgreSQL integration tests, and 3 PostgreSQL recovery tests; no production migration or deployment).
- Add/verify CI: Task 7 CI configuration authored (`.github/workflows/ci.yml`) with `api`, `web`, `mcp`, and `e2e` jobs, PostgreSQL 17 service container, Drizzle migrations, typecheck, production builds, and full test suites; passing in GitHub Actions through `c7e5c02`.

**Exit criteria**

- [x] API keys are securely hashed, validated, and revocable; expired/invalid keys are rejected
      without consuming quota (test observed: verified in `apps/api/src/api-keys/api-keys.integration.test.ts` and Suite 14 of `apps/api/src/mock/mock.integration.test.ts`).
- [x] CORS preflight requests are intercepted by middleware without consuming quota or creating
      execution history (test observed: verified in Suite 13 of `apps/api/src/mock/mock.integration.test.ts`).
- [x] Oversized request bodies (1 MiB) are rejected stream-wise with HTTP 413 (test observed in `apps/api/src/mock/mock.integration.test.ts`).
- [x] Authentication proxy client-IP signing and Express authentication rate limiting are implemented and locally tested (Tasks 1B-1 through 1B-3B, committed in `7cb468f`, `40c96fb`, `b277e1d`, and `a78a54d`; ADR-023; hosted header and deployment smoke tests remain pending in Phase 7).
- [x] Invalid routes (404) and unsupported methods (405) return consistent errors (including JSON fallback `{ error: "Not Found", message: "Route not found" }` for unknown `/api/*` routes in `apps/api/src/app.ts`).
- [x] Critical end-to-end workflows are covered by automated tests (six Playwright specs pass locally against the compiled Next.js build and real local Express + PostgreSQL: authentication lifecycle, core product workflow, landing mobile navigation, CORS rule lifecycle, authenticated mobile navigation, and route/scenario edit-delete lifecycle).
- [x] API and configuration behavior is documented (user-facing documentation routes `/docs` at `apps/web/src/app/docs/page.tsx` and `/docs/mcp` at `apps/web/src/app/docs/mcp/page.tsx` are implemented, locally verified, and committed/pushed in `d83c751`; alongside `apps/mcp/README.md`, `MIGRATIONS.md`, and `DECISIONS.md`).
- [x] CI runs formatting/linting, type checking, tests, and builds successfully (GitHub Actions CI passed all four jobs — `api`, `web`, `mcp`, `e2e` — on `main` commit `59d757a183abff703d7c6f0ec997ded811b18646`; `actionlint` validation remains outstanding).

## Phase 6 — MCP integration

**Outcome:** ShadowAPI can be used through an MCP-compatible client using a documented,
authenticated MCP integration.

> **Progress: implemented, locally/CI verified, deployed on Render, and production-verified with VS Code Copilot and Google Antigravity.** The remote MCP service (`apps/mcp`) is
> designed, approved (`ADR-028`), implemented across C2.1–C2.2.5, verified with unit, HTTP
> transport, and two-server PostgreSQL E2E tests, and deployed on Render (`https://shadowapi-mcp.onrender.com/mcp`).
> In production on 2026-12-27, VS Code Copilot discovered and exercised 14/14 tools under Google OAuth with read-back persistence verified, and Google Antigravity discovered all 14 tools with project listing and detail retrieval verified; other documented clients (Claude Desktop, Claude Code, OpenAI Codex) and broader security/OAuth edge-case checks remain pending.

Tasks:

- Review MCP integration requirements and architecture, and record the approved decisions in
  `DECISIONS.md` before implementation. *(Done — `ADR-028`.)*
- Review authentication and authorization requirements for MCP clients, and record the approved
  mechanism and scopes before implementation. *(Done — `ADR-028`.)*
- Integrate with the existing authenticated ShadowAPI REST API. The MCP adapter must call that
  API only; it must not access PostgreSQL or Drizzle directly. *(Done — RFC 8693 token exchange + `ShadowApiClient`.)*
- Implement MCP tools for the agreed ShadowAPI functionality. *(Done — 14 approved tools.)*
- Implement input validation and error handling for MCP tool calls. *(Done.)*
- Add automated tests for MCP behavior, authorization, and REST API integration. *(Done — 76 MCP tests + `mcp-token-client.integration.test.ts` + `mcp-e2e.integration.test.ts`.)*
- Document setup, authentication, available tools, and usage. *(Done — `apps/mcp/README.md`.)*

**Exit criteria**

- [x] MCP requirements, architecture, and the MCP authentication mechanism are approved and
      recorded in `DECISIONS.md`.
- [x] An MCP-compatible client connects to the integration and authenticates (verified end to end).
- [x] Authorized MCP tool calls reach the existing authenticated REST API and return results, and
      unauthorized calls are rejected (test observed).
- [x] The MCP adapter uses the REST API only and has no direct PostgreSQL or Drizzle access
      (verified by review and test).
- [x] MCP input validation and error handling are covered by automated tests.
- [x] Setup, authentication, available tools, and usage are documented.

## Phase 7 — Deployment and portfolio presentation

**Outcome:** A publicly accessible deployment with documented constraints and presentation
material.

> **Progress: deployed; Google OAuth MCP, standalone web Google OAuth, Stage 1A/1B failure-simulation acceptance, and portfolio presentation (`c7e5c02`) complete; remaining production checks pending.** Services are deployed
> (Next.js frontend on Vercel, Express REST API on Render, MCP server on Render, and PostgreSQL on Neon).
> Initial production smoke verification, Google OAuth MCP acceptance in VS Code Copilot (14/14 tools
> discovered, 14/14 tool types exercised, read-back persistence verified), Google Antigravity MCP OAuth (all 14 tools discovered; project listing and detail retrieval verified), standalone web Google OAuth in Firefox,
> Stage 1A/1B failure-simulation acceptance (`502` `http_error`, `504` `timeout`, `connection_reset`, and `5,000 ms` `delayMs` via direct Render API and Web `/tester`), and portfolio presentation (`c7e5c02`: `README.md` rewritten, four genuine screenshots under `docs/images/` with MCP screenshot redacted/reviewed and verified on GitHub, GitHub repository description/homepage/topics configured, CI passed all four jobs) are complete. Broader
> production security testing, OAuth edge cases, `30,000 ms` delay boundary, signed client-IP forwarding across Vercel → Render, API-key/CORS production probes,
> backend hosting reassessment, and temporary test-project cleanup remain pending.

Tasks:

- Deploy the frontend, backend, and database. *(Done — Vercel, Render API & MCP, Neon PostgreSQL.)*
- Configure secrets and environment variables safely. *(Done on hosting platforms; dashboard values not verified by repository.)*
- Reassess backend hosting and free-tier limits before the public launch (no keep-alive
  infrastructure added).
- Run production smoke tests. *(Core smoke checks, Firefox Google OAuth, Stage 1A/1B failure simulation, VS Code Copilot MCP, and Antigravity MCP passed; broader security/edge-case, `30,000 ms` delay boundary, signed client-IP forwarding, and API-key/CORS probes remain pending.)*
- Document known limitations and deployment constraints. *(Done — `README.md`, `DECISIONS.md`, `PROJECT_STATUS.md`.)*
- Prepare screenshots, a demo, and an engineering explanation. *(Done for portfolio presentation in `c7e5c02`: `README.md` rewritten, four genuine screenshots added under `docs/images/` with MCP screenshot redacted/reviewed and verified on GitHub, and GitHub repository description/homepage/topics configured.)*

**Exit criteria**

- [x] Frontend, backend, and database are deployed (Next.js on Vercel, Express REST API and MCP server on Render, PostgreSQL on Neon).
- [ ] Secrets are configured outside version control (configured for deployment; independent production verification pending).
- [ ] Backend hosting reassessed against the documented free-tier limitations.
- [x] Production smoke tests pass for sign-in and a mock request round trip (standalone web Google OAuth verified in Firefox; Stage 1A/1B mock round trips verified via direct Render API and Web `/tester`).
- [x] Known limitations (cold starts, history best-effort, free-tier caps) are documented.
- [x] Portfolio material (screenshots, README engineering explanation, and repository metadata) is prepared (`c7e5c02`: `README.md`, four screenshots in `docs/images/`, GitHub description/homepage/topics configured; no separate video demo claimed).

## Phase 8 — Public landing page experience

**Outcome:** A responsive, accessible public landing page presenting ShadowAPI's mocking,
failure simulation, and remote MCP capabilities.

> **Progress: complete.** Implemented and verified in `f92cde7` and `240fd1a`, including
> `PublicHeader`, `PublicFooter`, `HeroWorkbench`, `ProductDemoStage`, `ScenarioEvaluatorPreview`,
> `FailureSimulatorPreview`, `McpWorkflowPreview`, `McpClientMarquee`, `TesterHistoryPreview`,
> light/dark theme support, and keyboard-accessible tablists. Follow-up user-facing documentation
> routes `/docs` (`apps/web/src/app/docs/page.tsx`) and `/docs/mcp`
> (`apps/web/src/app/docs/mcp/page.tsx`) are implemented, locally verified, and committed/pushed in `d83c751`.

**Exit criteria**

- [x] Public landing page sections, interactive previews, and responsive navigation are implemented and tested (`f92cde7`, `240fd1a`).
- [x] Public documentation pages (`/docs` at `apps/web/src/app/docs/page.tsx` and `/docs/mcp` at `apps/web/src/app/docs/mcp/page.tsx`) are implemented and locally verified (`d83c751`).

## Cross-cutting constraints

- No premature microservices, Redis, message brokers, or extra databases.
- One small feature at a time, with approval before implementation and verification after.
- Never claim a test passes unless it was actually run and its result observed.