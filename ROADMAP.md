# ShadowAPI — Roadmap

> Phases are ordered, not dated. No scheduling estimates are given. Planned work is not
> completed work; see `PROJECT_STATUS.md` for verified progress.

## Phase 0 — Discovery and architecture

**Outcome:** An architecture review that confirms requirements and the stack, and records
decisions.

Tasks:

- Confirm requirements in `PRODUCT_BRIEF.md`.
- Validate or revise proposed technology choices.
- Design the same-origin proxy authentication boundary (ADR-004, accepted).
- Record the approved authentication persistence architecture (ADR-016).
- Record the approved data relationships and initial deletion semantics (ADR-014 and ADR-015);
  resolve remaining path/name validation rules, resource limits (ADR-013), and exact public URL
  routing.
- Record architecture decisions in `DECISIONS.md`.
- Define local development and test strategy (monorepo layout, Docker Compose, separate test
  database).

**Exit criteria**

- [ ] All `[NEEDS VALIDATION]` items in `PRODUCT_BRIEF.md` are resolved or explicitly
      accepted as open with an owner.
- [ ] `DECISIONS.md` contains no unlabeled assumptions presented as accepted decisions.
- [ ] Authentication boundary and mock URL convention are documented and reviewed.
- [x] Approved initial data-model direction and product-level decisions (resource hierarchy,
      project UUID identity, endpoint/scenario rules, metadata-only history, and initial deletion
      behavior) are documented in ADR-014 and ADR-015. This milestone does not mean the detailed
      database schema design is complete.
- [x] Detailed schema-level questions for authentication resolved and verified before migrations
      (auth schema details, UUID default via pg_catalog.gen_random_uuid(), Drizzle 0.x relations,
      and timestamptz). Application schema details (exact path normalization, scenario-name rules,
      and public URL convention) remain open.
- [x] Approved initial deletion semantics are recorded as accepted in ADR-014 and ADR-015.
- [x] Approved authentication persistence architecture is recorded in ADR-016, including the
      `auth`/`public` schema split, seven-day retention, and the Drizzle Kit-only migration rule.
- [ ] Remaining proposed resource limits are explicitly labeled as proposals until validated and
      approved.

## Phase 1 — Foundation

**Outcome:** A repository skeleton with conventions, connectivity, and guardrails.

> **Progress: partially implemented.** The npm-workspace monorepo, Express 5 backend with
> `GET /health`, minimal Next.js frontend, TypeScript configuration, root scripts, and test
> infrastructure are in place (`d04dfd3`). Local PostgreSQL with separate development and test
> databases is configured (`34cd4ab`). The database and authentication persistence foundation
> exists: validated configuration modules, single startup `pg` pool with graceful shutdown,
> Drizzle connection module, Better Auth factory with dependency injection (`createAuth`), and the
> `auth` schema (`user`, `session`, `account`, `verification`) defined with UUID keys,
> `timestamptz`, and standard Drizzle 0.x relations. The first reviewed Drizzle Kit migration
> (`0000_wide_enchantress.sql`) has been generated and successfully applied to `shadowapi_dev`.
> Better Auth is mounted on Express ahead of body parsers (`apps/api/src/app.ts`). The `public`
> application schema (migration step 2), CI, and linting/formatting remain outstanding. Phase 1
> is not complete.

Tasks:

- Establish repository conventions and environment configuration.
- Set up the npm-workspace monorepo (`apps/web`, `apps/api`).
- Establish reviewed migrations on the existing database connectivity, in two steps:
  1. The `auth` schema tables (completed and applied via `0000_wide_enchantress.sql`).
  2. The `public` application tables and cross-schema foreign keys (ADR-016).
  Drizzle ORM is accepted as the query layer, and runtime database connectivity (`pg` driver,
  single startup pool, graceful shutdown) is implemented; production Neon connection pooling
  and the migration connection strategy remain to be finalized (ADR-003). Drizzle Kit is the
  sole migration workflow. Docker Compose PostgreSQL with separate development and test databases
  is already configured (`34cd4ab`).
- Establish validation, error handling, and test infrastructure.
- Add CI.

**Exit criteria**

- [ ] Frontend and backend build successfully in CI.
- [ ] Linting/formatting and type checking run in CI and pass.
- [x] A migration runs against a local or disposable database (`0000_wide_enchantress.sql` applied to `shadowapi_dev`).
- [x] A separate local PostgreSQL test database is available for integration tests (`34cd4ab`).
- [x] Health check endpoint responds.
- [x] Test infrastructure runs at least one real test unit and it is observed to pass.

## Phase 2 — Authentication and projects

**Outcome:** Users can register, sign in (including Google), and manage projects with enforced
ownership isolation.

> **Progress: partially implemented.** Backend authentication is mounted in Express with session
> middleware and full PostgreSQL integration test coverage for email/password registration,
> automatic sign-in, explicit sign-in, session verification, and sign-out invalidation. The Next.js
> frontend has a shared Better Auth client, functional `/sign-up` and `/sign-in` pages redirecting
> to `/dashboard`, and a protected `/dashboard` route with session checking and concurrency-locked
> sign-out. Google OAuth end-to-end flow, cross-schema `public.projects.owner_id` foreign key,
> management API proxying, project CRUD, and resource ownership enforcement remain outstanding.
> Phase 2 is not complete.

Tasks:

- Implement self-hosted Better Auth inside Express with the generated `auth` schema and the
  `public.projects.owner_id` foreign key (ADR-016) (auth schema and Express mounting complete;
  cross-schema foreign key pending migration step 2).
- Implement registration and sign-in (email/password registration, automatic sign-in, separate
  sign-in, frontend sign-up/sign-in pages, and protected dashboard complete; Google OAuth pending).
- Implement backend session middleware (`requireAuth` complete and tested).
- Validate the implemented `/api/auth/*` forwarding route and Better Auth with integration tests
  (API integration tests against PostgreSQL and Next.js proxy unit tests complete; combined live
  browser-to-proxy-to-Express testing and Google callback unverified).
- Integrate Google sign-in (configuration validation complete; OAuth callback and live flow unverified).
- Implement authorization and ownership checks (session middleware complete; project resource
  ownership checks pending project implementation).
- Implement project management (create/list/view/rename/delete).
- Test ownership isolation.

**Exit criteria**

- [ ] Unauthenticated management requests are rejected.
- [ ] A user cannot read or modify another user's resources (test observed).
- [ ] Public mock requests do not require ShadowAPI authentication.
- [ ] Email/password and Google sign-in flows are verified end to end.
- [ ] Better Auth is verified behind the same-origin proxy (session cookie and Google callback).
- [ ] Project deletion behavior for related records is implemented and tested.

## Phase 3 — Endpoints and scenarios

**Outcome:** A user can create a project, define endpoints and scenarios, and receive
configured mock responses over stable URLs.

Tasks:

- Implement endpoint management (create/view/edit/duplicate/enable/disable/delete).
- Implement scenario management and the default `success` scenario.
- Validate response configuration (status, JSON, headers, delay).
- Implement stable mock routing.
- Test status codes, JSON, headers, delays, and failure cases.

**Exit criteria**

- [ ] New endpoints receive a valid default `success` scenario (test observed).
- [ ] Scenario selection works through the URL query parameter.
- [ ] Status, body, headers, and delay are applied as configured.
- [ ] Missing scenario defaults to `success`; unknown scenario and unknown endpoint return
      predictable errors (tests observed).
- [ ] Disabled endpoints do not serve configured responses.
- [ ] Method mismatch and duplicate route behavior are defined and tested.
- [ ] Proposed server-side scenario limit (10) is enforced and tested.
- [ ] Proposed request/response body limits (64 KiB) and max delay (5,000 ms) are enforced and
      tested.
- [ ] Invalid JSON and unsafe headers are rejected (tests observed).

## Phase 4 — Request history and dashboard tester

**Outcome:** Best-effort bounded history is recorded and visible; the built-in tester executes
and displays mock requests.

Tasks:

- Implement bounded, best-effort asynchronous history recording.
- Implement the built-in request tester.
- Add history views and retention behavior.
- Test history failures and response correctness.

**Exit criteria**

- [ ] Successful history writes contain the expected metadata (test observed).
- [ ] History-write failure does not prevent delivery of the mock response (test observed).
- [ ] History failures are observable through logging.
- [ ] No unhandled promise rejection occurs on history failure.
- [ ] Approved seven-day history retention is enforced and tested.
- [ ] Proposed page-size limits (50 default / 100 maximum) are enforced and tested.
- [ ] Tester displays status, body, headers, total duration, configured delay, and errors.

## Phase 5 — Hardening and documentation

**Outcome:** Security limits reviewed, critical workflows covered, user-facing errors improved,
and behavior documented.

Tasks:

- Review security limits (sizes, rates, headers).
- Complete integration and end-to-end coverage for critical workflows.
- Improve user-facing errors.
- Document the API and configuration behavior.
- Verify CI.

**Exit criteria**

- [ ] Oversized request bodies are rejected (test observed).
- [ ] Rate limiting behavior is implemented and tested.
- [ ] Invalid routes and unsupported methods return consistent errors.
- [ ] Critical end-to-end workflows are covered by automated tests.
- [ ] API and configuration behavior is documented.
- [ ] CI runs formatting/linting, type checking, tests, and builds successfully.

## Phase 6 — Deployment and portfolio presentation

**Outcome:** A publicly accessible deployment with documented constraints and presentation
material.

Tasks:

- Deploy the frontend, backend, and database.
- Configure secrets and environment variables safely.
- Reassess backend hosting and free-tier limits before the public launch (no keep-alive
  infrastructure added).
- Run production smoke tests.
- Document known limitations and deployment constraints.
- Prepare screenshots, a demo, and an engineering explanation.

**Exit criteria**

- [ ] Frontend, backend, and database are deployed.
- [ ] Secrets are configured outside version control.
- [ ] Backend hosting reassessed against the documented free-tier limitations.
- [ ] Production smoke tests pass for sign-in and a mock request round trip.
- [ ] Known limitations (cold starts, history best-effort, free-tier caps) are documented.
- [ ] Portfolio material (screenshots, demo, explanation) is prepared.

## Cross-cutting constraints

- No premature microservices, Redis, message brokers, or extra databases.
- One small feature at a time, with approval before implementation and verification after.
- Never claim a test passes unless it was actually run and its result observed.