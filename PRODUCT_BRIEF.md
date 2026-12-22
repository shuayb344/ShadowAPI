# ShadowAPI — Product Brief

> **Status of this document.** This brief captures the product requirements agreed in the
> planning conversation and separates them from technical choices that are still proposals.
> Labels used throughout:
>
> - **[APPROVED]** — product requirement agreed with the stakeholder.
> - **[PROPOSED]** — initial technical choice; not yet validated by implementation.
> - **[NEEDS VALIDATION]** — must be confirmed before it is treated as a decision.
> - **[DEFERRED]** — explicitly out of scope for the initial release.

## 1. Vision

ShadowAPI is a portfolio-grade API mocking and failure-simulation platform for frontend and
backend developers. It lets users create hosted mock HTTP endpoints, configure multiple
response scenarios, simulate delays and server errors, and inspect request history through a
dashboard.

The goal is a genuinely useful, secure, tested, documented, and publicly deployed developer
tool — not a minimal demonstration or hackathon prototype.

## 2. Target users

**[APPROVED]**

- Frontend developers testing different UI states.
- Backend developers testing integrations with external APIs.
- Developers who need predictable HTTP responses without operating their own mock server.

ShadowAPI must work for both frontend and backend development workflows.

## 3. Core user workflow

**[APPROVED]**

1. Create an account and sign in.
2. Create a project to organize related endpoints.
3. Create an endpoint (generates a unique, unpredictable public identifier, name 3–50 characters).
4. Configure routes, scenarios, conditions, priorities, responses, delays, and simulated failures
   (a new route begins with its required default scenario created atomically).
5. Manage API keys and CORS settings for the endpoint.
6. Copy endpoint and route URLs.
7. Call mock URLs from an application, browser (where appropriate), or API client.
8. Use the built-in dashboard tester to inspect responses.
9. Review request execution history to observe usage and debug simulations.
10. Edit, duplicate, enable, disable, and delete user-owned resources.

Configuring a mock must not require users to write custom mocking code.

## 4. Functional requirements

### 4.1 Authentication and authorization — [APPROVED]

- Email/password authentication.
- Google sign-in.
- Protect all management operations.
- Enforce resource ownership on the backend for every management operation.
- Public callers can use mock URLs without a ShadowAPI account (unless the endpoint requires an API key).
- Endpoint configuration must never be modifiable by another user's account.

**[APPROVED] Authentication boundary.** Authentication and management API requests are served
same-origin from the frontend: the browser talks only to the Next.js frontend, which proxies
management/authentication requests to Express. Public mock requests may call the Express
backend's public hostname directly. This keeps the session cookie first-party and avoids
third-party-cookie problems (e.g. Safari ITP). The `/api/auth/*` forwarding route is implemented
and tested; the Next.js same-origin management API proxy (`/api/projects/*`) is implemented
and verified (`apps/web/src/app/api/projects/[[...path]]/route.ts`, `apps/web/src/lib/management-proxy.ts`,
see `DECISIONS.md`, ADR-004). Unknown Express `/api/*` routes return a JSON HTTP 404 fallback
(`{ error: "Not Found", message: "Route not found" }`).

**[APPROVED] Authentication persistence.** Better Auth is self-hosted inside the Express API and
shares one PostgreSQL database with the application. Better Auth owns the `auth` schema;
ShadowAPI owns the `public` schema. Authentication user IDs are verified UUIDs (generated via
`pg_catalog.gen_random_uuid()`). Migrations use Drizzle Kit only (see `DECISIONS.md`, ADR-016).
The `auth` schema tables (`user`, `session`, `account`, `verification`) and their standard Drizzle
0.x relations are defined, and the first reviewed migration has been applied to development.

**Current implementation status.**
- **Backend:** Better Auth is mounted on the Express application (`/api/auth/*splat`) before
  body parsers. Backend session middleware (`requireAuth`) enforces authentication against Better Auth.
  Integration tests against PostgreSQL verify email/password registration, automatic session
  creation, separate sign-in, session retrieval (`GET /api/auth/get-session`), protected endpoint
  access, and sign-out invalidation. Backend project CRUD management (`POST /api/projects`,
  `GET /api/projects`, `GET /api/projects/:projectId`, `PATCH /api/projects/:projectId`,
  `DELETE /api/projects/:projectId`) is implemented with strict ownership enforcement and verified
  via PostgreSQL integration tests (including cascade deletion across dependent resources).
  Backend endpoint creation (`POST /api/projects/:projectId/endpoints`), endpoint listing
  (`GET /api/projects/:projectId/endpoints`), individual endpoint retrieval
  (`GET /api/projects/:projectId/endpoints/:endpointId`), endpoint updating
  (`PATCH /api/projects/:projectId/endpoints/:endpointId`), and endpoint deletion
  (`DELETE /api/projects/:projectId/endpoints/:endpointId`) are implemented with strict session
  authentication, parent-project ownership verification, database join and subquery scoping, server-generated
  public IDs (`ep_` + 16 random bytes base64url), bounded unique-collision retries, transactional
  row locking (`FOR KEY SHARE`) on creation, deterministic ordering (`createdAt DESC, id DESC`)
  on listing, single-statement atomic updates touching `updatedAt`, single-statement atomic owner-scoped
  deletions returning HTTP 204 No Content, and verified via PostgreSQL integration tests.
- **Frontend:** The Next.js frontend has a shared Better Auth client, functional sign-up (`/sign-up`)
  and sign-in (`/sign-in`) pages that redirect to `/dashboard` upon success, and a protected
  dashboard (`/dashboard`) that verifies session state, prevents content flashing, and provides a
  sign-out action with a synchronous concurrency lock.
- **Pending:** Google OAuth end-to-end flow and a complete browser-to-deployed authentication
  flow remain to be implemented and verified.

### 4.2 Projects — [APPROVED]

Users can create, list, view, rename, and delete projects. A project groups related endpoints.
`projects.id` is the internal project UUID primary key. Public endpoint identifiers (`endpoints.public_id`)
serve as the stable public routing identifiers for incoming mock requests.

Deleting a project hard-deletes the project and cascades through its endpoints, routes, scenarios,
API keys, execution history, and usage records. Orphaned records must be avoided.

### 4.3 Endpoints and routing — [APPROVED]

Users can create, view/list, edit, enable/disable, and delete endpoints. (Endpoint duplication
is deferred and not yet implemented in the backend.)

**Current implementation status.**
- **Implemented:**
  - Endpoint creation (`POST /api/projects/:projectId/endpoints`) is implemented and verified with 22 PostgreSQL
    integration tests. It validates request bodies strictly (name: 3–50 characters, trimmed, rejecting unexpected
    or server-managed properties), generates unpredictable public IDs (`ep_` followed by 16 random bytes in Base64URL),
    handles unique constraint collisions on `endpoints_public_id_unique` with up to 3 bounded retries, enforces
    parent-project ownership within an atomic transaction acquiring a `FOR KEY SHARE` row lock on `projects`, and
    guarantees safety against concurrent project deletion.
  - Endpoint listing (`GET /api/projects/:projectId/endpoints`) is implemented and verified with 9 PostgreSQL
    integration tests. It enforces session authentication and parent-project ownership, returns HTTP 404 for nonexistent
    and foreign-owned projects identically, scopes results strictly to the requested project, returns HTTP 200 with
    `{ "endpoints": [], "pagination": { "limit": 50, "offset": 0, "total": 0, "hasMore": false } }` for projects with
    no endpoints, projects exactly the seven required fields (`id`, `projectId`, `name`, `publicId`, `isEnabled`,
    `createdAt`, `updatedAt`), orders results deterministically by `createdAt DESC, id DESC`, and paginates with
    `limit` (default 50, maximum 100) and `offset` (default 0, maximum 1,000,000); see §4.14.
  - Individual endpoint retrieval (`GET /api/projects/:projectId/endpoints/:endpointId`) is implemented and verified
    with 10 PostgreSQL integration tests. It enforces session authentication and parent-project ownership, validates both
    `:projectId` and `:endpointId` as UUIDs, executes an explicit database projection joining `endpoints` and `projects`
    scoped by endpoint ID, project ID, and owner ID, returns identical generic HTTP 404 responses (`Resource not found`) for
    nonexistent or foreign-owned projects and endpoints without disclosing resource existence, and returns HTTP 200 with
    `{ "endpoint": { ... } }` projecting exactly the seven required fields (`id`, `projectId`, `name`, `publicId`,
    `isEnabled`, `createdAt`, `updatedAt`).
  - Endpoint updating (`PATCH /api/projects/:projectId/endpoints/:endpointId`) is implemented and verified with 23 PostgreSQL
    integration tests. It enforces session authentication and parent-project ownership, validates both `:projectId` and
    `:endpointId` as UUIDs, validates update payloads via `updateEndpointSchema` (requiring at least one supported field:
    optional trimmed `name` 3–50 chars, optional boolean `isEnabled`; rejecting empty objects, nulls, incorrect types, and
    unknown or server-managed properties), executes a single atomic database update statement scoped by endpoint ID, project ID,
    and owner ID subquery, advances `updatedAt` on every accepted update, preserves omitted and server-managed fields, returns
    identical generic HTTP 404 responses (`Resource not found`) for nonexistent or foreign-owned resources, and returns HTTP 200 with
    `{ "endpoint": { ... } }` projecting exactly the seven required fields (`id`, `projectId`, `name`, `publicId`,
    `isEnabled`, `createdAt`, `updatedAt`).
  - Endpoint deletion (`DELETE /api/projects/:projectId/endpoints/:endpointId`) is implemented and verified with 13 PostgreSQL
    integration tests. It enforces session authentication, validates both `:projectId` and `:endpointId` as UUIDs, executes one
    atomic database DELETE statement scoped by endpoint ID, project ID, and an authenticated owner ID subquery (`projects.id = projectId AND projects.ownerId = userId`),
    returns HTTP 204 No Content with an empty body on success, and returns the identical generic HTTP 404 response (`Resource not found`)
    when the project or endpoint is nonexistent, foreign-owned, or mismatched without leaking resource existence. PostgreSQL
    `ON DELETE CASCADE` removes endpoint-owned routes, scenarios, scenario conditions, API keys, CORS settings, and request history,
    while preserving project-level usage records and sibling endpoint records. No database schema, migration, or dependency changes were required.
  - Route path normalization utility (`apps/api/src/routes/routes.utils.ts`) is implemented and verified with 45 unit tests.
    It normalizes paths case-sensitively, requires paths to begin with `/` (rejecting paths without one), collapses repeated slashes, removes trailing slashes while preserving root `/`,
    strips query strings, safely validates percent-encoding segment by segment, preserves encoded slash boundaries (`%2F`),
    normalizes percent hex to uppercase, and rejects malformed percent-encoding and control characters via `RoutePathError`.
  - Route creation (`POST /api/projects/:projectId/endpoints/:endpointId/routes`) is implemented and verified with 41 PostgreSQL
    integration tests. It enforces session authentication (`requireAuth`), validates `:projectId` and `:endpointId` as UUIDs,
    strictly validates the request body (`createRouteSchema` accepting only supported HTTP verbs `GET`, `POST`, `PUT`, `PATCH`,
    `DELETE`, `HEAD`, `OPTIONS` and normalizing `path`; strictly rejecting client-supplied `isEnabled`, unknown, or server-managed
    properties), executes within a single atomic database transaction locking the parent endpoint and project via `FOR KEY SHARE`
    while enforcing `projects.ownerId = userId`, sets `isEnabled: true`, and atomically creates its required default `success`
    scenario (`isDefault: true`, `priority: null`, `statusCode: 200`, `responseBody: null`). Duplicate method/path combinations within
    the endpoint violate `routes_endpoint_method_path_unique` and return HTTP 409 Conflict. Successful responses return HTTP 201 with
    `{ "route": { ... } }` projecting exactly seven fields (`id`, `endpointId`, `method`, `path`, `isEnabled`, `createdAt`, `updatedAt`).
    No database migration or schema changes were required.
  - Route listing (`GET /api/projects/:projectId/endpoints/:endpointId/routes`) is implemented and verified with 15 PostgreSQL
    integration tests (bringing the route integration test suite to 56 tests). It enforces session authentication (`requireAuth`),
    validates both `:projectId` and `:endpointId` as UUIDs, verifies parent endpoint and project ownership via an `INNER JOIN`
    (`endpoints.id = endpointId AND endpoints.projectId = projectId AND projects.ownerId = userId`), returns the generic HTTP 404
    response (`Resource not found`) for missing, foreign-owned, or mismatched resources, executes as a read-only operation using two
    queries without row locks or transactions, returns HTTP 200 with `{ "routes": [] }` for endpoints with no routes, orders results
    deterministically by `createdAt DESC, id DESC`, and returns route objects with exactly seven fields (`id`, `endpointId`, `method`,
    `path`, `isEnabled`, `createdAt`, `updatedAt`). No database schema or migration changes were required.
  - Route retrieval (`GET /api/projects/:projectId/endpoints/:endpointId/routes/:routeId`) is implemented and verified with 16 PostgreSQL
    integration tests (bringing the route integration test suite to 72 tests). It enforces session authentication (`requireAuth`),
    validates `:projectId`, `:endpointId`, and `:routeId` as UUIDs (`singleRouteParamsSchema`), verifies parent endpoint, project, and route
    ownership in a single Drizzle query joining `routes → endpoints → projects` (`routes.id = routeId AND routes.endpointId = endpointId AND endpoints.projectId = projectId AND projects.ownerId = userId`), returns the generic HTTP 404 response (`Resource not found`) for missing, foreign-owned, or mismatched resources, executes as a read-only operation without row locks or transactions, and returns HTTP 200 with `{ "route": { ... } }` projecting exactly seven fields (`id`, `endpointId`, `method`, `path`, `isEnabled`, `createdAt`, `updatedAt`). No database schema or migration changes were required.
  - Route updating (`PATCH /api/projects/:projectId/endpoints/:endpointId/routes/:routeId`) is implemented and verified with 28 PostgreSQL
    integration tests (bringing the route integration test suite to 100 tests). It enforces session authentication (`requireAuth`),
    validates `:projectId`, `:endpointId`, and `:routeId` as UUIDs (`singleRouteParamsSchema`), strictly validates the request body
    via `updateRouteSchema` (accepting optional `method`, `path` normalized with `normalizeRoutePath()`, and `isEnabled`, requiring
    at least one supported field and rejecting empty bodies, unknown properties, and server-managed fields), enforces parent endpoint
    and project ownership via a single atomic owner-scoped database UPDATE (`inArray(routes.endpointId, endpointOwnerSubquery)`), returns
    the generic HTTP 404 response (`Resource not found`) for missing, foreign-owned, or mismatched resources, returns HTTP 409 Conflict
    on duplicate method/path within the endpoint (`routes_endpoint_method_path_unique`), keeps `id`, `endpointId`, and `createdAt`
    immutable, guarantees strictly advancing `updatedAt` (including on no-op updates) using PostgreSQL-side `GREATEST(clock_timestamp(), routes.updated_at + interval '1 millisecond')`,
    preserves all attached scenarios intact, and returns HTTP 200 with `{ "route": { ... } }` projecting exactly seven fields
    (`id`, `endpointId`, `method`, `path`, `isEnabled`, `createdAt`, `updatedAt`). No database schema or migration changes were required.
  - Route deletion (`DELETE /api/projects/:projectId/endpoints/:endpointId/routes/:routeId`) is implemented and verified with 18 PostgreSQL
    integration tests (bringing the route integration test suite to 118 tests). It enforces session authentication (`requireAuth`),
    validates `:projectId`, `:endpointId`, and `:routeId` as UUIDs (`singleRouteParamsSchema`), enforces parent endpoint and project
    ownership in a single atomic owner-scoped database DELETE (`inArray(routes.endpointId, endpointOwnerSubquery)`), returns the generic HTTP 404
    response (`Resource not found`) for missing, foreign-owned, or mismatched resources, returns HTTP 204 No Content with an empty body on success,
    relies on PostgreSQL foreign-key cascades to delete associated scenarios and scenario conditions (`ON DELETE CASCADE`), preserves historical
    `request_history` records by setting `route_id` and `scenario_id` to `NULL` (`ON DELETE SET NULL`), and leaves sibling routes, sibling
    endpoints, and project usage records unaffected. No database schema or migration changes were required.
  - Scenario listing (`GET /api/projects/:projectId/endpoints/:endpointId/routes/:routeId/scenarios`) is implemented in a dedicated
    module (`apps/api/src/scenarios/`) and verified with 24 PostgreSQL integration tests. It enforces session authentication (`requireAuth`),
    validates `:projectId`, `:endpointId`, and `:routeId` as UUIDs (`scenarioParamsSchema`), enforces complete parent-child resource
    ownership across `routes → endpoints → projects`, returns the generic HTTP 404 response (`Resource not found`) for missing,
    foreign-owned, or mismatched resources, and returns HTTP 200 with `{ "scenarios": [...] }` (or `{ "scenarios": [] }` for empty
    collections). Scenarios project exactly 12 fields plus a `conditions` array, where each condition projects exactly 7 fields.
    Queries use an efficient three-query batch strategy (ownership check, scenario retrieval, condition retrieval) to prevent N+1 queries
    and eliminate wire-amplification of large response bodies. Scenario ordering is deterministic (default scenarios first,
    `priority DESC NULLS LAST`, `createdAt ASC`, `id ASC`), condition ordering is deterministic (`createdAt ASC`, `id ASC`), and execution
    is purely read-only without row locks, transactions, or schema changes.
  - Scenario creation (`POST /api/projects/:projectId/endpoints/:endpointId/routes/:routeId/scenarios`) is implemented in the dedicated
    scenarios module (`apps/api/src/scenarios/`) and verified with 68 PostgreSQL integration tests (bringing the scenarios test suite to 92 tests).
    It enforces session authentication (`requireAuth`), validates `:projectId`, `:endpointId`, and `:routeId` as UUIDs (`scenarioParamsSchema`),
    strictly validates the request body (`createScenarioSchema`) for non-default conditional scenarios (`isDefault: false`, priority 1–1000,
    1–20 conditions evaluated with AND logic), and executes within a single atomic database transaction. The transaction locks the parent route
    using `FOR UPDATE OF routes` while verifying 4-tier ownership across `routes → endpoints → projects` (`projects.ownerId = userId`).
    Route row locking serializes concurrent scenario additions, prevents race conditions, and strictly enforces the maximum limit of 20 scenarios
    per route (1 default + up to 19 conditional). Duplicate scenario names on the same route violate `scenarios_route_name_unique` and return
    HTTP 409 Conflict. If any condition or limit check fails, the transaction rolls back completely with zero rows inserted. Missing or foreign
    parent resources return the generic HTTP 404 response (`Resource not found`), leaking no existence information. Successful creation returns
    HTTP 201 Created with `{ "scenario": { ... } }`, explicitly projecting 12 scenario fields and an array of 7-field condition objects.
  - Scenario retrieval (`GET /api/projects/:projectId/endpoints/:endpointId/routes/:routeId/scenarios/:scenarioId`) is implemented in the dedicated
    scenarios module (`apps/api/src/scenarios/`) and verified with 25 PostgreSQL integration tests (bringing the scenarios test suite to 117 tests).
    It enforces session authentication (`requireAuth`), validates `:projectId`, `:endpointId`, `:routeId`, and `:scenarioId` as UUIDs (`singleScenarioParamsSchema`),
    and executes inside a single read-only transaction with repeatable-read isolation (`isolationLevel: "repeatable read", accessMode: "read only"`).
    The transaction traverses the full 4-tier ownership hierarchy across `scenarios → routes → endpoints → projects` (`projects.ownerId = userId`)
    in query 1, followed by condition retrieval in query 2, ensuring both queries observe a single consistent database snapshot without acquiring
    row locks. Missing, foreign-owned, or mismatched resources uniformly return the generic HTTP 404 response (`Resource not found`), leaking no
    resource existence details. Condition ordering is deterministic (`createdAt ASC`, `id ASC`), and condition values preserve JSON scalar types,
    including distinctions between SQL `NULL` and JSON `null`. Successful retrieval returns HTTP 200 with `{ "scenario": { ... } }`, explicitly
    projecting 12 scenario fields and an array of 7-field condition objects.
  - Scenario updating (`PATCH /api/projects/:projectId/endpoints/:endpointId/routes/:routeId/scenarios/:scenarioId`) is implemented in the dedicated
    scenarios module (`apps/api/src/scenarios/`) and verified with 32 integration tests and 32 schema unit tests (bringing the scenarios test suite to 181 tests).
    It enforces session authentication (`requireAuth`), validates `:projectId`, `:endpointId`, `:routeId`, and `:scenarioId` as UUIDs (`singleScenarioParamsSchema`),
    and strictly validates the partial update payload (`updateScenarioSchema`), rejecting empty bodies, unknown properties, server-managed fields (`id`, `routeId`, `isDefault`, `createdAt`, `updatedAt`),
    and explicit `null` on non-nullable fields. It executes within a single database transaction that verifies the 4-tier hierarchy across `scenarios → routes → endpoints → projects` (`projects.ownerId = userId`)
    and acquires an exclusive row lock on the target scenario (`FOR UPDATE OF scenarios`). Missing, foreign-owned, or mismatched resources return the generic HTTP 404 response (`Resource not found`).
    Post-lock effective-state validation prevents updating `priority` or `conditions` on default scenarios (HTTP 400), and validates that effective status codes 204, 205, and 304 have an effective null response body (HTTP 400).
    Scalar updates preserve omitted fields and advance `updatedAt` monotonically using PostgreSQL-side `GREATEST(clock_timestamp(), scenarios.updated_at + interval '1 millisecond')`.
    If `conditions` is provided, existing conditions are deleted and replaced atomically in the same transaction, adhering to 1–20 conditions, individual/aggregate size limits (up to 256 KiB serialized JSON),
    proper SQL `NULL` (for `exists`/`not_exists`) versus JSONB `'null'::jsonb` (for `equals`/`not_equals` with `null`), and deterministic ordering (`createdAt ASC, id ASC`).
    Renaming collisions on `(route_id, name)` are caught and returned as HTTP 409 Conflict. Successful updates return HTTP 200 with `{ "scenario": { ... } }`,
    projecting a 13-key scenario object (12 scenario fields plus the conditions array).
  - Scenario deletion (`DELETE /api/projects/:projectId/endpoints/:endpointId/routes/:routeId/scenarios/:scenarioId`) is implemented in the dedicated
    scenarios module (`apps/api/src/scenarios/`) and verified with 25 PostgreSQL integration tests (bringing the scenarios test suite to 207 tests: 175 PostgreSQL integration tests + 32 schema unit tests; Scenario Deletion is committed and pushed, but not deployed).
    It enforces session authentication (`requireAuth`), validates `:projectId`, `:endpointId`, `:routeId`, and `:scenarioId` as UUIDs (`singleScenarioParamsSchema`),
    and executes within a single database transaction adhering to ADR-015's parent-first locking sequence: first verifying 4-tier ownership across
    `routes → endpoints → projects` (`projects.ownerId = userId`) and locking the parent route via `FOR UPDATE OF routes`, then verifying scenario membership
    and acquiring an exclusive row lock on the target scenario via `FOR UPDATE OF scenarios`. Missing, foreign-owned, or mismatched parent resources return the generic
    HTTP 404 response (`Resource not found`), while a missing scenario on an owned route returns HTTP 404 (`Scenario not found`), leaking no resource existence details. Default scenarios are protected from deletion; attempting to delete the default
    scenario aborts the transaction and returns HTTP 400 Bad Request with message `"Default scenario cannot be deleted"`. Deletion of conditional scenarios executes
    atomically, cascades automatically to delete associated conditions via PostgreSQL `ON DELETE CASCADE`, preserves request-history records by setting `scenario_id`
    to SQL `NULL` (`ON DELETE SET NULL`) while preserving `scenario_name` and all audit metadata, leaves sibling scenarios and routes unaffected, and returns HTTP 204
    No Content with an empty response body. Subsequent deletion attempts return the generic HTTP 404 response.
- Public mock serving (route resolution, HTTP method matching, streaming request body parsing, conditional scenario evaluation, prohibited response header filtering, and response dispatch) is implemented in `apps/api/src/mock/` (`mock.router.ts`, `mock.evaluator.ts`, `mock.types.ts`) and verified in the latest Task 4B.2 API baseline (32 API test files, 1,273 passing API tests; API typecheck and production build verified in Node 22.23.5 Docker).
  - Scenario management (`POST`/`PATCH`) and mock runtime dispatch reject/strip the eight prohibited hop-by-hop/framing headers (`content-length`, `transfer-encoding`, `connection`, `keep-alive`, `proxy-connection`, `te`, `trailer`, `upgrade`) case-insensitively, and runtime dispatch also strips any headers nominated by the `Connection` header (`apps/api/src/scenarios/response-headers.ts`, `apps/api/src/mock/mock.router.ts`).
  - Public mock requests are served at `/mock/:publicId/:path` (and `/mock/:publicId` for the root path `/`).
  - Public mock requests bypass management session authentication.
  - Endpoints and routes must have `isEnabled = true` to be resolved; disabled endpoints or routes return generic HTTP 404 (`Endpoint not found` or `Route not found`), preventing information leakage.
  - Path normalization validates and safely decodes paths segment by segment; malformed percent-encoding and control characters return HTTP 400 Bad Request.
  - Route matching uses exact normalized path strings (parameterized and wildcard matching are out of scope).
  - Supported HTTP methods: `GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `HEAD`, `OPTIONS`. Unsupported methods on known paths return HTTP 405 Method Not Allowed with a deterministic `Allow` header listing configured methods (and automatically including `HEAD` when `GET` is enabled).
  - HEAD handling prefers an explicit enabled HEAD route when configured; otherwise, it falls back to an enabled GET route. In both cases, response bodies are suppressed while setting `Content-Length` to match the configured body length if not already specified.
  - Public `/mock` JSON request bodies are parsed using a dedicated parser (`express.json({ limit: "1mb", strict: false })`) mounted ahead of mock routing, enforcing the 1 MiB limit while streaming. Oversized payloads return HTTP 413; malformed JSON payloads return HTTP 400. Requests without bodies continue normally, and JSON primitives (numbers, booleans, strings, null) are preserved.
  - Conditional scenario evaluation evaluates candidate conditional scenarios (`isDefault = false`) for the resolved route using pure evaluation logic:
    - Supported condition sources: request headers, query parameters, and JSON body properties (with safe nested dot-notation traversal rejecting prototype pollution).
    - `path_param` condition source is deferred: every condition using this source evaluates to false (including `not_exists`).
    - Multiple conditions within a scenario use strict AND logic (all conditions must match).
    - Scenario priority selection: highest priority wins (evaluated on an immutable copy). Equal priority ties are deterministically resolved by `createdAt ASC` (older wins), then `id ASC`.
    - If no conditional scenario matches, the router falls back to the route's configured default scenario.
    - If a matching conditional scenario is selected, it dispatches successfully even if the default scenario is missing. If neither matches, it returns generic HTTP 500 (`{ error: "Internal Server Error", message: "An unexpected error occurred" }`), leaking no internal identifiers or database details.
  - Matched scenarios dispatch configured status codes (200–599), configured response headers, and configured response bodies (preserving SQL NULL vs empty string `""`). All 10 scenario context fields are preserved through evaluation to dispatch.
  - Bodyless status codes (204, 205, 304) and HEAD requests strictly suppress response bodies.
  - Artificial response delay (0–30,000 ms via `delayMs`) is applied inside mock dispatch before writing response headers or body, for both default and conditional scenarios. Zero delay introduces no artificial wait. All supported HTTP methods (including HEAD) and bodyless statuses (204, 205, 304) observe the delay while preserving body suppression. Pending delays are cancelled immediately if the client disconnects prematurely, detecting disconnections via the `ServerResponse` lifecycle (`res.once("close")` when `!res.writableEnded`) to avoid false cancellations after JSON body consumption. No database schema or migration changes were required.
  - Failure simulations configured via nullable `failureType` (`http_error`, `timeout`, `connection_reset`) are implemented for both default and conditional scenarios:
    - `http_error`: Returns the scenario's configured HTTP status code (200–599), response headers, and response body. Configured `delayMs` is applied. HEAD requests and bodyless statuses (204, 205, 304) suppress response bodies.
    - `timeout`: Uses a default simulated timeout of 5,000 ms, configurable through `MockRouterOptions.simulatedTimeoutMs`. Returns HTTP 504 Gateway Timeout (`{ "error": "Gateway Timeout", "message": "Gateway Timeout" }`), ignoring scenario `delayMs`, status, headers, and body. HEAD requests return HTTP 504 with body suppression. Pending timers are cancelled immediately if the client disconnects prematurely.
    - `connection_reset`: Immediately terminates the underlying response connection by destroying the underlying socket when available, otherwise destroying the response, without sending an HTTP response and ignoring configured `delayMs`.
    - A null `failureType` preserves normal response behaviour.
    - Routing errors (404/405) and missing-scenario invariant violations (500) remain immediate.
    - No database migration or schema changes required (persisted `failure_type` column and check constraints reused).
  - Quota admission and enforcement are integrated into public mock request serving:
    - Atomic monthly quota admission (`admitProjectRequest` in `apps/api/src/quota/quota.service.ts`) executes immediately after successful HTTP method matching and before scenario evaluation.
    - Admitted requests proceed to scenario evaluation, delay, and dispatch. Admitted failure simulations (`http_error`, `timeout`, `connection_reset`) consume exactly one quota unit.
    - Exhausted monthly quotas return HTTP 429 Too Many Requests (`{ error: "Too Many Requests", message: "Monthly request quota exhausted" }`). HEAD requests return HTTP 429 with response body suppression.
    - Requests rejected by quota exhaustion bypass scenario evaluation, delays, and dispatch, and do not increment usage.
    - Database errors during quota admission fail closed through standard Express error handling (HTTP 500).
  - Best-effort asynchronous metadata-only request history recording (`apps/api/src/history/history.service.ts`) is integrated into public mock request serving:
    - Monotonic high-resolution timer (`process.hrtime.bigint()`) and response completion listeners (`res.once("finish")`, `res.once("close")`) are registered immediately after quota admission, guarded against duplicate recording with a single-invocation boolean flag.
    - Records metadata only (`projectId`, `endpointId`, `routeId`, `scenarioId`, `scenarioName`, `method`, `path` stripped of query strings, `statusCode`, `durationMs`, `delayMs`, `matched`, `failureType`, `createdAt`). Never records request or response bodies, query strings, headers, cookies, or API keys.
    - Asynchronous persistence is tracked (`apps/api/src/history/history.tracker.ts`) and fire-and-forget for normal mock responses: database write failures are caught and logged to `console.error` without delaying, modifying, or failing the HTTP response, and without producing unhandled promise rejections. During graceful shutdown (`apps/api/src/shutdown.ts`), pending history writes are drained between HTTP server closure and database pool closure.
    - Captures `statusCode: null` for connection resets and premature client disconnects occurring before headers are sent.
    - Admitted requests that encounter scenario invariant resolution errors record a history entry with `statusCode: 500` and `matched: false`.
- **Implemented in subsequent tasks:** Backend request history retrieval (`GET /api/projects/:projectId/endpoints/:endpointId/history`), 7-day retention cleanup (`apps/api/src/history/history.retention.ts`), per-endpoint CORS management and runtime preflight middleware, per-endpoint API key management and runtime authentication, project usage retrieval, account deletion cascade (`DELETE /api/account`), and frontend UI views for request history (`RequestHistorySection.tsx`, `RecentRequestsPanel.tsx`), Request Tester (`/tester`), API keys (`EndpointApiKeysSection.tsx`), CORS rules (`CorsRuleList.tsx`), and account deletion (`/settings`, `DeleteAccountDialog.tsx`) are implemented and verified by unit/integration tests.
- **Pending:** Real-browser E2E coverage for product workflows (project/endpoint/route/scenario CRUD, tester/mock execution, API keys/CORS, account deletion), runtime `path_param` matching, endpoint duplication, and client-IP-based HTTP rate limiting remain pending (proxy trust has not yet been verified; management API rate limiting is implemented per authenticated user with a configurable initial default of 600 requests per minute — see §4.14 — while unauthenticated management requests are not covered by that per-user limiter and still incur authentication/session lookup work). (Condition editing is supported through atomic condition collection replacement on scenario updating).

#### Endpoint identity
- `endpoints.id` is the internal endpoint UUID primary key.
- Public endpoint identifiers (`endpoints.public_id`) are generated by the backend; they must be unique, unpredictable, and URL-safe.
- Public endpoint identifiers remain unchanged when endpoint configuration or names are edited.
- Endpoint names must contain 3–50 characters, validated by the backend.
- New endpoints begin with zero routes.
- Route creation and its required default scenario are created together in one database transaction.

#### Path normalization
The agreed path normalization rules are:
- Paths are case-sensitive.
- Leading and trailing slashes are normalized.
- Repeated internal slashes are collapsed.
- Query parameters do not form part of route identity.
- Encoded path characters are decoded safely segment by segment.
- Encoded slashes (`%2F`) must not create additional path segments.
- Malformed percent-encoding returns HTTP 400.
- Decoded control characters are rejected.
- Decoded values must never alter route boundaries.
- Scenario conditions evaluate decoded path parameter values.
- The original request URL is preserved where appropriate for diagnostics.

#### HTTP methods and route behavior
- An unknown path returns HTTP 404.
- A known path with an unsupported configured method returns HTTP 405.
- A 405 response includes an `Allow` header listing configured methods.
- Supported methods for mocking: GET, POST, PUT, PATCH, DELETE, HEAD, OPTIONS.
- HEAD uses an explicit HEAD route when available; otherwise HEAD falls back to GET.
- HEAD responses never contain a response body.
- CORS preflight OPTIONS requests are handled separately by CORS middleware (no quota/history).
- Ordinary OPTIONS requests may execute an explicitly configured mock route.
- Disabled endpoints do not serve their configured mock responses.

### 4.4 Response configuration and limits — [APPROVED]

A scenario can configure:
- HTTP status code.
- JSON response body.
- Response headers.
- Artificial response delay.
- Simulated failure behaviors (see §4.10).

#### Response limits
- **Maximum incoming request body:** 1 MiB (1,048,576 bytes) for supported JSON request bodies.
  Enforced while reading the request stream, not after buffering the whole body. Oversized
  requests return HTTP 413 and are rejected before scenario evaluation, quota consumption, and
  normal execution logging.
- **Maximum configured JSON response body:** 1 MiB (1,048,576 bytes) of serialized JSON UTF-8
  bytes. Validated on the backend when configurations are created or updated; oversized
  configurations return HTTP 400 with a useful validation message.
- **Artificial delay (`delay_ms`):** Minimum 0 ms, maximum 30,000 ms. An independent artificial timing
  property that applies to normal responses, simulated HTTP errors, and empty responses. Does not apply
  to simulated timeouts or connection resets. Deployment behavior must be validated against hosting
  provider request duration limits.
- **Status codes:** Valid HTTP status codes from 200 through 599. Reject informational codes from
  100 through 199. Reject invalid or unassigned codes. Bodyless status codes (204, 205, 304) and
  HEAD responses must have a null body.
- **Response headers:** Maximum 50 response headers. Header names are limited to 256 bytes and must conform to
  RFC 7230 token syntax (`^[a-zA-Z0-9!#$%&'*+\-.^_`|~]+$`). Duplicate header names (compared case-insensitively)
  are rejected. Header values are limited to 8 KiB (8,192 bytes) each and must match the Node.js HTTP response
  character set (`^[\t\x20-\x7E\x80-\xFF]*$`). Aggregate size of all header names and values combined is limited
  to 256 KiB (262,144 bytes).
- **JSON parser limits and transport envelope:**
  - Standard management API endpoints enforce a 1 MiB JSON parser limit.
  - Scenario creation (`POST /api/projects/:projectId/endpoints/:endpointId/routes/:routeId/scenarios`) uses a dedicated
    route-scoped Express JSON parser with an **8 MiB (8,388,608 bytes)** limit.
  - *Transport limit clarification:* The 8 MiB limit is a transport-level envelope designed to accommodate worst-case JSON
    control-character escaping (e.g. byte values in headers expanding up to 6 characters, such as `\u0001`), along with scenario
    metadata and serialized condition values. It is a transport limit, not a guarantee that every logically valid configuration
    will fit within 8 MiB (excessive JSON whitespace or formatting padding in the raw request can still exceed 8 MiB and be rejected
    at the transport boundary).

Users must not be able to execute arbitrary JavaScript as part of response generation.

### 4.5 Scenarios and scenario selection — [APPROVED]

#### Scenario count and structure
- Maximum **20 scenarios per route**: exactly one default scenario and a maximum of 19
  conditional scenarios.
- Every new route receives a default `success` scenario (HTTP 200, valid JSON response), created
  atomically with the route.
- The default scenario has no priority and cannot be deleted.
- A route must retain its default scenario.
- Conditional scenarios require at least one condition.
- Scenario names must be unique within a route.

#### Scenario selection logic
- Evaluate conditional scenarios against the incoming request.
- All conditions in a scenario must match (**AND logic**).
- The highest-priority matching scenario wins.
- If no conditional scenario matches, the default scenario is used.
- Priority must be an integer between 1 and 1000 (higher numbers mean higher priority).
- Equal-priority conditional scenarios are permitted and resolved deterministically by `(priority DESC, createdAt ASC, id ASC)`.

#### Scenario conditions
- Maximum **20 conditions per scenario**.
- Supported condition sources:
  - Query parameters.
  - JSON request body properties.
  - Request headers.
  - Decoded path parameter values *(accepted by the scenario schema and stored in PostgreSQL, but runtime matching is not implemented — `path_param` conditions evaluate to `false` at runtime; the frontend must not present `path_param` as a functioning condition)*.
- Supported operators: `equals`, `not_equals`, `exists`, `not_exists`.
- No OR groups or nested condition groups in the initial release (alternative logic is represented
  using separate scenarios with different priorities).
- **Condition value resource limits:**
  - Individual serialized condition value: maximum **64 KiB (65,536 bytes)** of serialized JSON UTF-8 bytes.
  - Aggregate serialized condition values: maximum **256 KiB (262,144 bytes)** across all conditions in a scenario.
  - Maximum condition nesting depth: **32**.
  - Maximum JSON nodes per condition value: **4,096**.
  - Depth, node count, and JSON-compatible types are verified recursively and stack-safely using bounded inspection
    before any serialization is attempted. Non-finite numbers (`NaN`, `Infinity`), non-JSON-compatible types (functions,
    symbols, undefined, circular structures), and prototype pollution properties are strictly rejected. Each condition
    value is inspected and serialized exactly once during validation.

#### Comparison semantics
- Equality is strict and type-aware (number `25` does not equal string `"25"`).
- Query parameter values are strings. Repeated query parameters are represented as arrays.
  - For `equals`: matches if any value in the array equals the configured value.
  - For `not_equals`: matches only if no value in the array equals the configured value.
- `exists` means the property/header/parameter is present.
- `not_exists` means the property/header/parameter is absent.
- Missing properties differ from explicit JSON `null`.
- JSON body types are preserved. Object and array equality are unsupported (`equals` and
  `not_equals` operate on primitive JSON values).
- Header names are case-insensitive and normalized to lowercase.
- Header values are strings and remain case-sensitive.
- Path parameter values are decoded before comparison.

### 4.6 Mock URL structure, CORS, and hosting boundary — [APPROVED]

#### Mock URL structure
Public mock endpoints use the stable, unpredictable endpoint public ID (`endpoints.public_id`) and route path:
```
https://<mock-host>/mock/<endpoint-public-id>/<path>
```
`projects.id` and `endpoints.id` are internal UUIDs. Public identifiers are lookup keys, not authorization credentials.

#### CORS policy
- Developers explicitly configure allowed origins per endpoint.
- Exact origin matching is required. Multiple allowed origins are supported.
- Malformed origins are rejected. Arbitrary origins are never automatically trusted.
- Credentials are disabled by default. Wildcard `*` is prohibited when credentials are enabled.
- Preflight OPTIONS requests are handled by CORS middleware, not mock scenarios.
- Preflight requests do not consume quota or create normal execution-history records.
- Ordinary OPTIONS requests may match an explicitly configured mock route.

#### Hosting boundary
Management and authentication traffic is same-origin behind the frontend proxy, while public
mock requests may be sent directly to the Express backend's public hostname. See §4.1 and
`DECISIONS.md` (ADR-004).

### 4.7 Built-in tester — [APPROVED]

A dashboard interface to execute a mock request and display:
- HTTP status code.
- Response body.
- Response headers.
- Total duration.
- Configured delay.
- Useful error message when the request fails.

The tester makes it easy to reproduce scenarios without leaving the dashboard.

### 4.8 Request execution history — [APPROVED] with documented best-effort limitation

#### What is recorded
Request metadata only:
- Request ID.
- Timestamp.
- Relevant project, endpoint, route, and scenario identifiers (`route_id` and nullable `scenario_id`).
- HTTP method and path.
- Response status where available.
- Total duration.
- Configured delay.
- Whether route and scenario matching succeeded.
- Execution outcome, including simulated failure types where appropriate.

#### What is excluded
- Full request bodies.
- Full response bodies.
- Arbitrary query strings.
- Raw API keys.
- Session cookies and authentication credentials.
- Sensitive header values (redacted or excluded).

#### Logged vs. excluded requests
- **Logged in normal execution history:**
  - Successful mock responses.
  - Simulated HTTP errors.
  - Simulated timeouts.
  - Simulated connection resets.
- **Excluded from normal execution history:**
  - Invalid API keys.
  - Rate-limit rejections.
  - Exhausted monthly quotas.
  - Invalid JSON.
  - Unsupported content types (HTTP 415).
  - Oversized request bodies (413).
  - Malformed paths (400).

A non-empty request body must use `application/json` or an `application/*+json` media type.
Other non-empty bodies are rejected with HTTP 415 before quota admission and history recording.
Requests with no body or a zero-length body are accepted.

Security-related events may be monitored separately without exposing sensitive data.

#### Retention and persistence
- **Retention:** **7 days** (approved). Automatic batched cleanup is implemented and verified in `apps/api/src/history/history.retention.ts`, executing out-of-band via background scheduler with advisory locking.
- **Paging:** **50 by default, 100 maximum** [APPROVED and implemented in `GET /api/projects/:projectId/endpoints/:endpointId/history`]. (Frontend dashboard views remain future work).
- **Persistence:** Asynchronously recorded in the existing application process using PostgreSQL.
  No message broker or worker service in the initial release. (Implemented and verified in `apps/api/src/history/` and integrated into `/mock`).
- **Best-effort limitation:** Entries may be lost on crash or database failure. History failure
  must not prevent response delivery, resend responses, or produce unhandled promise rejections,
  and must be observable through server logs. (Verified: database write failures are caught and logged to `console.error` without altering HTTP responses).

#### History retrieval endpoint — [APPROVED]
- **Route:** `GET /api/projects/:projectId/endpoints/:endpointId/history`
- **Authentication & authorization:** Enforces Better Auth session authentication (`requireAuth`). Verifies endpoint ownership and parent project membership in a single join query (`endpoints` INNER JOIN `projects` where `endpoints.id = endpointId AND endpoints.projectId = projectId AND projects.ownerId = userId`).
- **Generic 404 masking:** Nonexistent projects, nonexistent endpoints, foreign-owned projects, and mismatched endpoints return the identical generic HTTP 404 response (`{ error: "Not Found", message: "Resource not found" }`), leaking no existence information.
- **Strict query validation:** Validates `limit` (integer 1–100, default 50) and `offset` (integer 0–1,000,000, default 0), rejecting blank or whitespace-only numeric query parameters (`limit`, `offset`, `statusCode`). Supports optional filters: `routeId` (UUID), `scenarioId` (UUID), `statusCode` (integer 100–599), `httpMethod` (supported route methods), and `failureType` (supported scenario failure types). Unrecognized query parameters, invalid types, and out-of-range values return HTTP 400 Bad Request.
- **Privacy & metadata projection:** Explicitly projects all 14 metadata fields (`id`, `projectId`, `endpointId`, `routeId`, `scenarioId`, `scenarioName`, `httpMethod`, `path`, `statusCode`, `durationMs`, `delayMs`, `matched`, `failureType`, `createdAt`). Never stores or exposes request bodies, response bodies, query strings, headers, cookies, credentials, or API keys.
- **Pagination & ordering:** Orders records deterministically by `createdAt DESC, id DESC`. Applies identical filter conditions to both the count query and paginated records query. Returns `{ history: [...], pagination: { limit, offset, total, hasMore } }`.
- **Zero migrations:** Operates on the existing `request_history` table and compound index `(endpoint_id, created_at DESC)`. Verified with 37 PostgreSQL integration tests in `apps/api/src/history/history.router.integration.test.ts`. Frontend dashboard views remain future work.

#### Seven-day retention cleanup — [APPROVED]
- **Execution model:** Runs completely out-of-band on a background timer in Express API; never runs in the public mock request path.
- **Initial and recurring execution:** Runs once after server startup (10-second default initial delay), then recurring hourly (3,600,000 ms).
- **Exact boundary:** Deletes records where `createdAt < now - 7 days` (604,800,000 ms), strictly preserving records at or after cutoff.
- **Bounded batching:** Deletes records in batches of 500 rows up to 10 batches per run (maximum 5,000 rows per run) to prevent long row locks or transaction spikes.
- **Overlap & concurrency prevention:** Uses an in-process running flag for local overlap protection, and PostgreSQL transaction-level advisory locks (`pg_try_advisory_xact_lock`) to coordinate across processes/workers safely without blocking.
- **Graceful shutdown integration:** Wired into `createShutdownHandler` in `apps/api/src/shutdown.ts` to stop timers and await in-flight batch completion before pool termination.
- **Zero migrations:** Operates on the existing `request_history_created_at_idx` B-tree index. Verified with 10 unit tests in `history.retention.test.ts` and 8 PostgreSQL integration tests in `history.retention.integration.test.ts`. Frontend dashboard views remain future work.

### 4.9 Deletion semantics — [APPROVED]

- Use hard deletion initially; do not add soft-delete flags without an approved recovery requirement.
- Deleting a scenario removes it from its route. The reserved default `success` scenario cannot
  be deleted, and a route must retain its default scenario. History for a deleted non-default
  scenario is retained with the scenario reference cleared (`scenario_id` set to NULL) and its
  `scenario_name` preserved for display.
- Deleting a route deletes its scenarios and scenario conditions (`ON DELETE CASCADE`), retaining
  associated execution history with `route_id` and `scenario_id` set to null.
- Deleting an endpoint deletes its routes, scenarios, API keys, associated execution history,
  and endpoint-specific usage records.
- Deleting a project deletes its endpoints, routes, scenarios, API keys, associated execution
  history, and usage records.
- Deleting an authentication user hard-deletes the user and cascades through that user's projects,
  endpoints, routes, scenarios, API keys, history, and usage records.

### 4.10 Failure simulation — [APPROVED]

ShadowAPI supports distinct failure simulations configured via `failure_type` (nullable):
- **Simulated HTTP errors (`failure_type = 'http_error'`):** Return the configured HTTP status code (200–599) and response body normally.
- **Simulated timeout (`failure_type = 'timeout'`):** Wait for the configured timeout duration and return HTTP 504 Gateway Timeout.
- **Connection reset (`failure_type = 'connection_reset'`):** Terminate the underlying response connection immediately without returning an HTTP response. (Documented limitation: connection termination behavior across intermediate hosting proxies must be validated locally and on the deployment platform).

Artificial delay (`delay_ms`, 0–30,000 ms) is an independent timing property, not a failure type:
- Normal responses, simulated HTTP errors, and bodyless responses (204, 205, 304) can use artificial delay where configured.
- Configured artificial delays do not apply to simulated timeouts (which obey their own configured timeout duration) or connection resets (which terminate the connection immediately).

All admitted failure simulations consume monthly quota and are recorded in execution history.

### 4.11 API keys — [APPROVED]

Endpoints may optionally require API key authentication:
- Keys are generated using cryptographically secure randomness.
- Raw keys are never stored in the database; only secure hashes are stored.
- Keys may optionally expire; no expiration is the default.
- Expired keys are rejected automatically.
- Owners can revoke keys immediately.
- Expiration timestamps use UTC.
- API keys are separate from Better Auth session cookies.

### 4.12 Request admission, rate limits, and quotas — [APPROVED]

A public mock request must pass validation, authentication/API keys, rate limits, and quota
checks before normal mock execution.

#### Quota accounting rules
- Invalid API keys do not consume quota.
- Expired or revoked API keys do not consume quota.
- Rate-limit rejections do not consume monthly quota.
- Exhausted monthly quotas reject requests before execution.
- Invalid JSON, unsupported content types (HTTP 415), oversized request bodies, and malformed paths
  do not consume quota.
- **Only admitted mock executions consume monthly quota.**
- Simulated HTTP failures, timeouts, and connection resets count as executions and consume quota.
- Quota enforcement must be atomic and concurrency-safe in PostgreSQL.
- **Monthly quota initialization and increments:**
  - Quota admission must handle both the first request creating a monthly usage record and subsequent requests incrementing an existing record.
  - Concurrent first requests are handled safely using PostgreSQL atomic insert/upsert behavior and the unique constraint on `(project_id, period_start)`.
  - Exactly one usage record exists per project and billing period.
  - A request is admitted only if the atomic operation successfully increments usage below the quota limit.
  - A request rejected by the quota does not increment usage.
  - Quota reductions below current usage are permitted (an administrator or billing system may lower a quota below already consumed requests; existing usage remains and subsequent requests are rejected).
  - *Implementation status:* Implemented in `apps/api/src/quota/quota.service.ts` using atomic PostgreSQL upsert and integrated into `/mock` in `apps/api/src/mock/mock.router.ts`; verified with 21 quota unit and integration tests and 6 mock router integration tests.
- PostgreSQL is authoritative for usage accounting.
- Client IP resolution behind the Next.js proxy and Render edge requires a trusted strategy
  before client-IP-based rate limiting can be relied upon **[NEEDS VALIDATION; client-IP-based rate limiting remains deferred because proxy trust has not yet been verified]**.
  Management API rate limiting is implemented per authenticated user (initial default 600 requests per minute, configurable; see §4.14); unauthenticated management requests are not covered by the per-user management limiter and still incur authentication/session lookup work.

### 4.13 Configuration editing and consistency — [APPROVED]

- Public endpoint IDs remain stable across updates.
- Owners can edit configuration, routes, scenarios, conditions, responses, delays, failures,
  API keys, and CORS settings.
- Only the resource owner can perform these actions.
- Changes affect new requests after a successful save.
- In-flight requests retain the configuration snapshot with which they started.
- Invalid configurations are rejected without changing existing configurations.
- Configuration updates are atomic; partially saved configurations are never visible.

### 4.14 Management API protection — [APPROVED and implemented]

- **Pagination:** the five collection endpoints (projects, endpoints, routes, API keys, CORS rules) accept
  `limit` (integer 1–100, default 50) and `offset` (integer 0–1,000,000, default 0; a larger offset
  returns HTTP 400), reject unknown query parameters
  with HTTP 400, keep their existing array key, and add
  `pagination: { limit, offset, total, hasMore }`. Each `total` is a count scoped to the same parent and filter,
  so metadata never requires loading the collection. Existing ordering (`createdAt DESC, id DESC`) is unchanged.
  The frontend API client loads every page (page size 100), so the interface never silently truncates a collection.
  Request history keeps its existing offset pagination.
- **Creation caps:** 50 projects per user, 100 endpoints per project, 100 routes per endpoint, 50 API keys per
  endpoint, and 50 CORS rules per endpoint. Each create locks its parent row (`FOR UPDATE`) inside the existing
  transaction, counts children, rejects at the cap with HTTP 409 `{ error: "Conflict", message: "Limit reached: at most N …" }`,
  and inserts otherwise. Concurrent creates at the boundary cannot overshoot. No migration is required.
- **Management rate limiting:** a fixed-window limiter keyed by the authenticated user ID runs after
  `requireAuth` on management routers. The default is 600 requests per 60-second window per user
  (`MANAGEMENT_RATE_LIMIT_WINDOW_MS`, `MANAGEMENT_RATE_LIMIT_MAX`, configurable). It sends `RateLimit-Limit`,
  `RateLimit-Remaining`, `RateLimit-Reset`, and `Retry-After`, and rejects with HTTP 429
  `{ error: "Too Many Requests", message: "Too many management requests, please try again later" }`.
  It never uses `req.ip`, `X-Forwarded-For`, or a body value as identity, so `TRUST_PROXY_HOPS=0` stays safe and
  users behind one NAT each keep their own bucket. `/api/auth/*`, `/health`, `/ready`, and `/mock` are unaffected;
  `/mock` keeps its independent per-IP limiter. Unauthenticated management requests are not covered by this
  per-user management limiter and still incur authentication/session lookup work. Storage is in-process and
  bounded (10,000 keys, lazy expiry, FIFO eviction).
- **Scenario body parsing:** authentication runs before the bounded 8 MiB JSON parser, so an unauthenticated
  oversized request receives 401 without parsing. An authenticated oversized request keeps the existing 413.
  The general `/api` parser stays at 1 MiB.
- **HTTP ingress timeouts:** the server sets `headersTimeout` 10,000 ms, `requestTimeout` 30,000 ms, and
  `keepAliveTimeout` 5,000 ms. They bound request receipt only, not response execution, so configured mock delays
  still complete. Node checks incomplete requests on an interval, so enforcement can be later than the exact deadline.
- **Database timeout classification:** a pg-pool acquisition timeout ("timeout exceeded when trying to connect") is
  HTTP 503 with the existing database-unavailable body. A statement cancelled by `statement_timeout` (SQLSTATE
  `57014` with a PostgreSQL server shape) is HTTP 504 `{ error: "Gateway Timeout", message: "The request timed out" }`
  and logs `request_timed_out` with a code only. Lock conflicts (`55P03`), deadlocks (`40P01`), constraint violations,
  and ordinary SQL errors stay 500.

## 5. Non-functional requirements — [APPROVED]

### Security
- Authenticate all management operations.
- Check resource ownership on the backend for every relevant operation.
- Validate all user-controlled input.
- Restrict response header names and values; avoid header injection.
- Apply request size limits (1 MiB stream-enforced).
- Apply concurrency-safe quota and rate limits.
- Avoid leaking secrets or internal stack traces.
- Do not trust user-supplied project IDs or endpoint IDs as proof of authorization.

### Reliability
- Use consistent error responses.
- Handle database errors deliberately.
- Provide health checks.
- Handle invalid routes and unsupported methods predictably (404 and 405 with `Allow` header).
- Avoid unhandled asynchronous errors.
- Document known limitations.

### Performance
- Keep mock-response handling simple.
- Stream request bodies and enforce size caps without buffering oversized bodies.
- Avoid waiting for history persistence before responding (best-effort history design).
- Apply configurable delays within a bounded range (0–30,000 ms).
- Avoid unnecessary database queries in the request path.

### Maintainability
- Use TypeScript across the frontend and backend.
- Keep modules small and focused.
- Separate HTTP routing from core business logic.
- Avoid premature microservices.
- Avoid unnecessary dependencies and unrelated refactoring.

## 6. Initial technology proposal

**[PROPOSED]** — confirm during architecture review rather than silently replacing, except for
the authentication persistence decision in ADR-016.

| Layer | Proposal |
|---|---|
| Frontend | Next.js, React, TypeScript, Tailwind CSS, shadcn/ui |
| Backend | Node.js, Express, TypeScript |
| Database | PostgreSQL, Drizzle ORM; Drizzle Kit migrations; Neon as proposed host |
| Authentication | Better Auth, self-hosted in Express (approved in ADR-016) |
| Frontend deployment | Vercel |
| Backend deployment | Render |
| Database deployment | Neon |
| Repository layout | npm workspace monorepo: `apps/web` (Next.js), `apps/api` (Express) |
| Database access | Runtime driver and pooling to be decided; migrations via Drizzle Kit; Docker Compose for local PostgreSQL; separate test database |
| Local environment | Git/GitHub, Docker + Docker Compose |
| Testing | Vitest; HTTP and database integration tests; small end-to-end suite |
| CI | GitHub Actions |

Do not add Redis, a message broker, a separate worker service, or another database unless a
specific requirement justifies the additional complexity. **[APPROVED]** as a scope constraint.

## 7. Architecture

**[PROPOSED] except where noted; authentication persistence is approved in ADR-016.**

Start with a **modular monolith** — one Express application with logically separated modules:
- Authentication integration (Better Auth).
- Management API.
- Authorization and ownership checks.
- Project, endpoint, route, scenario, and API key management.
- Mock request matching, path normalization, and response generation.
- Request-history recording.
- Quota accounting and rate limiting.
- Shared validation and error handling.

The Next.js frontend communicates with the management API via same-origin proxy. Public mock
requests may call the Express backend directly. PostgreSQL is the source of truth for all data.
Better Auth owns `auth`; the application owns `public`.

## 8. Initial data model

**[APPROVED]** The resource hierarchy is `projects` → `endpoints` → `routes` → `scenarios` → `scenario_conditions`, with
associated API keys, CORS configurations, request execution history, and quota records.
- `auth.user`: owned by Better Auth.
- `public.projects`: owned by `auth.user.id` (`ON DELETE CASCADE`); `id` is the internal project UUID.
- `public.endpoints`: belong to projects (`ON DELETE CASCADE`); `id` is internal UUID; `public_id` is the unique, unpredictable public routing identifier.
- `public.routes`: belong to endpoints (`ON DELETE CASCADE`).
- `public.scenarios`: belong to routes (`ON DELETE CASCADE`), with conditions, priorities, `delay_ms` (0–30,000 ms), and nullable `failure_type` (`http_error`, `timeout`, `connection_reset`). (Foreign key: `route_id REFERENCES routes(id) ON DELETE CASCADE`; scenarios do not have an `endpoint_id` ownership relationship).
- `public.scenario_conditions`: belong to scenarios (`ON DELETE CASCADE`). (Foreign key: `scenario_id REFERENCES scenarios(id) ON DELETE CASCADE`). Condition values use `jsonb` to preserve JSON scalar types, distinguishing SQL `NULL` (for `exists`/`not_exists`) from JSON `null` (`'null'::jsonb`).
- `public.api_keys`: belong to endpoints (`ON DELETE CASCADE`), hashed keys, optional expiration.
- `public.endpoint_cors`: belong to endpoints (`ON DELETE CASCADE`), exact origin matching, credentials toggle.
- `public.request_history`: belongs to endpoints/projects; foreign key to `scenarios.id` uses `ON DELETE SET NULL`, while preserving `scenario_name` directly in history, metadata-only, 7-day retention. Foreign keys on `route_id` and `scenario_id` are indexed to prevent sequential scans during cascading deletes.
- `public.usage_records`: atomic monthly quota accounting; unique on `(project_id, period_start)`.

#### Schema entry point implementation requirement
- The final Drizzle schema entry point (`apps/api/src/db/schema.ts`) must export both:
  - Existing Better Auth tables in the `auth` schema (`auth-schema.ts`).
  - New application tables in the `public` schema (`app-schema.ts`).
- Do not remove or replace existing authentication schema exports.

#### Database integrity and scenario constraint considerations
- **At most one default scenario per route:** Enforced at the database level by a partial unique index on `(route_id)` `WHERE is_default = true`.
- **Exactly one default scenario per route & 20-scenario cap:** PostgreSQL foreign keys and table-level `CHECK` constraints cannot enforce cross-row counting invariants (such as "exactly one default scenario per route" or "maximum 20 scenarios per route"). These rules require strict transactional application-level enforcement following a unified locking protocol:
  - When creating a route, the route and its required default scenario are inserted together in one database transaction.
  - Default scenarios cannot be independently deleted; a route must always retain its default scenario.
  - Scenario creation/deletion must acquire a row-level lock on the parent route (`SELECT id FROM routes WHERE id = $1 FOR UPDATE`) before checking or changing scenario counts (maximum 20 per route).
  - Condition creation/deletion must acquire a row-level lock on the parent scenario (`SELECT id FROM scenarios WHERE id = $1 FOR UPDATE`) before checking or changing condition counts (maximum 20 per scenario).
  - Every code path affecting these limits must follow this same locking protocol.
  - Route deletion and scenario deletion safely interact with concurrent child creation: acquiring the parent row lock serializes operations; once deletion commits, concurrent child creation attempts see 0 parent rows and abort with HTTP 404 rather than violating constraints.

## 9. Product limitations and explicitly deferred features

Known limitations:
- Request history is best-effort and may lose entries (see §4.8).
- Free-tier hosting constraints: Render Free cold-start latency (~1 min after 15 min idle); Neon
  Free scale-to-zero latency; Vercel Hobby non-commercial restriction.
- Response generation is declarative only; no scripting.
- Connection reset simulation depends on host proxy support.
- Management rate limiting is in-process and per instance, so a multi-instance deployment multiplies the
  effective limit. Bucket state is lost on restart. Unauthenticated management requests are not covered by the
  per-user management limiter and still incur authentication/session lookup work; client-IP-based rate limiting
  remains deferred because proxy trust has not yet been verified.
- Creation caps are fixed application constants; changing them requires a code change.

**[DEFERRED]** — not in the initial release without explicit approval:
- Team collaboration.
- Billing.
- Custom domains.
- WebSocket mocking.
- Arbitrary JavaScript response templates.
- Public endpoint marketplace.
- Advanced analytics.
- Complex conditional response rules (nested/OR conditions).
- Advanced traffic simulation.

## 10. Development workflow — [APPROVED]

Work on one small feature at a time.
Before implementation: explain problem, acceptance criteria, design, security/testing, obtain approval.
After implementation: review critically, run relevant tests, inspect actual results, distinguish
written code from tested behavior, commit only after review. Never commit, push, run destructive
commands, or expose secrets without authorization.

## 11. Related documents

- `ROADMAP.md` — phased plan with exit criteria.
- `PROJECT_STATUS.md` — current, evidence-based status.
- `DECISIONS.md` — architecture decision log.
- `README.md` — public-facing overview and setup.
