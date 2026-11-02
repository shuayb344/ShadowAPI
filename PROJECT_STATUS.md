# ShadowAPI — Project Status

> **Evidence rule.** This file records only work that has actually been done and verified.
> Preparing documentation is not implementation testing. The initial application foundation has
> been implemented and locally verified; **no deployment has occurred**.

## Current phase

**Phase 0 — Discovery and architecture** (in progress).

Phase 0 has produced the planning documents and a point-in-time validation of proposed
external dependencies. Authentication persistence is now decided in ADR-016: Better Auth is
self-hosted in Express, uses one PostgreSQL database, and owns an `auth` schema. Phase 0 is
**not complete**: the same-origin proxy boundary, schema-level details, path/name rules, and
remaining resource limits still require resolution.

The first Phase 1 milestone — the application foundation — has been implemented and locally
verified (see below). Phase 1 as a whole is **not complete**.

## Verified accomplishments

- Requirements consolidated into `PRODUCT_BRIEF.md`, with approved requirements distinguished
  from proposed technical choices.
- A phased plan with testable exit criteria documented in `ROADMAP.md`.
- Architecture decisions and proposals recorded in `DECISIONS.md`.
- Point-in-time inspection of vendor documentation for Better Auth, Neon, Render, and Vercel
  (see the Validation log in `DECISIONS.md`).
- Repository inspected: it contained **no commits and no files** before these documents were
  created.
- Initial application foundation implemented and committed as `d04dfd3 feat: establish initial
  application foundation`: npm-workspace monorepo (`apps/web`, `apps/api`), Express 5 +
  TypeScript API with `GET /health`, minimal Next.js App Router frontend, shared TypeScript
  configuration, root scripts (`dev:api`, `dev:web`, `build`, `typecheck`, `test`), and
  `.gitignore`.
- Locally observed verification for the foundation: `npm test` passed (1 test file, 1 test —
  `GET /health` returns HTTP 200 with `{"status":"ok","service":"shadowapi-api"}`);
  `npm run typecheck` and `npm run build` succeeded for both apps; `npm run dev:api` started
  and served the health check.
- Local PostgreSQL development environment with a separate test database was added and locally
  verified in commit `34cd4ab`.
- A minimal Drizzle ORM connection module (`apps/api/src/db/`) plus Drizzle Kit configuration
  and `db:generate`/`db:migrate` scripts were added. No route uses the connection, and no
  schema or migration exists yet. A smoke test executing `SELECT 1` against the test database
  passed locally when `TEST_DATABASE_URL` was set; it skips itself when the variable is unset.
  That is the only database behavior observed so far.
- Database configuration is validated before use: required PostgreSQL URLs, the `_test` name
  suffix, and a local-host allowlist (`localhost`, `127.0.0.1`, `::1`). Remote test databases are
  refused unless `ALLOW_REMOTE_TEST_DATABASE=true`; invalid permission values are rejected.
  Unit tests for this validation run without a database connection.
- The API server creates one connection pool at startup and closes it on `SIGINT`/`SIGTERM`
  after the HTTP server stops accepting connections and idle keep-alive sockets are closed; a
  startup error closes the pool and exits non-zero. Shutdown is idempotent, bounded by a
  10-second deadline (a stuck connection forces a non-zero exit), and close failures are logged
  rather than left unhandled. The dev server, built server, and graceful-shutdown path were
  observed locally; the shutdown logic itself is unit-tested with fake close functions.
- Backend tests: five files, 230 tests. By default `npm test` runs four files (**229 passed, 1
  skipped**) because the `SELECT 1` database test skips when `TEST_DATABASE_URL` is unset; with a
  local test database, five files and 230 tests pass.
- The API scripts load the root `.env` through Node's built-in `--env-file-if-exists` (Node
  >= 22.9), with shell-provided values taking precedence; no `dotenv` dependency was added.
- Authentication persistence architecture approved and recorded in `DECISIONS.md` (ADR-016):
  self-hosted Better Auth in Express, one PostgreSQL database, separate `auth` and `public`
  schemas, UUID authentication user IDs to be verified, cascading account deletion, no session
  cookie caching initially, and Drizzle Kit as the only migration workflow.
- Seven-day request-history retention is approved (ADR-016); enforcement is not implemented.
- Approved initial data-model decisions are recorded in `DECISIONS.md` (ADR-014 and ADR-015);
  authentication storage is now decided, while the explicitly listed schema details remain
  unresolved.

## Not yet done (and not claimed)

- No database schema, no migrations, and no application route that uses the database
  connection.
- No CI configuration and no lint/format tooling wired up.
- No deployment configured or verified — **nothing is deployed**.
- No frontend tests and no end-to-end tests.
- No verification of any Better Auth, Neon, Render, or Vercel integration in a running system.

## Unresolved questions

Product / design:

- Exact public URL convention and path normalization rules, which determine duplicate-path
  equivalence (ADR-006 and ADR-015).
- Concrete header count/size limits, and finalization/validation of the remaining proposed
  limits (PRODUCT_BRIEF §4.4; ADR-013). Seven-day retention is approved, but its enforcement
  mechanism is unresolved.
- Implement and test database deletion mechanics for the approved semantics, including the
  user-to-project cascade and session invalidation (ADR-014, ADR-015, and ADR-016).
- Verify the generated auth schema: UUID type/default, table and constraint names, cross-schema
  foreign-key ordering, application-role privileges, and Better Auth's actual user-deletion
  cascade (ADR-016).
- Resolve exact path and scenario-name validation rules, the remaining proposed resource limits,
  and the exact public URL format (ADR-013 and ADR-015).
- Behavior for HTTP methods beyond GET/POST/PUT/PATCH/DELETE.
- HTTP method mismatch behavior; duplicate normalized method/path pairs are required to be
  rejected once the approved path normalization rules are defined.

Architecture / technical:

- Validate the same-origin proxy authentication boundary and Better Auth requirements with a
  small integration test (ADR-004). Self-hosted Better Auth inside Express is accepted, but the
  proxy, Google callback, and cookie handling are not verified.
- Drizzle ORM as the application query layer, exact runtime driver (HTTP vs. pooled TCP), pooling
  behavior, and migration connection strategy (ADR-003). Drizzle Kit is accepted as the only
  migration workflow (ADR-016).
- Pin and verify compatible Better Auth, Drizzle adapter, Drizzle ORM, and Drizzle Kit versions
  before generating the auth schema (ADR-016).
- How to handle Render Free cold starts for a public mock endpoint — to be reassessed before the
  public portfolio launch (ADR-008).

## Accepted architecture not yet implemented

The following choices are recorded as accepted decisions but have no implementation yet.

- Self-hosted Better Auth inside the Express API, with authentication and application data in one
  PostgreSQL database under separate `auth` and `public` schemas (ADR-016). No auth code,
  dependency, schema, or migration exists yet.
- `public.projects.owner_id` as a UUID referencing `auth.user.id` with `ON DELETE CASCADE`; UUID
  authentication user IDs are approved subject to generated-schema verification (ADR-016).
- Account deletion cascading through projects, endpoints, scenarios, and request history. Session
  and linked-account invalidation is intended behavior pending verification; session cookie
  caching remains disabled initially (ADR-016).
- Drizzle Kit as the only migration workflow; Better Auth generates the auth schema and Drizzle
  Kit generates and applies reviewed migrations. `auth migrate` and `drizzle-kit push` are
  prohibited (ADR-016).
- Seven-day request-history retention (ADR-016); no retention job or index exists yet.

Local PostgreSQL with a separate test database is already implemented (`34cd4ab`); neither
database contains the accepted schema yet.

## Still proposed

- Same-origin proxy for authentication/management requests; direct public hostname for public
  mock requests (ADR-004).
- Drizzle ORM as the application query layer, plus the runtime driver, pooling strategy, and
  migration connection strategy (ADR-003).
- Initial resource limits other than seven-day retention: 10 scenarios per endpoint, 64 KiB
  request body, 64 KiB JSON response body, 5,000 ms max delay, and history page size 50/100
  (ADR-013).
- Database mechanisms implementing the approved hard-deletion semantics (foreign-key actions or
  explicit transactional cleanup); the semantics are accepted but unverified (ADR-014, ADR-015,
  and ADR-016).

## Risks

| Risk | Impact | Mitigation |
|---|---|---|
| Render Free spins down after 15 min idle (~1 min cold start) | Public mock URLs feel unreliable; poor demo experience | Document as a known limitation; reassess backend hosting before the portfolio launch (no keep-alive infrastructure added) |
| Neon Free scales to zero after 5 min | First request after idle is slow | Accept/document; consider warm-up in demo |
| Free-tier limits may change | Deployment plan may need revision | Re-check vendor docs before Phase 6 |
| Better Auth cookie/ITP issues | Sign-in could fail in Safari | Self-hosted Better Auth accepted (ADR-016); the same-origin proxy boundary remains proposed (ADR-004) and needs an integration test |
| Best-effort history loses entries | Incomplete history under failure | Log failures, enforce retention, document limitation |
| Scope creep into deferred features | Time lost on non-essential work | Keep deferred list in `PRODUCT_BRIEF.md`; require explicit approval |
| Unverified assumptions treated as facts | Misleading design | This log distinguishes Accepted / Proposed / Needs validation |

## Next small tasks

Remaining **Phase 0** discovery/validation work:

- Validate the same-origin proxy authentication boundary and Better Auth requirements with a
  small integration test (ADR-004).
- Verify the approved auth persistence assumptions on a disposable database and update ADR-016 if
  the generated UUID or cross-schema behavior differs (ADR-016).
- Resolve remaining data-model questions (path normalization, scenario-name validation, remaining
  limits, and public URL convention — ADR-015).
- Resolve the remaining `[NEEDS VALIDATION]` items (mock URL convention, header limits).

Remaining **Phase 1** foundation work (not yet started unless noted):

- Application database connectivity and the first reviewed Drizzle Kit migration, including the
  generated `auth` schema and its verification; the local test database is available (`34cd4ab`).
- CI configuration and lint/format tooling.
- Migration connection configuration (the runtime pool and root `.env` loading now exist) and
  the first reviewed migration.

Each task requires approval before implementation begins.