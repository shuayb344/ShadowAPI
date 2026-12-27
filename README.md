# ShadowAPI

A portfolio-grade API mocking and failure-simulation platform for frontend and backend
developers. ShadowAPI lets you create hosted mock HTTP endpoints, configure multiple response
scenarios, simulate delays and server errors, and inspect request history through a dashboard —
without writing custom mocking code.

> **Project status:** Phases 3, 6, and 8 are implemented and locally tested; Phase 2 has email/password and core product workflows verified locally, with Google OAuth MCP authentication now production-verified in VS Code Copilot and standalone web Google sign-in acceptance pending. **Latest local verification (uncommitted working tree, CI and test coverage hardening):** ESLint 9 runs across all three workspaces and the E2E TypeScript files (`lint:e2e`); root typecheck now covers workspaces and E2E; API **68 files / 2,004 tests**, Web **83 files / 904 tests**, and MCP **10 files / 92 tests** passed locally; API, MCP, and the Web production build passed; all **6 Playwright specs** (`auth-lifecycle`, `core-workflow`, `landing-mobile-nav`, `cors-workflow`, `authenticated-mobile-nav`, `route-lifecycle`) passed locally against the production Next.js build using the test runtime. GitHub Actions workflow updated (job timeouts, SHA-pinned actions, migration drift check, explicit test-database guard, E2E lint/typecheck, production-build E2E mode, HTML report artifact), but a workflow run on this working tree has not been verified because changes are not pushed. Historical CI run #23 on commit `67960c1` passed all four jobs; `actionlint` validation remains outstanding. Phase 7 deployment is live on Vercel, Render, and Neon; Google OAuth MCP acceptance in VS Code Copilot passed (14 tools discovered, 6 read-only tool types executed across 10 calls; all 14 tools previously exercised via email/password), while 8 remaining tools have not yet been re-executed under Google authentication (7 write-capable tools and 1 read-only tool: `get_scenario`), and remaining interactive web acceptance (mock round trips, standalone web Google sign-in) remains pending.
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
| Frontend | Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS | Implemented public landing page (`/`), public documentation pages (`/docs`, `/docs/mcp`, committed in `d83c751`), auth pages (`/sign-up`, `/sign-in`, `/consent`), same-origin proxies (`/api/auth/*`, `/api/projects/*`, `/api/account`, `/api/test-mock`), and authenticated `(app)` workspace (`/dashboard`, `/endpoints`, `/endpoints/[endpointId]` with routes/scenarios/API keys/CORS/filtered history, `/tester`, `/settings` with account deletion); frontend refinement milestone (`fdd514d`..`415b7fd`) verified with 83 test files (907 tests) and `tsc` (production build and Playwright E2E-1 & E2E-2 were verified on `59baed9` and not re-run on `fdd514d`..`415b7fd`) |
| Backend | Node.js (>= 22.9), Express 5, TypeScript | Implemented liveness (`GET /health`) and readiness (`GET /ready`) probes, Better Auth mounting, session middleware, project CRUD management endpoints (`{ project }` / `{ projects }` envelopes), authenticated account deletion cascade (`DELETE /api/account`), authenticated project monthly usage retrieval (`/api/projects/:projectId/usage`), endpoint management (creation, listing, retrieval, updating, deletion under `/api/projects/:projectId/endpoints` with `{ endpoint }` / `{ endpoints }` envelopes), per-endpoint CORS rule management (`/api/projects/:projectId/endpoints/:endpointId/cors`), per-endpoint API key management (`/api/projects/:projectId/endpoints/:endpointId/api-keys`), route path normalization, route CRUD (`POST`/`GET`/`PATCH`/`DELETE`), scenario CRUD (`GET`/`POST`/`PATCH`/`DELETE`) with prohibited response header rejection, atomic monthly quota admission (`apps/api/src/quota/`), best-effort asynchronous request history recording with shutdown draining (`apps/api/src/history/history.tracker.ts`, `apps/api/src/shutdown.ts`), authenticated request history retrieval (`GET /api/projects/:projectId/endpoints/:endpointId/history` rejecting blank numeric params), seven-day request history retention cleanup service and scheduler (`apps/api/src/history/history.retention.ts`), JSON 404 fallback for unknown `/api/*` routes, and public mock serving (`apps/api/src/mock/`) implementing route resolution, HTTP method matching, streaming request body parsing (1 MiB stream cap), conditional scenario evaluation (`mock.evaluator.ts`), artificial response delay (0–30,000 ms), failure simulation (`http_error`, `timeout`, `connection_reset`), monthly quota enforcement (HTTP 429), asynchronous history persistence, per-endpoint CORS runtime middleware & preflight handling, per-endpoint runtime API key authentication, prohibited & `Connection`-nominated response header filtering, and response dispatch under `/mock/:publicId/:path` |
| Database | PostgreSQL, Drizzle ORM, Drizzle Kit | Implemented `auth`, `public`, and OAuth/JWKS schemas (migrations `0000`, `0001`, `0002`), runtime pool with graceful shutdown, and locked `db:migrate` runner |
| Authentication | Better Auth 1.7.15 (self-hosted in Express) | Implemented backend mounting, `requireAuth` (session + delegated OAuth `at+jwt`), Google sign-in UI/config, OAuth 2.1 + RFC 8693 token exchange, PostgreSQL integration tests, and frontend client |
| MCP Server | Express 5, `@modelcontextprotocol/sdk`, `jose` (`apps/mcp`) | Implemented and locally tested stateless Streamable HTTP MCP service with 14 tools, RFC 9728 metadata, RFC 8693 token exchange, and REST-only API boundary; deployed on Render and production-verified in VS Code Copilot with Google OAuth (14 tools discovered, 6 read-only tool types executed across 10 calls; all 14 tools previously exercised via email/password; 8 remaining tools have not yet been re-executed under Google authentication (7 write-capable tools and 1 read-only tool: `get_scenario`)) |
| Deployment | Vercel (frontend), Render (API & MCP), Neon (PostgreSQL) | Deployed (`https://shadowapi-phi.vercel.app`, `https://shadowapi-yhav.onrender.com`, `https://shadowapi-mcp.onrender.com`, Neon PostgreSQL); initial smoke verification and Google OAuth MCP acceptance passed; remaining interactive web acceptance and 8 remaining MCP tools under Google authentication pending |
| Testing | Vitest, Supertest, React Testing Library, Playwright | Latest local verification (uncommitted): API 68 files / 2,004 tests, Web 83 files / 904 tests, MCP 10 files / 92 tests, 6 Playwright E2E specs against the production web build; historical CI run #23 passed all 4 jobs on commit `67960c1` |
| CI | GitHub Actions | Workflow (`.github/workflows/ci.yml`) runs `api`, `web`, `mcp`, and `e2e` with lint, typecheck, builds, tests, PostgreSQL service, migrations, migration drift check, E2E lint/typecheck, production-build E2E mode, timeouts, and SHA-pinned actions; latest local changes not yet verified in GitHub Actions |
| Repository layout | npm workspace monorepo (`apps/web`, `apps/api`, `apps/mcp`) | Implemented |

See `DECISIONS.md` for the authoritative architectural decision records (ADR-001 through ADR-029).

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

Run all workspace unit/integration tests:
```bash
npm test
```

Run Playwright E2E authentication lifecycle tests (requires `TEST_DATABASE_URL` and `BETTER_AUTH_SECRET`):
```bash
npm run test:e2e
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
Vercel directly, and live Render and Vercel dashboard settings are **not verified by this
repository** even though the services are deployed.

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
- `BETTER_AUTH_URL=https://shadowapi-yhav.onrender.com` (canonical OAuth 2.1 issuer and API origin, using `https://`)
- `FRONTEND_URL=https://shadowapi-phi.vercel.app` (public Vercel frontend origin, using `https://`)
- `API_RESOURCE_URL=https://shadowapi-yhav.onrender.com` (canonical REST API resource identifier, using `https://`)
- `MCP_RESOURCE_URL=https://shadowapi-mcp.onrender.com/mcp` (canonical MCP resource identifier matching the `/mcp` endpoint, using `https://`)
- `MCP_SERVICE_CLIENT_ID` (`1..128` chars matching `[A-Za-z0-9._-]+`; must match `apps/mcp`)
- `MCP_SERVICE_CLIENT_SECRET` (at least 32 UTF-8 bytes, no surrounding whitespace, not a placeholder; must match `apps/mcp`)
- `AUTH_PROXY_CLIENT_IP_SECRET` (at least 32 UTF-8 bytes, no surrounding whitespace; same value as Vercel)

Conditional (only if deploying under a shared custom parent domain, e.g. `app.example.com` / `api.example.com`; not used for the current `shadowapi-phi.vercel.app` / `shadowapi-yhav.onrender.com` deployment):

- `AUTH_COOKIE_DOMAIN` (bare parent domain of both `BETTER_AUTH_URL` and `FRONTEND_URL` for cross-subdomain session/OAuth cookies)

Platform and deployment values:

- `PORT` is normally supplied by Render. The application defaults to `3001` and binds the port it
  receives. No repository deployment file sets this value.
- `TRUST_PROXY_HOPS` defaults to `0` (`false`, disabling Express `trust proxy`). In deployment, it must equal the real proxy hop count in front of Express. The correct Render value is **not verified** and must be confirmed against Render's actual proxy topology before deployment.

Optional tuning and feature variables:

- `LOG_LEVEL` (`debug`, `info`, `warn`, or `error`; default `info`)
- `MCP_ACCESS_TOKEN_EXPIRES_IN` (integer `300..900` seconds; default `600`)
- `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` (all-or-nothing pair; callback URI is `${FRONTEND_URL}/api/auth/callback/google`, i.e., `https://shadowapi-phi.vercel.app/api/auth/callback/google`)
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
- `MCP_RESOURCE_URL=https://shadowapi-mcp.onrender.com/mcp` (`https://`, matching the `/mcp` endpoint)
- `API_BASE_URL=https://shadowapi-yhav.onrender.com` (`https://`, no query or fragment)
- `API_RESOURCE_URL=https://shadowapi-yhav.onrender.com` (`https://`, origin only)
- `OAUTH_ISSUER_URL=https://shadowapi-yhav.onrender.com` (`https://`, must match API `BETTER_AUTH_URL`)
- `OAUTH_JWKS_URL=https://shadowapi-yhav.onrender.com/api/auth/jwks` (`https://`, non-root path)
- `OAUTH_TOKEN_ENDPOINT=https://shadowapi-yhav.onrender.com/api/auth/oauth2/token` (`https://`, non-root path)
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

- `API_BASE_URL=https://shadowapi-yhav.onrender.com` (`https://` origin pointing to the Render API)
- `AUTH_PROXY_CLIENT_IP_SECRET` (`>= 32` UTF-8 bytes, no surrounding whitespace; exact same value as the Render API)
- `VERCEL=1` and `NODE_ENV=production` are normally supplied by the Vercel platform. Do not set `VERCEL=1` locally. A self-hosted production web deployment must use `NODE_ENV=production`, the same proxy secret, and a trusted client-IP header.

Optional:

- `NEXT_PUBLIC_APP_URL=https://shadowapi-phi.vercel.app` (explicit HTTPS frontend origin for OAuth continuation; falls back to `NEXT_PUBLIC_FRONTEND_URL` then `window.location.origin` in the browser).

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

**Latest local verification (uncommitted CI and test coverage hardening changes; not yet run in GitHub Actions):**
- **Lint and typecheck:** `npm run lint` passed (0 errors; existing warnings) for all three workspaces plus `e2e/` and `playwright.config.ts`; `npm run typecheck` passed for all three workspaces plus `tsconfig.e2e.json`.
- **Backend (`apps/api`):** **68/68 test files passed, 2,004/2,004 tests passed** (added token-exchange rate-limit configuration tests and password-change/session-revocation integration tests; widened real-time delay tolerances).
- **Frontend (`apps/web`):** **83/83 test files passed, 904/904 tests passed** (removed low-value class-name-only assertions; behavior coverage retained).
- **MCP (`apps/mcp`):** **10/10 test files passed, 92/92 tests passed** (added official MCP SDK client `initialize` + `tools/list` compatibility test).
- **Builds:** API and MCP production builds passed; Web production build passed through the E2E production web-server command.
- **E2E (`e2e/`):** Six Playwright spec files pass locally (`6/6`): `auth-lifecycle.spec.ts`, `core-workflow.spec.ts`, `landing-mobile-nav.spec.ts`, `cors-workflow.spec.ts`, `authenticated-mobile-nav.spec.ts`, and `route-lifecycle.spec.ts`. They ran in `E2E_WEB_MODE=production` against a compiled Next.js build served with `NODE_ENV=test` (local HTTP API origin), not against production services.
- **`git diff --check`:** passed.

Historical GitHub Actions CI run #23 passed all four jobs (`api`, `web`, `mcp`, and `e2e`) on commit `67960c1` (`api`: 68/68 test files, 1,990/1,990 tests). No CI run has yet verified the current uncommitted changes.

## Current status and limitations

- **Implementation, local testing, deployment, and production verification status:**
  - **Deployed services:** Next.js web application on Vercel (`https://shadowapi-phi.vercel.app`), Express REST API on Render (`https://shadowapi-yhav.onrender.com`), MCP server on Render (`https://shadowapi-mcp.onrender.com`), and PostgreSQL on Neon.
  - **Production verification status:** Initial production smoke verification passed (frontend, REST API `/health` and `/ready` confirming Neon DB readiness, MCP `/health` and `/.well-known/oauth-protected-resource`, OAuth `/.well-known/oauth-authorization-server` and `/api/auth/jwks`, and Vercel `/api/auth/*` proxy). Google OAuth MCP acceptance in VS Code Copilot also passed: Google sign-in reached `/consent`, connected with an authenticated MCP session, discovered all 14 tools, and executed all 6 read-only tool types (`list_projects`, `list_endpoints`, `list_routes`, `list_scenarios`, `get_project_usage`, `get_request_history`) across 10 read-only calls (confirming 1 project, 2 enabled endpoints, 3 enabled routes, 11 scenarios, usage, and request history). Previously, all 14 tools were individually exercised via email/password authentication; 8 remaining tools have not yet been re-executed under Google authentication (7 write-capable tools and 1 read-only tool: `get_scenario`). Remaining interactive web acceptance (standalone web Google sign-in, mock round trips) stays pending.
  - **Public documentation routes (`/docs`, `/docs/mcp`):** Implemented, locally tested, and committed/pushed in `d83c751`.
  - **Pending hardening items:** `actionlint` validation, 8 remaining MCP tools not yet re-executed under Google authentication (7 write-capable tools and 1 read-only tool: `get_scenario`), and remaining production interactive web acceptance (standalone web Google sign-in, mock round trips) remain pending. ESLint 9 across workspaces and E2E files, migration drift checking, and a full 6-spec local Playwright E2E run are in place (local only until pushed and verified in CI).
  - **Request history is best-effort:** Entries are recorded asynchronously and may be lost on crash or DB failure.
  - **Free-tier hosting constraints:** Render Free cold-start latency (~1 min after 15 min idle) and Neon scale-to-zero latency are noted limitations to be reassessed before public launch.

## Documentation

- Local web documentation routes (when running `apps/web`):
  - `/docs` — Public product documentation (`apps/web/src/app/docs/page.tsx`).
  - `/docs/mcp` — Public remote MCP integration documentation (`apps/web/src/app/docs/mcp/page.tsx`).
- `apps/mcp/README.md` — Remote MCP service setup, environment configuration, and tool summary.
- `PRODUCT_BRIEF.md` — Product requirements, workflow, and limits.
- `ROADMAP.md` — Phased implementation plan and exit criteria.
- `PROJECT_STATUS.md` — Evidence-based implementation status and verified accomplishments.
- `DECISIONS.md` — Architecture Decision Records (ADR-001 through ADR-029).
- `MIGRATIONS.md` — Migration runbook: local, CI, and production workflow, lock behavior, schema
  change guidelines, and recovery.

## License

Not yet specified.
