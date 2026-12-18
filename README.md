# ShadowAPI

A portfolio-grade API mocking and failure-simulation platform for frontend and backend
developers. ShadowAPI lets you create hosted mock HTTP endpoints, configure multiple response
scenarios, simulate delays and server errors, and inspect request history through a dashboard —
without writing custom mocking code.

> **Project status:** Phase 1 (foundation) is complete. Phase 2 (authentication and projects) is partially
> implemented, with authentication and project management capabilities in place but remaining integration work
> outstanding. Phase 3 (endpoints and scenarios) is complete, with backend endpoint creation
> (`POST /api/projects/:projectId/endpoints`), endpoint listing (`GET /api/projects/:projectId/endpoints`),
> individual endpoint retrieval (`GET /api/projects/:projectId/endpoints/:endpointId`), endpoint updating
> (`PATCH /api/projects/:projectId/endpoints/:endpointId`), endpoint deletion
> (`DELETE /api/projects/:projectId/endpoints/:endpointId`), route path normalization (`routes.utils.ts`), route creation
> (`POST /api/projects/:projectId/endpoints/:endpointId/routes`), route listing
> (`GET /api/projects/:projectId/endpoints/:endpointId/routes`), route retrieval
> (`GET /api/projects/:projectId/endpoints/:endpointId/routes/:routeId`), route updating
> (`PATCH /api/projects/:projectId/endpoints/:endpointId/routes/:routeId`), route deletion
> (`DELETE /api/projects/:projectId/endpoints/:endpointId/routes/:routeId`), scenario listing
> (`GET /api/projects/:projectId/endpoints/:endpointId/routes/:routeId/scenarios`), scenario creation
> (`POST /api/projects/:projectId/endpoints/:endpointId/routes/:routeId/scenarios`), scenario retrieval
> (`GET /api/projects/:projectId/endpoints/:endpointId/routes/:routeId/scenarios/:scenarioId`), scenario updating
> (`PATCH /api/projects/:projectId/endpoints/:endpointId/routes/:routeId/scenarios/:scenarioId`), scenario deletion
> (`DELETE /api/projects/:projectId/endpoints/:endpointId/routes/:routeId/scenarios/:scenarioId`), and public mock serving
> (`/mock/:publicId/:path`) implementing route resolution, HTTP method matching, streaming request body parsing (1 MiB stream cap), conditional scenario evaluation (headers, query, JSON body with strict AND logic and priority ordering), artificial response delay (0–30,000 ms), failure simulation (`http_error`, `timeout`, `connection_reset`), per-endpoint CORS runtime middleware and preflight handling, per-endpoint runtime API key authentication, and response dispatch implemented and tested. Phase 4 (request history, failure simulation, and quotas) is in progress: atomic monthly quota admission (`apps/api/src/quota/`) and quota enforcement in public mock serving (returning HTTP 429 Too Many Requests with HEAD body suppression), best-effort asynchronous metadata-only request history recording (`apps/api/src/history/` and `/mock`), authenticated request history retrieval (`GET /api/projects/:projectId/endpoints/:endpointId/history`), seven-day request history retention cleanup service & scheduler (`apps/api/src/history/history.retention.ts`), Stage 1 of the built-in request tester (secure Next.js server-side execution route `POST /api/test-mock` and runner engine `apps/web/src/lib/test-runner.ts`), authenticated project monthly usage retrieval (`GET /api/projects/:projectId/usage`), per-endpoint CORS rule management (`/api/projects/:projectId/endpoints/:endpointId/cors`), mock runtime CORS middleware (`/mock`), per-endpoint API key management (`/api/projects/:projectId/endpoints/:endpointId/api-keys` with CSPRNG generation, one-time raw secret disclosure, SHA-256 hash storage, display prefixes, optional future expiration validation, and idempotent revocation), and mock runtime API key authentication (`/mock` with public endpoint immunity, duplicate header handling, single-statement PostgreSQL snapshot evaluation, and CORS header preservation), and backend account deletion cascade endpoint (`DELETE /api/account` with strict `req.user.id` scoping, 204 No Content empty responses, PostgreSQL foreign key cascades across all 11 dependent tables, and immediate session invalidation) are implemented and tested. Backend authentication (Better Auth in Express),
> session middleware, database integration tests, project CRUD management (`/api/projects`), account deletion (`/api/account`), endpoint management
> (`/api/projects/:projectId/endpoints`), route management (`/api/projects/:projectId/endpoints/:endpointId/routes`),
> scenario management (`/api/projects/:projectId/endpoints/:endpointId/routes/:routeId/scenarios`),
> public mock serving (`/mock`), Next.js auth proxying, and frontend auth pages (sign-up, sign-in, protected dashboard)
> are in place. Frontend Request Tester UI and history views remain pending. **Nothing is deployed.**
> See `PROJECT_STATUS.md` for verified implementation details and `DECISIONS.md` for architecture decisions.

## Overview

Frontend developers need to test different UI states; backend developers need predictable
responses when integrating with external APIs. ShadowAPI provides both without requiring developers
to operate their own mock server infrastructure.

## Planned features

- **Authentication & ownership:** Email/password and Google authentication (Better Auth), with strict
  backend ownership enforcement on all management operations.
- **Projects & endpoints:** Projects group related endpoints. `projects.id` and `endpoints.id` are internal UUIDs. Public endpoint identifiers (`endpoints.public_id`) are backend-generated,
  unique, and unpredictable, remaining stable across configuration updates.
- **Path normalization & routing:** Safe segment-by-segment path decoding, trailing/repeated slash
  normalization, HTTP 404 for unknown paths, and HTTP 405 with `Allow` headers for method mismatches.
- **Multi-scenario evaluation:** Up to 20 scenarios per route (1 default `success` scenario and up
  to 19 conditional scenarios). Evaluated using strict AND logic and priority numbers (1–1000).
- **Flexible conditions:** Up to 20 conditions per scenario matching query parameters, JSON body
  properties, request headers, and decoded path parameters using `equals`, `not_equals`, `exists`,
  and `not_exists`.
- **Response configuration:** Configurable HTTP status codes (200–599), JSON response body, custom
  headers, and independent artificial delays (`delay_ms`, 0–30,000 ms). Bodyless status codes (204, 205, 304) and HEAD
  responses enforce empty bodies.
- **Failure simulation:** First-class support for simulating downstream outages: configured HTTP error
  responses (`http_error`), simulated timeouts (`timeout`, HTTP 504), and connection resets (`connection_reset`).
  Artificial delay is an independent timing property that applies to normal, error, and bodyless responses.
- **API keys & CORS:** Optional per-endpoint API key management (CSPRNG generation, secure SHA-256 hash-only storage, one-time raw disclosure, display prefixes, optional future expiration, idempotent revocation, and multi-tenant isolation under `/api/projects/:projectId/endpoints/:endpointId/api-keys`), runtime mock API key authentication (`x-api-key` and `Authorization: Bearer` with public endpoint immunity, duplicate header safety, single-statement snapshot evaluation, revocation precedence over expiration, endpoint isolation, and CORS header preservation), and granular
  CORS origin allowlists with preflight OPTIONS interception, exact-origin precedence, credentials protection, RFC 9110 header token validation, and scenario header protection.
- **Atomic quotas:** Concurrency-safe monthly quota accounting in PostgreSQL. Handles first-request
  monthly record initialization and subsequent increments. Only admitted mock executions consume quota;
  rejected requests do not. Quota reductions below current usage are permitted.
- **JSON-only request bodies:** Public mock requests accept `application/json` and
  `application/*+json` bodies up to 1 MiB. A non-empty body with another media type is rejected with
  HTTP 415 before quota admission and history recording. Requests with no body or a zero-length body
  are accepted.
- **Request execution history:** Best-effort asynchronous logging of request metadata (excluding full
  bodies, credentials, and sensitive headers) with 7-day retention.
- **Built-in tester:** Dashboard interface to execute mock requests and inspect response status, body,
  headers, total duration, and simulation outcomes.

See `PRODUCT_BRIEF.md` for full functional requirements and the deferred-feature list.

## Architecture

- **Modular monolith:** One Express backend application hosts the authenticated management API and
  the public mock-serving engine, organized into clean domain modules.
- **Self-hosted Better Auth:** Better Auth runs inside Express, mounted on `/api/auth/*splat` ahead of
  body parsers. Better Auth owns the `auth` schema; ShadowAPI owns the `public` schema in the same
  PostgreSQL database. User IDs are verified UUIDs (`pg_catalog.gen_random_uuid()`).
- **Same-origin proxy boundary:** The browser communicates exclusively with Next.js. Authentication
  requests are forwarded via `/api/auth/[...path]`, keeping session cookies first-party (avoiding
  Safari ITP and cross-origin cookie pitfalls). In production (`NODE_ENV=production` or `VERCEL=1`), the Next.js proxy signs
  client-IP metadata with HMAC-SHA256 (`AUTH_PROXY_CLIENT_IP_SECRET`) and Express verifies the
  signature before applying category-based authentication rate limiting and forwarding to Better Auth;
  local development ignores forwarding headers and uses the socket IP. Public mock requests may call
  the Express backend directly.
- **PostgreSQL & Drizzle ORM:** PostgreSQL is the authoritative data store. Drizzle ORM provides typed
  queries, and Drizzle Kit manages reviewed SQL migrations. `auth migrate` and `drizzle-kit push` are
  prohibited. Migrations run manually through a locked runner; see `MIGRATIONS.md`.
- **Declarative responses:** No user-supplied arbitrary JavaScript execution.

## Technology stack

| Layer | Technology | Status |
|---|---|---|
| Frontend | Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS | Implemented auth pages (`/sign-up`, `/sign-in`, `/dashboard`), auth proxy, and built-in Request Tester Stage 1 execution route (`POST /api/test-mock`) & runner (`test-runner.ts`); Request Tester UI pending |
| Backend | Node.js (>= 22.9), Express 5, TypeScript | Implemented liveness (`GET /health`) and readiness (`GET /ready`) probes, Better Auth mounting, session middleware, project CRUD management endpoints (`{ project }` / `{ projects }` envelopes), authenticated account deletion cascade (`DELETE /api/account`), authenticated project monthly usage retrieval (`/api/projects/:projectId/usage`), endpoint management (creation, listing, retrieval, updating, deletion under `/api/projects/:projectId/endpoints` with `{ endpoint }` / `{ endpoints }` envelopes), per-endpoint CORS rule management (`/api/projects/:projectId/endpoints/:endpointId/cors`), per-endpoint API key management (`/api/projects/:projectId/endpoints/:endpointId/api-keys`), route path normalization, route CRUD (`POST`/`GET`/`PATCH`/`DELETE`), scenario CRUD (`GET`/`POST`/`PATCH`/`DELETE`) with prohibited response header rejection, atomic monthly quota admission (`apps/api/src/quota/`), best-effort asynchronous request history recording with shutdown draining (`apps/api/src/history/history.tracker.ts`, `apps/api/src/shutdown.ts`), authenticated request history retrieval (`GET /api/projects/:projectId/endpoints/:endpointId/history` rejecting blank numeric params), seven-day request history retention cleanup service and scheduler (`apps/api/src/history/history.retention.ts`), JSON 404 fallback for unknown `/api/*` routes, and public mock serving (`apps/api/src/mock/`) implementing route resolution, HTTP method matching, streaming request body parsing (1 MiB stream cap), conditional scenario evaluation (`mock.evaluator.ts`), artificial response delay (0–30,000 ms), failure simulation (`http_error`, `timeout`, `connection_reset`), monthly quota enforcement (HTTP 429), asynchronous history persistence, per-endpoint CORS runtime middleware & preflight handling, per-endpoint runtime API key authentication, prohibited & `Connection`-nominated response header filtering, and response dispatch under `/mock/:publicId/:path` |
| Database | PostgreSQL, Drizzle ORM, Drizzle Kit | Implemented `auth` and `public` application schemas (migrations 0000 and 0001 applied to dev), runtime pool with graceful shutdown |
| Authentication | Better Auth 1.7.15 (self-hosted in Express) | Implemented backend mounting, `requireAuth` middleware, PostgreSQL integration tests, and frontend client |
| Deployment | Vercel (frontend), Render (backend), Neon (database) | Planned — not configured or verified; **nothing is deployed** |
| Testing | Vitest, Supertest, React Testing Library | Implemented — latest verified Task 4B.2 API baseline: 32 API test files with 1,273 passing API tests (plus Node 22.23.5 Docker API typecheck & production build); earlier Web baseline: 10 Web test files with 161 passing Web tests (including 10 route tests and 41 test-runner tests) |
| CI | GitHub Actions | Workflow committed (`.github/workflows/ci.yml`) with parallel API (PostgreSQL 17 service) and Web jobs; locally validated (remote GitHub execution unverified) |
| Repository layout | npm workspace monorepo (`apps/web`, `apps/api`) | Implemented |

See `DECISIONS.md` for the authoritative architectural decision records (ADR-001 through ADR-027).

## Development prerequisites

- **Node.js >= 22.9.0** (declared in root `package.json` `engines`). The API scripts use Node's
  built-in `--env-file-if-exists` flag, eliminating external dotenv dependencies.
- npm (workspaces enabled).
- Git.
- Docker Engine and Docker Compose v2 for local PostgreSQL.

## Development setup

### 1. Local PostgreSQL

The repository's Docker Compose setup runs a PostgreSQL instance with two databases:
`shadowapi_dev` for development and `shadowapi_test` for integration tests.

Configure your local environment:
```bash
cp .env.example .env
```
Edit `.env` to set your private `POSTGRES_PASSWORD`.

Start the database container:
```bash
docker compose up -d
```

Verify that the container is healthy:
```bash
docker compose ps
docker compose exec postgres pg_isready -U shadowapi -d shadowapi_dev
```

### 2. Install dependencies

From the repository root:
```bash
npm install
```

### 3. Run development servers

Start the backend API (Express; port **3001** by default):
```bash
npm run dev:api
```

Start the frontend application (Next.js; port **3000** by default):
```bash
npm run dev:web
```

Verify the API liveness and readiness probes:
```bash
curl http://localhost:3001/health
# {"status":"ok","service":"shadowapi-api"}
curl http://localhost:3001/ready
# {"status":"ready"}
```

### 4. Run tests, typecheck, and build

Run all tests across workspaces:
```bash
npm test
```

Run TypeScript verification:
```bash
npm run typecheck
```

Build production bundles:
```bash
npm run build
```

## Environment variables

| Variable | Used by | Description |
|---|---|---|
| `NODE_ENV` | API and web server | Allowed at API startup: exactly `development`, `test`, or `production`. The development entry supplies `development` when absent; production must set `production`. Missing, unknown, or whitespace-padded values fail startup. Next.js sets it for its own commands. |
| `PORT` | API server | Optional HTTP port; defaults to `3001`. Render normally supplies its own value. |
| `LOG_LEVEL` | API server | Optional minimum structured log level: `debug`, `info`, `warn`, or `error` (default `info`). Any other value fails startup. |
| `DATABASE_URL` | API server | Connection string for primary database (`shadowapi_dev`). Non-local hosts require `sslmode=verify-full`. |
| `TEST_DATABASE_URL` | Integration tests | Connection string for dedicated test database (`shadowapi_test`). Must be a loopback host unless `ALLOW_REMOTE_TEST_DATABASE=true`, and then requires `sslmode=verify-full`. |
| `ALLOW_REMOTE_TEST_DATABASE` | Database tests | Safety flag (`true`/`false`). Must be `false` unless explicitly testing against remote DB. |
| `DATABASE_CONNECTION_TIMEOUT_MS` | API server | Optional. Max wait for a new pooled connection, integer `1000`–`2147483647` ms (default `10000`). |
| `DATABASE_STATEMENT_TIMEOUT_MS` | API server | Optional. Server-side `statement_timeout`, integer `1`–`2147483647` ms (default `15000`). |
| `DATABASE_IDLE_IN_TRANSACTION_TIMEOUT_MS` | API server | Optional. Server-side `idle_in_transaction_session_timeout`, integer `1`–`2147483647` ms (default `30000`). |
| `DATABASE_POOL_MAX` | API server | Optional. Connections per process, integer `1`–`50` (default `10`). |
| `MOCK_RATE_LIMIT_WINDOW_MS` | API server | Optional. Fixed rate-limit window, integer `1000`–`3600000` ms (default `60000`). |
| `MOCK_RATE_LIMIT_MAX` | API server | Optional. Requests per window per IP, integer `1`–`100000` (default `240`). |
| `MANAGEMENT_RATE_LIMIT_WINDOW_MS` | API server | Optional. Fixed window for the per-user management limit, integer `1000`–`3600000` ms (default `60000`). |
| `MANAGEMENT_RATE_LIMIT_MAX` | API server | Optional. Management requests per window per authenticated user, integer `1`–`100000` (default `600`). |
| `API_BASE_URL` | Frontend server proxies and tester | Server-only origin of the Express API (e.g. `http://127.0.0.1:3001`), used by the auth proxy, management proxy, and request tester. Required at runtime. Must use `https://` in production. Never exposed via `NEXT_PUBLIC_*`. |
| `VERCEL` | Frontend | Platform value. `1` activates Vercel production validation. Do not set it locally. |
| `AUTH_PROXY_CLIENT_IP_SECRET` | Frontend auth proxy & API | **Required in production** (>= 32 UTF-8 bytes, no leading/trailing whitespace; optional locally). Shared HMAC-SHA256 secret used by the Next.js proxy to sign client-IP metadata and by Express to verify it. |
| `AUTH_PROXY_CLIENT_IP_PREVIOUS_SECRET` | API authentication | Optional previous HMAC-SHA256 signing secret accepted by Express during zero-downtime key rotation (same 32-byte and whitespace rules). |
| `TRUST_PROXY_HOPS` | API server | Trusted reverse-proxy hop count (`0`–`10`; keep `0` locally). Does not govern `/api/auth/*` client-IP trust. |
| `BETTER_AUTH_URL` | API authentication | Public origin of the frontend (e.g. `http://localhost:3000`). Must use `https://` in production. |
| `BETTER_AUTH_SECRET` | API authentication | Cryptographic secret for Better Auth session tokens and hashing. At least 32 UTF-8 bytes, no surrounding whitespace, and not an example placeholder. |
| `GOOGLE_CLIENT_ID` | API authentication | Optional Google OAuth client ID. |
| `GOOGLE_CLIENT_SECRET` | API authentication | Optional Google OAuth client secret. |
| `POSTGRES_PASSWORD` | Docker Compose | Local PostgreSQL password in root `.env`. |
| `POSTGRES_PORT` | Docker Compose | Optional host port; defaults to `5432`. |

## Production environment contract

This section is the repository contract for environment values. It does not configure Render or
Vercel. The Render and Vercel dashboard settings described here are **not verified by this
repository**, and the application is **not deployed**.

### Local development

- Root `.env`: `NODE_ENV=development`, local `DATABASE_URL` and `TEST_DATABASE_URL`,
  `BETTER_AUTH_URL=http://localhost:3000`, and a `BETTER_AUTH_SECRET` of at least 32 UTF-8 bytes
  generated with `openssl rand -base64 32`.
- `apps/web/.env.local`: `API_BASE_URL=http://127.0.0.1:3001`.
- `AUTH_PROXY_CLIENT_IP_SECRET` is optional locally. Signed proxy authentication is disabled in
  development and test.
- The API development entry sets `NODE_ENV=development` only when it is absent. An explicit value
  is never overridden.
- The template secret is a rejected placeholder. Replace it before starting the API.
- The API test wrapper always sets `NODE_ENV=test`, so a local `.env` with `NODE_ENV=development`
  cannot change test behavior. `npm start` is not the local development command; it requires
  `NODE_ENV=production` and production-style secrets.

### API on Render

Required:

- `NODE_ENV=production`
- `DATABASE_URL` with `sslmode=verify-full` for Neon or another non-local host
- `BETTER_AUTH_SECRET` (at least 32 UTF-8 bytes, no surrounding whitespace, not a placeholder)
- `BETTER_AUTH_URL=https://api.shadowapi.com` (canonical OAuth 2.1 issuer and API origin, using `https://`)
- `FRONTEND_URL=https://app.shadowapi.com` (public Vercel frontend origin, using `https://`)
- `API_RESOURCE_URL=https://api.shadowapi.com` (canonical REST API resource identifier, using `https://`)
- `MCP_RESOURCE_URL=https://mcp.shadowapi.com` (canonical MCP resource identifier, using `https://`)
- `MCP_SERVICE_CLIENT_ID` (`1..128` chars matching `[A-Za-z0-9._-]+`; must match `apps/mcp`)
- `MCP_SERVICE_CLIENT_SECRET` (at least 32 UTF-8 bytes, no surrounding whitespace, not a placeholder; must match `apps/mcp`)
- `AUTH_PROXY_CLIENT_IP_SECRET` (at least 32 UTF-8 bytes, no surrounding whitespace; same value as Vercel)

Conditional (required for the split-domain `app.shadowapi.com` / `api.shadowapi.com` production topology):

- `AUTH_COOKIE_DOMAIN=.shadowapi.com` (bare parent domain of both `BETTER_AUTH_URL` and `FRONTEND_URL` for cross-subdomain session/OAuth cookies)

Platform and deployment values:

- `PORT` is normally supplied by Render. The application defaults to `3001` and binds the port it
  receives. No repository deployment file sets this value.
- `TRUST_PROXY_HOPS` defaults to `0` (`false`, disabling Express `trust proxy`). In deployment, it must equal the real proxy hop count in front of Express. The correct Render value is **not verified** and must be confirmed against Render's actual proxy topology before deployment.

Optional tuning and feature variables:

- `LOG_LEVEL` (`debug`, `info`, `warn`, or `error`; default `info`)
- `MCP_ACCESS_TOKEN_EXPIRES_IN` (integer `300..900` seconds; default `600`)
- `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` (all-or-nothing pair; callback URI is `${FRONTEND_URL}/api/auth/callback/google`, i.e., `https://app.shadowapi.com/api/auth/callback/google`)
- `AUTH_PROXY_CLIENT_IP_PREVIOUS_SECRET` (for zero-downtime proxy secret rotation; requires `AUTH_PROXY_CLIENT_IP_SECRET`)
- `DATABASE_CONNECTION_TIMEOUT_MS` (`1000..2147483647`, default `10000`), `DATABASE_STATEMENT_TIMEOUT_MS` (`1..2147483647`, default `15000`), `DATABASE_IDLE_IN_TRANSACTION_TIMEOUT_MS` (`1..2147483647`, default `30000`), `DATABASE_POOL_MAX` (`1..50`, default `10`)
- `MOCK_RATE_LIMIT_WINDOW_MS` (`1000..3600000`, default `60000`), `MOCK_RATE_LIMIT_MAX` (`1..100000`, default `240`)
- `MANAGEMENT_RATE_LIMIT_WINDOW_MS` (`1000..3600000`, default `60000`), `MANAGEMENT_RATE_LIMIT_MAX` (`1..100000`, default `600`)
- `AUTH_TOKEN_RATE_LIMIT_WINDOW_MS` (`1000..3600000`, default `60000`), `AUTH_TOKEN_RATE_LIMIT_MAX` (`1..100000`, default `1200`)
- `TOKEN_EXCHANGE_CLIENT_RATE_LIMIT_WINDOW_MS` (`1000..3600000`, default `60000`), `TOKEN_EXCHANGE_CLIENT_RATE_LIMIT_MAX` (`1..100000`, default `1200`)
- `TOKEN_EXCHANGE_USER_RATE_LIMIT_WINDOW_MS` (`1000..3600000`, default `60000`), `TOKEN_EXCHANGE_USER_RATE_LIMIT_MAX` (`1..100000`, default `600`)

Do not set `TEST_DATABASE_URL` or `ALLOW_REMOTE_TEST_DATABASE` on Render.

Run migrations separately before or during deployment:

```bash
npm run db:migrate --workspace=@shadowapi/api
```

Both the API runtime and `db:migrate` read `DATABASE_URL` (with `sslmode=verify-full` required for non-local hosts). Migration execution requires a **direct** Neon connection, never a transaction-mode connection pooler (`-pooler`). Because both read `DATABASE_URL`, the migration execution environment can supply a direct `DATABASE_URL` separately from the Render API runtime. The API runtime may use a pooled Neon connection only after staging verification confirms compatibility with `pg.Pool` startup parameters (`statement_timeout`, `idle_in_transaction_session_timeout`); pooled runtime compatibility is **not yet verified**. The full checklist, lock behavior, and recovery rules are in `MIGRATIONS.md`.

Use `/health` as the recommended Render health-check path. It does not query PostgreSQL, so a
database outage cannot restart the API. After deployment, check `/ready` once to confirm database
connectivity. A bad `DATABASE_URL` can still start the process and pass `/health`; `/ready` is the
database verification step. The actual Render health-check path is a dashboard setting and is not
verified here.

### MCP on Render

Required:

- `NODE_ENV=production`
- `MCP_RESOURCE_URL=https://mcp.shadowapi.com` (`https://`, origin only)
- `API_BASE_URL=https://api.shadowapi.com` (`https://`, no query or fragment)
- `API_RESOURCE_URL=https://api.shadowapi.com` (`https://`, origin only)
- `OAUTH_ISSUER_URL=https://api.shadowapi.com` (`https://`, must match API `BETTER_AUTH_URL`)
- `OAUTH_JWKS_URL=https://api.shadowapi.com/api/auth/jwks` (`https://`, non-root path)
- `OAUTH_TOKEN_ENDPOINT=https://api.shadowapi.com/api/auth/oauth2/token` (`https://`, non-root path)
- `MCP_SERVICE_CLIENT_ID` (must match the API service's `MCP_SERVICE_CLIENT_ID` identically)
- `MCP_SERVICE_CLIENT_SECRET` (must match the API service's `MCP_SERVICE_CLIENT_SECRET` identically)

Platform and optional tuning variables:

- `PORT` (normally supplied by Render; defaults to `3002`, integer `1..65535`)
- `LOG_LEVEL` (`debug`, `info`, `warn`, or `error`; default `info`)
- `TRUST_PROXY_HOPS` (integer `0..10`; default `0`. Must be verified against Render's actual proxy topology before deployment; `1` is not verified)
- `MCP_MAX_BODY_BYTES` (integer `1024..16777216`; default `4194304`)
- `MCP_IP_RATE_LIMIT_WINDOW_MS` (integer `1000..3600000`; default `60000`), `MCP_IP_RATE_LIMIT_MAX` (integer `1..100000`; default `120`)
- `MCP_USER_RATE_LIMIT_WINDOW_MS` (integer `1000..3600000`; default `60000`), `MCP_USER_RATE_LIMIT_MAX` (integer `1..100000`; default `300`)

Cross-service and operational notes:
- `apps/mcp` has no PostgreSQL access and delegates all operations to `apps/api` via RFC 8693 token exchange; `MCP_SERVICE_CLIENT_ID` and `MCP_SERVICE_CLIENT_SECRET` must match `apps/api` so token exchange succeeds.
- MCP rate limiters are bounded in-memory fixed-window stores (single-instance protection only; distributed limiting is required before horizontal scaling).
- Use `/health` as the Render health-check path.

### Web on Vercel

Required in the Vercel project:

- `API_BASE_URL=https://api.shadowapi.com` (`https://` origin pointing to the Render API)
- `AUTH_PROXY_CLIENT_IP_SECRET` (`>= 32` UTF-8 bytes, no surrounding whitespace; exact same value as the Render API)
- `VERCEL=1` and `NODE_ENV=production` are normally supplied by the Vercel platform. Do not set `VERCEL=1` locally. A self-hosted production web deployment must use `NODE_ENV=production`, the same proxy secret, and a trusted client-IP header.

Optional:

- `NEXT_PUBLIC_APP_URL=https://app.shadowapi.com` (explicit HTTPS frontend origin for OAuth continuation; falls back to `NEXT_PUBLIC_FRONTEND_URL` then `window.location.origin` in the browser).

Do not set `DATABASE_URL`, `TEST_DATABASE_URL`, `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`,
`GOOGLE_CLIENT_SECRET`, database tuning variables, `TRUST_PROXY_HOPS`, or `PORT` on Vercel. The web
application does not read them.

### Tests and CI

The API tests use `TEST_DATABASE_URL` and `ALLOW_REMOTE_TEST_DATABASE`. The API test wrapper
sets `NODE_ENV=test`, even when the root `.env` sets `development`. CI also sets `DATABASE_URL`,
`BETTER_AUTH_SECRET`, and `BETTER_AUTH_URL` for the API job, and `API_BASE_URL` for the web job.
The web production build runs
with `NODE_ENV=production`, but runtime environment validation is skipped during the build phase.
Runtime instrumentation validates when the Node.js server starts. If it fails, affected requests
return HTTP 500; the process is not guaranteed to exit. Do not set `VERCEL=1` in CI unless the job
also supplies a valid HTTPS API origin and proxy secret.

Use only an approved, disposable test database. `TEST_DATABASE_URL` must end in `_test`, and remote
test databases require `ALLOW_REMOTE_TEST_DATABASE=true`.

### Secret rotation and matching

`AUTH_PROXY_CLIENT_IP_SECRET` must be identical on Vercel and Render. To rotate it without downtime:

1. Set the new value as `AUTH_PROXY_CLIENT_IP_SECRET` and keep the old value in
   `AUTH_PROXY_CLIENT_IP_PREVIOUS_SECRET` on the API. Deploy the API.
2. Update the Vercel web application to the new current secret. Deploy the web application.
3. Remove `AUTH_PROXY_CLIENT_IP_PREVIOUS_SECRET` from the API after the web deployment is healthy.

A mismatch fails closed: the API rejects signed authentication requests. Never reuse the Better
Auth secret or proxy secret across environments.

### PostgreSQL environment warning

Configure `DATABASE_URL` explicitly. Do not set `PGHOST`, `PGPORT`, `PGUSER`, `PGPASSWORD`, or
`PGDATABASE` in the deployment environment. The API requires a host in the URL, but unrelated `PG*`
variables can still influence `pg` connections and make the effective target differ from the URL.

Database URLs are validated at startup, before the connection pool exists. A non-local host must
carry exactly one `sslmode=verify-full`; `localhost` and `127.0.0.1` are exempt so local Docker
development works without TLS. An IPv6 literal host such as `[::1]` is rejected, because `pg`
passes the bracketed form to the resolver and the connection fails. The host must be in the URL
authority and cannot be empty:
`?host=`, `?port=`, `?statement_timeout=`, and `?idle_in_transaction_session_timeout=` are
rejected because `pg` lets URL parameters override the pool configuration, and an empty-authority
URL would otherwise fall back to `PGHOST`.

### Database connections

One process-wide `pg` pool serves Drizzle and Better Auth. It is built from validated settings:
`connectionTimeoutMillis` (default `10000`), server-side `statement_timeout` (default `15000`) and
`idle_in_transaction_session_timeout` (default `30000`), `max` (default `10`, capped at `50`),
`idleTimeoutMillis` `30000`, and `application_name` `shadowapi-api`. Keeping
`idle_in_transaction_session_timeout` finite stops a leaked transaction from holding a pooled
connection indefinitely, and `statement_timeout` bounds a single query server-side. All of them are
read before the pool exists, so an invalid value stops startup without leaving a pool behind.

An idle pooled connection can fail independently of any request (server restart, network drop,
terminated backend). The pool logs such an error with its SQLSTATE or socket code only — never the
URL, credentials, host, query, or statement — and lets `pg-pool` discard that connection and open a
new one. It does not exit the process, close the pool, or reconnect manually.

A request that fails because the database is unreachable, restarting, out of connection slots, or
whose socket was lost returns HTTP `503` with
`{ "error": "Service Unavailable", "message": "Database temporarily unavailable" }`. The
classification lives in `apps/api/src/db/errors.ts` and recognizes SQLSTATE class `08`,
`57P01`/`57P02`/`57P03`, and `53300` (only from errors carrying the server's `severity` field),
Node socket/DNS codes such as `ECONNREFUSED`, `ECONNRESET`, and `ETIMEDOUT` (only when Node attached
`syscall`/`errno`), the dual-stack `AggregateError` Node 22 raises when every resolved address fails,
and pg's codeless connection-loss errors, including the pg-pool
`Connection terminated due to connection timeout` wrapper, `timeout expired`, and
`Connection terminated unexpectedly`.
Constraint violations, invalid SQL, statement timeouts (`57014`), serialization failures, and
programming errors keep the generic `500` (`{ "error": "Internal Server Error", "message": "An
unexpected error occurred" }`); no error detail, SQL, host, or credential is returned or retried.

### Health and readiness probes

`GET /health` is a liveness probe. It does not touch PostgreSQL or any other dependency and returns
HTTP `200` with `{"status":"ok","service":"shadowapi-api"}` while the process runs, including
during a database outage. `GET /ready` is a readiness probe. It runs `SELECT 1` on the same
process-wide pool with a fixed 2,000 ms deadline that covers connection acquisition and query
execution. It returns HTTP `200` with `{"status":"ready"}` when the database answers, and HTTP
`503` with `{"status":"not_ready"}` when the check fails or no probe is configured. Both responses
set `Cache-Control: no-store`, and neither exposes a SQLSTATE, host, URL, SQL, or driver message.

If the deadline expires before a pooled connection is acquired, the HTTP response is sent at once
and a connection that arrives later is released without running a query. If the query itself
exceeds the deadline, that connection is destroyed instead of being returned to the pool with work
still outstanding. Concurrent readiness requests share one in-flight check. Only readiness state
changes are logged, with the SQLSTATE or socket code only.

Use `/health` as the Render health-check path so a database outage cannot restart the API or block
a deploy; use `/ready` for an external monitor or load balancer. No deployment configuration is
stored in this repository.

Migrations run separately with `npm run db:migrate --workspace=@shadowapi/api` and are never part of
API startup. The runner holds a session advisory lock, so only one migration process can run at a
time; see `MIGRATIONS.md` for the workflow and recovery guidance. Graceful shutdown
(`SIGINT`/`SIGTERM`) stops background jobs, closes the HTTP server, drains pending history work, and
closes the single pool with `pool.end()`; only a shutdown stuck past the deadline forces
`process.exit(1)`.

### Structured logging and request correlation

The API writes one JSON object per line, using no logging dependency. The implementation is in
`apps/api/src/logging/`. Every record carries `time`, `level`, `service` (`shadowapi-api`), `event`,
`requestId` when one is available, and the fields supplied for that event. `debug`, `info`, and
`warn` go to stdout; `error` goes to stderr. `LOG_LEVEL` sets the minimum level (`debug`, `info`,
`warn`, or `error`; default `info`). An invalid value fails startup validation, and the error message
names the variable only.

Request correlation:

- Every request gets an ID. An incoming `X-Request-Id` is reused only when it matches
  `^[A-Za-z0-9._-]{1,128}$`; otherwise a UUID is generated with `crypto.randomUUID()`. Duplicate,
  blank, oversized, and control-character values are replaced.
- The ID is attached to `req.id` and returned in the `X-Request-Id` response header on success and
  error responses, including `404`, `413`, `429`, `500`, and `503`.
- The ID is for correlation only. It never affects authentication, authorization, rate limiting,
  routing, or trust.

One `request_completed` record is written per request with the request ID, HTTP method, path without
its query string, status code, and duration in milliseconds. The path is percent-decoded for the log
and then redacted, so an encoded credential is hidden even when another part of the path is malformed.
Malformed escapes stay literal. The request URL used for routing is never changed. `/health` is skipped
to keep health-check traffic out of the logs. An aborted connection is recorded once with `aborted: true`.

Redaction policy:

- The value of a sensitive key (`authorization`, `cookie`, `set-cookie`, `password`, `token`,
  `secret`, `apiKey`, `x-api-key`, `databaseUrl`, and similar) becomes `[REDACTED]` at any nesting
  depth.
- Free-text fields are scrubbed for PostgreSQL connection URLs, URL credentials, bearer tokens,
  `sh_live_`/`sk_live_` style API keys, JSON Web Tokens, and `password=`/`token=` style assignments.
- Request bodies, response bodies, headers, cookies, query strings, API keys, and IP addresses must
  never be logged. Redaction is a safety net, not permission, and it cannot detect every possible
  secret format.

An unexpected request error writes `request_failed` with the request ID, error name, redacted message,
and a server-side stack trace. A database-unavailable error keeps the `503` response and writes
`database_unavailable` with the SQLSTATE or socket code only — never the driver message, host, URL, or
SQL. Client responses stay generic: no stack trace, error message, SQL, host, or credential is
returned.

## Testing status

The repository maintains automated test suites across both workspaces:
- **Backend (`apps/api`):** Latest verified Task 4B.2 baseline: **32 test files, 1,273 passing API tests**, including PostgreSQL integration tests, 43 evaluator unit tests, mock integration tests (including Suite 13 CORS runtime and Suite 14 API key runtime), 21 quota tests, history tests (including `history.tracker.test.ts` shutdown draining), 90 CORS tests, 53 API key tests, and 8 account deletion cascade tests.
  - `src/health/readiness.test.ts` (12 tests): `SELECT 1` success, acquisition and query failures, the 2,000 ms deadline before and during acquisition/query, late-client release without a query, no query after an expired deadline, connection destruction on query timeout, a fresh probe after a timeout, single-flight behavior, timer cleanup, and sanitized transition-only logging.
  - `src/logging/logger.test.ts` (32 tests): level validation and filtering, record shape and key order, one JSON record per line, stdout/stderr selection, deterministic timestamps, reserved-key protection, and safe handling of supplied fields without input mutation.
  - `src/logging/redaction.test.ts` (46 tests): sensitive-key detection, nested objects and arrays, PostgreSQL URLs, URL credentials, bearer tokens, provider-style API keys, JSON Web Tokens, free-text scrubbing, depth and length bounds, prototype-pollution keys, and no input mutation.
  - `src/logging/request-id.middleware.test.ts` (23 tests): valid reuse, UUID generation, invalid/blank/oversized/control-character/repeated values, unique IDs, and the response header on success and error responses.
  - `src/logging/request-log.middleware.test.ts` (12 tests): method/path/status/duration fields, query-string exclusion, no headers or bodies, duplicate finish/close suppression, aborted connections, and `/health` exclusion.
  - `src/logging/request-logging.integration.test.ts` (9 tests): `X-Request-Id` on `200`/`404`/`413`/`429`/`503` responses, completion records, `/health` exclusion, `request_failed` fields, credential redaction, and the code-only `database_unavailable` record.
  - `src/logging/call-sites.test.ts` (5 tests): structured readiness, history tracker, and retention scheduler logging with sanitized database descriptions.
  - `src/api-keys/api-keys.utils.test.ts` (13 tests): CSPRNG entropy, prefix formatting, base64url charset, SHA-256 digest determinism, display prefixes, and expiration boundaries.
  - `src/api-keys/api-keys.schema.test.ts` (19 tests): UUID parameter validation, name trimming and length limits, future expiration date validation with `Z` and offsets, past date rejection, and strict object enforcement.
  - `src/api-keys/api-keys.integration.test.ts` (21 tests): real PostgreSQL integration tests verifying authentication, parameter/body validation, tenant isolation, one-time raw key disclosure, hash-only DB storage, descending list ordering, idempotent revocation (`COALESCE`), hard deletion (204), and parent endpoint cascade deletion.
  - `src/cors/cors.utils.test.ts` (43 tests): WHATWG origin canonicalization, RFC 9110 token validation, requested headers parsing, Vary merging and wildcard normalization, and origin matching precedence.
  - `src/cors/cors.schema.test.ts` (12 tests): UUID parameters, strict objects, default credentials, and wildcard invariant.
  - `src/cors/cors.integration.test.ts` (35 tests): real PostgreSQL integration tests verifying CORS rule CRUD, origin uniqueness conflict mapping (409), credentials rules, and cascade deletes.
  - `src/db/config.test.ts` (31 tests): DB URL validation, test DB safety guards, local allowlists.
  - `src/pagination/pagination.test.ts` (24 tests): default and maximum limits, invalid limits and offsets, the 1,000,000 offset cap, unknown query parameters, and `hasMore` metadata.
  - `src/limits/resource-limits.test.ts` (3 tests): approved cap values, boundary predicate, and conflict messages.
  - `src/http/server-timeouts.test.ts` (9 tests): default and overridden timeout application, validation, real-server settings, and a stalled upload that does not block other clients.
  - `src/rate-limit/management-rate-limit.test.ts` (8 tests): per-user admission isolation, 429 shape and headers, `Retry-After`, window reset, bounded storage, and disabled mode.
  - `src/db/timeout-errors.test.ts` (7 tests): pg-pool acquire timeout, statement timeout (including a wrapped cause), and lock/constraint/ordinary error classification.
  - `src/management-rate-limit-config.test.ts` (8 tests): management rate-limit defaults and validated overrides.
  - `src/resource-protection.integration.test.ts` (15 tests): PostgreSQL pagination contract, invalid queries, nested parent-scoped totals, every creation cap, concurrent creation at the boundary, ownership precedence, 429 through the app with user isolation, and 401-before-parse versus authenticated 413.
  - `src/auth/middleware.test.ts` (5 tests): `requireAuth` session middleware unit tests.
  - `src/validation/mock-endpoint-config.test.ts` (192 tests): input validation for mock endpoint configs.
  - `src/shutdown.test.ts` (7 tests): graceful shutdown handlers, deadlines, pool draining, and retention scheduler shutdown.
  - `src/auth/config.test.ts` (20 tests): Better Auth environment validation.
  - `src/db/client.test.ts` (1 test): PostgreSQL connectivity smoke test.
  - `src/auth/auth.test.ts` (7 tests): Better Auth factory unit test.
  - `src/app.test.ts` (42 tests): Express app health check and `/api/auth/*` route mounting.
  - `src/auth/auth.integration.test.ts` (13 tests): real PostgreSQL integration tests verifying
    registration, automatic session creation, separate sign-in, session retrieval, protected routes,
    and sign-out invalidation.
  - `src/projects/projects.integration.test.ts` (49 tests): real PostgreSQL integration tests verifying
    project CRUD operations, ownership isolation, pagination, validation, usage retrieval, and cascade deletes across 8 dependent tables.
  - `src/endpoints/endpoints.integration.test.ts` (77 tests): real PostgreSQL integration tests verifying
    endpoint creation, listing, individual retrieval, updating, and deletion, input validation, project ownership isolation, public ID collision retries,
    row-level lock concurrency with project deletion, database `updatedAt` advances, deterministic sorting, and cascading deletes across dependent entities.
  - `src/routes/routes.utils.test.ts` (45 tests): pure route-path normalization utility unit tests.
  - `src/routes/routes.integration.test.ts` (118 tests): real PostgreSQL integration tests verifying
    route creation (41 tests), route listing (15 tests), route retrieval (16 tests), route updating (28 tests), and route deletion (18 tests), covering parameter and body validation, parent project and endpoint ownership isolation, atomic default scenario creation, duplicate method/path conflict handling, transaction rollback, deterministic ordering, empty collection handling, read-only single-query traversal, single-statement atomic updates with strictly advancing updatedAt, single-statement atomic deletions with foreign-key cascades across scenarios and conditions, request-history preservation with nullified foreign keys, sibling resource preservation, and row-locking concurrency.
  - `src/scenarios/scenarios.integration.test.ts` (207 tests): 175 PostgreSQL integration tests (24 listing + 68 creation + 25 retrieval + 33 update + 25 deletion) and 32 schema unit tests, verifying
    scenario listing (24 tests), scenario creation (68 tests), scenario retrieval (25 tests), scenario updating (33 tests), scenario deletion (25 tests), and scenario update schema validation (32 tests), covering session authentication, UUID parameter validation, complete 4-tier ownership isolation and generic 404 masking, default scenario restrictions (rejection of deletion and priority/conditions mutation), scalar updates, effective bodyless status code compatibility, unique scenario name enforcement (HTTP 409 Conflict), atomic condition replacement with raw SQL distinguishing SQL NULL from JSONB null, monotonic updatedAt advancement, conditional scenario deletion returning HTTP 204 No Content with empty body, foreign-key cascade deleting associated conditions (`ON DELETE CASCADE`), request-history audit preservation with SQL NULL `scenario_id` (`ON DELETE SET NULL`), sibling isolation, row-level locking concurrency (`FOR UPDATE OF routes` and `FOR UPDATE OF scenarios`) serializing concurrent creation, update, and deletion with clean rollback cleanup, and exact scenario response projections.
  - `src/mock/mock.evaluator.test.ts` (43 tests): pure unit tests verifying property resolution, prototype pollution safety, comparison operators (`equals`, `not_equals`, `exists`, `not_exists`), repeated query params, strict AND logic, deterministic priority ordering with `createdAt ASC, id ASC` tie-breaking, and deferred `path_param` semantics.
  - `src/mock/mock.integration.test.ts` (124 tests across 13 test suites): real PostgreSQL integration tests verifying
    endpoint resolution and mount-relative URL parsing (6 tests), endpoint isolation and enablement (3 tests), route matching and normalization (5 tests), supported HTTP method matching and deterministic Allow headers (7 tests), HEAD handling and body suppression (5 tests), default scenario response dispatch (11 tests), streaming JSON body limits and parser isolation (16 tests), conditional scenario evaluation and multi-scenario prioritization (10 tests), artificial response delay and premature disconnect cancellation (10 tests), failure simulation (14 tests covering http_error, timeout with 504 and delay bypass, timeout disconnect cancellation, connection_reset socket destruction, delay bypass, null failureType preservation, and invariant error immediacy), monthly quota admission enforcement (6 tests covering 429 Too Many Requests, HEAD body suppression, bypass of execution, failure simulation consumption, and fail-closed handling), asynchronous request history recording (8 tests covering normal requests, failure simulations, premature disconnects, invariant errors, fire-and-forget error logging, and path query stripping), and per-endpoint CORS runtime middleware & mock preflight handling (23 tests covering preflight 204 short-circuit, quota/history bypass, exhausted quota handling, RFC 9110 token validation, malformed header 400 rejection, credentials handling, exact-over-wildcard matching, whitespace-only method rejection, scenario header protection, Vary merging, and error response persistence).
  - `src/quota/quota.test.ts` (10 tests): UTC calendar month calculation, period boundaries, leap years, daylight saving safety, and input validation.
  - `src/quota/quota.integration.test.ts` (11 tests): atomic usage record creation, subsequent increments, exact quota limit boundaries, rejection on exhaustion, quota reductions below current usage, zero-quota rejection, authoritative stored limit preservation, and high-concurrency race condition safety.
  - `src/history/history.test.ts` (6 tests): path sanitization unit tests stripping query strings, fragments, and formatting root paths.
  - `src/history/history.integration.test.ts` (5 tests): PostgreSQL history record insertion with metadata verification, foreign key nullification on scenario deletion, and isolation between projects.
  - `src/history/history.router.integration.test.ts` (37 tests): authenticated request history retrieval, multi-tenant isolation, query parameter validation, and metadata-only projections.
  - `src/history/history.retention.test.ts` (10 tests): retention boundary math, batch limit bounds, and cutoff calculations.
  - `src/history/history.retention.integration.test.ts` (8 tests): PostgreSQL seven-day retention batch deletions, advisory locking, and background scheduler integration.
- **Frontend (`apps/web`):** Latest verified Task 1I baseline: **40 test files, 508 passing tests** (0 failures; `happy-dom`), plus passing TypeScript typecheck and `next build` (the earlier Task 31 baseline at `bedacc0` was 24 test files, 262 passing tests):
  - `src/app/api/auth/[...path]/route.test.ts` (4 tests): Next.js auth proxy route tests.
  - `src/app/api/account/route.test.ts` (5 tests): Next.js account deletion proxy route tests.
  - `src/lib/auth-client.test.ts` (3 tests): shared Better Auth client exports.
  - `src/lib/auth-proxy.test.ts` (26 tests): proxy core logic, header allowlists, body buffering, cookie forwarding.
  - `src/app/(app)/dashboard/page.test.tsx` (4 tests): dashboard populated, loading, error/retry, and empty-project states.
  - `src/app/sign-up/page.test.tsx` (9 tests): sign-up form rendering, validation, error handling,
    loading states, duplicate submission guard, dashboard redirect.
  - `src/app/sign-in/page.test.tsx` (9 tests): sign-in form rendering, validation, error handling,
    loading states, duplicate submission guard, dashboard redirect.
  - `src/app/api/projects/[[...path]]/route.test.ts` (8 tests): management API proxy route tests.
  - `src/lib/management-proxy.test.ts` (47 tests): management API proxy forwarding, streaming, header filtering, and timeout/cancellation handling.
  - `src/app/api/test-mock/route.test.ts` (10 tests): request tester server execution route tests.
  - `src/lib/test-runner.test.ts` (41 tests): request tester runner unit tests.
  - `src/lib/api/__tests__/` (`client.test.ts` [12 tests], `resources.test.ts` [7 tests]): typed frontend API client, error normalization, cancellation, and resource modules.
  - `src/components/ui/` (`Button.test.tsx` [8], `Input.test.tsx` [4], `Select.test.tsx` [3], `Badge.test.tsx` [2], `Dialog.test.tsx` [8], `Drawer.test.tsx` [5]): reusable UI primitive unit and accessibility tests.
  - `src/components/shell/__tests__/` (`AppShell.test.tsx` [8], `Navigation.test.tsx` [4], `ProjectProvider.test.tsx` [17], `ShellProjectManagement.test.tsx` [6]): authenticated shell, navigation, `ProjectProvider` CRUD/persistence, and shell project management integration tests.
  - `src/components/projects/__tests__/ProjectDialogs.test.tsx` (13 tests): project create/rename/delete dialogs and empty-state tests.
- **Verification baseline:** With Task 1I resource protection, the API suite passed **1,823 tests across 55 test files** (0 failures), the web suite passed **508 tests across 40 test files** (0 failures), and both TypeScript typechecks plus both production builds passed locally before commit. These runs were made locally; nothing is deployed. The earlier Task 1H baseline was 1,755 API tests across 48 test files. The earlier Task 4B.2 baseline passed **1,273 API tests across 32 test files** (0 failures) with typecheck and production build inside a clean **Node 22.23.5 Docker** container.

## Current status and limitations

- **Phase 1 complete; Phase 2 partially implemented; Phase 3 complete; Phase 4 in progress:**
  - **Phase 1:** Complete.
  - **Phase 2:** Partially implemented, with authentication, project management, management API proxying (`/api/projects/*`), account deletion cascade (`DELETE /api/account`), frontend foundation/authenticated shell (Task 30), and frontend project management UI (Task 31) in place; remaining integration work includes Google OAuth end-to-end verification and live browser-to-proxy-to-Express testing.
  - **Phase 3:** Complete. Backend endpoint management (creation, listing, retrieval, updating, deletion), route path normalization, route management (creation, listing, retrieval, updating, deletion), scenario management (listing, creation, retrieval, updating, deletion, including condition editing), and public mock serving (route resolution, HTTP method matching, streaming request body parsing, conditional scenario evaluation, artificial response delay, failure simulation, prohibited response header filtering, default scenario response dispatch) are implemented and tested. All 10 Phase 3 exit criteria are satisfied.
  - **Phase 4:** In progress. Atomic monthly quota admission (`apps/api/src/quota/`), quota enforcement in public mock serving (HTTP 429 with HEAD body suppression), best-effort asynchronous metadata-only request history recording with shutdown draining (`history.tracker.ts`, `shutdown.ts`), authenticated history retrieval (`GET .../history`), seven-day retention cleanup (`history.retention.ts`), per-endpoint CORS management and runtime preflight middleware, per-endpoint API key management and runtime authentication, project usage retrieval (`GET .../usage`), and Stage 1 of the built-in request tester (`POST /api/test-mock` + `test-runner.ts`) are implemented and tested. Frontend request history dashboard views, the built-in Request Tester UI (Stage 2), frontend account deletion UI, and deferred items (`path_param` runtime matching, endpoint duplication) remain pending. Management API hardening (pagination, creation caps, per-user rate limiting, ingress timeouts, and 503/504 timeout classification) is implemented under ADR-027.
- **Nothing is deployed.** Deployment targets (Vercel, Render, Neon) are planned but not configured.
- **Request history is best-effort:** Entries are recorded asynchronously and may be lost on crash or DB failure.
- **Free-tier hosting constraints:** Render Free cold-start latency (~1 min after 15 min idle) and Neon
  scale-to-zero latency are noted limitations to be reassessed before public launch.

## Documentation

- `PRODUCT_BRIEF.md` — Product requirements, workflow, and limits.
- `ROADMAP.md` — Phased implementation plan and exit criteria.
- `PROJECT_STATUS.md` — Evidence-based implementation status and verified accomplishments.
- `DECISIONS.md` — Architecture Decision Records (ADR-001 through ADR-027).
- `MIGRATIONS.md` — Migration runbook: local, CI, and production workflow, lock behavior, schema
  change guidelines, and recovery.

## License

Not yet specified.
