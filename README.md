# ShadowAPI

A portfolio-grade API mocking and failure-simulation platform for frontend and backend
developers. ShadowAPI lets you create hosted mock HTTP endpoints, configure multiple response
scenarios, simulate delays and server errors, and inspect request history through a dashboard —
without writing custom mocking code.

> **Project status:** Phase 0 (discovery and architecture). No application code, tests, or
> deployment exist yet. See `PROJECT_STATUS.md` for verified status and `DECISIONS.md` for
> decisions under review.

## Overview

Frontend developers need to test different UI states; backend developers need predictable
responses when integrating with external APIs. ShadowAPI provides both without requiring anyone
to operate a mock server.

## Planned features

- Email/password and Google authentication, with enforcement of resource ownership.
- Projects that group related endpoints.
- Endpoints with an HTTP method and route path, plus enabled/disabled state.
- Named scenarios per endpoint, each with its own response configuration.
- Response configuration: status code, JSON body, response headers, and artificial delay.
- A default `success` scenario (HTTP 200) on every new endpoint.
- Stable, shareable mock URLs with URL-based scenario selection.
- A built-in dashboard tester that shows status, body, headers, timing, and errors.
- Best-effort request history with metadata only (no full bodies by default).
- Edit, duplicate, enable/disable, and delete for user-owned resources.
- Backend-enforced limits (proposed): 10 scenarios per endpoint, 64 KiB request/response bodies,
  5,000 ms max delay, 7-day history retention, history page size 50/100.

See `PRODUCT_BRIEF.md` for the full requirement set and the deferred-feature list.

## Proposed architecture

- **Modular monolith.** One Express application hosting both the authenticated management API
  and the public mock-serving engine, with clearly separated modules.
- **Same-origin proxy boundary.** The browser talks only to the Next.js frontend, which proxies
  authentication and management API requests to Express; public mock requests may call the
  Express backend's public hostname directly. This keeps session cookies first-party.
- **Repository layout.** A simple npm-workspace monorepo: `apps/web` (Next.js) and `apps/api`
  (Express).
- **PostgreSQL** is the source of truth for users, projects, endpoints, scenarios, and history,
  accessed through a pooled runtime connection with migrations managed by Drizzle Kit.

The exact authentication boundary, schema, module structure, connection/pooling strategy, and
origins still require architecture review and implementation validation (see `DECISIONS.md`).

### High-level request workflow

1. A caller hits a mock URL: `/mock/<project-id>/<path>?scenario=<name>`.
2. The server matches the endpoint and scenario.
3. It applies the configured delay and returns the configured status, body, and headers.
4. After the response is sent, request metadata is recorded asynchronously on a best-effort
   basis.

An omitted scenario selects `success`; unknown scenarios and endpoints return predictable
errors; disabled endpoints do not serve configured responses.

## Proposed technology stack

| Layer | Technology | Status |
|---|---|---|
| Frontend | Next.js, React, TypeScript, Tailwind CSS, shadcn/ui | Proposed |
| Backend | Node.js, Express, TypeScript | Proposed |
| Database | PostgreSQL + Drizzle ORM | Proposed |
| Authentication | Better Auth | Proposed — integration validation in progress |
| Frontend hosting | Vercel | Proposed — free-tier limits noted in `DECISIONS.md` |
| Backend hosting | Render | Proposed — free-tier cold starts noted in `DECISIONS.md` |
| Database hosting | Neon | Proposed — free-tier limits noted in `DECISIONS.md` |
| Testing | Vitest, HTTP/database integration tests, small end-to-end suite | Proposed |
| CI | GitHub Actions | Proposed |
| Repository layout | npm workspace monorepo (`apps/web`, `apps/api`) | Proposed |

Do not treat these as accepted decisions; see `DECISIONS.md` for status of each.

## Development prerequisites

- Node.js and a package manager (exact versions to be pinned when tooling is set up).
- Git.
- PostgreSQL — local via Docker Compose (proposed) or a hosted instance (Neon proposed).
  A separate database is used for integration tests.
- A Google OAuth client, if Google sign-in is exercised locally.

## Development setup

**Pending — not yet available.** The repository structure, package manifests, scripts, and
environment variable names have not been created or verified. Once Phase 1 establishes them,
this section will list the exact, tested setup commands and required environment variables.

No install, build, migration, or run commands are documented here yet because none have been
verified.

## Testing

Testing strategy is planned but **not implemented**. Planned coverage:

- Authentication and authorization (including cross-user isolation).
- Project and endpoint CRUD, duplication, enable/disable, deletion behavior.
- Scenarios and mock responses (selection, status, JSON, headers, delay, error cases, limits).
- Request history metadata and failure handling.
- Operational safety (oversized bodies, rate limits, database errors, invalid routes).

Planned tooling: Vitest for unit tests, plus HTTP and database integration tests and a small
end-to-end suite for critical workflows. Exact commands will be documented once the test setup
exists and has been run.

## Deployment

Planned targets: Vercel (frontend), Render (backend), Neon (database). Free hosting is
recommended during development, with backend hosting reassessed before the public portfolio
launch. No keep-alive infrastructure or silent provider switching is planned.

**Not configured or verified.** Point-in-time free-tier limitations are recorded in
`DECISIONS.md` and will be re-checked before deployment:

- Render Free may introduce substantial cold-start latency (~1 minute after 15 minutes idle).
- Neon Free scale-to-zero may introduce database connection/query latency.
- Vercel Hobby has non-commercial-use restrictions.
- Render Free PostgreSQL is not suitable as a long-term database (expires 30 days after
  creation).

## Current status and limitations

- Current phase: Phase 0 (discovery and architecture), in progress.
- No implementation, tests, or deployment exist yet.
- Request history is intentionally best-effort and may lose entries.
- Free-tier hosting may introduce cold-start latency (Render spin-down; Neon scale-to-zero);
  Vercel Hobby is restricted to non-commercial use.
- Backend-enforced resource limits are proposed but not implemented.
- Response generation is declarative only; arbitrary JavaScript is not executed.

## Documentation

- `PRODUCT_BRIEF.md` — product requirements.
- `ROADMAP.md` — phased plan and exit criteria.
- `PROJECT_STATUS.md` — evidence-based current status.
- `DECISIONS.md` — architecture decision log.

## License

Not yet specified.