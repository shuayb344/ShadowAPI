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

- **Status:** Proposed — needs validation
- **Context:** Data is relational (users → projects → endpoints → scenarios → history) and needs
  transactional integrity and foreign keys.
- **Decision (proposed):** Use PostgreSQL with Drizzle ORM and typed migrations.
- **Reasoning / trade-offs:** Relational integrity, a mature managed option (Neon), and
  TypeScript-native typed queries. Trade-off: an ORM schema/migration layer to maintain.
- **Consequences / open questions:** Adopt a pooled connection for application runtime after
  verifying driver compatibility (HTTP driver vs. pooled TCP), controlled migrations via Drizzle
  Kit, Docker Compose for local PostgreSQL (subject to implementation review), and a separate
  test database for integration tests. The exact Neon driver, pooling behavior, migration
  connection strategy, concrete schema, keys, uniqueness, and deletion semantics require
  validation.

## ADR-004 — Same-origin proxy authentication boundary with Better Auth (preferred candidate)

- **Status:** Proposed — needs implementation validation
- **Context:** The product needs email/password plus Google OAuth, session management, and a
  clean Express integration. A cross-origin frontend/API split risks third-party-cookie problems
  (e.g. Safari ITP) for the session cookie.
- **Decision (proposed):** Use Better Auth as the authentication library, with a same-origin
  proxy boundary:
  - The browser accesses only the Next.js frontend.
  - The frontend hosting layer proxies authentication and management API requests to Express.
  - Public mock requests may call the Express backend's public hostname directly.
- **Reasoning / trade-offs:** Keeps the session cookie first-party (avoiding Safari ITP and
  cross-origin cookie pitfalls) and avoids exposing management routes on the public backend
  hostname. Trade-off: proxy configuration and forwarded headers must be handled correctly.
- **Validation findings:** Handler must be mounted before body parsing; **ESM-only**; CORS needs
  `credentials: true`; Google requires a correctly set `baseURL`; default callback path is
  `/api/auth/callback/google`; `trustedOrigins` must include the frontend origin.
- **Requirements to satisfy (details to be finalized; no final env-var names or config files are
  invented here):**
  - **Base URL:** set to the frontend's public origin so the OAuth callback URL is correct.
  - **Trusted origins:** include the frontend origin (and the Express public origin for mock
    routes as needed).
  - **OAuth callback URL:** registered with Google for the frontend origin's callback path.
  - **Credentials:** cookies included on proxied requests; CORS `credentials: true` if any direct
    cross-origin browser call remains.
  - **Proxy headers:** forward host/origin/scheme so the auth layer sees the correct origin.
  - **ESM:** the backend build must be ESM (CommonJS is unsupported).
  - **Middleware ordering:** mount the Better Auth handler before body-parsing middleware.
- **Consequences / open questions:** Validate the above with a small integration test before
  broadening implementation. Confirm session storage schema and whether to self-host Better Auth
  or use Neon's Managed Better Auth.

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

## ADR-006 — Stable internal identifiers for public mock routing

- **Status:** Accepted
- **Context:** Project and resource names are user-editable; routing on names is fragile and
  collides.
- **Decision:** Public mock URLs use a stable, non-editable project identifier (not the display
  name).
- **Reasoning / trade-offs:** Renames never break URLs; identifiers can be treated as opaque.
  Trade-off: URLs are less human-readable than slugs.
- **Consequences / open questions:** Exact identifier format (UUID vs. short opaque id), whether
  slugs are added as an alias, and collision-avoidance across endpoints/paths are subject to
  review. Identifiers are opaque and not proof of authorization for management operations.

## ADR-007 — Best-effort asynchronous request history without a queue

- **Status:** Accepted (in principle, with documented limitation); implementation unverified
- **Context:** History is required in the first release, but blocking responses on persistence is
  undesirable and a broker/worker is out of scope.
- **Decision:** After preparing/sending the mock response, record history asynchronously in the
  same process using PostgreSQL.
- **Reasoning / trade-offs:** Low latency, no extra infrastructure. Trade-off: not guaranteed
  delivery; entries may be lost on crash or DB failure.
- **Consequences:** History write failures must not resend the response, must not cause an
  unhandled rejection, and must be logged. Proposed retention limits: **7 days**; history page
  size **50 default / 100 maximum** (ADR-013). Entries can be lost after process termination or a
  database failure. Reconsider the no-queue approach only if reliability needs or observed usage
  justify durable processing.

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
- **Context:** Request/response bodies may contain PII, tokens, or secrets.
- **Decision:** Persist metadata only (ids, method, path, status, timing, match outcome).
- **Reasoning / trade-offs:** Reduces privacy and security risk and storage cost. Trade-off:
  less debugging detail, which is an intentional trade.
- **Consequences:** Retention policy and size limits must be defined and enforced.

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

## ADR-013 — Proposed initial resource limits

- **Status:** Proposed — subject to validation
- **Context:** Unbounded payload sizes, delays, scenario counts, and history storage are abuse
  and reliability risks.
- **Decision (proposed):** Enforce these on the backend:
  - Maximum **10 scenarios per endpoint** (proposed initial default, not permanently approved).
  - Maximum incoming request body: **64 KiB**.
  - Maximum configured JSON response body: **64 KiB**.
  - Maximum artificial delay: **5,000 ms**.
  - Request-history retention: **7 days**.
  - History page size: **50 by default, 100 maximum**.
- **Reasoning / trade-offs:** Bounds resource use and protects availability. Trade-off: some
  legitimate large payloads and long delays are rejected.
- **Consequences:** All limits are enforced server-side; frontend validation is insufficient.
  Header count/size limits still to be defined. Values may change after validation.

## ADR-014 — Deletion semantics

- **Status:** Proposed — to be finalized during schema design
- **Context:** Deleting projects, endpoints, and scenarios must not orphan records or history.
- **Decision (proposed):**
  - Deleting a scenario removes it from future use.
  - Endpoints retain at least one scenario; deleting the last scenario is rejected.
  - Deleting an endpoint deletes its scenarios and associated history.
  - Deleting a project deletes its endpoints, scenarios, and associated history.
  - Ownership is verified for every relevant operation.
- **Reasoning / trade-offs:** Simple, predictable, ownership-scoped deletion. Trade-off:
  destructive; history is removed along with the endpoint/project.
- **Consequences:** Database deletion behavior (foreign-key cascades or explicit cleanup) must
  match these rules and be tested. History references may be null when records are unavailable.

---

## Decision status summary

| ADR | Topic | Status |
|---|---|---|
| 001 | Modular monolith | Accepted |
| 002 | Single Express app (management + mock serving) | Accepted (in principle) |
| 003 | PostgreSQL + Drizzle ORM | Proposed — needs validation |
| 004 | Same-origin proxy auth boundary + Better Auth | Proposed — needs implementation validation |
| 005 | URL-based named scenarios | Accepted |
| 006 | Stable project identifiers | Accepted |
| 007 | Best-effort async history, no queue | Accepted in principle — implementation unverified |
| 008 | Vercel / Render / Neon deployment | Proposed — partially validated |
| 009 | History metadata only | Accepted |
| 010 | No arbitrary JS responses | Accepted |
| 011 | TypeScript across the stack | Proposed |
| 012 | npm-workspace monorepo layout | Proposed |
| 013 | Initial resource limits | Proposed — subject to validation |
| 014 | Deletion semantics | Proposed — finalize in schema design |