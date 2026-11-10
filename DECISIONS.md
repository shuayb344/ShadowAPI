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
deployment (Phase 6).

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

- **Status:** Partially accepted. One PostgreSQL database and Drizzle Kit as the sole migration
  workflow are accepted in ADR-016. Drizzle ORM is accepted as the query layer for authentication
  and application data. The runtime driver (HTTP vs. pooled TCP), the pooling strategy, and the
  migration connection strategy remain proposed.
- **Context:** Data is relational (users → projects → endpoints → scenarios → history) and needs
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
  - **Management API proxy — not implemented.** Only `/api/auth/*` is forwarded.
  - **Google OAuth — conditionally configured, not verified end-to-end.** The backend factory
    registers the Google social provider if credentials are present, but credentials, callback,
    and live OAuth flow are unverified.
  - **End-to-end multi-process browser validation — not done.** A combined browser-to-proxy-to-Express
    live test suite has not been executed, and nothing is deployed.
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
  Express mounting, session middleware, and database integration tests are implemented. Live
  end-to-end browser testing through the proxy, Google OAuth callback verification, and management
  API proxying remain to be completed.

## ADR-005 — Named scenarios selected via a URL query parameter

- **Status:** Accepted
- **Context:** Callers need to select a specific response outcome, and selection must not depend
  on mutable dashboard state.
- **Decision:** Select a scenario through the request URL, e.g.
  `/mock/<project-id>/<path>?scenario=<name>`; an omitted or empty `scenario` selects
  `success`.
- **Reasoning / trade-offs:** Stateless, reproducible, shareable, and safe against cross-user
  interference. Trade-off: scenario name becomes part of the caller-facing contract, so renames
  change URLs.
- **Consequences:** Unknown scenarios must return a predictable error. Scenario names are
  unique within an endpoint and validated.

## ADR-006 — Stable project identifiers for public mock routing

- **Status:** Accepted
- **Context:** Project and resource names are user-editable; routing on names is fragile and
  collides.
- **Decision:** A project's UUID primary key is also its stable, non-editable public routing
  identifier. Do not add a separate public project identifier for the initial model.
- **Reasoning / trade-offs:** Renames never break URLs and one identifier avoids unnecessary
  duplicated identity. The UUID is opaque, but public availability does not make it an
  authorization credential.
- **Consequences / open questions:** Every management operation must still authenticate and
  enforce ownership on the backend; client-supplied IDs are lookup keys only. Exact public URL
  format and endpoint-path collision behavior remain unresolved (see ADR-015).

## ADR-007 — Best-effort asynchronous request history without a queue

- **Status:** Accepted (in principle, with documented limitation); implementation unverified
- **Context:** History is required in the first release, but blocking responses on persistence is
  undesirable and a broker/worker is out of scope.
- **Decision:** After preparing/sending the mock response, record history asynchronously in the
  same process using PostgreSQL.
- **Reasoning / trade-offs:** Low latency, no extra infrastructure. Trade-off: not guaranteed
  delivery; entries may be lost on crash or DB failure.
- **Consequences:** History write failures must not resend the response, must not cause an
  unhandled rejection, and must be logged. Request-history retention is approved as **7 days**
  (ADR-016); history page size **50 default / 100 maximum** remains proposed (ADR-013). Entries
  can be lost after process termination or a database failure. Reconsider the no-queue approach
  only if reliability needs or observed usage justify durable processing.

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
  deployment. Re-check vendor limits before launch. No deployment is configured or verified yet.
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

## ADR-012 — Simple npm-workspace monorepo

- **Status:** Proposed
- **Context:** Frontend and backend are separate deployables but share the repository.
- **Decision (proposed):** A simple monorepo with root npm workspace configuration:
  `apps/web` for Next.js and `apps/api` for Express.
- **Reasoning / trade-offs:** Shared tooling and one place to run checks, without heavy build
  orchestration. Trade-off: some npm workspace configuration overhead.
- **Consequences / open questions:** No Turborepo or shared package unless later justified.
  Confirm workspace and script layout during Phase 1.

## ADR-013 — Initial resource limits

- **Status:** Partially accepted — seven-day request-history retention is approved; the remaining
  limits are proposed and subject to validation.
- **Context:** Unbounded payload sizes, delays, scenario counts, and history storage are abuse
  and reliability risks.
- **Decision:** Enforce these on the backend:
  - Maximum **10 scenarios per endpoint** (proposed initial default, not permanently approved).
  - Maximum incoming request body: **64 KiB** (proposed).
  - Maximum configured JSON response body: **64 KiB** (proposed).
  - Maximum artificial delay: **5,000 ms** (proposed).
  - Request-history retention: **7 days** (approved in ADR-016).
  - History page size: **50 by default, 100 maximum** (proposed).
- **Reasoning / trade-offs:** Bounds resource use and protects availability. Trade-off: some
  legitimate large payloads and long delays are rejected.
- **Consequences:** All limits are enforced server-side; frontend validation is insufficient.
  Header count/size limits still to be defined. The retention value is approved, but its
  enforcement mechanism is unresolved. The remaining values may change after validation.

## ADR-014 — Initial hard-deletion semantics

- **Status:** Accepted
- **Context:** Deleting projects, endpoints, and scenarios must have predictable outcomes and
  must not leave orphaned records. Soft deletion has no approved recovery or audit requirement.
- **Decision:** Use hard deletion for the initial version; do not add soft-delete flags without an
  approved recovery or audit requirement.
  - Deleting a scenario removes it from future use and is rejected if it is the endpoint's last
    scenario. Its request-history rows are retained, their scenario reference is cleared, and the
    scenario name is preserved when needed for display.
  - Deleting an endpoint deletes its scenarios and associated request history.
  - Deleting a project deletes its endpoints, scenarios, and associated request history.
  - Every management deletion enforces ownership on the backend.
  - User deletion hard-deletes the authentication user and cascades through the user's owned
    projects, endpoints, scenarios, and request history (ADR-016).
- **Reasoning / trade-offs:** The behavior is simple and avoids orphaned resources while
  preserving history for scenario-only deletion. Endpoint/project deletion is destructive and
  also removes related history.
- **Consequences:** Foreign-key actions or explicit transactional cleanup must implement these
  outcomes and be tested. Authentication table relationships, the user-to-project foreign key,
  and user-deletion cascade are recorded in ADR-016; the generated schema and delete behavior
  still require verification. See ADR-015 and ADR-016.

---

## ADR-015 — Approved initial data-model decisions

- **Status:** Accepted for the initial product model; implementation details remain open where
  noted below.
- **Context:** The initial product needs user-owned mock configuration, public routing, named
  response scenarios, and privacy-conscious request history. These choices must be documented
  before selecting ORM schemas or writing migrations.
- **Decision:** The initial resource hierarchy is user → project → endpoint → scenario, with
  request-history records for mock requests. Users own projects; projects contain endpoints;
  endpoints contain scenarios. Request history records metadata only.
- **Project identity:** Use one UUID as both the project's database primary key and its public
  routing identifier. A public UUID is a lookup key, never proof of authorization. Enforce
  ownership in the backend for every management operation; resource IDs supplied by a client are
  not authorization credentials.
- **Endpoint routing:** Initially match exact paths only; do not support parameterized paths or
  wildcard patterns. Endpoint uniqueness is scoped by project, HTTP method, and normalized path.
  Exact normalization rules must be decided before implementation.
- **Scenarios:** Names are unique within an endpoint and are intended to be lowercase and
  URL-safe; their exact allowed character set and validation rules remain open. Reserve `success`
  as the default scenario name. Create an endpoint and its `success` scenario in one database
  transaction. Its response configuration can be edited, but it cannot be renamed or deleted.
  An endpoint must retain at least one scenario. Other scenario names may be changed when the new
  name is valid and unique.
- **Request history:** Store metadata only, not complete request or response bodies, and do not
  store arbitrary query strings. When a scenario is deleted, retain its history, clear the
  scenario foreign key, and preserve the scenario name when needed for display. Deleting an
  endpoint or project deletes associated scenarios and history.
- **Deletion:** Use hard deletion initially. Do not add soft-delete flags without an approved
  recovery or audit requirement. User deletion cascades through the user's owned application data
  (ADR-016).
- **Consequences / unresolved decisions:** Authentication persistence is now recorded in
  ADR-016: Better Auth is self-hosted in Express, shares one PostgreSQL database, owns the `auth`
  schema, and owns `auth.user`; the application owns the `public` schema. Seven-day request-history
  retention is also approved in ADR-016. Exact endpoint path normalization (including trailing
  slashes, case, and percent encoding), scenario-name character rules, maximum scenarios per
  endpoint (10 remains proposed), other unapproved resource limits, and the exact public URL
  format remain unresolved. PostgreSQL/Drizzle connection details retain the status in ADR-003.
  No ORM schema or migration is implied by this decision.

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
    The intended behavior is that sessions and linked authentication accounts are invalidated
    with the user, but Better Auth's actual deletion and cascade behavior remains unverified.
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
    The deletion mechanism, scheduling, and indexes remain implementation details to be designed.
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
  - **Unverified items remaining:** Cross-schema migration step 2 (`public.projects.owner_id` foreign
    key referencing `auth.user.id`), Google OAuth callback execution, full application account deletion
    cascade through projects/endpoints/history, client IP handling and rate limiting behind the proxy,
    seven-day retention enforcement, and live deployment.
- **Consequences / pending verification:**
  - Confirm the generated `auth` schema uses `pgSchema("auth")` and creates the schema, tables,
    indexes, and foreign keys expected by Better Auth (verified on `shadowapi_dev`).
  - Confirm `auth.user.id` is a PostgreSQL UUID with an appropriate default (verified:
    `pg_catalog.gen_random_uuid()`), and confirm how Better Auth returns that ID at its API boundary.
  - Confirm Better Auth's generated session and account relationships to `auth.user` (verified:
    cascades on delete in migration), and verify that user deletion invalidates sessions rather than
    leaving usable rows behind.
  - Confirm Drizzle Kit generates a valid cross-schema foreign key and orders schema/table
    creation correctly on a freshly created test database when migration step 2 (`public`) is added.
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
  - Design and test the seven-day retention deletion mechanism, including its index and execution
    schedule.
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

## Decision status summary

| ADR | Topic | Status |
|---|---|---|
| 001 | Modular monolith | Accepted |
| 002 | Single Express app (management + mock serving) | Accepted (in principle) |
| 003 | PostgreSQL + Drizzle ORM | Partially accepted — one PostgreSQL database, Drizzle Kit migrations, and Drizzle ORM as query layer accepted; driver, pooling, and migration connection proposed |
| 004 | Same-origin proxy auth boundary + Better Auth | Accepted — auth forwarding route, Better Auth Express mounting, session middleware, API integration tests, and frontend sign-up/sign-in/dashboard implemented; management proxy, Google OAuth, and live deployment pending |
| 005 | URL-based named scenarios | Accepted |
| 006 | Stable project identifiers | Accepted |
| 007 | Best-effort async history, no queue | Accepted in principle — implementation unverified |
| 008 | Vercel / Render / Neon deployment | Proposed — partially validated |
| 009 | History metadata only | Accepted |
| 010 | No arbitrary JS responses | Accepted |
| 011 | TypeScript across the stack | Proposed |
| 012 | npm-workspace monorepo layout | Proposed |
| 013 | Initial resource limits | Partially accepted — 7-day history retention approved; other limits proposed |
| 014 | Initial hard-deletion semantics | Accepted (user deletion cascade defined in ADR-016) |
| 015 | Approved initial data-model decisions | Accepted (listed implementation and product details unresolved) |
| 016 | Self-hosted Better Auth persistence in one PostgreSQL database | Accepted for architecture — auth foundation, schema, migration step 1, Express mounting, session middleware, and email/password flows implemented; migration step 2 (public), Google OAuth, and full account deletion cascade pending |
| 017 | Node.js >= 22.9 runtime baseline (built-in `.env` loading) | Accepted (tooling constraint) |