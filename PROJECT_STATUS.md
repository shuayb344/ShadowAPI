# ShadowAPI — Project Status

> **Evidence rule.** This file records only work that has actually been done and verified.
> Preparing documentation is not implementation testing. The initial application foundation has
> been implemented and locally verified; **no deployment has occurred**.

## Current phase

**Phase 0 — Discovery and architecture** (in progress).

Phase 0 has produced the planning documents and a point-in-time validation of proposed
external dependencies. It is **not complete**: several decisions remain "needs validation" and
require architecture review (data model, authentication boundary, remaining limits).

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

## Not yet done (and not claimed)

- No database schema, migrations, or database connectivity.
- No Docker Compose / local PostgreSQL setup and no separate test database.
- No CI configuration and no lint/format tooling wired up.
- No deployment configured or verified — **nothing is deployed**.
- No frontend tests and no end-to-end tests.
- No verification of any Better Auth, Neon, Render, or Vercel integration in a running system.

## Unresolved questions

Product / design:

- Exact mock URL routing convention and collision-avoidance strategy (ADR-006).
- Concrete header count/size limits, and finalization/validation of the proposed limits and
  retention values (PRODUCT_BRIEF §4.4, §4.8; ADR-013).
- Finalize deletion semantics and foreign-key/cascade behavior (PRODUCT_BRIEF §4.9; ADR-014).
- Behavior for HTTP methods beyond GET/POST/PUT/PATCH/DELETE.
- Behavior for duplicate route definitions and method mismatches.

Architecture / technical:

- Validate the same-origin proxy authentication boundary and Better Auth requirements with a
  small integration test (ADR-004).
- Exact Neon driver (HTTP vs. pooled TCP) and pooling behavior; migration connection strategy
  (ADR-003).
- Whether to self-host Better Auth or use Neon's Managed Better Auth.
- How to handle Render Free cold starts for a public mock endpoint — to be reassessed before the
  public portfolio launch (ADR-008).

## Proposed but not implemented

The following are recommendations recorded in `DECISIONS.md`. **None is implemented or
validated.**

- Same-origin proxy for authentication/management requests; direct public hostname for public
  mock requests.
- Pooled runtime database connection, migrations via Drizzle Kit, Docker Compose for local
  PostgreSQL, and a separate test database.
- Initial resource limits: 10 scenarios per endpoint, 64 KiB request body, 64 KiB JSON response
  body, 5,000 ms max delay, 7-day history retention, history page size 50/100.
- Proposed deletion semantics for scenarios, endpoints, and projects.

## Risks

| Risk | Impact | Mitigation |
|---|---|---|
| Render Free spins down after 15 min idle (~1 min cold start) | Public mock URLs feel unreliable; poor demo experience | Document as a known limitation; reassess backend hosting before the portfolio launch (no keep-alive infrastructure added) |
| Neon Free scales to zero after 5 min | First request after idle is slow | Accept/document; consider warm-up in demo |
| Free-tier limits may change | Deployment plan may need revision | Re-check vendor docs before Phase 6 |
| Better Auth cookie/ITP issues | Sign-in could fail in Safari | Same-origin proxy boundary proposed (ADR-004); validate with an integration test |
| Best-effort history loses entries | Incomplete history under failure | Log failures, enforce retention, document limitation |
| Scope creep into deferred features | Time lost on non-essential work | Keep deferred list in `PRODUCT_BRIEF.md`; require explicit approval |
| Unverified assumptions treated as facts | Misleading design | This log distinguishes Accepted / Proposed / Needs validation |

## Next small tasks

Remaining **Phase 0** discovery/validation work:

- Validate the same-origin proxy authentication boundary and Better Auth requirements with a
  small integration test (ADR-004).
- Document the data model (entities, keys, uniqueness, deletion semantics — ADR-014).
- Resolve the remaining `[NEEDS VALIDATION]` items (mock URL convention, header limits).

Remaining **Phase 1** foundation work (not yet started unless noted):

- Database connectivity, the first migration, and a separate test database.
- CI configuration and lint/format tooling.
- Environment configuration beyond the current `PORT` default.

Each task requires approval before implementation begins.