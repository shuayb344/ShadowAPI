# `@shadowapi/mcp` — ShadowAPI Remote MCP Service

Remote Model Context Protocol (MCP) server for ShadowAPI, providing authenticated access to ShadowAPI management operations over stateless Streamable HTTP without direct database access.

> **Status:** Implemented, locally verified (including two-server E2E integration against `shadowapi_test`), and deployed on Render (`https://shadowapi-mcp.onrender.com`, backed by `https://shadowapi-yhav.onrender.com`). Production smoke verification passed for `/health`, `/.well-known/oauth-protected-resource`, and `/mcp` `401` challenge discovery; hosted interoperability is verified in VS Code GitHub Copilot (Google OAuth, 14/14 tools discovered and exercised, persistence verified) and Google Antigravity (OAuth authentication, 14/14 tools discovered, project listing and detailed project retrieval tested), while Claude Desktop, Claude Code, and OpenAI Codex have configuration guides but remain unverified against the hosted endpoint.

---

## Architecture & Request Flow

```
MCP Client
  │  POST /mcp (Authorization: Bearer <MCP at+jwt, aud=MCP_RESOURCE_URL>)
  ▼
apps/mcp (Express + StreamableHTTPServerTransport, stateless)
  ├─ 1. createMcpTokenVerifier: EdDSA + at+jwt via OAUTH_JWKS_URL
  ├─ 2. Tool input & confirm validation (Zod)
  ├─ 3. Scope check against AuthInfo.scopes (before token exchange)
  ├─ 4. RFC 8693 exchange -> POST OAUTH_TOKEN_ENDPOINT (client_secret_basic)
  │       └─ Issues 60s delegated at+jwt (aud=API_RESOURCE_URL, act.sub=MCP_SERVICE_CLIENT_ID)
  └─ 5. ShadowApiClient -> apps/api /api/* (Authorization: Bearer <delegated token>)
          └─ apps/api enforces requireAuth, requireScope, management rate limit, and ownerId
```

Key architectural boundaries:
- **REST-only**: `apps/mcp` has zero PostgreSQL or Drizzle dependencies.
- **No token forwarding**: The original MCP access token is used only as `subject_token` in RFC 8693 exchange and is never sent to `/api/*` management endpoints.
- **No cross-request token caching**: Each tool execution performs a fresh RFC 8693 exchange for its single required scope.
- **Remote HTTP only**: Local `stdio` transport and PAT authentication are deferred.

---

## Prerequisites & Workspace Commands

- **Node.js**: `>= 22.9.0` (built-in `--env-file-if-exists` support).
- **Install dependencies** (from monorepo root):
  ```bash
  npm ci
  ```
- **Scripts** (`apps/mcp/package.json`):
  - `npm run dev --workspace @shadowapi/mcp` — Start with `tsx --watch` loading `../../.env`.
  - `npm run build --workspace @shadowapi/mcp` — Compile TypeScript to `apps/mcp/dist`.
  - `npm run start --workspace @shadowapi/mcp` — Run `dist/index.js`.
  - `npm run typecheck --workspace @shadowapi/mcp` — Run `tsc -p tsconfig.json` (`noEmit`).
  - `npm test --workspace @shadowapi/mcp` — Run Vitest suite (`vitest run`).

---

## Configuration (`apps/mcp/src/config.ts`)

| Variable | Required in `production` | Dev/Test Default | Validation Rules |
|---|---|---|---|
| `NODE_ENV` | Yes | — (`development` \| `test` \| `production`) | Required in all modes |
| `PORT` | No | `3002` | Integer `1..65535` |
| `LOG_LEVEL` | No | `info` | `debug` \| `info` \| `warn` \| `error` |
| `MCP_RESOURCE_URL` | Yes (`https://`) | `http://localhost:3002` | Canonical MCP resource URL (e.g., `https://.../mcp`), no query/fragment/credentials |
| `API_BASE_URL` | Yes (`https://`) | `http://127.0.0.1:3001` | Valid `http`/`https` URL, no query/fragment |
| `API_RESOURCE_URL` | Yes (`https://`) | `http://127.0.0.1:3001` | Origin only, no query/fragment/credentials |
| `OAUTH_ISSUER_URL` | Yes (`https://`) | `http://localhost:3000` | Valid `http`/`https` URL, no query/fragment |
| `OAUTH_JWKS_URL` | Yes (`https://`) | `http://127.0.0.1:3001/api/auth/jwks` | Must include non-root path |
| `OAUTH_TOKEN_ENDPOINT` | Yes (`https://`) | `http://127.0.0.1:3001/api/auth/oauth2/token` | Must include non-root path |
| `MCP_SERVICE_CLIENT_ID` | Yes | `null` (when both unset in dev/test) | `1..128` chars `[A-Za-z0-9._-]+`; must be set with secret |
| `MCP_SERVICE_CLIENT_SECRET` | Yes | `null` (when both unset in dev/test) | `>= 32` UTF-8 bytes, no leading/trailing whitespace, no placeholders |
| `TRUST_PROXY_HOPS` | No | `0` | Integer `0..10` (`0` disables `trust proxy`; verify Render hop count before enabling) |
| `MCP_MAX_BODY_BYTES` | No | `4194304` (4 MiB) | Integer `1024..16777216` |
| `MCP_IP_RATE_LIMIT_WINDOW_MS` | No | `60000` | Integer `1000..3600000` |
| `MCP_IP_RATE_LIMIT_MAX` | No | `120` | Integer `1..100000` |
| `MCP_USER_RATE_LIMIT_WINDOW_MS` | No | `60000` | Integer `1000..3600000` |
| `MCP_USER_RATE_LIMIT_MAX` | No | `300` | Integer `1..100000` |

Note: `MCP_SERVICE_CLIENT_ID` and `MCP_SERVICE_CLIENT_SECRET` must match the confidential service client provisioned by `apps/api` (`provisionMcpServiceClient` in `apps/api/src/auth/service-client.ts`).

---

## Endpoints & OAuth Discovery

- **Hosted Streamable HTTP endpoint**: `https://shadowapi-mcp.onrender.com/mcp`
- `GET /health` — Unauthenticated liveness probe (`{ status: "ok", service: "shadowapi-mcp" }`).
- `GET /.well-known/oauth-protected-resource` (and `OPTIONS` with public CORS) — RFC 9728 Protected Resource Metadata advertising `resource`, `authorization_servers`, the 9 supported `scopes_supported`, and `bearer_methods_supported: ["header"]`.
- `ALL /mcp` — Stateless `StreamableHTTPServerTransport` endpoint protected by `requireBearerAuth` + `createMcpTokenVerifier`.
- **CIMD & Consent**: `apps/api` uses Better Auth OAuth 2.1 with CIMD-first client discovery (`@better-auth/cimd`, `mcp-2026-07-28`), dynamic client registration disabled, and a frontend consent page (`FRONTEND_URL/consent`).

---

## Client Compatibility & Setup Guides

- **VS Code GitHub Copilot — Configuration guide**: Configure ShadowAPI as a remote Streamable HTTP server in `.vscode/mcp.json` using OAuth 2.1 with PKCE and CIMD.
- **Claude Desktop — Configuration guide**: Add `https://shadowapi-mcp.onrender.com/mcp` as a remote custom connector in Settings rather than a local `stdio` entry.
- **Claude Code — Configuration guide**: Add ShadowAPI as an HTTP MCP server via the Claude Code CLI.
- **OpenAI Codex — Configuration guide**: Configure ShadowAPI as a remote HTTP MCP server in `~/.codex/config.toml`.
- **Google Antigravity — Configuration guide**: Configure ShadowAPI as a remote HTTP MCP server in `~/.gemini/config/mcp_config.json` using OAuth 2.1 with PKCE and CIMD. Successfully tested against the hosted endpoint with OAuth authentication, discovery of all 14 tools, listing projects, and retrieving detailed project information.

### Configuration Examples

```json
// .vscode/mcp.json (VS Code GitHub Copilot)
{
  "servers": {
    "shadowapi": {
      "type": "http",
      "url": "https://shadowapi-mcp.onrender.com/mcp"
    }
  }
}
```

```bash
# Claude Code CLI
claude mcp add --transport http shadowapi https://shadowapi-mcp.onrender.com/mcp
```

```toml
# ~/.codex/config.toml (OpenAI Codex)
[mcp_servers.shadowapi]
url = "https://shadowapi-mcp.onrender.com/mcp"
```

```json
// ~/.gemini/config/mcp_config.json (Google Antigravity)
{
  "mcpServers": {
    "shadowapi": {
      "url": "https://shadowapi-mcp.onrender.com/mcp"
    }
  }
}
```

### Unsupported Clients & Authentication Flows
- **`stdio`-only clients**: Only stateless Streamable HTTP at `/mcp` is implemented.
- **Static bearer tokens, PATs, or API keys**: `/mcp` rejects static tokens and requires OAuth 2.1 `at+jwt` tokens.
- **Clients without CIMD support or interactive browser sign-in**: Dynamic Client Registration (DCR) is disabled, so clients that cannot use CIMD or complete browser `/sign-in` and `/consent` cannot authenticate.

---

## OAuth & Connection Troubleshooting

- **`401 Unauthorized`**: Missing, malformed, or expired MCP access token (default lifetime `600s`), or wrong `aud`/`iss`. Ensure the client uses OAuth 2.1 + PKCE against the discovered authorization server (not a static PAT/API key) and re-authenticate if expired.
- **`403 Forbidden` / `insufficient_scope`**: The MCP token is valid, but the required scope (e.g. `scenarios:write`) was not approved on `/consent`. Re-authorize and approve all requested scopes.
- **`429 Too Many Requests`**: Rate limit exceeded (`120` req/min/IP or `300` req/min/user by default, or upstream REST API limits). Respect `retryAfterSeconds` / `Retry-After`.
- **CIMD / DCR registration errors**: DCR is disabled; ensure the client supports CIMD (`mcp-2026-07-28`) and serves valid HTTPS metadata at its `client_id` URL.
- **Browser `/sign-in`, `/consent`, or callback failures**: Complete sign-in and consent in the same browser session, and verify the client's redirect URI matches its CIMD metadata.
- **Tool discovery (`initialize` / `tools/list`) failures**: Confirm the client uses Streamable HTTP (`POST /mcp`, not `stdio` or legacy SSE-only), and check `GET /health` and `GET /.well-known/oauth-protected-resource`.

---

## RFC 8693 Token Exchange & Security Boundary

`exchangeMcpTokenForApiToken` (`apps/mcp/src/auth/token-exchange.ts`) exchanges the verified MCP token for a 60-second API token:
- **Endpoint**: `POST OAUTH_TOKEN_ENDPOINT` (`application/x-www-form-urlencoded`, 5,000 ms timeout, `redirect: "error"`).
- **Client Auth**: `client_secret_basic` encoded per RFC 6749 §2.3.1 (both `clientId` and `clientSecret` form-URL-encoded before `:` join and Base64).
- **Parameters**: `grant_type=urn:ietf:params:oauth:grant-type:token-exchange`, `subject_token`, `subject_token_type=urn:ietf:params:oauth:token-type:access_token`, `resource=API_RESOURCE_URL`, `scope=<single tool scope>`. No `actor_token`, `openid`, or `offline_access`.
- **Validation**: Enforces `expires_in` integer `1..60`, non-whitespace/control-char-free `access_token`, and granted scopes strictly within the requested scope set.

---

## Approved MCP Tools (14 Tools)

| Tool | Scope | REST Operation | Confirmation | Notes |
|---|---|---|---|---|
| `list_projects` | `projects:read` | `GET /api/projects` | None | Paginated (default `25`, max `100`, max offset `1,000,000`) |
| `create_project` | `projects:write` | `POST /api/projects` | None | Body `{ name }` |
| `get_project_usage` | `projects:read` | `GET /api/projects/:projectId/usage` | None | Monthly UTC quota metrics |
| `list_endpoints` | `endpoints:read` | `GET /api/projects/:projectId/endpoints` | None | Paginated (default `25`) |
| `create_endpoint` | `endpoints:write` | `POST /api/projects/:projectId/endpoints` | None | Body `{ name }` |
| `update_endpoint` | `endpoints:write` | `PATCH /api/projects/:projectId/endpoints/:endpointId` | `confirm: true` when `isEnabled: false` | `confirm` is never sent to REST API |
| `list_routes` | `routes:read` | `GET /api/projects/:projectId/endpoints/:endpointId/routes` | None | Paginated (default `25`) |
| `create_route` | `routes:write` | `POST /api/projects/:projectId/endpoints/:endpointId/routes` | None | API auto-creates default `200` scenario |
| `update_route` | `routes:write` | `PATCH /api/projects/:projectId/endpoints/:endpointId/routes/:routeId` | `confirm: true` when `isEnabled: false` | `confirm` is never sent to REST API |
| `list_scenarios` | `scenarios:read` | `GET .../routes/:routeId/scenarios` | None | Strips `responseBody` from every item |
| `get_scenario` | `scenarios:read` | `GET .../scenarios/:scenarioId` | None | Returns full scenario including `responseBody` |
| `create_scenario` | `scenarios:write` | `POST .../routes/:routeId/scenarios` | None | Validates bodyless statuses (`204`/`205`/`304`) & conditions |
| `update_scenario` | `scenarios:write` | `PATCH .../scenarios/:scenarioId` | `confirm: true` always required | `confirm` is stripped before REST `PATCH` |
| `get_request_history` | `history:read` | `GET /api/projects/:projectId/endpoints/:endpointId/history` | None | Paginated (default `25`) + optional filters |

### Error Normalization (`apps/mcp/src/api/errors.ts`)
- Maps HTTP `400`, `401`, `403`/`insufficient_scope`, `404`, `409`, `413`, `429` (parsing `Retry-After`), `5xx`, network errors, timeouts, and malformed JSON into `ShadowApiError`.
- Redacts `Bearer`/`Basic` credentials and JWTs (`eyJ...`), strips control characters, bounds message length, and distinguishes authorization failures (`isAuthorizationFailure`) from transient infrastructure failures (`isInfrastructureFailure`).

---

## Testing

- **MCP unit & HTTP transport tests** (10 files, 92 tests, including an official `@modelcontextprotocol/sdk` client initialize + `tools/list` compatibility test):
  ```bash
  npm test --workspace @shadowapi/mcp
  ```
- **Cross-service & full E2E integration tests** (against `shadowapi_test`, in `apps/api`):
  ```bash
  npm test --workspace @shadowapi/api -- src/auth/mcp-token-client.integration.test.ts src/auth/mcp-e2e.integration.test.ts
  ```

---

## Current Limitations & Production Verification Notes

- **Limitations**: Remote Streamable HTTP only (`stdio` deferred); no cross-request token caching (one RFC 8693 exchange per tool call).
- **Deployment & Verification**:
  - Deployed on Render (`https://shadowapi-mcp.onrender.com`) with `NODE_ENV=production` and `https://` OAuth/API endpoints (`https://shadowapi-yhav.onrender.com`).
  - Requires matching `MCP_SERVICE_CLIENT_ID` and `MCP_SERVICE_CLIENT_SECRET` (`>= 32` UTF-8 bytes) between `apps/api` and `apps/mcp`, and `AUTH_TOKEN_RATE_LIMIT_MAX` / `TOKEN_EXCHANGE_CLIENT_RATE_LIMIT_MAX` sized on `apps/api` for aggregate `apps/mcp` traffic.
  - Hosted interoperability is verified in VS Code GitHub Copilot (Google OAuth, 14/14 tools discovered and exercised, persistence verified) and Google Antigravity (OAuth authentication, 14/14 tools discovered, project listing and detailed project retrieval tested); Claude Desktop, Claude Code, and OpenAI Codex have configuration guides but remain unverified against the hosted endpoint.
