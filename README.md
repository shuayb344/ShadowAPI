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

The authentication persistence architecture is partially implemented (foundation, schema, and
initial migration applied; Express mounting and user flows pending). See `DECISIONS.md` (ADR-016)
for details.

- **Modular monolith.** One Express application hosts the authenticated management API and the
  public mock-serving engine, with clearly separated modules.
- **Self-hosted Better Auth.** Better Auth runs inside the Express API and owns the `auth`
  schema. ShadowAPI owns the `public` schema in the same PostgreSQL database. `auth.user.id` is
  a verified UUID with default `pg_catalog.gen_random_uuid()`.
- **Same-origin proxy boundary (accepted).** The browser talks only to the Next.js frontend,
  which proxies authentication and management API requests to Express; public mock requests may
  call the Express backend's public hostname directly. This keeps session cookies first-party.
  The `/api/auth/*` forwarding route is implemented and tested
  (`apps/web/src/app/api/auth/[...path]/route.ts`); the management proxy, Better Auth itself, and
  end-to-end cookie/callback validation are not implemented (ADR-004).
- **Repository layout (implemented).** A simple npm-workspace monorepo: `apps/web` (Next.js) and
  `apps/api` (Express).
- **PostgreSQL** is the source of truth for authentication and application data. Drizzle Kit is
  the only migration workflow: Better Auth generates the authentication schema source, and
  Drizzle Kit generates and applies reviewed migrations. `auth migrate` and `drizzle-kit push`
  are not used.

The management-proxy scope, schema fields and constraints, production migration connection
details, and origins still require implementation and verification (see `DECISIONS.md`).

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
| Database | PostgreSQL; Drizzle ORM and Drizzle Kit | Implemented runtime foundation — `pg` driver, one startup pool per API process with graceful shutdown, `auth` schema, and initial migration applied to development; `public` application schema and production migration connection strategy pending (ADR-003, ADR-016) |
| Authentication | Better Auth, self-hosted in Express | Approved (ADR-016); Better Auth environment validation, factory with dependency injection, Drizzle adapter in `auth` schema, and initial migration implemented and verified; Express route mounting, proxy integration test, and login flows pending |
| Frontend hosting | Vercel | Planned — free-tier limits noted in `DECISIONS.md` |
| Backend hosting | Render | Planned — free-tier cold starts noted in `DECISIONS.md` |
| Database hosting | Neon | Planned — free-tier limits noted in `DECISIONS.md` |
| Testing | Vitest, HTTP/database integration tests, small end-to-end suite | Partially implemented — Vitest, one backend HTTP integration test, and a `SELECT 1` database smoke test; end-to-end tests planned |
| CI | GitHub Actions | Planned — not configured |
| Repository layout | npm workspace monorepo (`apps/web`, `apps/api`) | Implemented |

These statuses distinguish approved direction from proposed or unimplemented choices. See
`DECISIONS.md` for the authoritative status of each decision.

## Development prerequisites

- **Node.js >= 22.9.0** (declared in the root `package.json` `engines`; verified locally on
  Node 24). The API scripts use Node's built-in `--env-file-if-exists` flag, which requires
  Node 22.9 or later, so no `dotenv` dependency is needed.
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

### Environment variables

`npm run dev:api`, `npm run start` (API workspace), and the backend test script load the root
`.env` file through Node's built-in `--env-file-if-exists`, so the file is used automatically
and is optional. If the file is absent the commands still run; if it is present its values are
applied only where the shell has not already set them. Build and typecheck do not need any
environment variables. The frontend does **not** load the root `.env`: Next.js reads `.env*` files
from `apps/web`, so put `API_BASE_URL` in `apps/web/.env.local` (Git-ignored) or export it before
`npm run dev:web` / `npm run build`.

| Variable | Used by | Notes |
|---|---|---|
| `PORT` | API server | Optional; defaults to `3001`. |
| `DATABASE_URL` | API server startup | Required to start the API; one pool is created per process. |
| `TEST_DATABASE_URL` | Database tests | Optional; the database test skips when unset. Never derived from `DATABASE_URL`. |
| `ALLOW_REMOTE_TEST_DATABASE` | Database tests | `true` or `false` only. Defaults to `false`; anything else is a configuration error. |
| `API_BASE_URL` | Frontend auth proxy route | Server-only origin of the Express API, e.g. `http://127.0.0.1:3001`. Must be an `http`/`https` origin with no path, query, or credentials. Never exposed through `NEXT_PUBLIC_*`. |
| `BETTER_AUTH_URL` | API authentication configuration | The frontend's public origin, e.g. `http://localhost:3000`. Must be an `http`/`https` origin with no password, path, query, or fragment; validated by `apps/api/src/auth/config.ts` but not yet integrated into API startup. Better Auth derives the Google callback URL from it. |
| `BETTER_AUTH_SECRET` | API authentication configuration | Required, non-empty private secret for signing and encryption. Generate with `openssl rand -base64 32`; never commit it, and never reuse it across environments. Currently validated by `apps/api/src/auth/config.ts` but not yet integrated into API startup. |
| `GOOGLE_CLIENT_ID` | API authentication configuration (optional) | Google OAuth client ID. Set together with `GOOGLE_CLIENT_SECRET` or omit both. Currently validated by `apps/api/src/auth/config.ts` but not yet integrated into API startup. |
| `GOOGLE_CLIENT_SECRET` | API authentication configuration (optional) | Google OAuth client secret. Setting only one of the Google variables is a configuration error detected by `apps/api/src/auth/config.ts` but not yet integrated into API startup. |
| `POSTGRES_PASSWORD` | Docker Compose | Read from the ignored root `.env`. |
| `POSTGRES_PORT` | Docker Compose | Optional host port; defaults to `5432`. |

Database credentials are only read from the environment; they are never committed or logged.
The API has a Drizzle connection module and one startup connection pool, but no route uses it
and no migration exists yet. Authentication configuration is validated by
`apps/api/src/auth/config.ts`; its errors name the variable but never include the value, and
that validation is not wired into API startup yet.

**Test database safeguards.** `TEST_DATABASE_URL` must name a database ending in `_test` and
must point at `localhost`, `127.0.0.1`, or `::1`. Any other host is refused unless
`ALLOW_REMOTE_TEST_DATABASE=true` is set explicitly. These checks catch common configuration
mistakes; they are not a network security boundary. A database is only safe to test against
because of its own permissions and network isolation, not because its name ends in `_test`.

## Testing

**Implemented:** six backend test files (250 tests) and two frontend test files (30 tests). By
default `npm test` runs the frontend suite plus five of the backend files — **7 files, 279 tests
passed, 1 file / 1 test skipped** — because the database smoke test skips itself when
`TEST_DATABASE_URL` is not set. The remaining backend file, `apps/api/src/db/client.test.ts`,
skips itself when `TEST_DATABASE_URL` is unset and runs `SELECT 1` through Drizzle when the
local test database is configured; that file was not executed in the latest run, and its test
count is therefore expected, not verified, in this report.

- `apps/api/src/app.test.ts` exercises `GET /health` through the Express app with Supertest.
- `apps/api/src/validation/mock-endpoint-config.test.ts` covers mock endpoint configuration
  validation. The schema is not yet used by any route.
- `apps/api/src/auth/config.test.ts` covers authentication environment validation without a
  database connection: missing or malformed `BETTER_AUTH_URL`, non-http(s) protocols, a path,
  credentials, query string, or fragment in the URL, a missing or blank secret, rejection of
  secret values in error messages, and the all-or-nothing Google credential pair.
- `apps/api/src/db/config.ts` validation is unit-tested by `apps/api/src/db/config.test.ts`
  without a database connection: missing/malformed URLs, unsupported protocols, missing hosts
  and database paths, the `_test` suffix, the local-host allowlist (including lookalike
  hostnames), IPv6 loopback parsing, and the remote opt-in flag.
- `apps/api/src/shutdown.test.ts` covers shutdown idempotency, database-close failure handling,
  and the bounded shutdown timeout, using fake close functions rather than a real server.
- `apps/api/src/db/client.test.ts` connects to `TEST_DATABASE_URL` and runs `SELECT 1` through
  Drizzle after the same URL validation. It skips itself when `TEST_DATABASE_URL` is not set,
  and it is the only file skipped in the default run.

**Planned, not yet implemented** (no end-to-end or CI tests exist yet):

- Authentication and authorization (including cross-user isolation).
- Project and endpoint CRUD, duplication, enable/disable, deletion behavior.
- Scenarios and mock responses (selection, status, JSON, headers, delay, error cases, limits).
- Request history metadata and failure handling.
- Operational safety (oversized bodies, rate limits, database errors, invalid routes).

- `apps/web/src/lib/auth-proxy.test.ts` covers the `/api/auth/*` forwarding core: GET/POST
  forwarding, body bytes, query strings, the Origin/Cookie allowlist, status and body
  preservation, separate `Set-Cookie` headers, generic upstream-failure responses, rejected
  methods (including their `no-store` cache policy), unsafe path segments, cache behavior, the
  10-second upstream timeout, API base URL validation, the 64 KiB request-body cap (declared and
  streamed, with the oversized stream cancelled), and body-read failures on both the incoming
  request and the upstream response.
- `apps/web/src/app/api/auth/[...path]/route.test.ts` checks that the route exports only
  `GET`, `POST`, and `OPTIONS`, stays dynamic, reads `API_BASE_URL` at request time, and fails
  closed when it is unset.

Vitest runs both suites (`npm test`). The `API_BASE_URL` used by the forwarding route is not set
in these tests; a stubbed `fetch` stands in for the Express API, so no running backend is
required. Further database integration tests and a small end-to-end suite for critical workflows
are planned but not implemented.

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
- Backend tests pass locally, including a `SELECT 1` database smoke test against the local test
  database; there are no end-to-end or CI tests yet.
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