# ShadowAPI — Architecture Decision Log

> This document records decisions and proposals. Each entry is labeled with a **status**:
>
> - **Accepted** — agreed and stable; changing it requires a new decision.
> - **Proposed** — current recommended direction, not yet validated by implementation.
> - **Needs validation** — a specific assumption must be checked before it can be accepted.
>
> Do not read a "Proposed" entry as an accepted decision. Validation notes record what was
> actually inspected, with sources and dates.

## Validation log

Checks performed during Phase 0 (documentation only). Dates reflect when the sources were read.

| Item | Source inspected | Result | Date |
|---|---|---|---|
| Better Auth + Express integration | `better-auth.com/docs/integrations/express` | Handler mounts as an Express route and **must be mounted before body-parsing middleware** (e.g. `express.json()`), because body parsers consume the request stream. CORS must set `credentials: true` for the frontend origin. **ESM required; CommonJS is not supported.** | 2026-10-23 |
| Better Auth cookies / cross-origin | `better-auth.com/docs/concepts/cookies` | Cookies are `httpOnly` and `secure` in production. Cross-origin API/frontend split can break Safari (ITP blocks third-party cookies). Mitigations: reverse-proxy the API under the frontend origin, or use a shared parent domain with `crossSubDomainCookies`. `trustedOrigins` must be configured. | 2026-10-23 |
| Better Auth Google provider | `better-auth.com/docs/authentication/google` | Requires `clientId`/`clientSecret` and a correctly set `baseURL` to avoid `redirect_uri_mismatch`. Default callback path is `/api/auth/callback/google`. | 2026-10-23 |
| Neon Free plan limits | `neon.tech/docs/introduction/plans` | Free: 100 CU-hours/project/month, 1 GB Postgres/project (20 GB total), 5 GB egress/project/month, 10 branches/project, compute **scales to zero after 5 min** (cold start on reconnect), 6-hour restore history, community support. Compute can be suspended if CU-hours or egress are exhausted. Neon also offers Managed Better Auth (up to 60k MAU free). | 2026-10-23 |
| Render Free web service | `render.com/docs/free` | Free web services **spin down after 15 minutes idle** and take ~**1 minute to spin up**; 750 free instance hours/month; ephemeral filesystem; cannot bind reserved ports. Free Render Postgres **expires 30 days after creation**, 1 GB, no backups, no connection pooling, one instance per workspace. | 2026-10-23 |
| Vercel Hobby plan | `vercel.com/docs/limits/fair-use-policy` | Hobby is restricted to **non-commercial personal use**; commercial use requires Pro/Enterprise. Guidelines: first 1,000,000 function invocations, 100 GB fast data transfer, 10 GB fast origin transfer, 4 hours active CPU, 360 GB-hrs provisioned memory. Edge middleware limited to ~50 ms average CPU. | 2026-10-23 |

These findings are point-in-time. Free tiers and vendor behavior change; re-check before
deployment (Phase 7).

---

## ADR-001 — Modular monolith for the initial release

- **Status:** Accepted
- **Context:** The system has distinct concerns (auth, management, mock serving, history) but a
  single author and no observed scale requirement. Microservices add operational cost with no
  current benefit.
- **Decision:** Build one deployable backend application with logically separated modules.
- **Reasoning / trade-offs:** Simpler local development, deployment, and debugging; fewer
  moving parts. Trade-off: eventual scaling or independent deployment is harder, accepted for
  now.
- **Consequences:** Module boundaries must be kept clean so a future split remains possible.
  No Redis, message broker, worker service, or second database.

## ADR-002 — One Express application hosts both the management API and the mock-serving engine

- **Status:** Accepted (in principle)
- **Context:** Management endpoints are authenticated and low-volume; mock endpoints are public
  and may be high-volume and latency-sensitive.
- **Decision:** Host both in the same Express application, with clearly separated routers and
  business-logic modules. Routing is separated from core logic.
- **Reasoning / trade-offs:** One process, one deployment, shared validation and error handling.
  Trade-off: public mock traffic shares resources with the management API; mitigated with
  per-route limits and rate limiting.
- **Consequences:** Mock request path must avoid unnecessary DB queries and must not block on
  history persistence. Exact route prefixes and middleware ordering (including Better Auth's
  handler placement) are subject to architecture review.

## ADR-003 — PostgreSQL as the source of truth, accessed via Drizzle ORM

- **Status:** Accepted. One PostgreSQL database and Drizzle Kit as the sole migration
  workflow are accepted in ADR-016. Drizzle ORM is accepted as the query layer for authentication
  and application data. The runtime driver and pooling strategy are accepted in the 2026-12-08
  updates below, and the manual migration connection and locking strategy is accepted in the
  2026-12-11 update below.
- **Context:** Data is relational (users → projects → endpoints → routes → scenarios → scenario_conditions → history) and needs
  transactional integrity and foreign keys.
- **Decision:** Use PostgreSQL, with Drizzle ORM as the typed query layer for both authentication
  and application data, and typed Drizzle Kit migrations. Authentication is bound to the same
  layer: Better Auth uses `@better-auth/drizzle-adapter@1.7.15` (ADR-016), not a second query
  layer or its built-in Kysely adapter.
- **Reasoning / trade-offs:** Relational integrity, a mature managed option (Neon), and
  TypeScript-native typed queries. A single query layer keeps the generated `auth` tables, the
  cross-schema foreign key, and the `public` tables on one schema definition and one migration
  journal. Trade-offs: an ORM schema/migration layer to maintain, and the application query layer
  is now coupled to the ORM version that the authentication adapter requires.
- **Consequences / open questions:** The runtime driver (HTTP/PaaS driver vs. pooled TCP via
  `pg`), the pooling strategy, and the migration connection strategy remain unresolved; the
  local runtime currently uses `drizzle-orm/node-postgres` with a `pg` pool, which is an
  implementation, not an accepted driver decision. Docker Compose for local PostgreSQL and a
  separate test database are in place. The approved initial data-model decisions are recorded in
  ADR-015; this decision accepts Drizzle as the query layer only and does not accept a particular
  connection strategy.
- **Update (ADR-016):** One PostgreSQL database and Drizzle Kit as the only reviewed migration
  workflow are now accepted.
- **Update (2026-11-03):** Drizzle ORM is accepted as the query layer for authentication and
  application data. The driver, pooling, and migration-connection questions above remain open and
  must not be read as resolved by this update.
- **Update (2026-12-08) — connection architecture accepted (Task 1D):** Runtime access is pooled
  TCP through `pg`'s `Pool`, wrapped by `drizzle-orm/node-postgres`. One process-wide pool serves
  application queries and Better Auth through the same Drizzle instance; there is no second driver
  or connection path. The pool is built only from `getDatabaseConfig()`
  (`apps/api/src/db/config.ts`): the validated URL, `connectionTimeoutMillis` (1000–2147483647 ms),
  `statement_timeout` and `idle_in_transaction_session_timeout` (1–2147483647 ms, PostgreSQL's
  integer limits), `max` (1–50), `idleTimeoutMillis` 30000, and `application_name`
  `shadowapi-api`. Non-local URLs must carry exactly one `sslmode=verify-full`; loopback and local
  Docker hosts are exempt. Because `pg-connection-string` copies URL parameters over the pool
  options, `?host=`, `?port=`, `?statement_timeout=`, and
  `?idle_in_transaction_session_timeout=` are rejected, and an explicit authority host is required
  so an empty-authority URL cannot fall back to `PGHOST`. Migrations keep using `getDatabaseUrl()`
  through Drizzle Kit (`apps/api/drizzle.config.ts`), so the same TLS policy applies. Graceful
  shutdown closes the single pool with `pool.end()`.
- **Update (2026-12-08) — failure handling (Task 1D):** The pool registers one `error` listener for
  idle clients; pg-pool re-emits those failures on the pool, and an unhandled `error` event would
  terminate the process. The listener logs only the SQLSTATE or socket code (never the URL, host,
  credentials, query, or statement) and leaves recovery to pg-pool: no `process.exit()`, no
  `pool.end()`, and no manual reconnection or retry. Requests that fail because the database is
  unreachable, shutting down, out of connection slots, or whose socket was lost return HTTP `503`
  (`apps/api/src/db/errors.ts`); constraint violations, invalid SQL, statement timeouts (`57014`),
  serialization failures, and programming errors remain HTTP `500`. Classified SQLSTATEs are class
  `08`, `57P01`, `57P02`, `57P03`, and `53300`, accepted only from errors carrying the
  server-reported `severity` field so an application error reusing a SQLSTATE-looking code stays
  `500`. Connection timeouts are recognized through pg-pool's
  `Connection terminated due to connection timeout` wrapper (the shape a pooled query actually
  sees), and Node 22's dual-stack `AggregateError` is classified only when every nested failure is
  itself a socket/DNS error.
- **Update (2026-12-11) — migration execution safety accepted (Task 1J):** The migration connection
  strategy is accepted and implemented. `npm run db:migrate` runs only the CLI entry
  `apps/api/src/db/migrate-cli.ts`, which always calls the runner in `apps/api/src/db/migrate.ts`.
  An unexpected runner failure becomes exit code `1` with a fixed message and no error detail. The
  runner opens one direct `pg` `Client` (never a pool), takes the
  session-level advisory lock `pg_try_advisory_lock(760120260101)` before Drizzle's migrator runs,
  and keeps that session open until the process exits. A second process fails fast with exit code
  `2` instead of waiting. Exit codes are `0` success, `1` failure, `2` lock busy,
  `130` `SIGINT`, and `143` `SIGTERM`. The lock is released explicitly after success and
  after failure.
  On a termination signal the runner terminates its own backend session with `pg_terminate_backend`,
  because a client disconnect does not stop a running statement; the interrupted migration rolls
  back and the lock is released at once. The runner sets no `statement_timeout` or
  `idle_in_transaction_session_timeout`, so a long migration is not aborted; only
  `DATABASE_CONNECTION_TIMEOUT_MS` bounds the connect. Logs contain the host, port, database name,
  and a SQLSTATE or socket code only, never a credential or URL. Migrations stay manual or
  pre-deployment operations and never run during API startup. `db:generate` and `db:migrate` load
  the root `.env` locally with `--env-file-if-exists`, while explicit environment values still win
  in CI and deployment. The workflow, lock behavior, and recovery rules are in `MIGRATIONS.md`.

## ADR-004 — Same-origin proxy authentication boundary with Better Auth

- **Status:** Accepted — the same-origin proxy architecture is approved. The Next.js `/api/auth/*`
  forwarding route, frontend Better Auth client, and sign-up, sign-in, and dashboard pages are
  implemented and tested in `apps/web`. On the backend, Better Auth is mounted on Express, session
  middleware is implemented, and email/password authentication flows are verified in PostgreSQL
  integration tests (`apps/api`). The management API proxy, Google OAuth end-to-end flow, and live
  deployment remain unverified (see **Implementation status** below).
- **Context:** The product needs email/password plus Google OAuth, session management, and a
  clean Express integration. A cross-origin frontend/API split risks third-party-cookie problems
  (e.g. Safari ITP) for the session cookie.
- **Decision:** Use Better Auth as the authentication library, with a same-origin proxy
  boundary:
  - The browser accesses only the Next.js frontend.
  - The frontend proxies authentication requests (implemented) and management API requests (not
    implemented) to Express.
  - Public mock requests may call the Express backend's public hostname directly.
- **Reasoning / trade-offs:** Keeps the session cookie first-party (avoiding Safari ITP and
  cross-origin cookie pitfalls) and avoids exposing management routes on the public backend
  hostname. Trade-off: proxy configuration and forwarded headers must be handled correctly.
- **Validation findings:** Handler must be mounted before body parsing; **ESM-only**; CORS needs
  `credentials: true`; Google requires a correctly set `baseURL`; default callback path is
  `/api/auth/callback/google`; `trustedOrigins` must include the frontend origin.
- **Implementation status:**
  - **Authentication forwarding route — implemented and tested.**
    `apps/web/src/app/api/auth/[...path]/route.ts` (core in `apps/web/src/lib/auth-proxy.ts`)
    forwards `GET`, `POST`, and `OPTIONS` to the server-only `API_BASE_URL` origin, preserving the
    path, query string, body bytes, upstream status, and body, and re-emitting each `Set-Cookie`
    separately, with 64 KiB body buffering. Tested via 30 unit and route tests.
  - **Shared frontend Better Auth client — implemented and tested.**
    `apps/web/src/lib/auth-client.ts` initializes `createAuthClient()` without an explicit `baseURL`,
    targeting same-origin `/api/auth/*`. Tested in `apps/web/src/lib/auth-client.test.ts`.
  - **Frontend authentication pages — implemented and tested.**
    - `/sign-up` (`apps/web/src/app/sign-up/page.tsx`): controlled inputs, validation, API/network
      error handling, loading states, duplicate submission guard, and redirects to `/dashboard` (9
      component tests).
    - `/sign-in` (`apps/web/src/app/sign-in/page.tsx`): controlled inputs, validation, API/network
      error handling, loading states, duplicate submission guard, link to `/sign-up`, and redirects
      to `/dashboard` (9 component tests).
    - `/dashboard` (`apps/web/src/app/dashboard/page.tsx`): session verification with `useSession()`,
      loading indicator during check, redirection to `/sign-in` for unauthenticated sessions without
      flashing content, account overview, and sign-out action guarded by a synchronous `useRef` lock
      and loading state, redirecting to `/sign-in` (8 component tests).
  - **Better Auth Express mounting & session middleware — implemented and tested.**
    Mounted on `/api/auth/*splat` in Express ahead of body parsers (`apps/api/src/app.ts`). Session
    middleware `requireAuth` (`apps/api/src/auth/middleware.ts`) validates sessions via
    `auth.api.getSession`. Integration tests (`apps/api/src/auth/auth.integration.test.ts`, 13 tests)
    verify email/password registration, automatic sign-in, separate sign-in, session verification,
    protected endpoint access, and sign-out invalidation against PostgreSQL.
  - **Management API proxy — implemented and verified.** `apps/web/src/app/api/projects/[[...path]]/route.ts` and `apps/web/src/lib/management-proxy.ts` forward management requests same-origin to Express; verified in unit tests and real-browser Playwright E2E (`e2e/core-workflow.spec.ts`).
  - **Google OAuth — verified in production.** The backend factory registers
    the Google social provider; MCP OAuth is production-verified in
    VS Code Copilot (14/14 tools exercised) and Google Antigravity
    (14 tools discovered, project listing and detail retrieval verified).
    Standalone web Google OAuth is production-verified in Firefox
    (`/sign-in` → `/api/auth/callback/google` → `/dashboard`, with session
    persistence after refresh).
  - **End-to-end multi-process browser validation — locally and CI verified (`6/6` Playwright specs).** Hosted deployment is live on Vercel, Render, and Neon with standalone web Google OAuth (Firefox) and Stage 1A/1B mock round trips verified.
- **Requirements (pending unless marked implemented):**
  - **Base URL:** set to the frontend's public origin so the OAuth callback URL is correct.
  - **Trusted origins:** include the frontend origin (and the Express public origin for mock
    routes as needed).
  - **OAuth callback URL:** registered with Google for the frontend origin's callback path.
  - **Credentials (implemented):** the forwarding route forwards the incoming `Cookie` header, so
    session cookies stay first-party. No CORS configuration is added while every browser call is
    same-origin.
  - **Proxy headers (implemented behavior):** forward `Origin` (plus `Cookie`, `Referer`, and a
    few representation headers) from an explicit allowlist. Do **not** forward client-supplied
    `Host` or `X-Forwarded-*`: the upstream origin is fixed by server configuration, and trusting
    request headers would let a client influence what Express believes about the request. If a
    deployment later requires forwarded host/scheme, a trusted edge must set them, not this route.
  - **ESM (implemented):** the backend build is ESM, as Better Auth requires.
  - **Middleware ordering (implemented):** mount the Better Auth handler before body-parsing
    middleware in `apps/api/src/app.ts`.
- **Consequences / open questions:** Self-hosting Better Auth inside Express is accepted in
  ADR-016, and the proxy architecture is accepted. The forwarding route, frontend client and pages,
  Express mounting, session middleware, management proxy, and database integration tests are implemented.
  Live local and CI end-to-end browser testing through the proxy is verified (`6/6` Playwright specs), and hosted Google OAuth callback is verified in production (Firefox + MCP); Safari/ITP, signed client-IP forwarding across Vercel → Render, and broader OAuth edge-case checks remain pending.

## ADR-005 — Named scenarios selected via a URL query parameter

- **Status:** Accepted (superseded and generalized by ADR-018)
- **Context:** Callers need to select a specific response outcome, and selection must not depend
  on mutable dashboard state.
- **Decision:** Select a scenario through the request URL, e.g.
  `/mock/<endpoint-public-id>/<path>?scenario=<name>`; an omitted or empty `scenario` selects
  `success`.
- **Reasoning / trade-offs:** Stateless, reproducible, shareable, and safe against cross-user
  interference. Trade-off: scenario name becomes part of the caller-facing contract, so renames
  change URLs.
- **Consequences:** Unknown scenarios must return a predictable error. Scenario names are
  unique within an endpoint and validated.
- **Update (ADR-018):** While selecting a scenario via query parameter is supported as a condition
  source, scenario selection has been generalized to evaluate conditional scenarios with AND logic,
  priority numbers (1–1000), multi-source matching (query, body, headers, decoded path parameters),
  and automatic fallback to the default scenario when no conditions match. See ADR-018.

## ADR-006 — Stable routing identifiers: internal project/endpoint UUIDs and public endpoint identifiers

- **Status:** Superseded by ADR-019 (endpoint public_id routing; projects.id is internal)
- **Context:** Project and resource names are user-editable; routing on names is fragile and
  collides.
- **Decision:** Previously proposed using the project's UUID for routing. Superseded: `projects.id`
  is the internal project UUID primary key; `endpoints.id` is the internal endpoint UUID;
  `endpoints.public_id` is the stable, unpredictable public routing identifier generated by the
  backend and used for incoming mock requests (`/mock/<endpoint-public-id>/<path>`).
- **Reasoning / trade-offs:** Separates internal relational keys from public routing identifiers.
  Endpoint renames never break URLs, and public identifiers remain unpredictable and stable across
  configuration updates.
- **Consequences / open questions:** Every management operation must still authenticate and
  enforce ownership on the backend; client-supplied IDs are lookup keys only.

## ADR-007 — Best-effort asynchronous request history without a queue

- **Status:** Accepted — best-effort asynchronous request history recording, authenticated history retrieval endpoint, seven-day request-history retention cleanup service and scheduler, endpoint-level frontend history view, and Request Tester UI implemented, locally verified, and committed (live multi-process verification pending)
- **Context:** History is required in the first release, but blocking responses on persistence is
  undesirable and a broker/worker is out of scope.
- **Decision:** After preparing/sending the mock response, record history asynchronously in the
  same process using PostgreSQL.
- **Reasoning / trade-offs:** Low latency, no extra infrastructure. Trade-off: not guaranteed
  delivery; entries may be lost on crash or DB failure.
- **Consequences:** History write failures must not resend the response, must not cause an
  unhandled rejection, and must be logged. Request-history retention is approved as **7 days**
  (ADR-016) and implemented via an automated background retention pruning service and scheduler; history page size **50 default / 100 maximum** is approved and implemented (ADR-013). Entries
  can be lost after process termination or a database failure. Reconsider the no-queue approach
  only if reliability needs or observed usage justify durable processing.
- **Update (2026-11-17):** Best-effort asynchronous request history recording is implemented in `apps/api/src/history/` (`history.service.ts`, `history.types.ts`) and integrated into `apps/api/src/mock/mock.router.ts`.
  - High-resolution monotonic timing (`process.hrtime.bigint()`) and dual response completion listeners (`res.once("finish")`, `res.once("close")`) are registered immediately following successful quota admission, before scenario extraction or evaluation.
  - Dual listeners are guarded by a single-invocation boolean flag (`historyRecorded = true`), strictly preventing duplicate history records across normal response completion, socket closure, and premature client aborts.
  - Background database insertion is fire-and-forget: database write failures are caught with `.catch(...)` and logged to `console.error` without delaying, altering, or failing the HTTP response, and without generating unhandled promise rejections.
  - Privacy compliance: records metadata only (`projectId`, `endpointId`, `routeId`, `scenarioId`, `scenarioName`, `method`, `path`, `statusCode`, `durationMs`, `delayMs`, `matched`, `failureType`, `createdAt`). Never records request or response bodies, query strings, headers, cookies, or API keys. Path sanitization (`sanitizeHistoryPath`) strips query strings and fragments.
  - Status capture: captures `statusCode: null` for connection resets and premature client disconnects occurring before headers are sent. Captures `statusCode: 500, matched: false` for missing-scenario invariant violations.
  - Verified with 19 tests (6 unit tests in `history.test.ts`, 5 PostgreSQL integration tests in `history.integration.test.ts`, and 8 integration tests in Suite 12 of `mock.integration.test.ts`).
- **Update (2026-11-17):** Authenticated request-history retrieval endpoint is implemented in `apps/api/src/history/` (`history.service.ts`, `history.types.ts`, `history.schema.ts`, `history.router.ts`) and mounted at `GET /api/projects/:projectId/endpoints/:endpointId/history` in `apps/api/src/app.ts`.
  - Enforces Better Auth session authentication (`requireAuth(auth)`).
  - Verifies endpoint ownership and parent project membership in a single join query (`endpoints` INNER JOIN `projects` where `endpoints.id = endpointId AND endpoints.projectId = projectId AND projects.ownerId = userId`).
  - Returns identical generic HTTP 404 (`{ error: "Not Found", message: "Project not found" }` initially; updated to `"Resource not found"` in `c43bfc2`) for nonexistent, foreign-owned, and cross-project mismatched endpoints, leaking no resource existence data.
  - Strict query validation via `historyQuerySchema` (`z.strictObject`): validates `limit` (default 50, maximum 100), `offset` (default 0), and 5 optional filters (`routeId`, `scenarioId`, `statusCode` 100–599, `httpMethod`, `failureType`), strictly rejecting unknown query parameters, blank/whitespace-only numeric query parameters (`3b7af8c`), and invalid formats with HTTP 400.
  - Explicit projection of the 14 approved metadata fields; never exposes request/response bodies, query strings, headers, cookies, or secrets.
  - Stable deterministic tie-breaking: `ORDER BY created_at DESC, id DESC`.
  - Pagination envelope: returns `{ history, pagination: { limit, offset, total, hasMore } }`. Identical filter conditions applied to both count and records queries.
  - Reuses existing compound index `(endpoint_id, created_at DESC)` on `request_history` without requiring new migrations.
  - Verified with 37 PostgreSQL integration tests in `apps/api/src/history/history.router.integration.test.ts`.
- **Update (2026-11-17):** Seven-day request-history retention cleanup service and scheduler are implemented in `apps/api/src/history/history.retention.ts` and integrated into server startup and graceful shutdown in `apps/api/src/server.ts` and `apps/api/src/shutdown.ts`.
  - **Cutoff Derivation:** Derives cutoff timestamp as UTC `now - 7 days` (604,800,000 ms; `calculateRetentionCutoff`). Records strictly older than this cutoff (`created_at < cutoff`) are purged.
  - **Bounded Batch Deletions:** Deletes stale records in bounded iterative batches (default `batchSize = 500`, default `maxBatches = 10` per run, capped at 5,000 rows per execution) via an `id IN (SELECT id ... LIMIT $2)` subquery. Uses the existing `request_history_created_at_idx` B-tree index on `(created_at)` from migration 0001; zero schema modifications or migrations required. Returns execution metadata (`deletedCount`, `batchesRun`, `hasMore`, `skipped`, `cutoffDate`).
  - **Transaction-Level Advisory Lock:** Runs bounded batch deletions inside a single PostgreSQL transaction (`db.transaction`) acquiring a transaction-level advisory lock via `SELECT pg_try_advisory_xact_lock(6001099688407487316::bigint)`. The lock is tied directly to the transaction's checked-out connection and automatically released by PostgreSQL on commit or rollback, completely eliminating leaked locks across connection pool queries. If another worker holds the lock, returns `{ skipped: true }` immediately without blocking.
  - **In-Process Scheduler:** Runs cleanup once 10 seconds after HTTP server starts (`initialDelayMs = 10,000`), then hourly (`intervalMs = 3,600,000`). Enforces local `isRunning` overlap guard. All timers use `.unref()` so background intervals do not keep the Node process alive artificially.
  - **Graceful Shutdown:** Extended `ShutdownDependencies` with `stopBackgroundJobs?: () => Promise<void> | void` and `drainPendingWork?: () => Promise<void>` (`34fcaae`, backed by `apps/api/src/history/history.tracker.ts`). Graceful shutdown invokes `retentionScheduler.stop()`, closes the HTTP server, drains all pending mock history writes, and then closes the database connection pool.
  - **Non-blocking & Safe:** Deletion runs completely decoupled from public mock serving. Failures are caught with `.catch(...)` and logged via `console.error` without throwing unhandled rejections or terminating the API server.
  - **Frontend dashboard view (2026-12-06):** Implemented `apps/web/src/components/endpoints/RequestHistorySection.tsx` and mounted it on the endpoint detail page. The read-only view requests 20 metadata-only records per page and supports loading, empty, error/retry, and previous/next pagination states. It handles endpoint/project changes and stale request cancellation. Verified with 7 dedicated component tests, the full frontend suite (33 files, 377 tests), frontend typecheck, and production build. This is local verification; the change is committed in `c1b5dc9` and is not deployed.
  - **Related frontend Request Tester UI:** Implemented on `/tester` under ADR-022 (committed in `0611690` on top of `8fc92e6`); live multi-process integration remains unverified.
  - **Verified:** 18 tests (10 unit tests in `history.retention.test.ts` and 8 PostgreSQL integration tests in `history.retention.integration.test.ts`).

## ADR-008 — Proposed deployment targets and free-tier validation

- **Status:** Proposed — needs validation (partially validated; see Validation log)
- **Context:** A public portfolio demo must be as inexpensive as possible while remaining
  reliable enough to demonstrate.
- **Decision (proposed):** Frontend on Vercel, backend on Render, database on Neon.
- **Reasoning / trade-offs / findings:**
  - **Vercel Hobby:** fine for a personal, non-commercial portfolio demo; commercial use is
    prohibited on Hobby.
  - **Render Free web service:** spins down after 15 minutes idle with ~1 minute cold start,
    which directly conflicts with the requirement that public mock URLs return predictable,
    timely responses. This is a significant limitation for a public demo.
  - **Render Free Postgres:** unsuitable as primary storage (expires after 30 days, 1 GB, no
    backups/pooling). Confirms Neon (not Render Postgres) as the database host.
  - **Neon Free:** scale-to-zero after 5 minutes adds cold-start latency to the first query;
    CU-hours and egress are bounded and can suspend compute.
- **Consequences / open questions:** Use free hosting during development and reassess backend
  hosting before the public portfolio launch. Do not add keep-alive infrastructure and do not
  switch providers silently. Confirm connection pooling and env-var configuration before
  deployment. Re-check vendor limits before launch. Services are deployed on Vercel, Render, and Neon (`/health` and `/ready` verified); backend hosting reassessment before final public launch remains open.
- **Documented free-tier limitations:**
  - **Render Free** may introduce substantial cold-start latency (~1 minute after 15 minutes
    idle).
  - **Neon scale-to-zero** may introduce database connection/query latency.
  - **Vercel Hobby** has non-commercial-use restrictions.
  - **Render Free PostgreSQL** is not suitable as a long-term database because it expires 30 days
    after creation.

## ADR-009 — Request history stores metadata only, never full bodies by default

- **Status:** Accepted
- **Context:** Request/response bodies and arbitrary query strings may contain PII, tokens, or
  secrets.
- **Decision:** Persist request metadata only (identifiers, timestamp, method, path, status,
  timing, configured delay, and match outcome). Do not persist complete request or response
  bodies or arbitrary query strings. If a scenario is deleted, retain its history with the
  scenario reference cleared and its name preserved when needed for display. Deleting an endpoint
  or project deletes associated history.
- **Reasoning / trade-offs:** Reduces privacy and security risk and storage cost while preserving
  useful metadata. Trade-off: less debugging detail, which is intentional.
- **Consequences:** The initial history and deletion semantics are recorded in ADR-015. Seven-day
  retention is approved (ADR-016); the enforcement mechanism and size limits remain unresolved
  and must be defined and enforced.
- **Update (2026-11-17):** Implemented in `apps/api/src/history/` (`history.service.ts`, `history.types.ts`) and integrated into `apps/api/src/mock/mock.router.ts`. The schema and service record only 14 metadata fields, using `sanitizeHistoryPath` to strip query strings and URL fragments. The database table (`request_history`) contains no columns for request bodies, response bodies, headers, cookies, or secrets, strictly enforcing privacy at both the application and database tiers. Verified in PostgreSQL integration tests.

## ADR-010 — Declarative responses only; no arbitrary JavaScript execution

- **Status:** Accepted
- **Context:** Executing user-supplied code for response generation is a severe security risk.
- **Decision:** Responses are declarative configuration (status, JSON body, headers, delay)
  only. No scripting.
- **Reasoning / trade-offs:** Eliminates a whole class of RCE risk. Trade-off: less expressive
  mocking, consistent with deferred "complex conditional rules" and "JavaScript templates."
- **Consequences:** Validation must reject malformed JSON and unsafe headers/sizes.

## ADR-011 — TypeScript across the stack

- **Status:** Proposed (strongly recommended)
- **Context:** Shared types and maintainability across frontend and backend.
- **Decision (proposed):** TypeScript everywhere, with strict checking and CI type checks.
- **Consequences / open questions:** Confirm whether any type sharing package is introduced; do
  not over-engineer build tooling.
- **Update (2026-11-19):** Continuous integration workflow authored in `.github/workflows/ci.yml` (Backend Completion Audit — Task 7) with parallel `api` and `web` jobs running Node.js 22. Enforces `npm run typecheck --workspace=@shadowapi/api` and `npm run typecheck --workspace=@shadowapi/web` on every push to `main`, pull request targeting `main`, and manual dispatch. API typecheck allocates `NODE_OPTIONS="--max-old-space-size=4096"` to prevent V8 GC out-of-memory crashes across large ASTs. Locally validated (remote execution on GitHub Actions unverified pending initial push).

## ADR-012 — Simple npm-workspace monorepo

- **Status:** Proposed
- **Context:** Frontend and backend are separate deployables but share the repository.
- **Decision (proposed):** A simple monorepo with root npm workspace configuration:
  `apps/web` for Next.js and `apps/api` for Express.
- **Reasoning / trade-offs:** Shared tooling and one place to run checks, without heavy build
  orchestration. Trade-off: some npm workspace configuration overhead.
- **Consequences / open questions:** No Turborepo or shared package unless later justified.
  Confirm workspace and script layout during Phase 1.

## ADR-013 — Resource limits and quotas

- **Status:** Accepted for revised limits (supersedes initial proposals)
- **Context:** Unbounded payload sizes, delays, scenario counts, and history storage are abuse
  and reliability risks. Initial 64 KiB, 5-second delay, and 10-scenario limits were proposals that
  have been updated by approved product requirements.
- **Decision:** Enforce these limits on the backend:
  - Maximum **20 scenarios per route**: exactly 1 default scenario and up to 19 conditional scenarios.
  - Maximum incoming request body: **1 MiB (1,048,576 bytes)** for supported JSON request bodies,
    enforced in the request stream (rejects with HTTP 413 without buffering oversized bodies).
  - Maximum configured JSON response body: **1 MiB (1,048,576 bytes)** of serialized JSON UTF-8 bytes.
  - Maximum artificial delay: **30,000 ms** (minimum 0 ms).
  - Maximum **20 conditions per scenario**.
  - **Condition value limits:**
    - Individual serialized condition value: maximum **64 KiB (65,536 bytes)** of serialized JSON UTF-8 bytes.
    - Aggregate serialized condition values: maximum **256 KiB (262,144 bytes)** across all conditions in a scenario.
    - Maximum condition nesting depth: **32**.
    - Maximum JSON nodes per condition value: **4,096**.
    - Bounded recursive, stack-safe inspection runs before any serialization is attempted, strictly rejecting non-finite numbers (`NaN`, `Infinity`), non-JSON-compatible types (functions, symbols, undefined, circular structures), and prototype pollution properties. Each condition value is inspected and serialized exactly once during validation.
  - **Response header limits:**
    - Maximum **50 response headers**.
    - Header name: maximum **256 bytes**, conforming to RFC 7230 token syntax (`^[a-zA-Z0-9!#$%&'*+\-.^_`|~]+$`). Duplicate header names (compared case-insensitively) are rejected.
    - Header value: maximum **8 KiB (8,192 bytes)**, matching the Node.js HTTP response character set (`^[\t\x20-\x7E\x80-\xFF]*$`).
    - Aggregate response headers: maximum **256 KiB (262,144 bytes)** for all header names and values combined.
  - **JSON parser limits and transport envelope:**
    - Standard management API endpoints enforce a **1 MiB (1,048,576 bytes)** JSON parser limit.
    - Scenario creation (`POST /api/projects/:projectId/endpoints/:endpointId/routes/:routeId/scenarios`) uses a dedicated route-scoped Express JSON parser with an **8 MiB (8,388,608 bytes)** limit.
    - *Transport limit clarification:* The 8 MiB parser limit is a transport-level envelope designed to accommodate worst-case JSON control-character escaping (e.g. byte values in headers expanding up to 6 characters, such as `\u0001`), along with scenario metadata and condition values. It is a transport limit, not a guarantee that every logically valid configuration fits within it (arbitrary JSON whitespace or padding in the raw request can still exceed 8 MiB and be rejected at the transport boundary).
  - Endpoint name: **3–50 characters**, validated by the backend.
  - Scenario name: **1–100 characters** (trimmed string), unique per route.
  - Request-history retention: **7 days** (approved in ADR-016).
  - History page size: **50 by default, 100 maximum** [APPROVED and implemented in `GET /api/projects/:projectId/endpoints/:endpointId/history`].
- **Reasoning / trade-offs:** 1 MiB accommodates modern REST API payloads while protecting server
  memory. Bounded 30,000 ms delay accommodates testing slow network conditions and client timeouts.
  Condition and header resource limits protect memory and CPU against unbounded recursive allocations,
  deep call stacks, and quadratic JSON stringification. The 8 MiB transport parser envelope ensures
  requests with escaped control characters can be transported safely without artificial payload truncation.
- **Consequences:** All limits are enforced server-side; frontend validation is insufficient.
  Concrete header count, header size, and condition value limits are accepted and verified.
  The 30-second delay must be validated against hosting provider timeouts (e.g. Render).
- **Implementation status (Scenario creation resource limits):** Implemented in Express schema validation
  (`apps/api/src/scenarios/scenarios.schema.ts`) and router configuration (`apps/api/src/scenarios/scenarios.router.ts`),
  and verified with 68 PostgreSQL integration tests (`apps/api/src/scenarios/scenarios.integration.test.ts`).

## ADR-014 — Initial hard-deletion semantics

- **Status:** Accepted
- **Context:** Deleting projects, endpoints, and scenarios must have predictable outcomes and
  must not leave orphaned records. Soft deletion has no approved recovery or audit requirement.
- **Decision:** Use hard deletion for the initial version; do not add soft-delete flags without an
  approved recovery or audit requirement.
  - Deleting a scenario removes it from future use. The default `success` scenario cannot be deleted,
    and a route must retain its default scenario. History for a deleted non-default scenario is
    retained, its scenario reference is cleared (`ON DELETE SET NULL`), and the scenario name is
    preserved when needed for display.
  - Deleting a route deletes its scenarios and conditions (`ON DELETE CASCADE`).
  - Deleting an endpoint deletes its routes, scenarios, API keys, associated request history, and
    endpoint usage records.
  - Deleting a project deletes its endpoints, routes, scenarios, API keys, associated request
    history, and usage records.
  - Every management deletion enforces ownership on the backend.
  - User deletion hard-deletes the authentication user and cascades through the user's owned
    projects, endpoints, routes, scenarios, API keys, and request history (ADR-016).
- **Reasoning / trade-offs:** The behavior is simple and avoids orphaned resources while
  preserving history for scenario-only deletion. Endpoint/project deletion is destructive and
  also removes related history.
- **Consequences:** Foreign-key actions or explicit transactional cleanup must implement these
  outcomes and be tested. See ADR-015 and ADR-016.
- **Implementation status (Account deletion):** Account deletion (`DELETE /api/account`) is implemented
  in Express (`apps/api/src/account/account.router.ts`) and verified in PostgreSQL integration tests
  (`apps/api/src/account/account.integration.test.ts`), confirming strict authentication enforcement via
  `requireAuth`, identity derivation exclusively from `req.user.id`, HTTP 204 No Content response with
  an empty body, automatic PostgreSQL foreign-key cascades across all 11 dependent tables (`auth.user`,
  `auth.account`, `auth.session`, `projects`, `endpoints`, `routes`, `scenarios`, `scenario_conditions`,
  `api_keys`, `endpoint_cors`, `usage_records`, `request_history`), immediate session invalidation,
  multi-user resource isolation, and client-supplied parameter immunity.
- **Implementation status (Project CRUD):** Project deletion (`DELETE /api/projects/:projectId`) is implemented
  in Express (`apps/api/src/projects/projects.router.ts`) and verified in PostgreSQL integration tests
  (`apps/api/src/projects/projects.integration.test.ts`), confirming atomic row deletion and automatic database
  cascades across all 8 dependent tables (`endpoints`, `routes`, `scenarios`, `scenario_conditions`, `api_keys`,
  `endpoint_cors`, `usage_records`, `request_history`) with HTTP 204 No Content response.
- **Implementation status (Endpoint deletion):** Endpoint deletion (`DELETE /api/projects/:projectId/endpoints/:endpointId`)
  is implemented in Express (`apps/api/src/endpoints/endpoints.router.ts`) and verified in PostgreSQL integration tests
  (`apps/api/src/endpoints/endpoints.integration.test.ts`), confirming atomic owner-scoped deletion, HTTP 204 No Content with
  empty body, masked generic HTTP 404s for nonexistent or foreign resources, and automatic database cascades across endpoint-owned
  routes, scenarios, scenario conditions, API keys, CORS configurations, and request history, while preserving sibling endpoints
  and project-level usage records.
- **Implementation status (Route deletion):** Route deletion (`DELETE /api/projects/:projectId/endpoints/:endpointId/routes/:routeId`)
  is implemented in Express (`apps/api/src/routes/routes.router.ts`) and verified in PostgreSQL integration tests
  (`apps/api/src/routes/routes.integration.test.ts`), confirming atomic owner-scoped deletion via an endpoint-owner subquery, HTTP 204 No Content with
  empty body, masked generic HTTP 404s for nonexistent or foreign resources, automatic database cascade deletion across child scenarios
  and scenario conditions (`ON DELETE CASCADE`), preservation of historical `request_history` records with `route_id` and `scenario_id` set to `NULL` (`ON DELETE SET NULL`),
  and preservation of sibling routes, sibling endpoints, and project usage records.
- **Implementation status (Scenario listing):** Scenario listing (`GET /api/projects/:projectId/endpoints/:endpointId/routes/:routeId/scenarios`)
  is implemented in Express (`apps/api/src/scenarios/scenarios.router.ts`) and verified in PostgreSQL integration tests
  (`apps/api/src/scenarios/scenarios.integration.test.ts`, 24 tests), confirming strict UUID parameter validation, 4-tier ownership verification
  across `routes → endpoints → projects`, masked generic HTTP 404s for nonexistent or foreign resources, HTTP 200 response returning
  `{ "scenarios": [...] }`, exact 12-field scenario projection and 7-field condition projection, a 3-query batch strategy avoiding N+1 queries
  and wire-amplification of large response bodies, deterministic scenario ordering (`isDefault DESC, priority DESC NULLS LAST, createdAt ASC, id ASC`),
  deterministic condition ordering (`createdAt ASC, id ASC`), empty collection handling (`{ "scenarios": [] }`), and preservation of PostgreSQL
  JSONB types and JSON-null vs SQL-NULL semantics.

---

## ADR-015 — Approved initial data-model decisions

- **Status:** Accepted for the initial product model; updated by ADR-018, ADR-019, ADR-020, and ADR-021.
- **Context:** The initial product needs user-owned mock configuration, public routing, named
  response scenarios, and privacy-conscious request history. These choices must be documented
  before selecting ORM schemas or writing migrations.
- **Decision:** The initial resource hierarchy is `projects` → `endpoints` → `routes` → `scenarios` → `scenario_conditions`,
  with associated API keys, request-history records, and usage/quota records. Users own projects;
  projects contain endpoints; endpoints contain routes; routes contain scenarios; scenarios contain
  conditions. Request history records metadata only.
- **Project identity:** `projects.id` is the internal project UUID primary key. Public identifiers
  are lookup keys, never proof of authorization. Enforce ownership in the backend for every management
  operation; resource IDs supplied by a client are not authorization credentials.
- **Endpoint identity & routing:** `endpoints.id` is the internal endpoint UUID primary key.
  `endpoints.public_id` is the stable, unpredictable public routing identifier generated by the
  backend and used for incoming mock requests (`/mock/<endpoint-public-id>/<path>`). Paths are
  case-sensitive, normalized, and decoded segment by segment (see ADR-019). New endpoints begin with
  zero routes.
- **Route & scenario hierarchy:**
  - Routes belong to endpoints (`routes.endpoint_id REFERENCES endpoints(id) ON DELETE CASCADE`).
  - Scenarios belong to routes (`scenarios.route_id REFERENCES routes(id) ON DELETE CASCADE`).
    Scenarios do not have an `endpoint_id` ownership column.
  - Scenario conditions belong to scenarios (`scenario_conditions.scenario_id REFERENCES scenarios(id) ON DELETE CASCADE`).
  - Request history references `scenarios.id` (`ON DELETE SET NULL`) while preserving `scenario_name` directly in history.
- **Scenarios per route:** Up to 20 scenarios per route (exactly 1 default + up to 19 conditional).
  Names are unique within a route. Reserve `success` as the default scenario name. Creating a route
  and its required `success` scenario occurs atomically in one database transaction. The default
  scenario's response configuration can be edited, but it cannot be renamed or deleted. A route
  must retain its default scenario. Conditional scenarios require at least one condition.
- **Database integrity and locking protocol:**
  - A partial unique index on `(route_id)` `WHERE is_default = true` enforces at most one default scenario per route at the database level.
  - Cross-row counting invariants (exactly 1 default scenario per route, and the 20-scenario cap per route) cannot be enforced by simple PostgreSQL foreign keys or single-row `CHECK` constraints; they require transactional application-level enforcement following a unified locking protocol:
    - Route creation and default scenario creation occur in one transaction.
    - Default scenarios cannot be independently deleted; a route must always retain its default scenario.
    - Scenario creation and deletion must acquire a row-level lock on the parent route (`SELECT id FROM routes WHERE id = $1 FOR UPDATE`) before checking or changing scenario counts (maximum 20 per route).
    - Condition creation and deletion must acquire a row-level lock on the parent scenario (`SELECT id FROM scenarios WHERE id = $1 FOR UPDATE`) before checking or changing condition counts (maximum 20 per scenario).
    - Every code path affecting these limits must follow this same locking protocol.
    - Route deletion and scenario deletion safely interact with concurrent child creation: parent row locks serialize operations; once deletion commits, concurrent child creation attempts see 0 parent rows and abort with HTTP 404 rather than violating constraints.
- **Request history:** Store metadata only, not complete request or response bodies, and do not
  store arbitrary query strings, session cookies, or raw API keys. When a scenario is deleted, retain
  its history, set the scenario foreign key to NULL (`ON DELETE SET NULL`), and preserve the scenario
  name for display. Deleting an endpoint or project deletes associated routes, scenarios, and history.
- **Deletion:** Use hard deletion initially. User deletion cascades through the user's owned application
  data (ADR-016).
- **Consequences / unresolved decisions:** Authentication persistence is recorded in ADR-016: Better Auth
  is self-hosted in Express, shares one PostgreSQL database, owns the `auth` schema, and owns `auth.user`;
  the application owns the `public` schema. Seven-day request-history retention is approved in ADR-016.
  Path normalization and method handling are accepted in ADR-019. Scenario evaluation rules and 20-scenario
  limit per route are accepted in ADR-018. Scenario-name character validation rules and exact header limits
  are accepted and implemented in ADR-013 and ADR-018. PostgreSQL/Drizzle connection details retain the status in ADR-003.
- **Update (2026-11-12 / 2026-11-13):** Endpoint creation (`POST /api/projects/:projectId/endpoints`),
  endpoint listing (`GET /api/projects/:projectId/endpoints`), individual endpoint retrieval
  (`GET /api/projects/:projectId/endpoints/:endpointId`), and endpoint updating
  (`PATCH /api/projects/:projectId/endpoints/:endpointId`) are implemented with strict ownership enforcement. Endpoint creation
  uses transactional row locking (`FOR KEY SHARE` on `projects`), server-generated unpredictable public IDs (`ep_` followed
  by 16 random bytes in Base64URL), and bounded collision retries (maximum 3 attempts on `endpoints_public_id_unique` SQLSTATE `23505`),
  with project-deletion concurrency verified using observable PostgreSQL lock waits (`pg_stat_activity`, `pg_blocking_pids`).
  Endpoint listing scopes queries strictly to `projectId`, projects the seven required fields, and orders deterministically
  by `createdAt DESC`, then `id DESC`. Endpoint retrieval joins `endpoints` and `projects` scoped by endpoint ID, project ID,
  and owner ID, masking nonexistent or foreign-owned resources with generic 404s and projecting the seven required fields.
  Endpoint updating validates UUID parameters, requires at least one supported field (`name` or `isEnabled`), updates atomically
  with an owner subquery, and advances `updatedAt`.
- **Update (2026-11-13):** Endpoint deletion (`DELETE /api/projects/:projectId/endpoints/:endpointId`) is implemented with
  atomic owner-scoped deletion. Validates both `:projectId` and `:endpointId` as UUIDs, enforces ownership via subquery
  (`projects.id = projectId AND projects.ownerId = userId`), returns HTTP 204 No Content with empty body on success, masks
  nonexistent or unauthorized resources with generic HTTP 404s, and relies on PostgreSQL `ON DELETE CASCADE` to remove routes,
  scenarios, scenario conditions, API keys, CORS configurations, and request history while preserving sibling endpoints and
  project-level usage records.

---

## ADR-016 — Self-hosted Better Auth persistence in one PostgreSQL database

- **Status:** Accepted for the architecture. Implementation requirements and recommendations are
  labeled separately below and remain unverified; this ADR does not claim they are implemented.
- **Context:** ADR-004 selected Better Auth as the preferred authentication library but left the
  persistence architecture open. The product needs one database, real foreign keys between
  application and authentication data, clear schema ownership, and a migration workflow that can
  be reviewed. Neon Managed Better Auth is a managed service with a documented limitation: it
  does not currently support standalone frontend and backend deployments. A second database would
  prevent a database-enforced user-to-project relationship and add a second migration history,
  connection pool, backup, and failure mode.
- **Decision:**
  - **Hosting:** Self-host Better Auth inside the Express API. The same-origin proxy boundary is
    a separate, accepted decision in ADR-004.
  - **Database:** Use one PostgreSQL database for authentication and application data. Do not add
    a separate authentication database or an external identity service.
  - **Schema ownership:** Better Auth owns the `auth` schema and the tables it generates. The
    expected tables include `user`, `session`, `account`, and `verification`; the exact generated
    set remains subject to verification. ShadowAPI owns the `public` schema. Authentication tables
    are not application tables and must not be hand-maintained outside the reviewed
    schema-generation process. The `auth` schema itself is created by the first reviewed Drizzle
    migration, not by Better Auth's CLI.
  - **Authentication user IDs:** Use UUIDs for `auth.user.id`. The intended implementation is
    Better Auth's UUID ID-generation mode. This is subject to generated-schema verification: the
    exact configuration, generated column, and default must be inspected before the first
    migration is accepted. If UUID generation cannot produce a workable primary key in the chosen
    Better Auth/Drizzle versions, reverting to Better Auth's default string IDs requires an
    explicit decision update rather than an undocumented fallback.
  - **Application foreign key:** `public.projects.owner_id` is a non-null UUID referencing
    `auth.user.id` with `ON DELETE CASCADE`. Ownership is still enforced by the backend for every
    management operation; a foreign key proves data integrity, not authorization.
  - **Account deletion:** Deleting an authentication user hard-deletes the user and cascades
    through that user's projects, endpoints, scenarios, and request history. This is the approved
    initial data-deletion policy; it does not add soft deletion or an audit-retention exception.
    Sessions and linked authentication accounts are invalidated immediately with the user, verified
    in PostgreSQL integration tests (`apps/api/src/account/account.integration.test.ts`).
  - **Session validation:** Do not enable Better Auth session cookie caching initially. Validate
    sessions against PostgreSQL so deletion and revocation are not delayed by cookie caching.
    Enabling cookie caching later requires a decision about the acceptable revocation delay.
  - **Migrations:** Drizzle Kit is the only migration workflow. Better Auth's CLI must not apply
    or own migrations. Drizzle Kit generates SQL migrations for both schemas, and only reviewed
    SQL is applied. Do not use `auth migrate` or `drizzle-kit push`. The exact schema-generation
    and migration commands are implementation requirements below.
  - **Migration separation:** Generate two migrations. The first contains only the Better Auth
    tables in the `auth` schema, including the reviewed `create schema if not exists "auth"`. The
    second adds the `public` application tables and the cross-schema foreign keys. This keeps each
    migration independently reviewable and avoids depending on Drizzle Kit's ordering of
    cross-schema dependencies in a single snapshot.
  - **Schema consistency check:** Better Auth's `check schema` command is permitted as a
    read-only consistency check. It must never apply migrations, and it does not replace applying
    reviewed SQL with Drizzle Kit.
  - **History retention:** Seven-day request-history retention is approved as a product decision.
    The deletion mechanism and in-process scheduler are implemented and verified in `apps/api/src/history/history.retention.ts`
    using bounded batch deletes (500 per batch, 10 max batches), transaction-level advisory locks, and the existing `created_at` index.
- **Implementation requirements and recommendations (not part of the architectural acceptance):**
  - Generate the authentication schema source with Better Auth's schema-generation CLI, commit it
    for review, then use `drizzle-kit generate` and apply only reviewed SQL with
    `drizzle-kit migrate`. Confirm the exact command syntax for the pinned versions.
  - Mount the Better Auth handler before body-parsing middleware, as documented by Better Auth;
    confirm this in the integration test.
  - Drizzle Kit's migration journal is the only migration history; Better Auth's CLI must not
    apply or track migrations. This is an implementation requirement, not an additional
    architectural decision. Confirm the exact journal behavior.
  - Prefer a direct, non-pooled connection for schema migrations. This is a recommendation only:
    the migration connection strategy remains unresolved in ADR-003 and must be verified.
  - Pin compatible stable versions of Better Auth, its Drizzle adapter, Drizzle ORM, and Drizzle
    Kit. The approved pins are `better-auth@1.7.15` and `@better-auth/drizzle-adapter@1.7.15`.
    Since 1.7 the Drizzle adapter is a separate package; `better-auth/adapters/drizzle` is not
    used. Beta and release-candidate versions require separate approval.
  - Configure the Drizzle adapter with `provider: "pg"`, `schemaName: "auth"`,
    `advanced.database.generateId: "uuid"`, and the generated schema object. Regenerate the schema
    source after any change to these options and review the diff before migrating.
  - Prefer timezone-aware timestamp columns for authentication expiry and session data. Verify
    compatibility with the generated schema and the Drizzle adapter before accepting the first
    migration; the generated columns are the baseline, and any deviation must be recorded here.
  - Schema entry point exports: The final Drizzle schema entry point (`apps/api/src/db/schema.ts`)
    must export both the existing Better Auth tables in the `auth` schema and the new application
    tables in the `public` schema. Do not remove or replace existing authentication schema exports.
  - Google OAuth is optional. Configure the provider only when both `GOOGLE_CLIENT_ID` and
    `GOOGLE_CLIENT_SECRET` are present; a single present credential is a configuration error that
    must fail startup validation rather than silently disabling the provider.
- **Reasoning / trade-offs:** One database gives transactional account deletion, cross-schema
  foreign keys, one backup/restore boundary, and one local development dependency. It also keeps
  authentication inside the existing Express process and preserves the learning value of owning
  the schema and migration review. The trade-off is coupling: a Better Auth upgrade can change the
  generated `auth` schema, so version upgrades and regenerated schemas must be reviewed and
  migrated deliberately. A separate authentication database was rejected because it removes
  database-enforced user ownership and adds operational complexity without a current requirement.
  Neon Managed Better Auth was rejected for this architecture because it is consumed through a
  Next.js server SDK and does not currently support a separate Express backend deployment; using
  it would require an undocumented custom trust bridge.
- **Implementation verification (Phase 1 & Phase 2 milestones):**
  - **Schema and tables:** `apps/api/src/db/auth-schema.ts` defines `user`, `session`, `account`, and
    `verification` inside `pgSchema("auth")`. Re-exported via `apps/api/src/db/schema.ts`.
  - **Generator compatibility resolution:** The Better Auth adapter generator
    (`@better-auth/drizzle-adapter@1.7.15`) hardcodes `defineRelationsPart`, which is unexported in
    `drizzle-orm@0.45.4`. The schema was authored using standard Drizzle 0.x `relations()`
    (`userRelations`, `sessionRelations`, `accountRelations`), which `@better-auth/drizzle-adapter`
    fully supports via `db._.schema`.
  - **UUID primary keys:** All four tables use UUID primary keys with default
    ``sql`pg_catalog.gen_random_uuid()` ``.
  - **Timezone-aware timestamps:** All timestamp columns use `{ withTimezone: true }` (`timestamptz`),
    verified compatible with Better Auth's schema validation check.
  - **Foreign keys and indexes:** Cascade deletion (`ON DELETE cascade`) on `session.user_id` and
    `account.user_id`, unique constraints on `user.email` and `session.token`, and indexes on
    `session.user_id`, `account.user_id`, and `verification.identifier` were confirmed in migration
    `0000_wide_enchantress.sql`.
  - **First migration applied:** Migration `0000_wide_enchantress.sql` was reviewed and applied to
    `shadowapi_dev` via `drizzle-kit migrate`.
  - **Auth factory:** `apps/api/src/auth/auth.ts` implements `createAuth(db, config)` with dependency
    injection, Drizzle adapter in `auth` schema, lazy Google OAuth provider registration, and UUID
    generation without performing database I/O at instantiation.
  - **Express mounting:** `createApp` in `apps/api/src/app.ts` mounts Better Auth on `/api/auth/*splat`
    ahead of body parsers via `toNodeHandler(options.auth)`.
  - **Session middleware:** `requireAuth` in `apps/api/src/auth/middleware.ts` validates sessions
    against `auth.api.getSession`, attaching `req.user` and `req.session` or returning HTTP 401.
  - **PostgreSQL integration tests:** `apps/api/src/auth/auth.integration.test.ts` (13 tests) verifies
    registration, automatic session issuance, persistence in PostgreSQL, separate sign-in, session
    retrieval, protected route enforcement, and sign-out invalidation.
  - **Second migration applied:** Migration `0001_loving_harry_osborn.sql` was reviewed and applied to
    `shadowapi_dev` via `drizzle-kit migrate`. It implements all nine application tables in the `public`
    schema (`projects`, `endpoints`, `routes`, `scenarios`, `scenario_conditions`, `api_keys`,
    `endpoint_cors`, `usage_records`, `request_history`) and the cross-schema foreign key referencing
    `auth.user.id` (`ON DELETE cascade`). All 9 tables, 12 foreign keys, unique constraints, partial unique
    index (`scenarios_route_default_idx`), 17 check constraints, and 11 supporting indexes were confirmed in
    PostgreSQL.
  - **Unverified items remaining:** Google OAuth callback execution, client IP handling and rate
    limiting behind the proxy, and live deployment.
  - **Account deletion cascade verification:** Verified via `apps/api/src/account/account.integration.test.ts`
    (8 integration tests), confirming atomic deletion of `auth.user` cascades across all 11 user-dependent
    tables (`auth.account`, `auth.session`, `projects`, `endpoints`, `routes`, `scenarios`,
    `scenario_conditions`, `api_keys`, `endpoint_cors`, `usage_records`, `request_history`) and invalidates
    active sessions immediately.
- **Consequences / pending verification:**
  - Confirm the generated `auth` schema uses `pgSchema("auth")` and creates the schema, tables,
    indexes, and foreign keys expected by Better Auth (verified on `shadowapi_dev`).
  - Confirm `auth.user.id` is a PostgreSQL UUID with an appropriate default (verified:
    `pg_catalog.gen_random_uuid()`), and confirm how Better Auth returns that ID at its API boundary.
  - Confirm Better Auth's generated session and account relationships to `auth.user` (verified:
    cascades on delete in migration), and verify that user deletion invalidates sessions rather than
    leaving usable rows behind.
  - Confirm Drizzle Kit generates a valid cross-schema foreign key and orders schema/table
    creation correctly on a freshly created test database when migration step 2 (`public`) is added
    (verified on `shadowapi_dev`).
  - Confirm the application role has the privileges required for `auth` schema access and
    foreign-key checks.
  - Confirm the recommended direct migration connection and Drizzle Kit journal behavior.
  - Install the approved pins (`better-auth@1.7.15`, `@better-auth/drizzle-adapter@1.7.15`) and
    confirm they install and stay compatible with the installed `drizzle-orm` and `drizzle-kit`.
    The `auth` schema namespace support and UUID behavior are version-sensitive.
  - Account deletion remains a separate future task. Verify the flow end to end, including
    OAuth-only users who have no password, when that task is implemented.
  - Client IP handling and rate limiting behind the same-origin proxy are undecided. Express sees
    the Next.js proxy's address, so recorded session IPs and Better Auth's per-IP rate limiting
    are coarse until a trusted client-IP strategy is approved.
  - Seven-day request-history retention deletion mechanism, index usage, and execution schedule are
    designed, implemented, and verified in `apps/api/src/history/history.retention.ts`.
  - Implement Google OAuth, cookie, trusted-origin, and handler-ordering details separately
    behind ADR-004's forwarding route. That route exists, but this ADR does not verify it or any
    authentication flow.
  - No application code, dependency, schema, or migration is implied by this decision. Those
    require a separate implementation task and verification.

## ADR-017 — Node.js >= 22.9 as the runtime baseline

- **Status:** Accepted (tooling constraint; not a product decision)
- **Context:** The API needs to read the root `.env` file in development, tests, and the built
  server without adding a runtime dependency or silently ignoring a missing file.
- **Decision:** Require Node.js >= 22.9, declared in the root `package.json` `engines`, and load
  environment files with Node's built-in `--env-file-if-exists`. Do not add `dotenv`.
  `--env-file-if-exists` was introduced in Node 22.9; earlier versions only have `--env-file`,
  which fails when the file is absent.
- **Reasoning / trade-offs:** No extra dependency, no loader code, and existing shell variables
  still take precedence. Trade-off: Node 20 and earlier are unsupported, so local machines and
  deployment runtimes must be on Node >= 22.9.
- **Consequences:** The requirement is documented in `README.md`; changing it requires revisiting
  the environment-loading mechanism, not just the `engines` field. Build and typecheck commands
  do not use environment files.

---

## ADR-018 — Scenario selection, conditional rules, priority evaluation, and comparison semantics

- **Status:** Accepted
- **Context:** Callers need sophisticated, predictable scenario matching based on request attributes
  without resorting to arbitrary code execution.
- **Decision:**
  - **Scenario count:** Maximum **20 scenarios per route**: exactly 1 default scenario and up to 19
    conditional scenarios. The default scenario has no priority and is retained by every route.
    Scenario names must be unique within a route.
  - **Database integrity and locking protocol:**
    - At most one default scenario per route is enforced at the database level by a partial unique index on `(route_id)` `WHERE is_default = true`.
    - Exactly one default scenario per route and the 20-scenario cap cannot be enforced by ordinary foreign keys or simple single-row `CHECK` constraints (which cannot check aggregate counts across multiple rows). They require additional transactional application-level enforcement following a unified locking protocol:
      - Route creation and default scenario creation occur atomically in one transaction.
      - Default scenarios cannot be independently deleted; a route must retain its default scenario.
      - Scenario creation/deletion must acquire a row-level lock on the parent route (`SELECT id FROM routes WHERE id = $1 FOR UPDATE`) before checking or changing scenario counts (maximum 20 per route).
      - Condition creation/deletion must acquire a row-level lock on the parent scenario (`SELECT id FROM scenarios WHERE id = $1 FOR UPDATE`) before checking or changing condition counts (maximum 20 per scenario).
      - Every code path affecting these limits must follow this same locking protocol.
      - Route deletion and scenario deletion safely interact with concurrent child creation: acquiring parent row locks serializes operations; once deletion commits, concurrent child creation attempts see 0 parent rows and abort with HTTP 404 rather than violating constraints.
  - **Scenario selection:** Evaluate conditional scenarios against incoming request attributes for the matched route. All
    conditions in a scenario must match (**AND logic**). The highest-priority matching scenario wins.
    If no conditional scenario matches, the default scenario is returned.
  - **Priority:** Integer between 1 and 1000 (higher number = higher priority). Equal priorities are
    permitted only when conditions are demonstrably non-overlapping. Ambiguous equal-priority overlaps
    are rejected when detectable.
  - **Conditions:** Maximum 20 conditions per scenario. Supported sources: query parameters, JSON request
    body properties, request headers, and decoded path parameter values. Supported operators: `equals`,
    `not_equals`, `exists`, `not_exists`. No nested or OR condition groups in the initial release.
  - **Comparison semantics:** Equality is strict and type-aware (e.g. number `25` !== string `"25"`).
    Query parameter values are strings; repeated query parameters are arrays (for `equals`, matches if
    any item equals; for `not_equals`, matches only if no item equals). `exists` checks presence;
    `not_exists` checks absence. Missing properties differ from explicit `null`. Header names are
    normalized to lowercase; header values are case-sensitive strings. Path parameters are decoded
    prior to comparison.
- **Reasoning / trade-offs:** Declarative, reproducible, and secure matching without user scripting.
  Trade-off: complex boolean expressions (OR logic) require configuring separate scenarios with
  distinct priorities.
- **Consequences:** The evaluation engine must inspect streaming/parsed request data safely and
  execute comparisons strictly according to these types.
- **Update (2026-11-14):** Scenario listing is implemented (`GET /api/projects/:projectId/endpoints/:endpointId/routes/:routeId/scenarios`)
  in a dedicated module (`apps/api/src/scenarios/`) and verified with 24 PostgreSQL integration tests. Path parameters `:projectId`,
  `:endpointId`, and `:routeId` are validated as UUIDs (`scenarioParamsSchema`). Complete parent-child resource ownership is verified across
  `routes → endpoints → projects` scoped by `routes.id = routeId AND routes.endpointId = endpointId AND endpoints.projectId = projectId AND projects.ownerId = userId`,
  returning generic HTTP 404 (`Project not found`) for missing, foreign, or mismatched resources. The implementation uses a three-query batch
  strategy (route verification, scenario retrieval, condition retrieval) to prevent N+1 queries and avoid wire-amplification of large response
  bodies. Results return HTTP 200 with `{ "scenarios": [...] }` (or `{ "scenarios": [] }` for empty collections), projecting exactly 12 scenario
  fields and a `conditions` array of 7-field condition objects. Ordering is deterministic: scenarios are ordered by `isDefault DESC`,
  `priority DESC NULLS LAST`, `createdAt ASC`, and `id ASC`; conditions are ordered by `createdAt ASC` and `id ASC`. The query executes
  read-only without row locks or transactions.
- **Update (2026-11-14):** Scenario creation is implemented (`POST /api/projects/:projectId/endpoints/:endpointId/routes/:routeId/scenarios`)
  in the dedicated module (`apps/api/src/scenarios/`) and verified with 68 PostgreSQL integration tests (bringing the scenarios test suite to 92 tests).
  Path parameters `:projectId`, `:endpointId`, and `:routeId` are validated as UUIDs (`scenarioParamsSchema`).
  Complete parent-child resource ownership is verified across `routes → endpoints → projects` scoped by
  `routes.id = routeId AND routes.endpointId = endpointId AND endpoints.projectId = projectId AND projects.ownerId = userId`,
  returning generic HTTP 404 (`Project not found`) for missing, foreign, or mismatched resources.
  The creation executes within a single database transaction acquiring a row-level lock on the parent route (`FOR UPDATE OF routes`),
  which serializes concurrent scenario additions, eliminates race conditions, and strictly enforces the maximum limit of 20 scenarios per route
  (1 default + up to 19 conditional). The scenario and its accompanying conditions (1–20 conditions, evaluated with AND logic) are inserted
  atomically within the same transaction; any validation or constraint error rolls back the transaction completely with zero orphan rows.
  Scenario names must be unique within a route; duplicate names violate `scenarios_route_name_unique` and return HTTP 409 Conflict.
  The endpoint strictly enforces all approved resource limits (64 KiB individual condition value, 256 KiB aggregate condition values,
  max depth 32, max 4,096 nodes, 50 headers, 256 B header name, 8 KiB header value, 256 KiB aggregate headers, 1 MiB response body,
  and an 8 MiB route-scoped raw request JSON transport limit). Successful creation returns HTTP 201 Created with `{ "scenario": { ... } }`,
  projecting 12 scenario fields and an array of 7-field condition objects.
- **Update (2026-11-16):** Scenario retrieval is implemented (`GET /api/projects/:projectId/endpoints/:endpointId/routes/:routeId/scenarios/:scenarioId`)
  in the dedicated module (`apps/api/src/scenarios/`) and verified with 25 PostgreSQL integration tests (bringing the scenarios test suite to 117 tests).
  Path parameters `:projectId`, `:endpointId`, `:routeId`, and `:scenarioId` are validated as UUIDs (`singleScenarioParamsSchema`).
  Complete parent-child resource ownership is verified across `scenarios → routes → endpoints → projects` scoped by
  `scenarios.id = scenarioId AND scenarios.routeId = routeId AND routes.endpointId = endpointId AND endpoints.projectId = projectId AND projects.ownerId = userId`,
  returning generic HTTP 404 (`Project not found`) for missing, foreign, or mismatched resources.
  The retrieval executes within a single read-only transaction with repeatable-read isolation (`isolationLevel: "repeatable read", accessMode: "read only"`).
  Query 1 retrieves the scenario through the ownership join, and query 2 retrieves its conditions, guaranteeing a consistent point-in-time
  database snapshot without acquiring row locks. Successful retrieval returns HTTP 200 with `{ "scenario": { ... } }`, projecting exactly 12 scenario
  fields and a `conditions` array of 7-field condition objects. Conditions are deterministically ordered by `createdAt ASC` and `id ASC` (tie-breaking).
  Condition values preserve strict JSON scalar types and distinguish SQL `NULL` from JSON `null`.
- **Update (2026-11-16):** Scenario updating is implemented (`PATCH /api/projects/:projectId/endpoints/:endpointId/routes/:routeId/scenarios/:scenarioId`)
  in the dedicated module (`apps/api/src/scenarios/`) and verified with 32 integration tests and 32 schema unit tests (bringing the scenarios test suite to 181 tests).
  Path parameters `:projectId`, `:endpointId`, `:routeId`, and `:scenarioId` are validated as UUIDs (`singleScenarioParamsSchema`).
  The partial update payload is validated by `updateScenarioSchema`, which strictly rejects empty payloads, unrecognized properties,
  server-managed fields (`id`, `routeId`, `isDefault`, `createdAt`, `updatedAt`), and explicit `null` on non-nullable fields.
  Execution occurs within a single database transaction verifying complete parent-child resource ownership across `scenarios → routes → endpoints → projects`
  scoped by `scenarios.id = scenarioId AND scenarios.routeId = routeId AND routes.endpointId = endpointId AND endpoints.projectId = projectId AND projects.ownerId = userId`,
  while acquiring an exclusive pessimistic row lock on the target scenario (`FOR UPDATE OF scenarios`).
  Missing, foreign, or mismatched resources return the generic HTTP 404 response (`Project not found`), completely preventing resource existence leakage.
  Post-lock effective-state validation enforces that default scenarios cannot have their `priority` or `conditions` updated (HTTP 400),
  and verifies that effective status codes 204, 205, and 304 cannot have a non-null response body (HTTP 400).
  Scalar field updates preserve omitted fields and advance `updatedAt` monotonically using `GREATEST(clock_timestamp(), scenarios.updated_at + interval '1 millisecond')`.
  If `conditions` is provided, existing conditions are deleted and replacement conditions (1–20 conditions, individual/aggregate limits up to 256 KiB)
  are inserted atomically within the transaction, storing SQL `NULL` for `exists`/`not_exists` and `'null'::jsonb` for `equals`/`not_equals` with `null`.
  If `conditions` is omitted, existing conditions are preserved intact. Scenario renames that conflict with another scenario on the same route return HTTP 409 Conflict.
  Successful updates return HTTP 200 with `{ "scenario": { ... } }`, projecting a 13-key scenario object (12 scenario fields plus the conditions array).
- **Update (2026-11-16):** Scenario deletion is implemented (`DELETE /api/projects/:projectId/endpoints/:endpointId/routes/:routeId/scenarios/:scenarioId`)
  in the dedicated module (`apps/api/src/scenarios/`) and verified with 25 PostgreSQL integration tests (bringing the scenarios test suite to 206 tests: 174 integration tests + 32 schema unit tests; committed in `0c6cdec`, not deployed).
  Path parameters `:projectId`, `:endpointId`, `:routeId`, and `:scenarioId` are validated as UUIDs (`singleScenarioParamsSchema`).
  Complete 4-tier resource ownership is verified across `routes → endpoints → projects` (`projects.ownerId = userId`), returning generic
  HTTP 404 (`Project not found`) for missing, foreign-owned, or mismatched resources, leaking no resource existence details.
  Execution occurs within a single database transaction adhering to ADR-015's canonical parent-first locking sequence: first locking the parent route
  (`FOR UPDATE OF routes`), then verifying scenario membership and acquiring an exclusive row lock on the target scenario (`FOR UPDATE OF scenarios`).
  Route locking serializes concurrent scenario additions on the route; scenario locking serializes concurrent updates and deletions on the scenario.
  Default scenarios are strictly protected from deletion; attempting to delete the default scenario aborts the transaction and returns HTTP 400 Bad Request
  with `"Default scenario cannot be deleted"`. Conditional scenarios are deleted atomically, returning HTTP 204 No Content with an empty response body.
  Associated scenario conditions are deleted automatically via PostgreSQL foreign-key cascade (`ON DELETE CASCADE`). Audit records in `request_history`
  are preserved with `scenario_id` set to SQL `NULL` via `ON DELETE SET NULL`, while `scenario_name` and all audit metadata remain intact.
  Sibling scenarios and routes remain unaffected. Subsequent deletion attempts return the generic HTTP 404 response.
- **Update (2026-11-16):** Scenario condition editing is confirmed as fully supported via atomic condition collection replacement on `PATCH /api/projects/:projectId/endpoints/:endpointId/routes/:routeId/scenarios/:scenarioId`. Conditions are modeled as an integral part of the scenario aggregate rather than independent resources; individual condition CRUD endpoints are not currently required. When `conditions` is provided in the update payload, existing conditions are deleted and replacement conditions (1–20 conditions, individual values up to 64 KiB, aggregate values up to 256 KiB) are inserted atomically within the locked scenario transaction, assigning fresh UUIDs. Omitted conditions preserve the existing collection intact, and condition updates on default scenarios are rejected (HTTP 400). A focused PostgreSQL integration test verifies that updating exclusively the conditions array replaces the condition collection atomically, preserves all scalar scenario fields, advances `updatedAt` strictly monotonically, and assigns new condition IDs (bringing the scenario integration test suite to 175 tests, and the scenario suite to 207 tests total: 175 integration + 32 schema unit).
- **Update (2026-11-17):** Conditional scenario evaluation is implemented (`apps/api/src/mock/mock.evaluator.ts`, `apps/api/src/mock/mock.router.ts`) and verified with 43 evaluator unit tests (`mock.evaluator.test.ts`) and 10 conditional scenario integration tests against PostgreSQL (`mock.integration.test.ts`), bringing the mock suite to 116 tests (43 unit + 73 integration).
  - **Pure Evaluator (`mock.evaluator.ts`):** Implements zero-dependency property resolution, condition evaluation, and candidate scenario selection:
    - Supported condition sources: request headers (case-insensitive header lookup), query parameters (string scalar, array membership for repeated keys), and JSON body properties (safe dot-notation own-property traversal via `Object.hasOwn`, strictly rejecting prototype pollution segments `__proto__`, `prototype`, and `constructor`).
    - Comparison operators: `equals`, `not_equals`, `exists`, `not_exists`. Scalar primitive comparisons only (objects and arrays do not match `equals`/`not_equals`). Missing properties differ from explicit JSON `null`.
    - Multiple conditions within a scenario use strict AND logic (all conditions must match).
    - Scenario priority: higher priority wins. Evaluated on an immutable copy of candidate scenarios sorted by `priority DESC`, with ties deterministically resolved by `createdAt ASC` (older wins), then `id ASC`.
    - Deferred `path_param` semantics: Initially accepted by the scenario schema while runtime matching remained unimplemented; newly submitted `path_param` conditions are now rejected at API and MCP validation boundaries, while legacy stored `path_param` conditions continue to evaluate to `false` for every operator (including `not_exists`), safely falling back rather than matching. The frontend must not present `path_param` as a functioning condition.
  - **Mock Serving Integration (`mock.router.ts`):** Evaluates conditional scenarios after route and method resolution. Queries non-default scenarios for the route and batch-loads their conditions in one query using `inArray`, grouping by scenario ID in memory with zero N+1 queries. If a conditional scenario matches, all 10 scenario context fields are preserved and dispatched. If no conditional scenario matches, execution falls back to the default scenario. If the default scenario is missing, a matching conditional scenario can still dispatch; if neither resolves, generic HTTP 500 (`{ error: "Internal Server Error", message: "An unexpected error occurred" }`) is returned without leaking database internals.

---

## ADR-019 — Endpoint routing, path normalization, segment-by-segment decoding, and HTTP method handling

- **Status:** Accepted
- **Context:** Mock endpoint routing must handle path variations, URL encoding, and HTTP methods
  predictably and securely.
- **Decision:**
  - **Endpoint identity:** Public endpoint identifiers are generated by the backend, unique, and
    unpredictable. They remain stable across configuration edits. Endpoint names are 3–50 characters.
    New endpoints begin with zero routes.
  - **Path normalization:** Paths are case-sensitive. Leading and trailing slashes are normalized;
    repeated internal slashes are collapsed. Query strings do not form part of route identity.
  - **Safe decoding:** Decoding is performed segment by segment. Encoded slashes (`%2F`) must not
    create additional path segments. Malformed percent-encoding returns HTTP 400. Decoded control
    characters are rejected. Decoded values must never alter route boundaries.
  - **Method handling:** An unknown path returns HTTP 404. A known path with an unsupported configured
    method returns HTTP 405 with an `Allow` header listing configured methods. Supported mock methods:
    GET, POST, PUT, PATCH, DELETE, HEAD, OPTIONS.
  - **HEAD handling:** HEAD uses an explicit HEAD route when available; otherwise falls back to GET.
    HEAD responses never contain a response body.
  - **OPTIONS handling:** CORS preflight OPTIONS requests are intercepted by CORS middleware (no quota
    or execution history consumed). Ordinary OPTIONS requests may execute an explicitly configured mock route.
- **Reasoning / trade-offs:** Prevents path traversal and route ambiguity while adhering to standard
  HTTP specifications.
- **Update (2026-11-12):** Endpoint creation is implemented (`POST /api/projects/:projectId/endpoints`).
  Public identifier generation format is implemented as `ep_${crypto.randomBytes(16).toString("base64url")}`
  with bounded unique-constraint retry handling (3 attempts on `endpoints_public_id_unique`).
- **Update (2026-11-13):** Endpoint updating is implemented (`PATCH /api/projects/:projectId/endpoints/:endpointId`).
  Path parameters `:projectId` and `:endpointId` are validated as UUIDs. Request bodies are validated via
  `updateEndpointSchema` (requiring at least one supported field: optional trimmed `name` 3–50 chars, optional
  boolean `isEnabled`; rejecting empty payloads, nulls, incorrect types, and server-managed or unknown properties).
  Updates are executed via a single atomic PostgreSQL update query scoped by endpoint ID, project ID, and an owner ID
  subquery, advancing `updatedAt: new Date()` on every accepted update while preserving omitted fields, server-managed
  fields (`id`, `projectId`, `createdAt`), and stable `publicId`. Nonexistent or foreign-owned resources return identical
  masked HTTP 404 responses.
- **Update (2026-11-13):** Endpoint deletion is implemented (`DELETE /api/projects/:projectId/endpoints/:endpointId`).
  Path parameters `:projectId` and `:endpointId` are validated as UUIDs. Deletion is executed via a single atomic PostgreSQL
  delete statement scoped by endpoint ID, project ID, and an owner ID subquery. Returns HTTP 204 No Content with an empty
  body on success, and generic HTTP 404 for missing or inaccessible resources. Database cascades clean up all endpoint-owned
  dependent tables without touching project-level usage records.
- **Update (2026-11-13):** Route path normalization is implemented (`apps/api/src/routes/routes.utils.ts`) and verified with
  45 unit tests. It validates paths case-sensitively, requires paths to begin with `/` (rejecting paths without one),
  collapses repeated slashes, normalizes trailing slashes, strips query strings, performs safe segment-by-segment
  percent-encoding validation, protects `%2F` boundaries, and rejects malformed percent-encoding and control characters
  via `RoutePathError`.
- **Update (2026-11-13):** Route creation is implemented (`POST /api/projects/:projectId/endpoints/:endpointId/routes`)
  and verified with 41 PostgreSQL integration tests. Path parameters `:projectId` and `:endpointId` are validated as UUIDs.
  Request bodies are validated via `createRouteSchema` (accepting only supported HTTP methods `GET`, `POST`, `PUT`, `PATCH`,
  `DELETE`, `HEAD`, `OPTIONS` and normalizing `path`; strictly rejecting client-supplied `isEnabled`, unknown, or server-managed
  properties). In a single database transaction, the parent endpoint and project ownership are verified and locked with
  `FOR KEY SHARE`, the route is inserted with `isEnabled: true`, and its default `success` scenario is created atomically
  (`isDefault: true`, `priority: null`, `statusCode: 200`, `responseBody: null`). Duplicate method/path combinations within
  the endpoint violate `routes_endpoint_method_path_unique` and return HTTP 409 Conflict. Success returns HTTP 201 with `{ route: { ... } }`.
- **Update (2026-11-13):** Route listing is implemented (`GET /api/projects/:projectId/endpoints/:endpointId/routes`)
  and verified with 15 PostgreSQL integration tests (bringing the route integration test suite to 56 tests). Path parameters
  `:projectId` and `:endpointId` are validated as UUIDs. Parent endpoint and project ownership are verified via an `INNER JOIN`
  scoped by `endpoints.id = endpointId AND endpoints.projectId = projectId AND projects.ownerId = userId`, returning generic
  HTTP 404 for missing, foreign, or mismatched resources. The read-only query executes without row locks or transactions,
  returns HTTP 200 with `{ "routes": [] }` for empty collections, orders results deterministically by `createdAt DESC, id DESC`,
  and projects exactly seven fields: `id`, `endpointId`, `method`, `path`, `isEnabled`, `createdAt`, `updatedAt`.
- **Update (2026-11-14):** Route retrieval is implemented (`GET /api/projects/:projectId/endpoints/:endpointId/routes/:routeId`)
  and verified with 16 PostgreSQL integration tests (bringing the route integration test suite to 72 tests). Path parameters
  `:projectId`, `:endpointId`, and `:routeId` are validated as UUIDs (`singleRouteParamsSchema`). Complete parent-child resource
  ownership is verified in a single read-only Drizzle query joining `routes → endpoints → projects` scoped by
  `routes.id = routeId AND routes.endpointId = endpointId AND endpoints.projectId = projectId AND projects.ownerId = userId`,
  returning generic HTTP 404 (`Project not found`) for missing, foreign, or mismatched resources. The query executes without
  row locks or transactions, returning HTTP 200 with `{ route: { ... } }` projecting exactly seven fields: `id`, `endpointId`,
  `method`, `path`, `isEnabled`, `createdAt`, `updatedAt`.
- **Update (2026-11-14):** Route updating is implemented (`PATCH /api/projects/:projectId/endpoints/:endpointId/routes/:routeId`)
  and verified with 28 PostgreSQL integration tests (bringing the route integration test suite to 100 tests). Path parameters
  `:projectId`, `:endpointId`, and `:routeId` are validated as UUIDs (`singleRouteParamsSchema`). Request bodies are validated
  via `updateRouteSchema` (accepting optional `method`, `path` normalized via `normalizeRoutePath()`, and `isEnabled`, requiring
  at least one supported field and rejecting empty bodies, unknown properties, and server-managed fields). Updates execute via a single
  atomic, owner-scoped PostgreSQL UPDATE statement (`inArray(routes.endpointId, endpointOwnerSubquery)`), returning generic HTTP 404
  (`Project not found`) for missing, foreign, or mismatched resources. Compound uniqueness on `(endpoint_id, method, path)` is enforced,
  mapping `routes_endpoint_method_path_unique` violations to HTTP 409 Conflict. Route ID, endpoint ID, creation timestamp, and all
  attached scenarios remain immutable and preserved, while `updatedAt` is guaranteed to strictly advance on every accepted update
  (including no-op updates) via PostgreSQL-side `GREATEST(clock_timestamp(), routes.updated_at + interval '1 millisecond')`. Returns HTTP 200
  with `{ route: { ... } }` projecting exactly seven fields: `id`, `endpointId`, `method`, `path`, `isEnabled`, `createdAt`, `updatedAt`.
- **Update (2026-11-14):** Route deletion is implemented (`DELETE /api/projects/:projectId/endpoints/:endpointId/routes/:routeId`)
  and verified with 18 PostgreSQL integration tests (bringing the route integration test suite to 118 tests). Path parameters
  `:projectId`, `:endpointId`, and `:routeId` are validated as UUIDs (`singleRouteParamsSchema`). Deletion executes via a single
  atomic, owner-scoped PostgreSQL DELETE statement (`inArray(routes.endpointId, endpointOwnerSubquery)`), returning generic HTTP 404
  (`Project not found`) for missing, foreign, or mismatched resources. Returns HTTP 204 No Content with an empty body on success.
  PostgreSQL database cascades cleanly delete attached child scenarios and scenario conditions (`ON DELETE CASCADE`), while
  preserving historical `request_history` records by setting `route_id` and `scenario_id` to `NULL` (`ON DELETE SET NULL`), leaving sibling
  routes, sibling endpoints, and project-level usage records completely intact.
- **Update (2026-11-16):** Public mock route resolution, HTTP method matching, and default scenario response dispatch are implemented in `apps/api/src/mock/mock.router.ts` and verified with 37 PostgreSQL integration tests (`apps/api/src/mock/mock.integration.test.ts`), bringing the API test suite to 800 tests across 15 files and the monorepo suite to 859 tests across 21 files.
  - **URL Structure & Routing:** The public mock serving router is mounted at `/mock` ahead of management middleware and session authentication (`apps/api/src/app.ts`). Express strips the `/mock` prefix, so `req.url` is handled as mount-relative. Requests are parsed into `:publicId` (1–255 characters) and an optional mount-relative `:path` (defaulting to `/` when omitted or root).
  - **Path Normalization & Safe Decoding:** The pathname is validated and decoded segment by segment using `normalizeRoutePath()`. Collapses repeated slashes, normalizes trailing slashes, protects `%2F` boundaries, and rejects malformed percent-encoding or decoded control characters with HTTP 400 Bad Request (`RoutePathError`), preventing path traversal and route ambiguity.
  - **Endpoint Resolution:** Queries `endpoints` where `endpoints.public_id = publicId AND endpoints.is_enabled = true`. Nonexistent endpoints and disabled endpoints return identical generic HTTP 404 responses (`{ error: "Not Found", message: "Endpoint not found" }`), leaking no existence information.
  - **Route Matching:** Queries enabled routes for the endpoint matching the exact normalized path (`routes.endpoint_id = endpoint.id AND routes.is_enabled = true AND routes.path = normalizedPath`). Nonexistent paths and disabled routes return identical generic HTTP 404 responses (`{ error: "Not Found", message: "Route not found" }`). Parameterized paths and wildcards are out of scope. *(Note: `c43bfc2` also standardized multi-level nested management 404s to `"Resource not found"`, `"Scenario not found"` on scenario deletion, and added a JSON 404 fallback `{ error: "Not Found", message: "Route not found" }` for unknown `/api/*` routes in `apps/api/src/app.ts`.)*
  - **HTTP Method Matching & Allow Header:** Supported mock methods are `GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `HEAD`, `OPTIONS`. If no enabled route matches the incoming HTTP method:
    - If the method is `HEAD` and an enabled `GET` route exists, the request matches via GET fallback (`matchType: "head_fallback"`).
    - Otherwise, returns HTTP 405 Method Not Allowed with a deterministic `Allow` header listing configured methods (and automatically including `HEAD` if `GET` is enabled) and response body `{ error: "Method Not Allowed", message: "Method <METHOD> not allowed for this route" }`.
  - **HEAD Handling:** When an enabled route for `HEAD` is explicitly configured, it is selected directly (`matchType: "exact"`). When no explicit `HEAD` route exists but an enabled `GET` route is present, it falls back to the GET route (`matchType: "head_fallback"`). In both cases, response bodies are strictly suppressed (`res.end()`), while `Content-Length` is calculated and set to match the configured response body byte length if not already set.
  - **Streaming Request Body Parsing (Task 2A):** Mounted dedicated `express.json({ limit: "1mb", strict: false })` parser immediately before mock serving in `apps/api/src/app.ts`. The 1 MiB limit is enforced during streaming (via `raw-body`), returning HTTP 413 Payload Too Large on oversized bodies before full buffering or route resolution. Malformed JSON returns HTTP 400 Bad Request. Requests without bodies or non-JSON content continue normally, and JSON primitives (numbers, booleans, strings, null) are preserved.
  - **Conditional Scenario Evaluation (Task 2B):** Integrates pure evaluator (`mock.evaluator.ts`) into mock serving (`mock.router.ts`). Evaluates candidate non-default scenarios against request headers, query parameters, and JSON body properties (safe dot-notation traversal rejecting prototype pollution). Enforces strict AND logic across conditions, selects highest priority scenario with deterministic `createdAt ASC, id ASC` tie-breaking, treats `path_param` conditions as deferred (evaluating to false), and falls back to default scenarios when no conditional scenario matches.
  - **Scenario Response Dispatch:** In a single database query, the selected route is resolved alongside its associated default scenario, followed by candidate conditional scenario evaluation.
    - Dispatches the matched conditional scenario or default scenario, preserving all 10 scenario context fields (`id`, `name`, `isDefault`, `priority`, `createdAt`, `statusCode`, `responseHeaders`, `responseBody`, `delayMs`, `failureType`).
    - Returns the scenario's configured `statusCode` (200–599).
    - Applies configured `responseHeaders` when present, rejecting (at scenario creation/update in `8ff95bf`) and stripping at runtime (`d712eaf`) the eight prohibited hop-by-hop/framing headers (`content-length`, `transfer-encoding`, `connection`, `keep-alive`, `proxy-connection`, `te`, `trailer`, `upgrade`) case-insensitively as well as any headers nominated by `Connection` (`apps/api/src/scenarios/response-headers.ts`).
    - Returns the scenario's configured `responseBody`, preserving SQL `NULL` (empty body) versus empty string `""`.
    - Bodyless status codes (204, 205, 304) strictly suppress response bodies.
    - A matching conditional scenario can dispatch even if the default scenario is missing. If neither scenario resolves (an internal database invariant violation), returns generic HTTP 500 (`{ error: "Internal Server Error", message: "An unexpected error occurred" }`) without leaking database internals or UUIDs.
  - **Deferred Capabilities:** Quota admission/accounting, request execution history, dedicated CORS preflight middleware, and path parameter extraction remain to be implemented in subsequent phases.
- **Update (2026-11-17):** Artificial response delay (Task 3) is implemented in `apps/api/src/mock/mock.router.ts` and `apps/api/src/mock/mock.types.ts`, and verified with 10 integration tests in `apps/api/src/mock/mock.integration.test.ts` (bringing the mock integration suite to 73 tests, the mock test suite to 116 tests [43 unit + 73 integration], the API suite to 879 tests across 16 files, and the monorepo suite to 938 tests across 22 files).
  - **Artificial Delay Execution:** Inside `defaultMockDispatchHandler`, `scenario.delayMs` (0–30,000 ms) is awaited via `delayWithAbort(delayMs, res)` after scenario invariant validation and before writing response headers or body.
  - **Scope:** Applies to both default and conditional scenarios across all supported HTTP methods, including `HEAD` (where body suppression and `Content-Length` header calculation are preserved) and bodyless statuses (`204`, `205`, `304`).
  - **Zero-Delay Optimization:** When `delayMs = 0` (or omitted), no artificial wait or timer is scheduled, dispatching immediately.
  - **Client Disconnect Handling:** A pending delay is cancelled immediately when the client disconnects prematurely. Disconnect detection attaches to the `ServerResponse` lifecycle (`res.once("close")` checking `!res.writableEnded`), avoiding false cancellations from `IncomingMessage` (`req.destroyed` / `req.once("close")`) which occurs when `express.json` consumes request bodies on POST, PUT, and PATCH requests. Timers and event listeners are cleaned up unconditionally upon normal completion or cancellation.
  - **Error Immediacy:** Route resolution errors (HTTP 404), method mismatch errors (HTTP 405), and missing-scenario invariant violations (HTTP 500) remain immediate and bypass artificial delay.
  - **Zero Migrations:** No database schema or migration changes were required (`delay_ms` was already defined on the `scenarios` table and projected in scenario queries).

---

## ADR-020 — Request admission, quota accounting, and failure simulation

- **Status:** Accepted
- **Context:** The system needs fair resource allocation, abuse prevention, and realistic failure testing.
- **Decision:**
  - **Admission order:** Validation, authentication/API keys, rate limits, and quota checks execute
    before normal mock execution.
  - **Quota rules:** Only admitted mock executions consume monthly quota. Rejected requests (invalid
    keys, expired keys, rate limits, quota exhaustion, invalid JSON, unsupported content types,
    oversized bodies [413], malformed paths [400]) do **not** consume quota.
  - **Failure simulations & artificial delay:**
    - Artificial delay (`delay_ms`, 0–30,000 ms) is an independent artificial timing property, not a failure type.
    - Normal responses, simulated HTTP errors, and empty/bodyless responses can use artificial delay where configured.
    - `failure_type` is nullable and supports only:
      - `http_error`: returns configured HTTP status (200–599) and response body.
      - `timeout`: waits configured timeout duration and returns HTTP 504 Gateway Timeout.
      - `connection_reset`: terminates underlying TCP/socket connection immediately without an HTTP response (subject to intermediate proxy behavior validation on deployment platforms).
    - Configured artificial delay does not apply to timeouts or connection resets.
    - Admitted failure simulations (`http_error`, `timeout`, `connection_reset`) count as executions and consume monthly quota.
  - **Concurrency safety & quota accounting:**
    - Quota enforcement must be atomic and concurrency-safe in PostgreSQL, which is authoritative for usage accounting.
    - Quota admission must handle both the first request creating a monthly usage record and subsequent requests incrementing an existing record.
    - Concurrent first requests are handled safely using PostgreSQL atomic insert/upsert behavior anchored by the unique constraint on `(project_id, period_start)`.
    - Exactly one usage record exists per project and billing period.
    - A request is admitted only if the atomic operation successfully increments usage below the quota limit.
    - A request rejected by the quota does not increment usage.
    - Quota reductions below current usage are permitted (an administrator or billing system may lower a quota below already consumed requests; existing usage remains and subsequent requests are rejected).
- **Reasoning / trade-offs:** Callers are only billed for actual mock work performed; simulated failures
  accurately mirror downstream outage conditions.
- **Update (2026-11-17):** Independent artificial response delay (`delay_ms`, 0–30,000 ms) is implemented and verified in `apps/api/src/mock/mock.router.ts` and `apps/api/src/mock/mock.integration.test.ts`. Configured delays apply before headers and body are transmitted on normal, error, and bodyless responses, cancelling immediately on premature client disconnect via the `ServerResponse` lifecycle (`res.once("close")` when `!res.writableEnded`).
- **Update (2026-11-17):** Failure simulation is implemented in `apps/api/src/mock/mock.router.ts` and `apps/api/src/mock/mock.types.ts`, and verified with 14 integration tests in `apps/api/src/mock/mock.integration.test.ts` (bringing the mock integration suite to 87 tests, the mock test suite to 130 tests [43 unit + 87 integration], the API suite to 893 tests across 16 files, and the monorepo suite to 952 tests across 22 files).
  - **Simulated Failure Types:**
    - `http_error`: Returns the scenario's configured HTTP status code (200–599), response headers, and response body. Configured `delayMs` is applied. HEAD requests and bodyless statuses (204, 205, 304) strictly suppress response bodies.
    - `timeout`: Uses a default simulated timeout of 5,000 ms, configurable through `MockRouterOptions.simulatedTimeoutMs`. Returns HTTP 504 Gateway Timeout with body `{ "error": "Gateway Timeout", "message": "Gateway Timeout" }`. Ignores scenario `delayMs`, status, headers, and body. HEAD requests return HTTP 504 with body suppression. Pending timers are cancelled immediately if the client disconnects prematurely via the `ServerResponse` lifecycle (`res.once("close")` checking `!res.writableEnded`).
    - `connection_reset`: Immediately terminates the underlying connection by destroying the underlying socket when available, otherwise destroying the response, without sending an HTTP status, headers, or body. Ignores configured `delayMs`. Intermediate hosting proxy connection termination behavior was subsequently observed in Stage 1B production acceptance (2026-12-27): Render/Cloudflare's edge proxy intercepts the origin socket close and returns `HTTP/2 502` (`content-length: 0`, no Express headers) to callers, causing the Web Request Tester to classify it as `http_error` (`502`) while `request_history` on Express records `statusCode: null` (`No response`), and an idempotent `GET` may incur an extra origin retry.
  - **Parity & Invariants:** Applies to both default and conditional scenarios. A null `failureType` preserves normal response behavior. Missing-scenario invariant violations (HTTP 500) and routing errors (HTTP 404, HTTP 405) remain immediate and bypass failure simulation.
  - **Zero Migrations:** No database schema or migration changes were required (`failure_type` column and check constraint already existed in the schema and projected in scenario queries).
- **Update (2026-11-17):** Atomic monthly quota admission and accounting is implemented in `apps/api/src/quota/` (`quota.service.ts`, `quota.types.ts`) and integrated into public mock serving in `apps/api/src/mock/mock.router.ts`.
  - **Period Derivation:** Calculates UTC calendar-month boundaries (`calculateUtcMonthlyPeriod`) deriving `periodStart` (first millisecond of the UTC month) and `periodEnd` (first millisecond of the next UTC month) from the application clock.
  - **Atomic Admission:** Executes PostgreSQL atomic upsert on `usage_records`:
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
  - **Authoritative Stored Limit:** On conflict, the stored `quota_limit` in PostgreSQL is authoritative and preserved; `defaultQuotaLimit` is only used when inserting a new monthly record.
  - **Zero-Quota Edge Cases:** Requests for a new project with `defaultQuotaLimit = 0` are rejected immediately without admitting requests; an existing record evaluated against its stored limit is admitted or rejected according to that stored limit, even if a subsequent request provides `defaultQuotaLimit = 0`.
  - **Quota Reductions:** Quota reductions below current usage are preserved without incrementing usage; subsequent requests are rejected.
  - **Authoritative Result:** On conflict rejection (0 rows returned from conditional update), a follow-up query retrieves current database usage to return an authoritative `QuotaAdmissionResult` (`admitted: false`, `requestsUsed`, `quotaLimit`).
  - **Mock Serving Integration:** Integrated into `apps/api/src/mock/mock.router.ts` immediately after HTTP method matching and before scenario extraction. Returns HTTP 429 Too Many Requests (`{ error: "Too Many Requests", message: "Monthly request quota exhausted" }`). Suppresses response bodies for HEAD requests. Rejected requests bypass scenario evaluation, delays, and response dispatch, leaving database usage unmodified.
  - **Fail Closed:** Database admission errors are caught and forwarded to Express error handling (HTTP 500), preventing unauthorized mock executions during database outages.
  - **Simulated Failures:** Admitted failure simulations (`http_error`, `timeout`, `connection_reset`) consume exactly one quota unit.
  - **Verified:** 21 quota tests (10 unit tests in `quota.test.ts` and 11 PostgreSQL integration tests in `quota.integration.test.ts`) and 6 mock integration tests in Suite 11 of `mock.integration.test.ts`.
- **Update (2026-12-11) — mock request content-type admission (Task 1K):** Implemented in
  `apps/api/src/mock/mock-content-type.middleware.ts` and mounted on `/mock` after the rate limiter
  and before the 1 MiB JSON parser. `application/json` and `application/*+json` are accepted and
  parsed; a non-empty body with any other media type, including a missing `Content-Type`, returns
  HTTP 415 `{ error: "Unsupported Media Type", ... }` before endpoint lookup, quota admission, and
  history registration, so it consumes no quota and creates no history. Body presence uses
  `Content-Length` when present. A chunked body is inspected only for unsupported media types and
  only until the first byte, so an empty chunked body is accepted and no unsupported body is
  buffered. The 1 MiB JSON limit is unchanged. Verified with integration tests covering JSON,
  `+json`, zero-length, chunked empty, chunked non-empty, missing content type, quota, and history.

---

## ADR-021 — Public mock CORS policy and API key authentication

- **Status:** Accepted
- **Context:** Mock endpoints must be callable from frontend web applications and backend scripts with
  appropriate security controls.
- **Decision:**
  - **CORS policy:** Developers explicitly configure allowed origins per endpoint. Exact origin
    matching is enforced. Multiple allowed origins are supported. Malformed origins are rejected;
    arbitrary origins are never automatically trusted. Credentials are off by default; wildcard `*`
    is prohibited when credentials are enabled. Preflight OPTIONS requests are handled by CORS middleware.
  - **API keys:** Generated using cryptographically secure randomness. Raw keys are never stored; only
    secure hashes are stored in PostgreSQL. Keys support optional UTC expiration (default: no expiration).
    Expired keys are rejected automatically. Keys can be immediately revoked by owners.
  - **Boundary:** Public mock execution and authenticated dashboard management are separate security
    boundaries. API keys are separate from Better Auth session cookies.
- **Update (2026-11-18):** Per-Endpoint CORS Management API (Task 4A) is implemented in `apps/api/src/cors/` (`cors.router.ts`, `cors.schema.ts`, `cors.utils.ts`, `cors.types.ts`) and mounted at `/api/projects/:projectId/endpoints/:endpointId/cors` in `apps/api/src/app.ts`. Verified with 68 dedicated tests (21 unit tests in `cors.utils.test.ts`, 12 unit tests in `cors.schema.test.ts`, and 35 PostgreSQL integration tests in `cors.integration.test.ts`).
  - **Endpoints:**
    - `POST /api/projects/:projectId/endpoints/:endpointId/cors`: Requires Better Auth session authentication, verifies project ownership and endpoint linkage within an atomic transaction acquiring `FOR KEY SHARE` row locks on parent records, validates and canonicalizes origins, enforces that wildcard `*` cannot enable credentials (`allowCredentials: true` rejected with HTTP 400), catches unique constraint violations (`endpoint_cors_endpoint_origin_unique`) returning HTTP 409 Conflict, and returns HTTP 201 with `{ cors: { id, endpointId, origin, allowCredentials, createdAt } }`.
    - `GET /api/projects/:projectId/endpoints/:endpointId/cors`: Requires authentication, validates ownership, orders rules deterministically by `createdAt ASC, id ASC`, and returns HTTP 200 with `{ cors: [...] }` projecting all 5 fields.
    - `DELETE /api/projects/:projectId/endpoints/:endpointId/cors/:corsId`: Requires authentication, validates UUIDs, and executes an atomic single-statement DELETE scoped by owner ID and parent endpoint subquery, returning HTTP 204 No Content on success and generic HTTP 404 for missing or mismatched resources.
  - **Origin Canonicalization & Validation (`cors.utils.ts`):** Enforces strict WHATWG URL parsing. Rejects control characters (`[\x00-\x1F\x7F]`) prior to trimming. Normalizes scheme and host casing to lowercase, strips default ports (`:80` for HTTP, `:443` for HTTPS), preserves non-default ports, supports IPv4 and IPv6 bracketed origins, preserves literal `*` wildcard, and strictly rejects backslashes, userinfo (including empty userinfo `@`), query strings, fragments, trailing slashes, paths, port 0, and non-HTTP(S) schemes. Committed in `e614e2c`.
  - **Mock Serving Runtime Middleware (Task 4B):** Implemented in `apps/api/src/mock/mock.router.ts` and `apps/api/src/cors/cors.utils.ts`. Executes at Step 3.5 immediately after enabled public endpoint resolution and before route matching. Origin matching reuses `tryCanonicalizeOrigin`; exact match takes precedence over wildcard `*`; wildcard matches never enable credentials. Preflight requests (`OPTIONS` + `Origin` + non-empty `Access-Control-Request-Method`) short-circuit with HTTP 204 No Content, `Access-Control-Allow-Methods: GET, POST, PUT, PATCH, DELETE, HEAD, OPTIONS`, `Access-Control-Max-Age: 86400`, `Vary: Origin`, and reflected `Access-Control-Allow-Headers` validated against RFC 9110 token grammar; malformed requested headers return HTTP 400 Bad Request with CORS headers attached; preflights bypass route matching, quota admission, and history recording (consumes zero quota and writes zero history; succeeds when monthly quota is exhausted). Unmatched preflights fall through to route matching without CORS headers. Scenario response headers starting with `access-control-` are suppressed case-insensitively, and scenario `Vary` tokens merge with system `Origin` (normalizing wildcard tokens). CORS headers survive 404, 405, 429, and 500 error responses. Verified with 23 PostgreSQL integration tests in Suite 13 of `mock.integration.test.ts` and 43 unit tests in `cors.utils.test.ts`. Committed in `5e0b14b`.
  - **Per-Endpoint API Key Management API (Task 5A):** Implemented in `apps/api/src/api-keys/` (`api-keys.router.ts`, `api-keys.schema.ts`, `api-keys.utils.ts`, `api-keys.types.ts`) and mounted at `/api/projects/:projectId/endpoints/:endpointId/api-keys` in `apps/api/src/app.ts`. Verified with 53 dedicated tests (13 unit tests in `api-keys.utils.test.ts`, 19 unit tests in `api-keys.schema.test.ts`, and 21 PostgreSQL integration tests in `api-keys.integration.test.ts`).
    - **Endpoints:**
      - `POST /api/projects/:projectId/endpoints/:endpointId/api-keys`: Requires Better Auth session authentication, verifies project ownership and endpoint linkage within an atomic transaction acquiring `FOR KEY SHARE` row locks on parent records, validates name (1–100 chars, trimmed) and optional future ISO 8601 expiration date (`expiresAt`), generates 256 bits of CSPRNG entropy (`sh_live_<43 base64url chars>`), computes SHA-256 hash (`keyHash`), creates display prefix (`sh_live_8F1aBc9d...`), stores only the hash and prefix in PostgreSQL (`api_keys`), and returns HTTP 201 Created with `{ apiKey: { id, endpointId, name, keyPrefix, key: rawKey, expiresAt, revokedAt, createdAt } }`. The raw key is disclosed only once upon creation and is never persisted.
      - `GET /api/projects/:projectId/endpoints/:endpointId/api-keys`: Requires authentication, verifies ownership, orders keys deterministically by `createdAt DESC, id DESC`, and returns HTTP 200 with `{ apiKeys: [...] }`. Raw keys and `keyHash` are strictly excluded from the projection.
      - `POST /api/projects/:projectId/endpoints/:endpointId/api-keys/:apiKeyId/revoke`: Requires authentication, verifies ownership via subquery, idempotently updates `revoked_at` using SQL `COALESCE(revoked_at, NOW())`, preserving the original revocation timestamp across repeated calls, and returns HTTP 200 with `{ apiKey: { ...metadata } }` (excluding raw key and `keyHash`).
      - `DELETE /api/projects/:projectId/endpoints/:endpointId/api-keys/:apiKeyId`: Requires authentication, verifies ownership via subquery, and executes an atomic single-statement DELETE, returning HTTP 204 No Content with an empty body on success and generic HTTP 404 for missing or mismatched resources. Deleting an endpoint cascades to delete all child API keys via PostgreSQL foreign key `ON DELETE cascade`.
    - **Status:** Task 5A implemented, tested, and approved. Committed in `e03390e` (`feat(api): add per-endpoint API key management`).
  - **Mock Serving Runtime Authentication Middleware (Task 5B):** Implemented in `apps/api/src/mock/mock.router.ts` and `apps/api/src/api-keys/api-keys.utils.ts`. Verified with 44 dedicated tests (14 unit tests in `api-keys.utils.test.ts` and 30 integration tests in Suite 14 of `mock.integration.test.ts`).
    - **Pipeline Placement (Step 3.6):** Executes immediately after CORS preflight handling (Step 3.5) and before route matching (Step 4), quota admission, and request history listener registration. Early-rejection responses return immediately, guaranteeing that unauthenticated or invalid requests consume zero quota and generate zero request history log entries.
    - **CORS Preflight Bypass:** Preflight requests (`OPTIONS` with `Origin` and `Access-Control-Request-Method`) bypass API key authentication entirely, returning HTTP 204 No Content without credentials.
    - **Raw HTTP Header Extraction (`extractMockApiKeyCredentials`):** Operates pairwise on Node.js `req.rawHeaders` (`i += 2`) to inspect the true incoming header stream without Node.js HTTP parser pitfalls (such as merging duplicate `x-api-key` headers into comma-separated strings or discarding duplicate `Authorization` headers). Trims whitespace and ignores whitespace-only strings. Identical duplicate header lines are accepted; conflicting duplicate header lines return `conflicting_duplicates` (HTTP 400). Parses Bearer tokens case-insensitively, rejecting missing tokens, multiple tokens, or unsupported schemes as `malformed_authorization`. Detects conflicting credentials between `x-api-key` and `Authorization` headers (HTTP 400).
    - **Credential Safety:** All error result variants omit raw credentials, eliminating the risk of credential leakage in application logs or error response bodies.
    - **Single-Statement Database Query:** Combines the endpoint protection check (`EXISTS (SELECT 1 FROM api_keys WHERE endpoint_id = ${endpoint.id}::uuid)`) and key lookup (`LEFT JOIN api_keys k ON k.endpoint_id = ${endpoint.id}::uuid AND k.key_hash = ${candidateKeyHash}`) into a single PostgreSQL statement. Evaluates both against the same database snapshot, with expiration evaluated using PostgreSQL `NOW()`. Repeating hash comparison in Node.js with `crypto.timingSafeEqual` was excluded because the SQL query already evaluates exact SHA-256 hash equality against the database index.
    - **Public Endpoint Immunity:** Endpoints with zero configured API key records (`hasKeys === false`) remain public and completely ignore missing, invalid, revoked, expired, malformed, or conflicting credentials.
    - **Protected Endpoint Decision Matrix:** Endpoints with at least one key record (`hasKeys === true`) enforce credentials:
      - Missing credentials -> HTTP 401 Unauthorized (`{"error": "API key required"}`)
      - Conflicting duplicate headers or conflicting credentials -> HTTP 400 Bad Request (`{"error": "Conflicting API key headers provided"}`)
      - Malformed Authorization with `x-api-key` -> HTTP 400 Bad Request (`{"error": "Conflicting API key headers provided"}`)
      - Malformed Authorization without `x-api-key` -> HTTP 401 Unauthorized (`{"error": "Invalid API key format"}`)
      - Invalid/unmatched key -> HTTP 401 Unauthorized (`{"error": "Invalid API key"}`)
      - Revoked key -> HTTP 401 Unauthorized (`{"error": "API key has been revoked"}`)
      - Expired key -> HTTP 401 Unauthorized (`{"error": "API key has expired"}`)
    - **Revocation Precedence:** Revocation takes precedence over expiration; keys that are both revoked and expired return HTTP 401 with `"API key has been revoked"`.
    - **Endpoint Isolation:** Key lookup is joined strictly on `k.endpoint_id = ${endpoint.id}::uuid`, preventing keys created for one endpoint from authenticating another.
    - **CORS Header Preservation:** System CORS headers set at Step 3.5 survive all 400 and 401 authentication rejection responses.
    - **Status:** Task 5B implemented, tested, independently code-reviewed, and approved. Committed in `acc7f2f`.

---

## ADR-022 — Built-in request tester execution runner and server route

- **Status:** Accepted (Stage 1 execution infrastructure and Task 2A security hardening committed in `8fc92e6`; Task 2B Request Tester UI committed in `0611690`)
- **Context:** The built-in request tester needs to safely execute HTTP requests from the Next.js frontend against the Express mock engine on behalf of developers inspecting mock behaviors. Running requests directly from the user's browser would subject tester requests to browser CORS restrictions, prevent inspection of forbidden headers, and risk SSRF or path traversal if not strictly mediated.
- **Decision:**
  - **Architecture:** Browser client communicates with a secure Next.js server route (`POST /api/test-mock`), which executes upstream requests against the Express mock engine (`/mock/:publicId/:path`) via a dedicated server-side execution runner (`apps/web/src/lib/test-runner.ts`).
  - **Server-Only API Base URL:** Resolves upstream destination exclusively from server environment variable `API_BASE_URL` (`resolveApiBaseUrl`). Must be a valid `http:` or `https:` URL without subpaths, query strings, fragments, or embedded credentials.
  - **Safe URL & Path Construction:**
    - Validates target `endpointPublicId` against `/^ep_[A-Za-z0-9_-]{16,64}$/`.
    - Path UTF-8 byte length is limited to 2,048 bytes (`MAX_PATH_BYTES`).
    - Rejects literal `?` and `#` (query parameters must be passed via the `query` object).
    - Rejects backslashes `\` and raw control characters.
    - Rejects encoded percent signs (`%25`) in path segments to prevent nested/double percent-encoding traversal.
    - Decodes remaining segments once and rejects decoded `.` and `..` traversal segments, slashes (`/`), backslashes (`\`), and control characters.
    - Normalizes consecutive slashes into a single slash.
    - Target URL is pinned strictly to `${origin}/mock/${endpointPublicId}${normalizedPath}`.
  - **Streaming Size Limits:**
    - **Incoming envelope:** `POST /api/test-mock` reads the incoming request body stream chunk-by-chunk with an active 8 MiB byte budget (`MAX_INCOMING_ENVELOPE_BYTES = 8_388_608`), aborting with HTTP 413 before `JSON.parse` if the payload exceeds 8 MiB.
    - **Decoded request body:** Maximum 1 MiB (`MAX_REQUEST_BODY_BYTES = 1_048_576`), matching Express `/mock`'s 1 MiB limit. Request bodies are prohibited on `GET` and `HEAD` requests.
    - **Upstream response stream:** Streams upstream response chunks with an active 2 MiB ceiling (`MAX_UPSTREAM_RESPONSE_BYTES = 2_097_152`). If exceeded, cancels the stream immediately (`reader.cancel()`) and returns `outcome: "response_too_large"`.
  - **Request Headers & Query:**
    - Excludes cookies (`cookie`, `set-cookie`) and hop-by-hop headers (`host`, `connection`, `content-length`, `transfer-encoding`, `keep-alive`, `upgrade`, `proxy-authorization`, `proxy-authenticate`). Note that `te` is not in this filtered list and is not stripped.
    - Validates header names against RFC 7230 token rules and header values against safe character sets, strictly rejecting CR/LF injection (`/[\r\n]/`).
    - Enforces 50 headers maximum, max 256 bytes per name, max 8 KiB (8,192 bytes) per value, and a 256 KiB aggregate headers limit.
    - Enforces 50 query parameters maximum, max 256 bytes per key, max 4,096 bytes (4 KiB) per value, and a 64 KiB aggregate query limit.
  - **Repeated Response Headers & Set-Cookie:**
    - Formatted via WHATWG Fetch `headers.entries()` in `formatResponseHeaders`. In Node Fetch, `headers.entries()` yields separate entries for each `Set-Cookie` header, so repeated `Set-Cookie` headers are preserved as individual `{ name: "set-cookie", value }` entries. All other multi-value response headers of the same name are combined by Node Fetch into a single comma-delimited string per RFC 9110 / Fetch Standard.
  - **Cancellation & Timeouts:**
    - Upstream requests default to a 35-second timeout (`DEFAULT_UPSTREAM_TIMEOUT_MS = 35_000`).
    - Client cancellation via `AbortSignal` is propagated upstream to terminate in-flight requests.
    - Aborted executions return structured `TestMockExecutionResult` with HTTP 499, preserving execution duration and error details.
    - Socket hangups and connection resets (`ECONNRESET`, `UND_ERR_SOCKET`, `EPIPE`) are classified as `outcome: "connection_reset"`, preserving any status code and headers received before the reset occurred.
    - OS socket `ETIMEDOUT` errors are classified as `outcome: "network_error"` unless the runner's own timeout timer has fired (which yields `outcome: "timeout"`).
    - Upstream HTTP 429 and HTTP 504 are classified as `outcome: "http_error"`.
  - **Next.js Route Configuration:**
    - `export const runtime = "nodejs"`
    - `export const dynamic = "force-dynamic"`
    - `export const maxDuration = 60`
  - **Update (Task 2A Security Hardening — 2026-12-07):**
    - **Authenticated Next.js Execution:** `POST /api/test-mock` rejects requests without a session cookie (`401`) and enforces authenticated execution rather than acting as an unauthenticated relay.
    - **Required `projectId` and `endpointId`:** The browser client contract (`TestMockExecuteRequest` in `apps/web/src/lib/api/types.ts` and `validateAndBuildTestMockRequest` in `apps/web/src/lib/api/test-mock.ts`) requires valid trimmed, lowercased UUIDs for `projectId` and `endpointId` (plus validated path/method/body/headers/query checked pre-upstream). Any browser-supplied `endpointPublicId` is ignored and never trusted.
    - **Express Session & Ownership Verification:** Before executing `/mock`, Next.js issues a server-to-server `GET /api/projects/:projectId/endpoints/:endpointId` call against `API_BASE_URL` forwarding only `cookie` and `accept: application/json` (`redirect: "manual"`, `cache: "no-store"`, `10_000 ms` bounded timeout via `AbortSignal.timeout` combined with `request.signal`). Express enforces `requireAuth` (Better Auth `401`) and single-query `INNER JOIN` project/endpoint ownership isolation (`404` generic `"Resource not found"`). Upstream verification failures/malformed payloads fail closed (`502` or `504` timeout, with client abort `499` taking precedence) without exposing `API_BASE_URL`.
    - **Authoritative Server-Derived `endpointPublicId`:** `POST /api/test-mock` verifies `endpoint.id === endpointId && endpoint.projectId === projectId` and validates `endpoint.publicId` from Express's `200` response, then constructs the internal `TestMockRequest` passed to `executeTestRequest` exclusively from that verified `publicId`.
    - **No Express or Schema Changes Required:** Achieved end-to-end authentication and multi-tenant ownership verification entirely by reusing Express's existing endpoint-detail API with zero backend or PostgreSQL schema changes.
  - **Update (Task 2B Request Tester UI — 2026-12-07):**
    - **Navigation & Entry Points:** Added `Request Tester` (`/tester`) to shared `NAV_ITEMS` in `apps/web/src/components/shell/Sidebar.tsx` (updating desktop sidebar, mobile navigation, and Topbar breadcrumbs) and replaced the disabled Dashboard `"Coming soon"` action in `apps/web/src/components/dashboard/DashboardOverviewStats.tsx` with a `Link` to `/tester`.
    - **Authenticated `/tester` Workbench:** Created `apps/web/src/app/(app)/tester/page.tsx` wrapping `RequestTesterWorkbench` in `<Suspense>` for `useSearchParams()` App Router prerendering, pairing `RequestBuilder` (`apps/web/src/components/tester/RequestBuilder.tsx`) and `ResponseInspector` (`apps/web/src/components/tester/ResponseInspector.tsx`) in a responsive two-column grid (`xl:grid-cols-12`).
    - **Validation Reuse, Preselection & Lifecycle Safety:** `RequestBuilder` reuses `validateAndBuildTestMockRequest`, loads enabled and disabled endpoints for `activeProjectId`, supports optional `?endpointId=` preselection with fallback when absent from the active project, disables bodies for `GET`/`HEAD`, preserves repeatable query/header rows, and surfaces omitted restricted headers. Execution passes an `AbortController` signal to `api.testMock.execute()`, supports explicit client cancellation, aborts and discards out-of-order responses across project switches or unmounts, renders all 7 `TestMockOutcome` variants plus repeated response headers and JSON/raw/empty bodies, and does not invent unavailable configured delay values.
  - **Implementation Status:** Stage 1 (server execution runner) and Task 2A (authenticated ownership hardening, committed in `8fc92e6`) are complete, and Task 2B (Request Tester UI, committed in `0611690` on top of `8fc92e6`) is implemented and locally verified with 7 `RequestBuilder` tests, 4 `ResponseInspector` tests, and 7 `/tester` page integration tests (alongside updated navigation and dashboard tests) within a full frontend suite pass of **445 tests across 37 files**, `tsc`, `next build`, and `git diff --check`. Live multi-process integration across browser, `/api/test-mock`, Express, and PostgreSQL remains unverified. **Nothing is deployed.**

---

## ADR-023 — Signed client-IP forwarding and Express authentication rate limiting

- **Status:** Accepted — implemented across Tasks 1B-1, 1B-2, 1B-3A, and 1B-3B, locally verified, and committed in `7cb468f`, `40c96fb`, `b277e1d`, and `a78a54d` (production deployment verification pending)
- **Context:** Express receives `/api/auth/*` requests through the Next.js same-origin proxy (ADR-004), so raw `req.ip` on Express reflects the proxy rather than the browser client. Relying on unauthenticated forwarding headers (`X-Forwarded-For`, `X-Real-IP`) would allow clients to spoof IPs, while leaving Better Auth's built-in rate limiter enabled behind a proxy would either under-protect or lock out shared proxy traffic. Resolves the open client-IP and authentication rate-limiting item from ADR-004 and ADR-016.
- **Decision:**
  - **Signed client-IP metadata (Next.js proxy -> Express):**
    - In Vercel production (`VERCEL === "1"`), `apps/web/src/lib/auth-proxy.ts` resolves the client IP strictly in order from `x-vercel-forwarded-for`, `x-real-ip`, or a single-value `x-forwarded-for` (rejecting missing, invalid, or multi-value/comma-separated headers), requires an `https://` `API_BASE_URL` and `AUTH_PROXY_CLIENT_IP_SECRET`, and signs the canonicalized client IP, HTTP method, pathname, and timestamp using HMAC-SHA256 (`apps/web/src/lib/client-ip-signature.ts`).
    - Express verifies the HMAC-SHA256 signature (`apps/api/src/auth/client-ip-middleware.ts` and `apps/api/src/auth/client-ip-signature.ts`) before authentication rate limiting and before Better Auth's `toNodeHandler` executes. Global middleware strips any client-supplied internal verified-IP header ahead of all routes.
    - **Fail-closed in production:** Unsigned, expired, malformed, or invalidly signed `/api/auth/*` requests are rejected in production before reaching Better Auth; startup also fails closed in production if `AUTH_PROXY_CLIENT_IP_SECRET` is missing, whitespace-padded, or shorter than 32 UTF-8 bytes.
    - **Local development:** Ignores spoofable forwarding headers and derives the client IP exclusively from the socket address without requiring signing secrets.
    - **Secret rotation:** Supports `AUTH_PROXY_CLIENT_IP_SECRET` (current) and optional `AUTH_PROXY_CLIENT_IP_PREVIOUS_SECRET` (accepted by Express during rotation; validated with the same 32-byte and whitespace rules when configured).
  - **Express authentication rate limiting:**
    - Better Auth's built-in rate limiter is disabled (`rateLimit: { enabled: false }` in `apps/api/src/auth/auth.ts`) because Express enforces the replacement limiter (`apps/api/src/auth/auth-rate-limit.middleware.ts`) using the verified client IP.
    - **Categories and thresholds (fixed window):**
      - Sign-in, social login, and callbacks: **15 requests / 60 seconds**
      - Sign-up: **10 requests / 300 seconds**
      - Sensitive operations (password reset, email/account verification, and sensitive authentication changes): **10 requests / 300 seconds**
      - General authentication (sessions, sign-out, and remaining auth routes): **120 requests / 60 seconds**
      - `OPTIONS` preflight requests bypass quota consumption.
    - **IPv6 grouping:** IPv6 addresses are grouped by `/64` prefix for rate-limit buckets.
    - **Process-local storage:** Rate-limit counters use process-local in-memory storage; introducing horizontal scaling (multiple Express instances) will require moving to shared storage.
  - **Edge ingress assumption:** Vercel is assumed to be the outermost public ingress. Placing Cloudflare or another upstream CDN/WAF in front of Vercel invalidates `x-vercel-forwarded-for` / single-hop assumptions and requires revisiting trusted client-IP resolution and Vercel Verified Proxy configuration before deployment.
- **Reasoning / trade-offs:** Cryptographically binding the client IP to the exact upstream request method, pathname, and timestamp prevents header spoofing across the Vercel-to-Render hop without requiring mutual TLS, while category-based Express rate limiting protects high-risk auth flows (sign-up, password reset, sign-in) without penalizing normal session checks. Process-local storage avoids adding Redis in the initial single-instance release (ADR-001) at the cost of requiring shared storage if horizontally scaled.

## ADR-024 — Separate liveness and readiness probes

- **Status:** Accepted — implemented, locally verified, and committed in `f82263a`
- **Context:** Render uses an HTTP health-check path both to gate deploys and to restart running
  instances. A database outage does not make the API process unresponsive, and restarting the API
  cannot fix an external database such as Neon. Render times out a probe after about five seconds,
  while Neon scale-to-zero can make the first connection slower than that. A single probe that
  queries PostgreSQL would therefore turn a temporary database problem into restart loops and
  failed deploys.
- **Decision:**
  - `GET /health` is a liveness probe. It has no dependencies, always returns HTTP `200` with the
    existing body while the process runs, and sets `Cache-Control: no-store`.
  - `GET /ready` is a readiness probe. It uses an injected `readinessProbe`, which runs `SELECT 1`
    on the existing process-wide pool with a fixed 2,000 ms deadline covering connection
    acquisition and query execution. It returns HTTP `200` with `{"status":"ready"}` or HTTP
    `503` with `{"status":"not_ready"}`, including when no probe is configured.
  - A client acquired after the deadline is released without a query. A connection whose query
    exceeds the deadline is destroyed with `client.release(error)`, so no query remains attached
    to a pooled connection. Concurrent readiness requests share one in-flight check.
  - Only readiness state transitions are logged, with `describeDatabaseError()` output (SQLSTATE or
    socket code only).
  - `/health` is the recommended Render health-check path; the actual Render dashboard
    configuration has not been verified. `/ready` is for external monitors or a future load
    balancer. No deployment configuration is stored in this repository.
- **Reasoning / trade-offs:** Splitting liveness from readiness keeps Render's restart and deploy
  decisions tied to process health while still giving an accurate dependency signal. A dedicated
  readiness pool was rejected because it would add a second connection per instance and contradict
  the one-pool architecture in ADR-003. Racing `pool.query()` instead of managing a checked-out
  client was rejected because a queued query can run after the HTTP response has already been sent.
  The fixed deadline is not configurable yet, to avoid a new environment variable for a value that
  must stay below Render's probe limit.

---

## ADR-025 — Production environment validation contract

- **Status:** Accepted — implemented, locally verified, and committed in `b81f5ee`; deployment is not
  verified
- **Context:** An absent or unknown `NODE_ENV` previously behaved like non-production and could disable
  signed client-IP enforcement. The web application read `API_BASE_URL` only at request time, so a
  missing production value passed the build and failed every authentication request. The Better Auth
  secret was also checked only for a non-blank value.
- **Decision:**
  - The API requires `NODE_ENV` to be exactly `development`, `test`, or `production`. Missing, blank,
    or unknown values fail startup before the PostgreSQL pool is created.
  - The API development entry sets `NODE_ENV=development` only when it is absent. It never overrides
    an explicit value. Production must set `NODE_ENV=production` explicitly.
  - Production requires `AUTH_PROXY_CLIENT_IP_SECRET` and keeps signed client-IP verification
    mandatory. Development and test keep proxy signing optional. Retention behavior is unchanged.
  - `BETTER_AUTH_SECRET` must be at least 32 UTF-8 bytes, have no leading or trailing whitespace, and
    must not be a known example placeholder. Secret values never appear in errors or logs.
  - `BETTER_AUTH_URL` must use HTTPS in production. Development keeps HTTP support.
  - The web application validates `API_BASE_URL` and the proxy secret in Node.js through
    `instrumentation.ts` at runtime startup. Production is `NODE_ENV=production` or `VERCEL=1`.
    Production requires an HTTPS API origin and a 32-byte proxy secret configured in both
    environments. The auth proxy uses the same `isProductionWebEnv()` rule to sign requests in
    Vercel and self-hosted production. Invalid settings cause affected requests to return HTTP 500;
    the Next.js process is not guaranteed to exit. Validation is skipped during
    `NEXT_PHASE=phase-production-build` because build-time and runtime environments can differ, and
    runs again at runtime.
  - README and `.env.example` define the local, Render, Vercel, and CI contracts. No Render or Vercel
    configuration file is added, and no dashboard setting is claimed as verified.
- **Reasoning / trade-offs:** Explicit mode validation prevents a missing deployment variable from
  silently disabling security. Runtime web validation catches missing values before authentication
  traffic, but a Vercel deployment can still become ready with a broken function instance. A post-
  deployment request check remains necessary. Requiring a strong secret may stop an existing local
  setup that uses the template placeholder; that is intentional and documented.
- **Consequences:** Render must set `NODE_ENV=production`; otherwise the API refuses to start. The web
  build does not fail for runtime-only missing values; runtime instrumentation reports them. The
  Render/Vercel dashboard values, proxy hop count, and TLS path remain unverified until deployment.

---

## ADR-026 — Structured logging, request correlation, and redaction

- **Status:** Accepted — implemented, locally verified, committed in `964994a`, and pushed; deployment is
  not verified
- **Context:** Logging was ad-hoc `console.*` output with no log level, no correlation between a
  client report and a server record, no completion record per request, and no central redaction.
  Some paths logged nothing at all: a missing default scenario returned a generic `500` silently, and
  the retention scheduler logged a raw `Error`. Free-text error messages could carry a connection URL
  or a token into the logs.
- **Decision:**
  - A small in-repository logger writes one JSON object per line to stdout (`debug`, `info`, `warn`) or
    stderr (`error`). Every record carries `time`, `level`, `service` (`shadowapi-api`), `event`, and
    `requestId` when one is available. The level comes from `LOG_LEVEL` (`debug`, `info`, `warn`, or
    `error`; default `info`), validated at startup. No logging dependency is added; the implementation
    uses Node.js built-ins (`crypto.randomUUID`, `JSON`) and lives in `apps/api/src/logging/`.
  - Request correlation: the first middleware accepts an incoming `X-Request-Id` only when it matches
    `^[A-Za-z0-9._-]{1,128}$`, otherwise it generates a UUID. The ID is attached to `req.id` and
    returned in the `X-Request-Id` response header on success and error responses. It is never used
    for authentication, authorization, rate limiting, routing, or trust.
  - One `request_completed` record per request carries the request ID, method, path without its query
    string, status code, and duration. `/health` is skipped. `finish` and `close` are both observed so
    an aborted connection is recorded exactly once.
  - Central redaction (`apps/api/src/logging/redaction.ts`) hides the values of sensitive keys at any
    depth and scrubs credential shapes from free text: PostgreSQL connection URLs, URL credentials,
    bearer tokens, `sh_live_`/`sk_live_` style API keys, JSON Web Tokens, and `password=`/`token=`
    assignments. Request and response bodies, headers, cookies, query strings, API keys, and IP
    addresses are never logged.
  - The final error handler keeps its classification. A database-unavailable error still returns `503`
    and logs the SQLSTATE or socket code only; an unexpected error still returns the generic `500`, and
    logs `request_failed` with the error name, redacted message, and a server-side stack trace. No
    stack trace, error message, SQL, host, or credential is returned to a client.
  - Existing injectable `log`/`logError` seams in readiness, shutdown, history tracking, and the
    retention scheduler are kept; only their default implementations write structured records.
  - `describeDatabaseError()` sanitization is unchanged and remains the only database error description
    written to a log. The retention scheduler no longer logs a raw `Error`.
- **Reasoning / trade-offs:** A ~100-line logger keeps the dependency surface and the runtime cost
  small, and the writers, clock, and level are injectable so tests are deterministic. Key redaction is
  substring-based, so a harmless key that contains `token` or `secret` is over-redacted; that is
  preferable to a leak. Text redaction is best-effort and cannot recognize every possible secret
  format, and it never replaces the rule that sensitive data must not be logged in the first place.
  Reusing an incoming `X-Request-Id` keeps correlation across proxies, so it is restricted to a
  conservative character set and length; it is never treated as trusted input.
- **Consequences:** Records are JSON lines, so a log platform can index `event`, `requestId`, and
  `level` directly. Health-check traffic stays out of the log. The startup message no longer claims the
  API listens on localhost; it logs the configured port and mode. No pino/winston migration path is
  proposed for now; adding one later would replace `logger.ts` behind the same interface. Render and
  Vercel log-drain configuration and the real deployment remain unverified.

---

## ADR-027 — HTTP timeouts, management rate limiting, pagination, creation caps, and database timeout classification

- **Status:** Accepted — implemented, locally verified, committed in `6d7bc6f`, and pushed; deployment is
  not verified
- **Context:** Management endpoints had no rate limit, five collection endpoints returned complete
  collections, creation had no upper bound, the 8 MiB scenario parser ran before authentication, and the
  HTTP server and database timeout errors had no explicit configuration or classification. A client could
  therefore make the API spend memory, database work, and serialization time without limit, and a
  pg-pool acquisition timeout surfaced as an unclassified error.
- **Decision:**
  - **Ingress timeouts:** `apps/api/src/http/server-timeouts.ts` validates and applies
    `headersTimeout` 10,000 ms, `requestTimeout` 30,000 ms, and `keepAliveTimeout` 5,000 ms in `server.ts`.
    A header timeout larger than the request timeout is rejected. These bound request receipt only; mock
    delay timers start after the request is received, so a configured delay still completes. Node checks
    incomplete requests on `connectionsCheckingInterval` (30-second default), so a stalled connection can
    be dropped later than the exact configured deadline; the values are logged at startup.
  - **Scenario body parsing:** the 8 MiB parser moved into the scenarios router, after `requireAuth` and the
    limiter. An unauthenticated oversized request gets 401 before any parsing; an authenticated oversized
    request keeps the existing 413. Other `/api` routes stay at 1 MiB, and Better Auth still owns its raw
    request stream.
  - **Management rate limiting:** one fixed-window limiter is created in `app.ts` and mounted after
    `requireAuth` in the account, projects, endpoints, routes, scenarios, API keys, CORS, and history
    routers. Identity is the authenticated `req.user.id` only; no IP, header, or body value is used, so
    `TRUST_PROXY_HOPS=0` remains safe and each user behind a shared NAT keeps a separate bucket. The limit
    is 600 requests per 60-second window per user (`MANAGEMENT_RATE_LIMIT_WINDOW_MS`,
    `MANAGEMENT_RATE_LIMIT_MAX`, validated at startup). Responses carry `RateLimit-Limit`,
    `RateLimit-Remaining`, `RateLimit-Reset`, and, on rejection, `Retry-After` and HTTP 429 with a stable
    body. Storage is bounded (10,000 keys, lazy expiry, FIFO eviction). `/api/auth/*`, `/health`, `/ready`,
    and `/mock` are not affected; `/mock` keeps its own per-IP limiter.
  - **Pagination:** `apps/api/src/pagination/pagination.ts` holds one strict schema: `limit` integer 1–100
    (default 50) and `offset` integer 0–1,000,000 (default 0; larger values return 400). The cap limits how
    many rows the page query skips. The separate `count(*)` query is unaffected and still scans every
    matching row, so deep offsets remain potentially expensive. Cursor pagination is a possible future
    improvement. The same limit and offset schemas are reused by history. Unknown parameters are rejected
    with 400. The five
    collection endpoints keep their array key and add
    `pagination: { limit, offset, total, hasMore }`, with `total` from a parent-scoped `count(*)::int` and
    `hasMore = offset + returned < total`. Existing ordering stays `createdAt DESC, id DESC`. History keeps
    its existing offset pagination. The frontend client (`requestAllPages`) loads every page at page size
    100 so no view silently truncates a collection; the safety bound is unreachable because the caps keep
    collections within two pages.
  - **Creation caps:** `apps/api/src/limits/resource-limits.ts` defines 50 projects per user, 100 endpoints
    per project, 100 routes per endpoint, 50 API keys per endpoint, and 50 CORS rules per endpoint. Each
    create locks its authoritative parent row (`user`, `projects`, or `endpoints`) with `FOR UPDATE` inside
    the existing transaction, counts children, answers 409 with
    `{ error: "Conflict", message: "Limit reached: at most N …" }` at the cap, and inserts otherwise. This
    follows the existing scenario locking pattern, so concurrent creates at the boundary cannot exceed the
    cap. Caps are injectable router options for tests; production defaults are constants. No migration is
    added.
  - **Database timeout classification:** `db/errors.ts` recognizes the pg-pool acquire-timeout message
    `timeout exceeded when trying to connect` as database-unavailable (503, existing body) and adds
    `isStatementTimeoutError` for SQLSTATE `57014` with a PostgreSQL server shape, including a wrapped
    Drizzle `cause`. The final handler answers 504 `{ error: "Gateway Timeout", message: "The request timed out" }`
    and logs `request_timed_out` with a code only. Lock conflicts (`55P03`), deadlocks (`40P01`),
    constraint violations, and ordinary SQL errors stay 500. No `lock_timeout` is added.
  - **Asynchronous history:** the pending-write tracker keeps its current design. Its size is bounded in
    practice by the pool queue and the request path, no record is dropped, shutdown still drains, and the
    queue can only grow with requests that hold connections, so an arbitrary cap would add loss without a
    measured benefit.
- **Reasoning / trade-offs:** Per-user limiting protects authenticated operations without punishing shared
  addresses, at the cost of no pre-auth protection beyond the existing auth limiter, and of per-instance
  state that multiplies across instances and resets on restart. Caps chosen here are far above normal use
  but keep every collection small enough to page in one or two requests. Pagination changes list responses,
  so consumers had to be updated; a default page size keeps existing payloads small. 504 for statement
  timeouts separates "server too slow" from "database unreachable". No indexes are added: the existing
  parent foreign-key indexes serve the scoped counts and the paginated reads.
- **Consequences:** List responses now carry a `pagination` block and are capped at 100 rows per request.
  A create at the cap returns 409 instead of succeeding. Clients that burst on management routes can see
  429 with `Retry-After`. Slow uploads are cut off, and database timeouts are distinguishable from outages.
  None of these values is verified in a deployed environment.

---

## ADR-028 — Remote MCP service, OAuth 2.1 + RFC 8693 token exchange, and REST-only tool boundary

- **Status:** Accepted (implemented, locally/CI verified, deployed on Render, and production-verified in VS Code Copilot [14/14 tools discovered and exercised, persistence verified] and Google Antigravity [14 tools discovered; project listing and detail retrieval verified]; other MCP clients and broader security/OAuth edge cases pending)
- **Context:** Phase 6 requires exposing ShadowAPI's management capabilities to MCP-compatible clients without bypassing Better Auth, scope authorization, or project ownership checks, and without allowing `apps/mcp` to access PostgreSQL or Drizzle directly.
- **Decision:**
  - **Separate service & stateless transport:** `apps/mcp` runs as a dedicated Express service (`@shadowapi/mcp`, default port `3002`) serving `POST /mcp` over stateless `StreamableHTTPServerTransport` (`sessionIdGenerator: undefined`), plus `GET /health` and `GET /.well-known/oauth-protected-resource` (RFC 9728). Local `stdio` transport and PAT authentication remain deferred.
  - **OAuth 2.1, CIMD, and token verification:** `apps/api` serves Better Auth OAuth 2.1 with CIMD-first client discovery (`@better-auth/cimd`, `mcp-2026-07-28`), dynamic client registration disabled, and `EdDSA` (`Ed25519`) `at+jwt` access tokens. `apps/mcp` verifies incoming MCP bearer tokens against `OAUTH_JWKS_URL` (`redirect: "error"`), validating `iss`, `aud = MCP_RESOURCE_URL`, `sub` (UUID), `azp !== sub`, and approved scopes (`projects:read`, `projects:write`, `endpoints:read`, `endpoints:write`, `routes:read`, `routes:write`, `scenarios:read`, `scenarios:write`, `history:read`; excluding `openid` and `offline_access`).
  - **RFC 8693 token exchange & REST-only boundary:** `apps/mcp` never accesses PostgreSQL or Drizzle and never forwards the original MCP token to REST management endpoints. Each tool invocation checks the single required MCP scope before exchange, then calls `POST /api/auth/oauth2/token` (`grant_type=urn:ietf:params:oauth:grant-type:token-exchange`, `client_secret_basic` with RFC 6749 §2.3.1 form-URL-encoded credentials) to obtain a short-lived (**60-second**), `API_RESOURCE_URL`-bound delegated `at+jwt` (`act.sub = MCP_SERVICE_CLIENT_ID`). Delegated tokens are not cached across MCP requests.
  - **Approved 14 tools & scope mapping:**
    - Projects: `list_projects` (`projects:read`), `create_project` (`projects:write`), `get_project_usage` (`projects:read`).
    - Endpoints: `list_endpoints` (`endpoints:read`), `create_endpoint` (`endpoints:write`), `update_endpoint` (`endpoints:write`).
    - Routes: `list_routes` (`routes:read`), `create_route` (`routes:write`), `update_route` (`routes:write`).
    - Scenarios: `list_scenarios` (`scenarios:read`), `get_scenario` (`scenarios:read`), `create_scenario` (`scenarios:write`), `update_scenario` (`scenarios:write`).
    - History: `get_request_history` (`history:read`).
  - **Pagination, scenario body handling, and confirmation:**
    - Paginated list tools (`list_projects`, `list_endpoints`, `list_routes`, `get_request_history`) default `limit` to `25` (max `100`, max `offset` `1,000,000`) and pass them explicitly to the REST API.
    - `list_scenarios` strips `responseBody` from every returned scenario; `get_scenario` returns the complete scenario.
    - Because MCP `ToolAnnotations` are advisory hints and `elicitInput` is incompatible with stateless `StreamableHTTPServerTransport`, sensitive mutations (`update_endpoint` with `isEnabled: false`, `update_route` with `isEnabled: false`, and all `update_scenario` calls) require an explicit `confirm: true` input parameter (stripped before API `PATCH`), validated prior to token exchange.
  - **Security & production readiness:** All URLs and `MCP_SERVICE_CLIENT_ID`/`MCP_SERVICE_CLIENT_SECRET` (`>= 32` UTF-8 bytes, `https://` URLs) are mandatory in `NODE_ENV=production`. HTTP `fetch` calls use `redirect: "error"` and bounded timeouts, `X-Request-Id` is validated, and credentials/tokens/raw bodies are redacted from errors and logs.
- **Reasoning / trade-offs:** Separating `apps/mcp` behind RFC 8693 token exchange keeps user identity, consent verification, scope enforcement, and resource ownership strictly inside `apps/api` with a 60-second blast radius on delegated tokens, at the cost of one token-exchange hop per tool call.
- **Consequences:** `apps/mcp` can be deployed independently of `apps/api` without database credentials. Deployed on Render (`https://shadowapi-mcp.onrender.com/mcp`) and production-verified with VS Code Copilot and Google Antigravity; other MCP clients and broader security/OAuth edge cases remain pending.

---

## ADR-029 — Neon PostgreSQL direct connection strategy for initial single-instance deployment

- **Status:** Accepted (deployed on Render + Neon with `/ready` verified; Neon cold-start and pooled-runtime scaling reassessment remains open)
- **Context:** ShadowAPI uses `DATABASE_URL` for both the `apps/api` runtime `pg.Pool` (`apps/api/src/db/client.ts`) and the `db:migrate` CLI runner (`apps/api/src/db/migrate.ts`). Neon provides both a direct PostgreSQL endpoint and a PgBouncer transaction-mode pooled endpoint (`-pooler`).
- **Decision:** Use Neon's **direct** PostgreSQL connection endpoint for both API runtime and database migrations during the initial single-instance production deployment (Strategy A).
  - **Configuration:**
    - `DATABASE_URL` is used by both runtime and migrations (no separate `DIRECT_DATABASE_URL` variable is introduced).
    - Non-local `DATABASE_URL` values must include `sslmode=verify-full` (and must not enable `uselibpqcompat=true`).
    - Initial API deployment uses `DATABASE_POOL_MAX=10` (default).
    - Migrations must always target the direct Neon endpoint, never the `-pooler` endpoint.
- **Rationale:**
  - `pg.Pool` sends `statement_timeout`, `idle_in_transaction_session_timeout`, and `application_name` as PostgreSQL startup parameters, which are natively supported on direct connections.
  - Runtime transaction-level advisory locks (`pg_try_advisory_xact_lock`, `pg_advisory_xact_lock`) work as designed inside `db.transaction()`.
  - Migration execution (`db:migrate`) uses session-level advisory locks (`pg_try_advisory_lock` / `pg_advisory_unlock`) that require backend-session affinity, and signal cancellation uses `pg_terminate_backend`.
  - Direct connections avoid PgBouncer transaction-pooling startup-parameter compatibility uncertainty for an initial single-instance deployment.
- **Alternatives considered:**
  - **Strategy B (Pooled runtime connections with direct migration connections):** Deferred until connection scaling requirements justify it and compatibility with existing `pg.Pool` startup parameters has been verified in staging. (Pooled runtime compatibility is currently unverified, not proven incompatible.)
- **Reconsideration conditions:** Revisit pooled runtime connections when:
  - Multiple API instances are introduced.
  - Connection consumption approaches the Neon compute limit.
  - Staging tests establish compatibility with existing PostgreSQL startup parameters (`statement_timeout`, `idle_in_transaction_session_timeout`, `application_name`).
- **Consequences:** Single-instance Render API and `db:migrate` share one straightforward direct `DATABASE_URL` contract with zero application code changes. Neon provisioning, live migration execution, and cold-start behavior remain to be verified in staging.

---

## ADR-030 — Frontend refinement UI patterns and responsive row actions

- **Status:** Accepted (implemented and locally verified in `fdd514d`..`415b7fd` and `03edaca`..`a9ad9e0`; physical-device verification, production build, and full multi-spec E2E pending)
- **Context:** As management tables and detail views grew across endpoints, routes, API keys, CORS rules, and scenarios, inline action clusters crowded mobile viewports and row hover/control styling varied across surfaces. Additionally, on the public landing page, scrolling caused `PublicHeader` to apply `pointer-events-none` on `<header>`, which inherited into the mobile `<dialog>` drawer and blocked mobile interactions.
- **Decision:**
  - **Shared `OverflowMenu`:** Adopt `OverflowMenu` (`apps/web/src/components/ui/OverflowMenu.tsx`) as the common responsive secondary-action pattern across management lists, using a transparent borderless default trigger with `surface-hover` hover/open states, preserved `40×40px` touch target, and disabled-state precedence (`03edaca`).
  - **Public mobile navigation `<dialog>`:** Preserve `pointer-events-none` on the scrolled `<header>` for desktop click-through, explicitly restore `pointer-events-auto` on the mobile `<dialog>`, lock background `body`/`html` scroll while open with cleanup, and close the drawer on `AuthCtaButton` activation (`a9ad9e0`).
  - **Responsive action consolidation:** Consolidate secondary row actions into overflow menus on mobile viewports while preserving direct inline desktop actions (`EndpointRegistryTable`, `DashboardEndpointsPanel`, `EndpointRoutesSection`, `EndpointApiKeysSection`, `CorsRuleList`, `RouteScenariosSection`).
  - **Subtle interactive row feedback:** Standardize interactive row hover styling on the `--surface-hover-subtle` design token (`surface-hover-subtle`).
  - **Accessible password visibility toggle:** Preserve a minimum `36px` touch target on the password visibility toggle button in `PasswordField` (`apps/web/src/components/auth/PasswordField.tsx`).
- **Reasoning / trade-offs:** Consolidating mobile secondary actions into one accessible menu prevents horizontal crowding without hiding primary or desktop workflows, while a borderless transparent trigger avoids visual clutter. Restoring `pointer-events-auto` directly on `<dialog>` fixes top-layer touch/pointer inheritance without sacrificing floating-header click-through.
- **Consequences:** New management row components should reuse `OverflowMenu` and `surface-hover-subtle` instead of introducing custom per-table dropdowns or ad-hoc hover states, and any `<dialog>` nested inside a `pointer-events-none` container must explicitly set `pointer-events-auto`.

---

## Decision status summary

| ADR | Topic | Status |
|---|---|---|
| 001 | Modular monolith | Accepted |
| 002 | Single Express app (management + mock serving) | Accepted (in principle) |
| 003 | PostgreSQL + Drizzle ORM | Accepted — one PostgreSQL database, Drizzle Kit migrations, Drizzle ORM query layer, pooled TCP `pg` runtime architecture, and locked `db:migrate` runner accepted |
| 004 | Same-origin proxy auth boundary + Better Auth | Accepted — auth forwarding route, Better Auth Express mounting, session middleware, API integration tests, management API proxy (`37d297f`), and frontend sign-up/sign-in/dashboard implemented; Google OAuth MCP flow production-verified in VS Code Copilot & Antigravity; standalone web Google OAuth production-verified in Firefox |
| 005 | URL-based named scenarios | Accepted (superseded and generalized by ADR-018) |
| 006 | Stable routing identifiers | Superseded by ADR-019 (endpoints.public_id routing; projects.id is internal) |
| 007 | Best-effort async history, no queue | Accepted — best-effort asynchronous request history recording, authenticated history retrieval endpoint, seven-day retention cleanup, endpoint history UI (with filters), and Request Tester UI implemented and verified |
| 008 | Vercel / Render / Neon deployment | Proposed — partially validated |
| 009 | History metadata only | Accepted — metadata-only recording implemented and verified in mock serving |
| 010 | No arbitrary JS responses | Accepted |
| 011 | TypeScript across the stack | Proposed |
| 012 | npm-workspace monorepo layout | Proposed |
| 013 | Resource limits and quotas | Accepted for revised limits (1 MiB payloads, 8 MiB transport parser, 30s delay, 20 scenarios per route, 20 conditions, condition and header size limits, 7-day retention) |
| 014 | Initial hard-deletion semantics | Accepted (cascading deletes across endpoints, routes, scenarios, API keys, history, and usage) |
| 015 | Approved initial data-model decisions | Accepted (hierarchy: projects → endpoints → routes → scenarios → scenario_conditions; updated by ADR-018–021) |
| 016 | Self-hosted Better Auth persistence in one PostgreSQL database | Accepted for architecture — auth foundation, schema, migration steps 1 & 2, Express mounting, session middleware, email/password flows, project CRUD, management API proxy (`37d297f`), and full account deletion cascade (`DELETE /api/account`) implemented; Google OAuth MCP flow production-verified in VS Code Copilot & Antigravity; standalone web Google OAuth production-verified in Firefox |
| 017 | Node.js >= 22.9 runtime baseline (built-in `.env` loading) | Accepted (tooling constraint) |
| 018 | Scenario selection, conditional rules, priority evaluation, and comparison semantics | Accepted (maximum 20 scenarios per route, AND logic, priority 1–1000, default fallback; scenario CRUD, pure evaluator, and mock integration implemented and verified) |
| 019 | Endpoint routing, path normalization, segment-by-segment decoding, and HTTP method handling | Accepted — endpoint CRUD, route path normalization, route CRUD, and public mock routing with HEAD/GET fallback implemented and verified |
| 020 | Request admission, quota accounting, and failure simulation | Accepted — atomic monthly quota admission service, failure simulation, and mock serving integration implemented and verified (429 Too Many Requests, HEAD suppression, fail closed) |
| 021 | Public mock CORS policy and API key authentication | Accepted |
| 022 | Built-in request tester execution runner and server route | Accepted — Stage 1 + Task 2A committed (`8fc92e6`); Task 2B Request Tester UI committed (`0611690`); live multi-process integration unverified |
| 023 | Signed client-IP forwarding and Express authentication rate limiting | Accepted — Tasks 1B-1 through 1B-3B implemented, locally verified, and committed (`7cb468f`, `40c96fb`, `b277e1d`, `a78a54d`); production deployment verification pending |
| 024 | Separate liveness and readiness probes | Accepted — implemented, locally verified, and committed (`f82263a`); `/health` recommended for Render, dashboard configuration unverified |
| 025 | Production environment validation | Accepted — implemented and locally verified; deployment unverified |
| 026 | Structured logging, request IDs, and redaction | Accepted — implemented and locally verified; deployment unverified |
| 027 | HTTP timeouts, management rate limiting, pagination, creation caps, and database timeout classification | Accepted — implemented and locally verified; deployment unverified |
| 028 | Remote MCP service, OAuth 2.1 + RFC 8693 token exchange, and REST-only tool boundary | Accepted — implemented and locally/CI verified; deployed on Render and production-verified in VS Code Copilot (14/14 tools discovered and exercised, persistence verified) and Google Antigravity (14 tools discovered; project listing and detail retrieval verified); other MCP clients, broader security, and OAuth edge-case testing pending |
| 029 | Neon PostgreSQL direct connection strategy for initial single-instance deployment | Accepted — Strategy A deployed on Render + Neon (`/ready` verified); Neon cold-start and pooled-runtime scaling reassessment open |
| 030 | Frontend refinement UI patterns and responsive row actions | Accepted — `OverflowMenu` (transparent borderless trigger), `PublicHeader` mobile `<dialog>` `pointer-events-auto` + scroll lock, mobile action consolidation, `surface-hover-subtle`, and 36px `PasswordField` touch target implemented (`fdd514d`..`415b7fd`, `03edaca`..`a9ad9e0`); physical-device verification pending |
