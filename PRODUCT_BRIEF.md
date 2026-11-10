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
3. Create an endpoint by selecting an HTTP method and path.
4. Configure its response status, JSON body, headers, and artificial delay.
5. Create named scenarios for different outcomes.
6. Copy a scenario URL.
7. Call that URL from an application, browser (where appropriate), or API client.
8. Use the built-in dashboard tester to inspect the response.
9. Review request history to understand how the mock endpoint has been used.
10. Edit, duplicate, enable, disable, and delete their own resources.

Configuring a mock must not require users to write custom mocking code.

## 4. Functional requirements

### 4.1 Authentication — [APPROVED]

- Email/password authentication.
- Google sign-in.
- Protect all management operations.
- Enforce resource ownership on the backend.
- Public callers can use mock URLs without a ShadowAPI account.

**[APPROVED] Authentication boundary.** Authentication and management API requests are served
same-origin from the frontend: the browser talks only to the Next.js frontend, which proxies
management/authentication requests to Express. Public mock requests may call the Express
backend's public hostname directly. This keeps the session cookie first-party and avoids
third-party-cookie problems (e.g. Safari ITP). The `/api/auth/*` forwarding route is implemented
and tested; the management API proxy is not yet implemented (see `DECISIONS.md`, ADR-004).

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
  access, and sign-out invalidation.
- **Frontend:** The Next.js frontend has a shared Better Auth client, functional sign-up (`/sign-up`)
  and sign-in (`/sign-in`) pages that redirect to `/dashboard` upon success, and a protected
  dashboard (`/dashboard`) that verifies session state, prevents content flashing, and provides a
  sign-out action with a synchronous concurrency lock.
- **Pending:** Google OAuth end-to-end flow, management API proxying, project CRUD, resource
  ownership enforcement across application entities, and a complete browser-to-deployed
  authentication flow are not yet implemented or verified.

### 4.2 Projects — [APPROVED]

Users can create, list, view, rename, and delete projects. A project groups related endpoints.

Deleting a project must have clearly defined behavior for its endpoints, scenarios, and
request history. Orphaned records must be avoided.

### 4.3 Endpoints — [APPROVED]

Users can create, view/list, edit, duplicate, enable/disable, and delete endpoints.

An endpoint defines at least:

- HTTP method.
- Route path.
- One or more named scenarios.
- Enabled/disabled state.
- Creation and modification timestamps.

**[APPROVED] Initial routing:** match exact paths only; parameterized paths and wildcard
patterns are out of scope. Endpoint uniqueness is scoped to project, HTTP method, and normalized
path. Exact path normalization rules (including trailing slashes, case, and percent encoding)
remain unresolved and must be defined before implementation (see `DECISIONS.md`, ADR-015).

Support common HTTP methods appropriate for mocking: GET, POST, PUT, PATCH, DELETE.
**[NEEDS VALIDATION]** Whether any additional methods are needed.

### 4.4 Response configuration — [APPROVED]

A scenario can configure:

- HTTP status code.
- JSON response body.
- Response headers.
- Artificial response delay.

Validation must reject invalid status codes, malformed JSON where raw JSON input is expected,
unsafe headers, and out-of-range delays.

Limits must be defined for request bodies, response bodies, header counts and sizes, and
configured delays. Initial proposed limits, enforced by the backend and subject to validation:

- Maximum incoming request body: 64 KiB.
- Maximum configured JSON response body: 64 KiB.
- Maximum artificial delay: 5,000 ms.
- Header count/size limits: still to be defined **[NEEDS VALIDATION]**.

See `DECISIONS.md` (ADR-013).

Users must not be able to execute arbitrary JavaScript as part of response generation.

### 4.5 Named scenarios — [APPROVED]

- Every new endpoint receives a default `success` scenario.
- The default scenario returns HTTP 200 and a simple valid JSON response.
- Users can create, edit, duplicate, delete, and rename scenarios, except that the reserved
  `success` scenario cannot be renamed or deleted. Its response configuration can be edited.
- Scenario names are unique within their endpoint and should be lowercase and URL-safe. The
  exact allowed characters and validation rules remain unresolved (see `DECISIONS.md`, ADR-015).
- Each scenario defines its own response configuration.
- Every new endpoint and its default `success` scenario are created together in one database
  transaction.
- **[PROPOSED] Maximum 10 scenarios per endpoint** — a proposed initial default, not a
  permanently approved value. The limit must be enforced by the server; frontend-only
  validation is insufficient.
- An endpoint must retain at least one valid scenario.
- Scenario selection is based on the request URL, not mutable global dashboard state.

Example scenarios:

| Name | Status |
|---|---:|
| success | 200 |
| not-found | 404 |
| server-error | 500 |

The built-in tester must let users choose a scenario and execute a request.

### 4.6 Mock URL structure — [APPROVED] shape, [NEEDS VALIDATION] final convention

Use the project's UUID primary key as its stable public routing identifier, rather than relying
on a user-editable project name. This public identifier is not proof of authorization for
management operations. The exact public URL format remains unresolved. Illustrative URLs:

```
https://<mock-host>/mock/<project-id>/products?scenario=success
https://<mock-host>/mock/<project-id>/products?scenario=not-found
```

These are examples, not finalized production URLs. The routing convention and
collision-avoidance strategy must be confirmed during architecture design.

**[APPROVED] Hosting boundary.** Management and authentication traffic is same-origin behind the
frontend proxy, while public mock requests may be sent directly to the Express backend's public
hostname. For authentication, the Next.js `/api/auth/*` forwarding route, frontend auth client,
and sign-up, sign-in, and dashboard pages are implemented; the general management API proxy,
public mock routing, and live deployment are not yet implemented. See §4.1 and `DECISIONS.md`
(ADR-004).

Expected behavior:

- A valid endpoint and scenario produce the configured response.
- An omitted scenario selects `success`.
- An unknown scenario produces a predictable error.
- An unknown endpoint produces a predictable not-found response.
- Disabled endpoints do not serve their configured mock response.
- Invalid requests fail safely.
- One user's dashboard changes cannot unexpectedly alter another caller's selected scenario.

Exact duplicate routes after the approved path normalization must be rejected by the endpoint
uniqueness rule. Normalization remains unresolved. HTTP method mismatch behavior must be defined
and tested.

### 4.7 Built-in tester — [APPROVED]

A dashboard interface to execute a mock request and display:

- HTTP status code.
- Response body.
- Response headers.
- Total duration.
- Configured delay.
- A useful error message when the request fails.

The tester should make it easy to reproduce scenarios without leaving the dashboard.

### 4.8 Request history — [APPROVED] with documented best-effort limitation

Request history is part of the first release. Record metadata such as:

- Request ID.
- Timestamp.
- Project, endpoint, and scenario identifiers where available.
- HTTP method and path.
- Response status.
- Total duration.
- Configured delay.
- Whether endpoint and scenario matching succeeded.

Do not store complete request or response bodies or arbitrary query strings. These may contain
personal information, authorization tokens, or other secrets. If a scenario is deleted, retain
its historical request records, clear the scenario reference, and preserve the scenario name
when needed for display. Deleting an endpoint or project deletes its associated request history
(see `DECISIONS.md`, ADR-014 and ADR-015).

**[APPROVED] Retention.** Request-history retention is **7 days** (ADR-016). The deletion
mechanism and indexes remain to be designed. **[PROPOSED] Paging:** history page size **50 by
default, 100 maximum**. Retention and paging must be enforced by the backend (see `DECISIONS.md`,
ADR-007 and ADR-013).

**Initial approach:** record history asynchronously after preparing/sending the mock response,
using PostgreSQL and the existing application process. No message broker or separate worker
service in the first release.

This is **best-effort**, not guaranteed delivery. History entries may be lost if the process
terminates or the database write fails. The history failure path must not:

- cause an already-sent mock response to be sent again, or
- produce an unhandled promise rejection.

Tests must verify that:

- Successful history writes contain the expected metadata.
- History-write failures do not prevent the mock response from being delivered.
- History failures are observable through appropriate logging.
- Retention and size limits are enforced.

Reconsider this approach if reliability requirements or observed usage justify durable
asynchronous processing.

### 4.9 Deletion semantics — [APPROVED]

- Use hard deletion initially; do not add soft-delete flags without an approved recovery or audit
  requirement.
- Deleting a scenario removes it from future use. The reserved `success` scenario cannot be
  deleted, and an endpoint must retain at least one scenario. History for a deleted non-default
  scenario is retained with the scenario reference cleared and its name preserved when needed for
  display.
- Deleting an endpoint deletes its scenarios and associated history.
- Deleting a project deletes its endpoints, scenarios, and associated history.
- Ownership must be verified on the backend for every management operation.
- Deleting an authentication user hard-deletes the user and cascades through that user's
  projects, endpoints, scenarios, and request history. Session and linked-account invalidation is
  intended behavior; Better Auth's actual deletion and cascade behavior is pending verification
  (ADR-016).

The database foreign-key actions or explicit cleanup strategy must implement these semantics;
the implementation details remain for schema design and verification (see `DECISIONS.md`, ADR-014,
ADR-015, and ADR-016).

## 5. Non-functional requirements — [APPROVED]

### Security

- Authenticate all management operations.
- Check resource ownership on the backend for every relevant operation.
- Validate all user-controlled input.
- Restrict response header names and values; avoid header injection.
- Apply request size limits.
- Apply reasonable rate limits and resource limits.
- Avoid leaking secrets or internal stack traces.
- Do not trust user-supplied project IDs or endpoint IDs as proof of authorization.

### Reliability

- Use consistent error responses.
- Handle database errors deliberately.
- Provide health checks.
- Handle invalid routes and unsupported methods predictably.
- Avoid unhandled asynchronous errors.
- Document known limitations.

### Performance

- Keep mock-response handling simple.
- Avoid waiting for history persistence before responding, subject to the chosen
  best-effort history design.
- Apply configurable delays within a bounded range.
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

- Authentication integration.
- Management API.
- Authorization and ownership checks.
- Project and endpoint management.
- Scenario management.
- Mock request matching and response generation.
- Request-history recording.
- Shared validation and error handling.

The Next.js frontend would communicate with the management API. Management and authentication
requests are proposed to be served same-origin through a frontend proxy; public mock requests
may be sent directly to the Express backend's public hostname (see §4.1). PostgreSQL is the
source of truth for authentication, projects, endpoint configurations, scenarios, and history.
Better Auth is self-hosted in Express and owns the `auth` schema; the application owns `public`
(ADR-016).

**[PROPOSED] Repository layout.** A simple npm-workspace monorepo: `apps/web` (Next.js) and
`apps/api` (Express). No Turborepo or shared package unless later justified.

**[APPROVED] Database access.** One PostgreSQL database; Drizzle Kit as the only migration
workflow; Docker Compose for local PostgreSQL; and a separate test database for integration
tests. Better Auth generates the authentication schema source, and Drizzle Kit generates and
applies reviewed migrations in two steps: the `auth` tables first, then the `public` tables and
cross-schema foreign keys. `auth migrate` and `drizzle-kit push` are not used (ADR-016). Drizzle
ORM is the query layer for authentication and application data; the runtime driver, pooling
strategy, and migration connection strategy remain unresolved under ADR-003.

The authentication persistence and migration workflow are approved (ADR-016). The same-origin
authentication boundary, generated schema fields and constraints, module structure, deployment
configuration, and frontend/backend origins remain subject to implementation validation.

Do not introduce microservices for the first release. **[APPROVED]**

## 8. Initial data model

**[APPROVED]** The initial resource hierarchy is user → project → endpoint → scenario, with
request-history records for mock requests. The approved relationships and behavior are recorded
in `DECISIONS.md` (ADR-014 and ADR-015). Project UUIDs are both database primary keys and public
routing identifiers; they are not authorization credentials.

Authentication persistence is approved in ADR-016: Better Auth is self-hosted in Express, shares
one PostgreSQL database, owns the `auth` schema, and owns `auth.user`; the application owns
`public`. Authentication user IDs are intended to be UUIDs, subject to generated-schema
verification. `public.projects.owner_id` references `auth.user.id` with `ON DELETE CASCADE`.
Seven-day request-history retention is approved; the exact enforcement mechanism remains open.

The exact generated authentication tables and columns, foreign-key actions, indexes, schema
implementation, path normalization, scenario-name validation, and remaining unapproved resource
limits must be finalized and verified before migrations. History references to a deleted scenario
are cleared while retaining history metadata; endpoint and project deletion removes associated
history. Do not use mutable display names as public routing identifiers.

## 9. Product limitations and explicitly deferred features

Known limitations:

- Request history is best-effort and may lose entries (see §4.8).
- Free-tier hosting constraints: Render Free may add substantial cold-start latency (~1 minute
  after 15 minutes idle); Neon Free scale-to-zero may add database connection/query latency;
  Vercel Hobby is restricted to non-commercial use; Render Free PostgreSQL expires (not suitable
  as a long-term database). Free hosting is recommended during development, with backend hosting
  reassessed before the public portfolio launch (see `DECISIONS.md`).
- Response generation is declarative only; no scripting.

**[DEFERRED]** — not in the initial release without explicit approval:

- Team collaboration.
- Billing.
- Custom domains.
- WebSocket mocking.
- Arbitrary JavaScript response templates.
- Public endpoint marketplace.
- Advanced analytics.
- Complex conditional response rules.
- Advanced traffic simulation.

## 10. Development workflow — [APPROVED]

Work on one small feature at a time.

Before implementation:

1. Explain the problem.
2. Define acceptance criteria.
3. Explain the design and trade-offs.
4. Identify security and testing implications.
5. Obtain approval for the implementation task.

After implementation:

1. Review the code critically.
2. Explain important code and architectural decisions.
3. Run relevant tests.
4. Inspect actual results.
5. Distinguish written code from tested behavior.
6. Commit only after review and verification.

Never commit, push, run destructive commands, or expose secrets without appropriate review and
authorization.

## 11. Related documents

- `ROADMAP.md` — phased plan with exit criteria.
- `PROJECT_STATUS.md` — current, evidence-based status.
- `DECISIONS.md` — architecture decision log.
- `README.md` — public-facing overview and setup.