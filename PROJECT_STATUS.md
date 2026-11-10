# ShadowAPI — Project Status

> **Evidence rule.** This file records only work that has actually been done and verified.
> Preparing documentation is not implementation testing. The initial application foundation,
> backend authentication, and frontend authentication flows have been implemented and locally
> verified; **no deployment has occurred**.

## Current phase

**Phase 0 — Discovery and architecture**, **Phase 1 — Foundation**, and **Phase 2 — Authentication and projects** (in progress / partially implemented).

- **Phase 0:** Planning documents and core architecture decisions are established in `PRODUCT_BRIEF.md`
  and `DECISIONS.md`. Phase 0 is not fully complete: discovery and validation requirements remain
  unresolved, including the exact public mock URL convention and path normalization, scenario-name
  validation rules, concrete header count and size limits, and validation of remaining proposed
  resource limits.
- **Phase 1:** Core application foundation, local PostgreSQL setup, Drizzle ORM connectivity, and
  migration step 1 (`auth` schema applied to `shadowapi_dev`) are complete. CI configuration,
  linting/formatting tooling, and migration step 2 (`public` schema) remain outstanding.
- **Phase 2:** Backend authentication integration (Better Auth mounted on Express, session
  middleware, PostgreSQL integration tests) and frontend authentication flows (Better Auth client,
  sign-up, sign-in, and protected dashboard with sign-out) are implemented and locally verified.
  Google OAuth end-to-end, live browser-to-proxy-to-Express testing, project management CRUD, and
  resource ownership enforcement remain outstanding.

## Verified accomplishments

### 1. Requirements, architecture, and planning
- Requirements consolidated into `PRODUCT_BRIEF.md`, with approved requirements distinguished
  from proposed technical choices.
- A phased plan with testable exit criteria documented in `ROADMAP.md`.
- Architecture decisions and proposals recorded in `DECISIONS.md`.
- Point-in-time inspection of vendor documentation for Better Auth, Neon, Render, and Vercel
  (see the Validation log in `DECISIONS.md`).

### 2. Application foundation and database setup
- Monorepo skeleton: npm-workspace monorepo (`apps/web`, `apps/api`), Express 5 + TypeScript API
  with `GET /health`, Next.js 16 App Router frontend, shared TypeScript configuration, root scripts
  (`dev:api`, `dev:web`, `build`, `typecheck`, `test`), and `.gitignore` (`d04dfd3`).
- Local PostgreSQL development environment with a separate test database (`34cd4ab`).
- Database configuration validation: required PostgreSQL URLs, the `_test` name suffix, and a
  local-host allowlist (`localhost`, `127.0.0.1`, `::1`). Remote test databases are refused unless
  `ALLOW_REMOTE_TEST_DATABASE=true` (`23d6753`).
- Connection management: single startup `pg` pool with graceful, bounded shutdown on `SIGINT`/`SIGTERM`
  (`23d6753`).
- Drizzle ORM query layer and Drizzle Kit migration workflow: `auth` schema tables (`user`, `session`,
  `account`, `verification`) defined in `apps/api/src/db/auth-schema.ts` with UUID keys defaulting to
  `pg_catalog.gen_random_uuid()`, timezone-aware timestamps (`timestamptz`), foreign-key cascades, and
  standard Drizzle 0.x relations (`1be4096`).
- Migration step 1 applied: `apps/api/drizzle/0000_wide_enchantress.sql` reviewed and applied to
  `shadowapi_dev`, with tables, indexes, constraints, and cascades confirmed in PostgreSQL (`1be4096`).

### 3. Backend authentication (Express + Better Auth + PostgreSQL)
- **Configuration & factory:** `apps/api/src/auth/config.ts` validates `BETTER_AUTH_URL`,
  `BETTER_AUTH_SECRET`, and optional Google credentials (`c8c3741`). `apps/api/src/auth/auth.ts`
  implements `createAuth(db, config)` using dependency injection and Better Auth 1.7.15 with the Drizzle
  adapter (`1be4096`).
- **Express HTTP mounting:** `createApp` in `apps/api/src/app.ts` mounts Better Auth on
  `/api/auth/*splat` via `toNodeHandler(options.auth)` ahead of any body-parsing middleware, preserving
  the raw request stream (`8191500`).
- **Session middleware:** `requireAuth` in `apps/api/src/auth/middleware.ts` extracts incoming headers
  via `fromNodeHeaders`, validates sessions with `auth.api.getSession`, attaches `req.user` and
  `req.session`, and rejects missing or invalid sessions with HTTP 401 (`be14469`).
- **PostgreSQL integration tests:** `apps/api/src/auth/auth.integration.test.ts` executes 13 integration
  tests against the local PostgreSQL test database (`994c768`, `e733d01`), verifying:
  1. Registration (`POST /api/auth/sign-up/email`) issues session token and cookie.
  2. User and hashed account records persist in PostgreSQL.
  3. Active session record persists in PostgreSQL immediately after registration (automatic sign-in).
  4. Session retrieval via `GET /api/auth/get-session` returns user and session from registration cookie.
  5. Protected endpoint access using registration cookie succeeds.
  6. Separate sign-in (`POST /api/auth/sign-in/email`) issues distinct session token.
  7. Second session record persists in PostgreSQL.
  8. Session retrieval via `GET /api/auth/get-session` returns user and session from sign-in cookie.
  9. Protected endpoint access using sign-in cookie succeeds.
  10. Rejection of unauthenticated requests (HTTP 401).
  11. Rejection of invalid session cookies (HTTP 401).
  12. Sign-out (`POST /api/auth/sign-out`) invalidates the session.
  13. Rejection of invalidated session cookies (HTTP 401).
  Cleanup verifies cascading deletion of accounts and sessions when the user is deleted.

### 4. Frontend authentication (Next.js + Better Auth Client)
- **Same-origin proxy route:** `apps/web/src/app/api/auth/[...path]/route.ts` (core in
  `apps/web/src/lib/auth-proxy.ts`) forwards `GET`, `POST`, and `OPTIONS` to the server-only
  `API_BASE_URL` origin, preserving path, query, separate `Set-Cookie` headers, and an explicit request
  header allowlist, with 64 KiB body buffering (`ada3db7`).
- **Shared Better Auth client:** `apps/web/src/lib/auth-client.ts` initializes `createAuthClient()`
  without explicit `baseURL` so requests target the same-origin `/api/auth/*` proxy route (`5c3ab11`).
- **Sign-up page:** `apps/web/src/app/sign-up/page.tsx` provides accessible name, email, and password
  fields, client-side trimming, error handling, loading state, duplicate submission prevention, and
  redirects to `/dashboard` upon successful registration (`5c3ab11`).
- **Sign-in page:** `apps/web/src/app/sign-in/page.tsx` provides email and password inputs, validation,
  error handling, loading state, duplicate submission prevention, link to `/sign-up`, and redirects to
  `/dashboard` upon successful sign-in (`05d567a`).
- **Protected dashboard:** `apps/web/src/app/dashboard/page.tsx` verifies session state with
  `useSession()`, shows loading status, redirects unauthenticated users to `/sign-in` without flashing
  protected content, displays user account overview, and provides a sign-out action protected by a
  synchronous `useRef` lock and loading state, redirecting to `/sign-in` upon sign-out (`a130a92`).

### 5. Relevant commit history
- `a130a92` `feat(web): add protected dashboard and session handling`
- `05d567a` `feat(web): add Better Auth sign-in page`
- `5c3ab11` `feat(web): add Better Auth sign-up page`
- `e733d01` `test(api): verify automatic sign-in after registration`
- `994c768` `test(api): add Better Auth PostgreSQL integration tests`
- `8191500` `feat(api): integrate Better Auth with Express`
- `be14469` `feat(api): add Better Auth session middleware`
- `1be4096` `feat(api): add Better Auth persistence foundation`
- `c8c3741` `feat(api): add Better Auth configuration foundation`
- `ada3db7` `feat(web): add hardened authentication proxy`
- `23d6753` `feat(api): add PostgreSQL database foundation`
- `34cd4ab` `feat: add local PostgreSQL development setup`
- `d04dfd3` `feat: establish initial application foundation`

### 6. Verification and test execution results
Executed and observed during the latest inspection:
- **Command:** `npm test` (monorepo root):
  - **API:** 9 test files, 277 passed in 10.18s:
    - `src/db/config.test.ts` (31 tests)
    - `src/auth/middleware.test.ts` (5 tests)
    - `src/validation/mock-endpoint-config.test.ts` (192 tests)
    - `src/shutdown.test.ts` (5 tests)
    - `src/auth/config.test.ts` (26 tests)
    - `src/db/client.test.ts` (1 test)
    - `src/auth/auth.test.ts` (1 test)
    - `src/app.test.ts` (3 tests)
    - `src/auth/auth.integration.test.ts` (13 tests)
  - **Web:** 6 test files, 59 passed in 5.21s:
    - `src/app/api/auth/[...path]/route.test.ts` (4 tests)
    - `src/lib/auth-client.test.ts` (3 tests)
    - `src/lib/auth-proxy.test.ts` (26 tests)
    - `src/app/dashboard/page.test.tsx` (8 tests)
    - `src/app/sign-up/page.test.tsx` (9 tests)
    - `src/app/sign-in/page.test.tsx` (9 tests)
  - **Total:** 15 test files, 336 tests passed.
- **Command:** `npm run typecheck --workspaces --if-present`:
  - 0 TypeScript errors across `apps/api` and `apps/web`.
- **Command:** `npm run build --workspaces --if-present`:
  - `apps/api`: compiled successfully (`tsc -p tsconfig.build.json`).
  - `apps/web`: Next.js 16 production build succeeded with Turbopack (`○ /`, `○ /dashboard`, `○ /sign-in`, `○ /sign-up`, `ƒ /api/auth/[...path]`).
- **Command:** `git diff --check`:
  - Clean; 0 whitespace or formatting errors.

## Implementation status classification

1. **Implemented in source code:**
   - Express Better Auth mounting (`/api/auth/*splat`).
   - Session validation middleware (`requireAuth`).
   - Next.js `/api/auth/*` proxy route.
   - Frontend auth client (`apps/web/src/lib/auth-client.ts`).
   - Frontend pages (`/sign-up`, `/sign-in`, `/dashboard`).
2. **Covered by automated tests:**
   - Backend database and auth integration tests (including real PostgreSQL session flows).
   - Backend unit tests for configuration, shutdown, and validation.
   - Frontend proxy unit and route tests.
   - Frontend component tests (sign-up, sign-in, dashboard).
3. **Tests actually executed and verified during this inspection:**
   - `npm test` (monorepo): 15 test files, 336 tests passed.
   - `npm run typecheck`: passed.
   - `npm run build`: passed.
4. **Committed:**
   - All current code and tests are committed up to commit `a130a92`.
5. **Pushed:**
   - Local `main` branch is in sync with `origin/main`.
6. **Deployed:**
   - **No deployment has occurred. Nothing is deployed.**

## Not yet done (and not claimed)

- No Google OAuth end-to-end verification (provider credentials and OAuth callback).
- No end-to-end browser tests executing against a running multi-process stack (Next.js + Express + PostgreSQL).
- No application domain schema (`public`), cross-schema foreign keys (`projects.owner_id -> auth.user.id`), or project CRUD.
- No management API proxy route in Next.js.
- No CI workflow or lint/formatting tooling configured.
- No deployment configured or verified — **nothing is deployed**.
- No account deletion user flow.

## Unresolved questions

Product / design:
- Exact public URL convention and path normalization rules for mock endpoints (ADR-006 and ADR-015).
- Concrete header count/size limits and remaining proposed limits (PRODUCT_BRIEF §4.4; ADR-013). Seven-day retention is approved, but its enforcement mechanism is unresolved.
- User account deletion flow and verification across application tables (ADR-014, ADR-015, and ADR-016).
- Behavior for HTTP methods beyond GET/POST/PUT/PATCH/DELETE.
- HTTP method mismatch behavior.

Architecture / technical:
- Live browser-to-proxy-to-Express integration validation with cookies and `trustedOrigins` (ADR-004).
- Production Neon connection pooling and migration connection strategy (ADR-003).
- Client IP resolution and per-IP rate limiting behind the same-origin proxy (ADR-016).
- Handling Render Free cold starts for public mock endpoints (ADR-008).

## Accepted architecture not yet implemented

- `public.projects.owner_id` as a UUID referencing `auth.user.id` with `ON DELETE CASCADE` (migration step 2 in ADR-016).
- Management API proxying in Next.js (ADR-004).
- Account deletion cascading through application data (ADR-016).
- Seven-day request-history retention job and indexing (ADR-016).
- Read-only Better Auth `check schema` script/CI step (ADR-016).

## Still proposed

- Management API requests through the same-origin proxy; only `/api/auth/*` forwarding is implemented (ADR-004).
- Runtime driver, pooling strategy, and migration connection strategy (ADR-003).
- Client IP handling and rate limiting behind the same-origin proxy (ADR-016).
- Initial resource limits: 10 scenarios per endpoint, 64 KiB request body, 64 KiB JSON response body, 5,000 ms max delay, and history page size 50/100 (ADR-013).
- Database mechanisms implementing the approved hard-deletion semantics (ADR-014, ADR-015, and ADR-016).

## Risks

| Risk | Impact | Mitigation |
|---|---|---|
| Render Free spins down after 15 min idle (~1 min cold start) | Public mock URLs feel unreliable; poor demo experience | Document as a known limitation; reassess backend hosting before the portfolio launch (no keep-alive infrastructure added) |
| Neon Free scales to zero after 5 min | First request after idle is slow | Accept/document; consider warm-up in demo |
| Free-tier limits may change | Deployment plan may need revision | Re-check vendor docs before Phase 6 |
| Better Auth cookie/ITP issues | Sign-in could fail in Safari | Self-hosted Better Auth accepted (ADR-016); same-origin proxy keeps session cookie first-party (ADR-004); live browser verification pending |
| Best-effort history loses entries | Incomplete history under failure | Log failures, enforce retention, document limitation |
| Scope creep into deferred features | Time lost on non-essential work | Keep deferred list in `PRODUCT_BRIEF.md`; require explicit approval |
| Unverified assumptions treated as facts | Misleading design | This log distinguishes Accepted / Proposed / Needs validation |

## Next small tasks

1. Author and review **migration step 2** (`apps/api/drizzle/`): create the `public` schema tables (`projects`, etc.) and the cross-schema foreign key referencing `auth.user.id` (`ON DELETE CASCADE`).
2. Implement backend **project CRUD** (`POST /projects`, `GET /projects`, `GET /projects/:id`, `PATCH /projects/:id`, `DELETE /projects/:id`) protected by `requireAuth` with ownership isolation.
3. Implement the frontend **management API proxy** or project dashboard views.
4. Establish **CI configuration** (GitHub Actions) for typecheck, build, and test suites.

Each task requires approval before implementation begins.
