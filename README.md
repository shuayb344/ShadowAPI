# ShadowAPI

A portfolio-grade API mocking and failure-simulation platform for frontend and backend
developers. ShadowAPI lets you create hosted mock HTTP endpoints, configure multiple response
scenarios, simulate delays and server errors, and inspect request history through a dashboard —
without writing custom mocking code.

> **Project status:** Phase 0 (discovery and architecture) in progress. The initial application
> foundation is implemented and locally verified — **not deployed**. See `PROJECT_STATUS.md` for
> verified status and `DECISIONS.md` for decisions under review.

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
- Backend-enforced limits: 10 scenarios per endpoint, 64 KiB request/response bodies, and
  5,000 ms max delay are proposed; seven-day history retention is approved; history page size
  50/100 is proposed.

See `PRODUCT_BRIEF.md` for the full requirement set and the deferred-feature list.

## Architecture

The authentication persistence architecture is approved but not implemented. See `DECISIONS.md`
(ADR-016) for the decision and its pending verification items.

- **Modular monolith.** One Express application hosts the authenticated management API and the
  public mock-serving engine, with clearly separated modules.
- **Self-hosted Better Auth.** Better Auth runs inside the Express API and owns the `auth`
  schema. ShadowAPI owns the `public` schema in the same PostgreSQL database. `auth.user.id` is
  intended to be a UUID, subject to generated-schema verification.
- **Same-origin proxy boundary (proposed).** The browser would talk only to the Next.js frontend,
  which proxies authentication and management API requests to Express; public mock requests may
  call the Express backend's public hostname directly. This keeps session cookies first-party.
  This boundary is still proposed and unverified (ADR-004).
- **Repository layout (implemented).** A simple npm-workspace monorepo: `apps/web` (Next.js) and
  `apps/api` (Express).
- **PostgreSQL** is the source of truth for authentication and application data. Drizzle Kit is
  the only migration workflow: Better Auth generates the authentication schema source, and
  Drizzle Kit generates and applies reviewed migrations. `auth migrate` and `drizzle-kit push`
  are not used.

The exact proxy boundary, schema fields and constraints, generated UUID behavior, module
structure, database driver/pooling, migration connection details, and origins still require
implementation and verification (see `DECISIONS.md`).

### High-level request workflow

1. A caller hits a mock URL: `/mock/<project-id>/<path>?scenario=<name>`.
2. The server matches the endpoint and scenario.
3. It applies the configured delay and returns the configured status, body, and headers.
4. After the response is sent, request metadata is recorded asynchronously on a best-effort
   basis.

An omitted scenario selects `success`; unknown scenarios and endpoints return predictable
errors; disabled endpoints do not serve configured responses.

## Technology stack

| Layer | Technology | Status |
|---|---|---|
| Frontend | Next.js, React, TypeScript; Tailwind CSS and shadcn/ui planned | Partially implemented — Next.js, React, TypeScript |
| Backend | Node.js, Express 5, TypeScript | Implemented — `GET /health` |
| Database | PostgreSQL; Drizzle ORM and Drizzle Kit | PostgreSQL and Drizzle Kit migration workflow approved (ADR-016); ORM query layer and runtime driver pending; not implemented |
| Authentication | Better Auth, self-hosted in Express | Approved (ADR-016); not implemented or verified |
| Frontend hosting | Vercel | Planned — free-tier limits noted in `DECISIONS.md` |
| Backend hosting | Render | Planned — free-tier cold starts noted in `DECISIONS.md` |
| Database hosting | Neon | Planned — free-tier limits noted in `DECISIONS.md` |
| Testing | Vitest, HTTP/database integration tests, small end-to-end suite | Partially implemented — Vitest + one backend HTTP integration test; database and end-to-end tests planned |
| CI | GitHub Actions | Planned — not configured |
| Repository layout | npm workspace monorepo (`apps/web`, `apps/api`) | Implemented |

These statuses distinguish approved direction from proposed or unimplemented choices. See
`DECISIONS.md` for the authoritative status of each decision.

## Development prerequisites

- **Node.js >= 20.9.0** (declared in the root `package.json` `engines`; verified locally on
  Node 24).
- npm, using workspaces (verified locally with npm 11).
- Git.
- Docker Engine and Docker Compose v2 for local PostgreSQL.
- A Google OAuth client, if Google sign-in is exercised locally (not required yet).

## Development setup

The monorepo layout, package manifests, lockfile, and scripts below exist and have been
verified locally.

### Local PostgreSQL

The repository's Compose configuration runs one PostgreSQL service with two databases:
`shadowapi_dev` for development and `shadowapi_test` reserved for future integration tests.
They are separate databases on the same local PostgreSQL server, with the same local role.
The published port is bound only to `127.0.0.1`; the service is not exposed to other machines.

Configure a private local password before the first startup:

```bash
cp .env.example .env
```

Edit `.env` and replace the `POSTGRES_PASSWORD` placeholder with a private local password.
The root `.gitignore` ignores `.env`; do not commit it. `POSTGRES_PORT` is optional and defaults
to `5432` (the binding remains loopback-only). If that host port is already in use, set
`POSTGRES_PORT=5433` (or another free port) in `.env` before starting Compose.

Start the database from the repository root:

```bash
docker compose up -d
```

Wait for it to become healthy and check the published address:

```bash
docker compose ps
docker compose exec postgres pg_isready -U shadowapi -d shadowapi_dev
docker compose port postgres 5432
```

The port command should show `127.0.0.1:5432` (or `127.0.0.1` and the alternate port if
`POSTGRES_PORT` was changed). Check that both databases exist and can be connected to
independently:

```bash
docker compose exec postgres psql -U shadowapi -d postgres -c '\l'
docker compose exec postgres psql -U shadowapi -d shadowapi_dev -c 'SELECT current_database();'
docker compose exec postgres psql -U shadowapi -d shadowapi_test -c 'SELECT current_database();'
```

Stop and restart normally without deleting the stored database files:

```bash
docker compose stop
docker compose start
docker compose ps
```

The named volume `shadowapi_postgres_data` persists both databases across normal container
stops and starts. `docker compose down` also preserves named volumes unless explicitly passed
`--volumes`/`-v`; do not use those options for routine shutdown. The initialization SQL in
`docker/postgres/init/` runs only when PostgreSQL initializes a new, empty data directory.
Changing or adding an initialization script does not alter an already-initialized volume; do not
delete the volume to rerun initialization.

Install dependencies from the repository root:

```bash
npm install
```

Run the backend (Express; listens on port **3001** by default, overridable with `PORT`):

```bash
npm run dev:api
```

Run the frontend (Next.js; listens on port **3000** by default):

```bash
npm run dev:web
```

Verify the API:

```bash
curl http://localhost:3001/health
# {"status":"ok","service":"shadowapi-api"}
```

Check and build both apps:

```bash
npm test
npm run typecheck
npm run build
```

Environment variables: the API reads `PORT` only (default `3001`). Docker Compose reads
`POSTGRES_PASSWORD` from the ignored root `.env` file and optionally `POSTGRES_PORT` (default
`5432`). The API does not yet connect to PostgreSQL; database access and migrations are separate
future tasks.

## Testing

**Implemented:** one backend integration test (`apps/api/src/app.test.ts`) exercises
`GET /health` through the Express app with Supertest and passes locally (`npm test`: 1 test
file, 1 test passed).

**Planned, not yet implemented** (no database, end-to-end, or CI tests exist yet):

- Authentication and authorization (including cross-user isolation).
- Project and endpoint CRUD, duplication, enable/disable, deletion behavior.
- Scenarios and mock responses (selection, status, JSON, headers, delay, error cases, limits).
- Request history metadata and failure handling.
- Operational safety (oversized bodies, rate limits, database errors, invalid routes).

Vitest runs the backend test suite (`npm test`). Database integration tests and a small
end-to-end suite for critical workflows are planned but not implemented.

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

- Current phase: Phase 0 (discovery and architecture), in progress; the first Phase 1
  milestone (application foundation) is implemented and locally verified.
- **Nothing is deployed.** Hosting is not configured or verified.
- One backend integration test exists and passes locally; no database, end-to-end, or CI tests.
- Request history is intentionally best-effort and may lose entries.
- Free-tier hosting may introduce cold-start latency (Render spin-down; Neon scale-to-zero);
  Vercel Hobby is restricted to non-commercial use.
- Authentication persistence is approved (ADR-016) but no auth code, schema, or migration exists.
  Seven-day history retention is approved; the remaining resource limits are proposed. None are
  implemented.
- Response generation is declarative only; arbitrary JavaScript is not executed.

## Documentation

- `PRODUCT_BRIEF.md` — product requirements.
- `ROADMAP.md` — phased plan and exit criteria.
- `PROJECT_STATUS.md` — evidence-based current status.
- `DECISIONS.md` — architecture decision log.

## License

Not yet specified.