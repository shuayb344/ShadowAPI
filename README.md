# ShadowAPI

**Hosted API mocking, failure simulation, and remote MCP control plane for frontend and backend developers.**

ShadowAPI lets you spin up hosted mock HTTP endpoints without writing custom mocking servers. Configure conditional response scenarios, inject realistic delays and server failures (`http_error`, `timeout`, `connection_reset`), test requests in a built-in workbench, inspect metadata-only execution history, and manage endpoints directly from AI coding clients via a remote Model Context Protocol (MCP) server.

- **Live Application:** https://shadowapi-phi.vercel.app
- **Product Documentation:** https://shadowapi-phi.vercel.app/docs (`/docs`)
- **Remote MCP Guide:** https://shadowapi-phi.vercel.app/docs/mcp (`/docs/mcp`)

---

## Core Features

- **Projects, Endpoints & Normalized Routing:** Organize endpoints under projects with unpredictable, URL-safe `ep_*` public identifiers that remain stable across edits. Paths are normalized segment-by-segment (preserving `%2F` boundaries, rejecting malformed encoding and control characters), returning `404` for unknown paths and `405` with an `Allow` header for method mismatches (`HEAD` falls back to `GET` with body suppression).
- **Multi-Scenario Evaluation (Up to 20 per Route):** Every route starts with an atomic default `success` scenario (`200`) plus up to 19 conditional scenarios evaluated by priority (`1–1000`, deterministic tie-breaking) and strict AND logic across query parameters, JSON body properties, and request headers (`equals`, `not_equals`, `exists`, `not_exists`).
- **Failure Simulation & Artificial Delays:**
  - `http_error`: Returns configured `200–599` status codes, custom headers, and JSON/text bodies.
  - `timeout`: Waits the simulated timeout duration (`5,000 ms` default) and returns HTTP `504 Gateway Timeout`.
  - `connection_reset`: Terminates the underlying socket immediately without sending an HTTP response (note: behind Render/Cloudflare, the edge proxy synthesizes `HTTP/2 502` with `content-length: 0`).
  - **Independent `delayMs` (`0–30,000 ms`):** Applies artificial latency before headers/body transmission on normal, `http_error`, and bodyless (`204`, `205`, `304`, `HEAD`) responses, cancelling timers on premature client disconnect.
- **Built-in Request Tester (`/tester`):** Execute authenticated mock probes from the dashboard, cancel in-flight requests via `AbortController`, and inspect outcome classification (`success`, `http_error`, `timeout`, `connection_reset`, `response_too_large`, `aborted`, `network_error`), headers, formatted bodies, and total duration.
- **Metadata-Only Request History & Atomic Monthly Quotas:** Records execution metadata asynchronously (status, duration, configured delay, matched scenario, failure type — never bodies, headers, cookies, or tokens) with automated 7-day retention cleanup. Monthly quotas (`10,000` requests/month default) are enforced atomically in PostgreSQL (`429` on exhaustion), while rejected pre-admission requests consume zero quota.
- **Per-Endpoint API Keys & CORS:** Optional 256-bit CSPRNG API keys (`sh_live_*`) stored as SHA-256 hashes with one-time disclosure, expiration, and idempotent revocation; plus granular CORS origin allowlists with `OPTIONS` preflight short-circuiting.
- **Authentication & Ownership Isolation:** Email/password and Google OAuth powered by self-hosted Better Auth, with strict backend ownership checks (`projects.owner_id = req.user.id`) and cascading account/project deletion.
- **Remote MCP Server (`apps/mcp`):** Stateless Streamable HTTP MCP endpoint exposing 14 OAuth 2.1 + RFC 8693 token-exchanged tools for managing projects, endpoints, routes, scenarios, usage, and request history from MCP clients such as VS Code Copilot and Google Antigravity.

---

## Screenshots & Demo

### Dashboard & Endpoint Registry
![ShadowAPI Dashboard and Endpoint Registry](docs/images/dashboard.png)

### Scenario & Failure Simulation Builder
![ShadowAPI Route Details and Conditional Scenario Builder](docs/images/scenario-builder.png)

### Built-in Request Tester
![ShadowAPI Request Tester Workbench](docs/images/request-tester.png)

### Remote MCP Integration
![ShadowAPI Remote MCP Integration](docs/images/mcp-integration.png)

---

## Architecture & Technology Stack

- **Modular Monolith (`apps/api`):** One Express 5 + TypeScript application hosts both the authenticated management API and the public `/mock/:publicId/*` serving engine, organized into isolated domain modules (`auth`, `projects`, `endpoints`, `routes`, `scenarios`, `mock`, `quota`, `history`, `api-keys`, `cors`, `account`).
- **Same-Origin Proxy Boundary (`apps/web`):** The browser communicates exclusively with Next.js 16, which proxies `/api/auth/*`, `/api/projects/*`, `/api/account`, and `/api/test-mock` to Express so session cookies stay first-party. In production (`NODE_ENV=production` or `VERCEL=1`), the auth proxy signs client-IP metadata with HMAC-SHA256 (`AUTH_PROXY_CLIENT_IP_SECRET`) for fail-closed Express verification and rate limiting. Public `/mock` traffic can call the Express origin directly.
- **PostgreSQL & Drizzle ORM:** Better Auth owns the `auth` schema; ShadowAPI owns the `public` schema in the same PostgreSQL database (Neon in production). Drizzle Kit manages reviewed SQL migrations via a session-advisory-locked runner (`MIGRATIONS.md`).
- **Remote MCP Service (`apps/mcp`):** Stateless Express 5 + `@modelcontextprotocol/sdk` service with zero direct database access. Validates `EdDSA` `at+jwt` tokens against JWKS and exchanges tokens via RFC 8693 to call `apps/api` over REST.

| Layer | Technology | Deployment / Role |
|---|---|---|
| Frontend | Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS | Vercel (`https://shadowapi-phi.vercel.app`) — landing page, `/docs`, `/docs/mcp`, auth, management UI, `/tester` |
| Backend API | Node.js (>= 22.9), Express 5, TypeScript | Render (`https://shadowapi-yhav.onrender.com`) — Better Auth, management REST API, `/mock` engine, retention scheduler |
| MCP Server | Express 5, `@modelcontextprotocol/sdk`, `jose` | Render (`https://shadowapi-mcp.onrender.com/mcp`) — 14 OAuth 2.1 + RFC 8693 MCP tools |
| Database | PostgreSQL 17, Drizzle ORM, Drizzle Kit | Neon PostgreSQL — `auth`, `public`, and OAuth/JWKS schemas |
| Testing & CI | Vitest, Supertest, React Testing Library, Playwright, GitHub Actions | `api`, `web`, `mcp`, and `e2e` jobs with PostgreSQL 17 service container |

---

## Testing & Production Verification

### Implemented & Locally Tested vs. Production-Verified
- **Automated Testing & CI (`c7e5c02`):** GitHub Actions passed all four jobs (`api`, `web`, `mcp`, `e2e`) on commit `c7e5c02`, covering ESLint 9 across all workspaces and `e2e/`, TypeScript typechecking, production builds, Drizzle migration drift checking, unit/integration suites (`68` API files / `2,004` tests, `83` Web files / `904+` tests, `10` MCP files / `92` tests), and `6/6` Playwright E2E specs in `E2E_WEB_MODE=production` (`auth-lifecycle`, `core-workflow`, `landing-mobile-nav`, `cors-workflow`, `authenticated-mobile-nav`, `route-lifecycle`). All core platform features (including API keys, CORS, quotas, and `30,000 ms` delay bounds) are implemented and covered by these local/CI suites.

### Production Acceptance Verification (2026-12-27)
- **Service Smoke Checks:** Verified `200` on Vercel (`/`, `/docs/mcp`, `/sign-in`, `/api/auth/ok`, `/api/auth/get-session`), Render API (`/health`, `/ready` confirming Neon DB), OAuth/JWKS metadata (`/.well-known/oauth-authorization-server`, `/api/auth/jwks`), and Render MCP (`/health`, `/.well-known/oauth-protected-resource`, `401` challenge on `/mcp`).
- **Standalone Web Google OAuth (Firefox):** Sign-in via `https://shadowapi-phi.vercel.app/sign-in` completed `/api/auth/callback/google`, redirected to `/dashboard`, and persisted the session across page refresh. *(Note: Chrome crashed with `SIGILL` on `accounts.google.com` on the test machine.)*
- **Google OAuth MCP Acceptance:** VS Code Copilot discovered and exercised `14/14` MCP tools under Google OAuth with read-back persistence verified (`Google OAuth MCP Write Acceptance Test 2026-12-27`, project `96d24d0d-b552-435f-89cf-9eca9c296c50`); Google Antigravity discovered all 14 tools and successfully tested project listing and project details.
- **Stage 1A & Stage 1B Failure-Simulation Acceptance (`Prod Failure Acceptance 2026-12-27`, `ep_u4ozRZITx6SQoBxjajFCaQ`):**
  - `http_error` (`502`): `HTTP/2 502` with custom `x-failure-sim: http-error-502` header and JSON body (`0.366 s` direct `curl`; `171 ms` in `/tester` as `HTTP Error`).
  - `timeout` (`504`): `HTTP/2 504` `Gateway Timeout` (`5.337 s` direct `curl`; `5,159 ms` in `/tester` as `HTTP Error` per `status >= 400` classification).
  - `connection_reset`: Express recorded `statusCode: null` (`No response`) in `request_history`, while Render/Cloudflare's edge proxy returned `HTTP/2 502` (`content-length: 0`, no Express headers) in `0.577 s` direct `curl` and `219 ms` in `/tester` (3 origin hits observed from 2 probes).
  - Artificial delay (`5,000 ms`): `HTTP/2 200` in `5.523 s` direct `curl` and `5,135 ms` (`Success`) in `/tester`.
  - Read-back confirmed all 9 `request_history` entries and `9 / 10,000` monthly usage.

### Known Limitations & Remaining Checks
- **Free-tier hosting latency:** Render Free spins down after 15 minutes idle (~1 min cold start) and Neon Free scales to zero after 5 minutes idle.
- **Best-effort history:** Entries are written asynchronously and may be lost on crash or DB outage.
- **Pending verification items:** `actionlint` validation on `.github/workflows/ci.yml`, `30,000 ms` max delay vs. host timeouts, signed client-IP forwarding across Vercel → Render, API-key/CORS production probes, broader OAuth edge cases/other MCP clients, and cleanup of the two temporary acceptance projects (`96d24d0d-b552-435f-89cf-9eca9c296c50` and `Prod Failure Acceptance 2026-12-27`) before final launch.

---

## Local Development Setup

### Prerequisites
- **Node.js >= 22.9.0** (uses Node's built-in `--env-file-if-exists` flag)
- **npm** (workspaces enabled)
- **Docker Engine** and **Docker Compose v2** (for local PostgreSQL)

### 1. Start Local PostgreSQL
The repository's Docker Compose setup provisions `shadowapi_dev` (development) and `shadowapi_test` (integration tests):

```bash
cp .env.example .env
# Edit .env to set POSTGRES_PASSWORD and BETTER_AUTH_SECRET (>= 32 UTF-8 bytes)
docker compose up -d
docker compose exec postgres pg_isready -U shadowapi -d shadowapi_dev
```

### 2. Install Dependencies

```bash
npm install
```

### 3. Apply Database Migrations

```bash
npm run db:migrate --workspace=@shadowapi/api
```

### 4. Run Development Servers

```bash
# Terminal 1 — Express API (default port 3001)
npm run dev:api

# Terminal 2 — Next.js Web App (default port 3000)
npm run dev:web
```

Verify API liveness and readiness:

```bash
curl http://localhost:3001/health   # {"status":"ok","service":"shadowapi-api"}
curl http://localhost:3001/ready    # {"status":"ready"}
```

### 5. Run Tests, Lint, Typecheck & Build

```bash
npm test              # Run all workspace unit & integration tests
npm run test:e2e      # Run Playwright E2E suite (requires TEST_DATABASE_URL & BETTER_AUTH_SECRET)
npm run lint          # Run ESLint 9 across workspaces and e2e/
npm run typecheck     # Run TypeScript checks across workspaces and e2e/
npm run build         # Build production bundles
```

> **Test database safety:** Use only an approved, disposable test database. `TEST_DATABASE_URL` must end in `_test`, and remote test databases require `ALLOW_REMOTE_TEST_DATABASE=true`.

---

## Environment Variables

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

---

## Production Environment Contract

This section is the repository contract for environment values. It does not configure Render or Vercel directly, and live Render and Vercel dashboard settings are **not verified by this repository** even though the services are deployed.

### Local development

- Root `.env`: `NODE_ENV=development`, local `DATABASE_URL` and `TEST_DATABASE_URL`, `BETTER_AUTH_URL=http://localhost:3000`, and a `BETTER_AUTH_SECRET` of at least 32 UTF-8 bytes generated with `openssl rand -base64 32`.
- `apps/web/.env.local`: `API_BASE_URL=http://127.0.0.1:3001`.
- `AUTH_PROXY_CLIENT_IP_SECRET` is optional locally. Signed proxy authentication is disabled in development and test.
- The API development entry sets `NODE_ENV=development` only when it is absent. An explicit value is never overridden.
- The template secret is a rejected placeholder. Replace it before starting the API.
- The API test wrapper always sets `NODE_ENV=test`, so a local `.env` with `NODE_ENV=development` cannot change test behavior. `npm start` is not the local development command; it requires `NODE_ENV=production` and production-style secrets.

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

- `PORT` is normally supplied by Render. The application defaults to `3001` and binds the port it receives. No repository deployment file sets this value.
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

Use `/health` as the recommended Render health-check path. It does not query PostgreSQL, so a database outage cannot restart the API. After deployment, check `/ready` once to confirm database connectivity. The actual Render health-check path is a dashboard configuration and has not been independently verified.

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

Do not set `DATABASE_URL`, `TEST_DATABASE_URL`, `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `GOOGLE_CLIENT_SECRET`, database tuning variables, `TRUST_PROXY_HOPS`, or `PORT` on Vercel. The web application does not read them.

### Secret rotation and matching

`AUTH_PROXY_CLIENT_IP_SECRET` must be identical on Vercel and Render. To rotate it without downtime:

1. Set the new value as `AUTH_PROXY_CLIENT_IP_SECRET` and keep the old value in `AUTH_PROXY_CLIENT_IP_PREVIOUS_SECRET` on the API. Deploy the API.
2. Update the Vercel web application to the new current secret. Deploy the web application.
3. Remove `AUTH_PROXY_CLIENT_IP_PREVIOUS_SECRET` from the API after the web deployment is healthy.

A mismatch fails closed: the API rejects signed authentication requests. Never reuse the Better Auth secret or proxy secret across environments.

### Tests and CI environment behavior

- The API test wrapper forces `NODE_ENV=test` regardless of `.env`; `TEST_DATABASE_URL` must end in `_test`, and remote test databases require `ALLOW_REMOTE_TEST_DATABASE=true` (plus `sslmode=verify-full`).
- CI sets `DATABASE_URL`, `BETTER_AUTH_SECRET`, and `BETTER_AUTH_URL` for the API job, and `API_BASE_URL` for the Web job.
- The Next.js production build runs with `NODE_ENV=production` and skips runtime environment validation during build; runtime instrumentation validates at server start (failing requests with HTTP 500 if invalid). Never set `VERCEL=1` in CI unless the job also supplies a valid HTTPS `API_BASE_URL` and `AUTH_PROXY_CLIENT_IP_SECRET`.

### Database URL validation, pool & connection-loss handling

- **PostgreSQL URL validation:** Validated at startup before the pool exists. Non-local hosts require `sslmode=verify-full` (`localhost` and `127.0.0.1` are exempt; bracketed IPv6 `[::1]` is rejected). Host must appear in the URL authority, `?host=`, `?port=`, `?statement_timeout=`, and `?idle_in_transaction_session_timeout=` are rejected, and `PGHOST`/`PGPORT`/`PGUSER`/`PGPASSWORD`/`PGDATABASE` must not be set alongside `DATABASE_URL`.
- **Single process-wide pool:** One `pg` pool serves Drizzle and Better Auth (`connectionTimeoutMillis` `10000`, `statement_timeout` `15000`, `idle_in_transaction_session_timeout` `30000`, `max` `10` up to `50`, `idleTimeoutMillis` `30000`, `application_name` `shadowapi-api`). Idle client errors log the SQLSTATE or socket code only and let `pg-pool` recover without exiting or closing the pool.
- **Connection-loss & HTTP `503` classification (`apps/api/src/db/errors.ts`):** Unreachable/restarting/slot-exhausted/dropped-socket errors (SQLSTATE class `08`, `57P01`/`57P02`/`57P03`, `53300` with server `severity`, Node socket/DNS codes with `syscall`/`errno`, dual-stack `AggregateError`, and codeless `pg` connection-loss/timeout wrappers) return HTTP `503` (`{"error":"Service Unavailable","message":"Database temporarily unavailable"}`). Constraint violations, invalid SQL, statement timeouts (`57014`), serialization failures, and programming errors return generic `500` without leaking details.

### Health probes, request IDs & structured logging

- **Health, readiness & graceful shutdown:** `GET /health` (liveness, no DB query) returns `200` `{"status":"ok","service":"shadowapi-api"}` and is the recommended Render health-check path so a DB outage does not restart the API. `GET /ready` (readiness) runs `SELECT 1` on the shared pool with a fixed `2,000 ms` deadline, returning `200` `{"status":"ready"}` or `503` `{"status":"not_ready"}` (`Cache-Control: no-store`, concurrent checks share one in-flight query, timed-out queries destroy the connection rather than returning it to the pool, and only state changes are logged with SQLSTATE/socket code). On `SIGINT` or `SIGTERM`, graceful shutdown stops background jobs, closes the HTTP server, drains pending request-history writes, and closes the PostgreSQL pool; if shutdown exceeds its configured deadline, the process is forcefully terminated with exit code `1`.
- **Request ID validation & correlation:** Incoming `X-Request-Id` is reused only if it matches `^[A-Za-z0-9._-]{1,128}$`; otherwise `crypto.randomUUID()` is generated. Attached to `req.id` and returned in `X-Request-Id` on all success and error responses (`404`, `413`, `429`, `500`, `503`), strictly for correlation (never auth, rate limiting, or routing).
- **Structured logging & redaction (`apps/api/src/logging/`):** Single-line JSON (`time`, `level`, `service`, `event`, `requestId`), `debug`/`info`/`warn` to stdout and `error` to stderr, gated by `LOG_LEVEL` (default `info`). `request_completed` logs method, percent-decoded + redacted path (without query string), status, and duration (`/health` skipped; aborted requests logged once with `aborted: true`). Unexpected request errors emit `request_failed` with the request ID, error name, redacted message, and server-side stack trace; database-unavailable errors emit `database_unavailable` with only the SQLSTATE or socket code. Structural redaction hides sensitive keys (`authorization`, `cookie`, `set-cookie`, `password`, `token`, `secret`, `apiKey`, `x-api-key`, `databaseUrl`) at any depth, regex scrubbing masks PostgreSQL URLs, URL credentials, Bearer tokens, `sh_live_`/`sk_live_` keys, JWTs, and `password=`/`token=` assignments, and bodies, headers, cookies, query strings, API keys, and IPs are never logged. Stack traces, SQL, database credentials, host information, and sensitive error details are never returned to clients.

---

## Documentation

- **Hosted Documentation:** [`/docs`](https://shadowapi-phi.vercel.app/docs) and [`/docs/mcp`](https://shadowapi-phi.vercel.app/docs/mcp)
- **Repository Docs:**
  - [PRODUCT_BRIEF.md](PRODUCT_BRIEF.md) — Product requirements, workflow, and limits
  - [ROADMAP.md](ROADMAP.md) — Phased implementation plan and exit criteria
  - [PROJECT_STATUS.md](PROJECT_STATUS.md) — Evidence-based implementation and production verification status
  - [DECISIONS.md](DECISIONS.md) — Architecture Decision Records (ADR-001 through ADR-030)
  - [MIGRATIONS.md](MIGRATIONS.md) — Migration runbook, advisory lock behavior, and recovery guidance
  - [apps/mcp/README.md](apps/mcp/README.md) — Remote MCP service setup, environment configuration, and tool summary

## License

ShadowAPI is licensed under the MIT License.
See the [LICENSE](./LICENSE) file for details.
