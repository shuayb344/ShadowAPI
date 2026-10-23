# ShadowAPI — Project Status

> **Evidence rule.** This file records only work that has actually been done and verified.
> Preparing documentation is not implementation testing. No application code, tests, or
> deployments exist yet.

## Current phase

**Phase 0 — Discovery and architecture** (in progress).

Phase 0 has produced the planning documents and a point-in-time validation of proposed
external dependencies. It is **not complete**: several decisions remain "needs validation" and
require architecture review before implementation begins.

## Verified accomplishments

- Requirements consolidated into `PRODUCT_BRIEF.md`, with approved requirements distinguished
  from proposed technical choices.
- A phased plan with testable exit criteria documented in `ROADMAP.md`.
- Architecture decisions and proposals recorded in `DECISIONS.md`.
- Point-in-time inspection of vendor documentation for Better Auth, Neon, Render, and Vercel
  (see the Validation log in `DECISIONS.md`).
- Repository inspected: it contained **no commits and no files** before these documents were
  created.

## Not yet done (and not claimed)

- No application code (frontend or backend).
- No scaffolding, package manifests, or lockfiles.
- No database schema or migrations.
- No tests written or run — **no test result has been observed**.
- No deployment configured or verified.
- No CI configured.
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
- npm-workspace monorepo (`apps/web`, `apps/api`).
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

## Next small task

Complete Phase 0 by validating the same-origin proxy authentication boundary and Better Auth
requirements with a small integration test (ADR-004), documenting the data model (entities, keys,
uniqueness, deletion semantics — ADR-014), and confirming the monorepo layout (ADR-012).

**Proposed first implementation task (requires approval before starting):** the Phase 1
"walking skeleton" — establish repository layout, environment configuration, backend health
check, database connectivity + first migration, and one observed-passing test, then wire CI.

Nothing in this document should be read as approval to begin implementation.