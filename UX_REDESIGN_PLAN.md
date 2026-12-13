# ShadowAPI — Product-Wide UX Redesign Plan

**Status:** Audit and planning only. No source code was changed for this document.
**Date:** 2026-12-12
**Sources:** `PRODUCT_BRIEF.md`, `ROADMAP.md`, `PROJECT_STATUS.md`, `DECISIONS.md`,
`DESIGN.md`, `FRONTEND_INVENTORY_REPORT.md`, `CORS_MANAGEMENT_DISCOVERY_REPORT.md`,
and a direct audit of `apps/web/src/app` and `apps/web/src/components`.
UI/UX Pro Max skill guidance was used as a reference and was filtered against
ShadowAPI identity and constraints (see §9.1).

---

## 1. Executive summary

ShadowAPI is already a working product with a real design system. The dashboard,
settings, theme system, and shared `Button`/`Badge` components were redesigned in
approved steps and must be preserved. The redesign problem is not the foundation.
The problem is that the rest of the application — endpoints, endpoint detail,
scenarios, tester, and auth — was built earlier, under an older visual language,
and still uses it.

Evidence from code:

- 19 files still use the legacy `clip-angular` clipped-corner style that
  `DESIGN.md` §5 reserves for the primary button and brand contexts only.
- The endpoint detail page uses inline classes (`font-display text-2xl font-bold`)
  for its title and `font-display text-lg font-semibold` for section headings,
  instead of the approved `.type-page-title` (32px/600) and `.type-section-title`
  (Space Grotesk 18px/600) utilities.
- Endpoint detail renders stacked bordered `clip-angular` sections with 24px
  padding, while the approved pattern is contained work-area panels with 20px
  padding and square corners (`DESIGN.md` §5).
- Error states on endpoint detail use raw `border-error/40 bg-error/10` opacity
  mixes, while the approved status system is semantic triples
  (`border-error-border`, `bg-error-bg`, `text-error`).

**Recommendation in one paragraph:** Keep the IA spine (Overview → Endpoints →
Request Tester → Settings, global project switcher) and the design tokens,
fonts, and component APIs. Bring every remaining page onto the approved system:
one page pattern, one typography hierarchy, contained panels where work happens,
and semantic status triples everywhere. Fix the endpoint detail page first
because it carries the core workflow (routes, scenarios, API keys, CORS,
history). Move scenario creation and editing to dedicated nested pages
(`/scenarios/new` and `/scenarios/[scenarioId]` under route detail, §4/§7),
because the conditional scenario form is a multi-section builder
(939-line component) that is too complex for an overlay. Keep dialogs only for
short, focused tasks (create, rename, delete, confirm). Treat the tester as a
two-panel workbench with a stable response column. Replace the placeholder home
page with a real landing page in Batch 5 (last). Do not add dependencies, new
fonts, gradients, or animation libraries.

**What already works and must not be rebuilt:**

- Tokens, light/dark themes, contrast verification (`DESIGN.md` §3.5).
- Typography utilities and Badge/Button adoption.
- Dashboard (all panels), Settings (stacked sections, typed-email account
  deletion), theme system (`light | dark | system`). Dashboard and Settings
  remain protected from structural redesign in every batch.
- Shell: collapsible sidebar, mobile drawer nav, topbar breadcrumb, project
  switcher with create/rename/delete dialogs, user menu.
- Backend behavior and data fetching patterns. This plan changes presentation
  and interaction structure only, unless a batch explicitly says otherwise.

---

## 2. Existing routes and page inventory

Routes found under `apps/web/src/app`:

| Route | File | Access | Purpose |
|---|---|---|---|
| `/` | `src/app/page.tsx` | Public | Placeholder only: “The ShadowAPI frontend is running.” No brand page. |
| `/sign-in` | `src/app/sign-in/page.tsx` | Public | Email/password sign-in. Redirects to `/dashboard` on success. Google OAuth not wired in UI (no `signIn.social` call found). |
| `/sign-up` | `src/app/sign-up/page.tsx` | Public | Registration. Redirects to `/dashboard`. |
| `/dashboard` | `src/app/(app)/dashboard/page.tsx` | Protected | Statistics cards, Projects panel, Endpoints summary panel, Recent Requests panel. **Already redesigned. Reference implementation.** |
| `/endpoints` | `src/app/(app)/endpoints/page.tsx` | Protected | Endpoint registry: search by name/public ID, status filter (all/enabled/disabled), table, create dialog. Title uses inline `font-display text-2xl font-semibold`, not `.type-page-title`. |
| `/endpoints/[endpointId]` | `src/app/(app)/endpoints/[endpointId]/page.tsx` (516 lines) | Protected | Endpoint detail hub: metadata, enable/disable, rename, delete, routes, scenarios, API keys, CORS, request history. Uses legacy `clip-angular` sections and inline typography. |
| `/tester` | `src/app/(app)/tester/page.tsx` | Protected | Request tester workbench: `RequestBuilder` + `ResponseInspector`. Accepts `?endpointId=` preselection. Title uses inline typography. |
| `/settings` | `src/app/(app)/settings/page.tsx` | Protected | Stacked sections: General (avatar, name, email), appearance/theme, danger zone with account deletion. **Already redesigned.** |
| `/api/auth/[...path]`, `/api/projects/[[...path]]`, `/api/account`, `/api/test-mock` | `src/app/api/**` | Proxy | Route handlers, not pages. ADR-004 same-origin boundary. Do not touch in UI batches. |

Shared shell (`src/components/shell/`): `AppShell` (session gate, skip link,
project dialogs), `Sidebar` (260px/72px collapsible, portal tooltips),
`MobileNav` (native `<dialog>` drawer below `lg`), `Topbar` (breadcrumb
`Projects / {active project} / {section}`, theme toggle, user menu),
`ProjectSwitcher`, `ProjectProvider`, `UserMenu`.

Shared UI (`src/components/ui/`): `Button`, `Input`, `Select`, `Badge`,
`Dialog`, `Drawer`, plus `useDialogController`. No `Table`, `Tabs`, `Toast`,
`CodeEditor`, or `EmptyState` shared component exists; each page hand-rolls
tables and state blocks. Drawer sizes: `sm` 448px, `md` 576px, `lg` 680px.

Feature components (`src/components/endpoints/`): 17 files, about 6,400 lines.
Largest: `ConditionalScenarioDrawer.tsx` (939), `ApiKeyDialogs.tsx` (801),
`DefaultScenarioDrawer.tsx` (669), `RouteDialogs.tsx` (650),
`EndpointRoutesSection.tsx` (601), `RouteScenariosSection.tsx` (553),
`RequestHistorySection.tsx` (490), `EndpointApiKeysSection.tsx` (436).

Tests: 31 frontend test files. Known state: two pre-existing failures in
`endpoints/[endpointId]/page.test.tsx` (outside dashboard scope) were recorded
earlier; endpoint detail is the least-verified page and also the most complex.

Missing routes (confirmed in code, not just docs):

- No `/docs` or documentation page.
- No route detail or scenario page exists yet; scenario editing is drawer-only.
  Approved hierarchy (§4, §7): `/endpoints/[endpointId]/routes/[routeId]` with
  `/scenarios/new` and `/scenarios/[scenarioId]`. Both scenario operations
  will be dedicated pages, not dialogs or drawers.
- No custom 404/error page; Next.js defaults apply.
- No global request history page. History exists per endpoint (detail page)
  and as a dashboard sample (6 latest). This matches the brief: history is
  metadata-only, 7-day retention, per-endpoint retrieval.

---

## 3. Current UX problems (code-backed)

### 3.1 Two design languages in one app

Dashboard and Settings use the approved system. Endpoints, endpoint detail,
tester, and auth pages use inline typography classes and legacy shapes.
A user moving from Dashboard to an endpoint sees different title sizes,
different heading weights, clipped corners appearing, and different error
styling. Nothing in the product explains the change because there is no reason
for it: it is build order, not intent. `DESIGN.md` §12 already requires every
page to follow the same pattern; four pages do not.

### 3.2 Endpoint detail is a stack of boxes, not a workspace

`endpoints/[endpointId]/page.tsx` renders the endpoint header inside a bordered
`clip-angular` section, then a sequence of sibling bordered sections (loading,
error, routes, API keys, history), each with `p-6`. Problems:

- The header is a card, so emergencies (Disable, Delete) sit inside a box with
  the name, instead of in an open page header with a hairline. `DESIGN.md` §5
  says page furniture belongs on the page background.
- All sections look equal. Routes (the main work) compete with API keys and
  history instead of leading.
- Repeated `h2` classes (`font-display text-lg font-semibold`) duplicate
  `.type-section-title` with a different result: no shared leading/tracking.
- Error sections use opacity mixes (`bg-error/10`, `border-error/40`), which
  bypass the verified status triples and can fall below contrast targets.

### 3.3 Scenario editing hides a complex builder in a drawer

`ConditionalScenarioDrawer.tsx` (939 lines) contains: name, priority (1–1000),
conditions builder (up to 20 conditions, sources: query, JSON body, headers;
operators: `equals`, `not_equals`, `exists`, `not_exists`), status code, delay
(0–30,000 ms), failure simulation, response headers editor, and a raw JSON
response-body `<textarea>`. `DefaultScenarioDrawer.tsx` (669 lines) repeats
much of the response configuration for the default scenario.

Costs of the drawer for this task:

- The form is long and multi-section. In a 448–680px overlay the user scrolls
  inside a scroll, loses route context (which route? which other scenarios?
  what priority order?), and cannot compare against sibling scenarios.
- JSON editing in a plain textarea inside a narrow overlay is cramped; there
  is no visible line structure guarantee and no room for validation messages
  next to the field.
- Duplicated logic between the two drawers (response headers, body, delay,
  failure) doubles maintenance and produces inconsistent labels.
- The drawer is a `<dialog>` with backdrop dismissal semantics. For a form
  this size, accidental dismissal risk and lost-work risk are real; there is
  no page-level “unsaved changes” story.

Dialogs are correct for create/rename/delete (short, single-purpose, see
`CreateEndpointDialog`, `RenameEndpointDialog`, `DeleteEndpointDialog`,
`RouteDialogs`). A scenario is not a short task. See §7 for the decision.

### 3.4 Endpoint and route creation flows are inconsistent

- Create endpoint: dialog (`CreateEndpointDialog`, 209 lines). Correct pattern.
- Create route and edit route: dialogs (`RouteDialogs`, 650 lines with create,
  edit, delete). Acceptable: method + path + enabled is a small form.
- Create/edit scenario: drawers (see 3.3). Inconsistent with the size of the
  task and with route dialogs being smaller than scenario drawers, which
  inverts the expected effort curve: the harder task gets the more fragile
  surface.

### 3.5 Tester loses context and response stability

`/tester` mounts `RequestBuilder` and `ResponseInspector` with an
`?endpointId=` preselect. Good start. Problems to verify and fix in Batch 3:

- The builder must make the active project and endpoint obvious before Send,
  because mock calls consume project quota and are recorded in history.
- The response panel must remain visible and stable while the user edits the
  next request; layout shift between “no response”, loading, and result states
  forces re-scanning.
- Headers/body editing uses textareas (`RequestBuilder` line 687). For JSON
  bodies this is workable, but errors must be inline and must not clear the
  previous response.

### 3.6 History is discoverable only in two places, with different depth

- Dashboard Recent Requests: 6 latest across up to 6 endpoints. Sample, by design.
- Endpoint detail `RequestHistorySection`: per-endpoint list with pagination
  state and badges. No visible filters in the audited code (backend supports
  `statusCode`, `httpMethod`, `failureType`, `routeId`, `scenarioId` filters;
  `PRODUCT_BRIEF.md` §4.8). The UI does not expose them.
- There is no project-level history view. A developer debugging “what just
  happened across my project” must open endpoints one by one. The dashboard
  sample helps but cannot filter.

### 3.7 Discovery and navigation gaps

- Sidebar has four destinations: Overview, Endpoints, Request Tester, Settings.
  This is a good shallow IA. Gaps are inside pages, not between them:
  - Endpoint detail buries API keys and CORS as peer sections; CORS rules are
    managed inside `EndpointRoutesSection`/`CorsRuleList`, which is not where
    a developer first looks for origin policy.
  - “View endpoints” and deep links exist on the dashboard, but tester entry
    points are sparse: a user on an endpoint or route page has no one-click
    “Test this route” that preselects endpoint + method + path.
  - Settings is reachable from sidebar and user menu (duplicate entry is fine),
    but API keys have no account-level surface; they are endpoint-scoped by
    design (brief §4.6), so the fix is clearer labeling on the endpoint page,
    not a new global page.
- Topbar breadcrumb shows section title via `getSectionTitle`, which returns
  “Overview” for unmatched paths. Endpoint detail therefore reads
  `Projects / {project} / Endpoints`, losing the endpoint name. Acceptable, but
  the page itself must compensate with a strong header (see 3.2).

### 3.8 Empty, loading, and error states are page-specific inventions

Each section invents its own state block: centered text blocks, bordered error
sections with raw opacity mixes, plain `role="status"` lines. The dashboard now
has a consistent pattern (contained panel, quiet empty state, semantic error
triple with retry). Other pages do not share it. Failure modes:

- Inconsistent retry affordance: some errors retry, some tell the user to use
  another section (acceptable when true, e.g. dashboard Recent Requests when
  endpoints failed to load — that copy is good and should be kept as a pattern).
- Loading states have no skeleton discipline; text-only spinners are fine for
  panels but endpoint detail loads projects, endpoint, routes, keys, and
  history independently, producing section-by-section pop-in with clipped
  boxes making the jumps more visible.

### 3.9 Mobile and responsive risks

- Tables: dashboard and registry tables scroll sideways inside containers
  (correct per `DESIGN.md` §5). Endpoint detail routes already render cards on
  mobile (`sm:hidden` list) plus a table above `sm` — a good pattern to keep
  and generalize.
- Drawers at `w-full` on small screens become full-screen sheets; for the
  scenario builder that means the worst version of the form on the smallest
  screens. A page is responsive by construction.
- Sidebar collapses to a 72px rail with portal tooltips; mobile uses a
  280px dialog drawer. Both patterns are sound. Remaining risks are visual
  verification items already listed in `FRONTEND_INVENTORY_REPORT.md` §2
  (tooltip positioning during scroll/resize, popover flyouts, reduced motion).
- Known small targets: dashboard “Routes/History” links are 32px high. Not a
  redesign blocker; fix only if the user asks separately, as Dashboard stays
  protected from structural redesign.

### 3.10 Auth pages predate the system

Sign-in/sign-up use `font-display text-2xl font-bold` titles and older spacing.
No Google button is present in the UI code, although the brief lists Google
sign-in as approved and backend configuration exists. The redesign must not
advertise Google until the flow is verified end to end (`ROADMAP.md` Phase 2
exit criteria). Auth is also the first impression for a portfolio-grade tool;
it should use the same tokens, typography, and error patterns as the app.

### 3.11 Landing page is a placeholder

`/` renders inline styles with `system-ui`. For a public portfolio deployment
this is the weakest first impression in the product. `DESIGN.md` §11 defers the
landing page to the last presentation phase; this plan keeps that order as
Batch 5 and specifies the page so it is not improvised later (see §6.1).

---

## 4. Recommended information architecture

Keep the four-destination spine. It matches the mental model in
`PRODUCT_BRIEF.md` §3 (overview → organize → call → inspect) and the sidebar
already implements it well, including active state, collapsed rail, and mobile
drawer parity via shared `NAV_ITEMS`.

Approved route and scenario hierarchy:

```text
Public
  /                  Landing (Batch 5) — product story + sign-in/up entry
  /sign-in           Sign in
  /sign-up           Create account

App (sidebar)
  Overview           /dashboard           Session health: quota, projects, endpoints, recent requests
  Endpoints          /endpoints           Registry for the active project
    Endpoint detail  /endpoints/[endpointId]
      Routes           /routes
        Route detail   /[routeId]         Route information and its scenarios
          Scenarios    /scenarios
            Create     /new               Scenario creation page
            Edit       /[scenarioId]      Scenario editing page
  Request Tester     /tester              Build → send → inspect, per endpoint/route
  Settings           /settings            Account, appearance, danger zone (done)

Context, not destinations
  Active project     Global switcher in sidebar; breadcrumb in topbar
```

Full paths for the new nested pages:

```text
/endpoints/[endpointId]
/endpoints/[endpointId]/routes/[routeId]
/endpoints/[endpointId]/routes/[routeId]/scenarios/new
/endpoints/[endpointId]/routes/[routeId]/scenarios/[scenarioId]
```

Responsibilities:

- **Endpoint detail** (`/endpoints/[endpointId]`): endpoint metadata, routes,
  access configuration (API keys and CORS), and request history.
- **Route detail** (`/endpoints/[endpointId]/routes/[routeId]`): route
  information and its scenarios, ordered by evaluation priority.
- **Scenario creation** (`/endpoints/[endpointId]/routes/[routeId]/scenarios/new`):
  create a conditional scenario on a dedicated page.
- **Scenario editing** (`/endpoints/[endpointId]/routes/[routeId]/scenarios/[scenarioId]`):
  edit a scenario on a dedicated page.

Both scenario creation and scenario editing use a dedicated page, not a dialog
and not a drawer. After saving, return to the route detail page. Preserve
browser back navigation and provide explicit Cancel navigation back to the
route detail page.

Default and conditional scenarios differ as follows:

- **Default scenario:** response configuration only.
- **Conditional scenario:** response configuration, conditions, and priority.
- **Default scenarios cannot be deleted.**
- Preserve all existing backend validation and behavior.

Decisions:

1. **No new top-level destinations.** History stays per-endpoint plus the
   dashboard sample. Do not add a global request-history page.
2. **One new nested hierarchy** (endpoint → route → scenario, above). This
   gives scenarios dedicated pages and mirrors the resource hierarchy.
3. **Tester stays top-level** because testing is a cross-endpoint job, and it
   already accepts `?endpointId=`. Extend preselection with route/method/path
   parameters in Batch 3 (presentation-level deep link, no API change).
4. **Settings stays single-page stacked** (already rebuilt) and Dashboard
   stays protected from structural redesign. API keys and CORS remain
   endpoint-scoped; label them as such on the endpoint page instead of
   creating account-level duplicates.
5. **Docs:** no in-app `/docs` page in this redesign. `README.md` is the
   documented surface. Revisit only if deployment needs an in-product guide.

Implementation boundaries retained for every batch:

- No backend changes and no API contract changes.
- No unrelated refactoring and no new dependencies.
- Existing authentication and authorization behavior is preserved.
- Existing request abort and stale-response protections are preserved.
- Existing quota, request-history, and failure-simulation behavior is preserved.
- API keys and CORS remain endpoint-scoped.
- No Google OAuth UI until end-to-end integration is verified.
- No global request-history page.

Any discovery that requires changing these boundaries must be raised for
approval first. Do not change the boundary inside a page batch.

---

## 5. Recommended user flows

Numbered flows use the brief’s core workflow (§3) and name the exact surfaces.

### 5.1 First-run happy path (new user)

1. `/sign-up` → `/dashboard` (empty states guide: create project).
2. Create project (dialog from switcher or empty state) → project becomes active.
3. Dashboard Endpoints panel → **New endpoint** (dialog: name only; public ID
   generated) → lands on endpoint detail with zero routes empty state.
4. **Add route** (dialog: method + path) → default scenario created atomically
   (backend guarantee, brief §4.3) → route row shows “1 scenario (default)”.
5. Open route detail → edit the default scenario on its scenario editing page
   (`/scenarios/[scenarioId]`, response configuration only: status, body,
   headers, delay, failure).
6. Copy mock URL → call from app or use **Test route** deep link to `/tester`.
7. Response appears in inspector; request appears in dashboard Recent Requests
   and endpoint history.

Friction removed vs today: steps 3–5 keep the user in one workspace hierarchy
instead of dialog → drawer → drawer.

### 5.2 Configure a conditional scenario (the core paidiu workflow)

1. Endpoint detail → routes list → open route detail
   (`/endpoints/[endpointId]/routes/[routeId]`).
2. Route detail lists scenarios in evaluation order (default first, then
   priority desc — matching backend ordering, brief §4.5) with priority shown.
3. **New scenario** → scenario creation page
   (`/endpoints/[endpointId]/routes/[routeId]/scenarios/new`): name, priority,
   conditions list (source + operator + value rows, add/remove), and response
   section (status, delay, failure, headers, JSON body).
4. Inline validation mirrors backend limits (priority 1–1000; 1–20 conditions;
   bodyless statuses 204/205/304 require empty body; header rules) with
   messages next to fields, written from brief §4.4–4.5, not invented.
5. Save → return to route detail; scenario appears in order. **Test** deep link
   preselects endpoint/route/path in tester. Cancel and browser back both
   return to route detail without saving through the editing page.
6. Editing a default scenario uses its scenario editing page
   (`/endpoints/[endpointId]/routes/[routeId]/scenarios/[scenarioId]`) with
   response configuration only: no conditions and no priority. The default
   scenario cannot be deleted.

### 5.3 Debug a failing call

1. Dashboard Recent Requests or endpoint history shows method, path, status
   badge, failure badge, duration, timestamp (metadata only — never bodies).
2. From history row, **Open tester** with endpoint preselected to reproduce.
3. Tester sends; inspector shows status, headers, body, duration, configured
   delay. Connection-reset/timeout failures show a useful error, not a blank.
4. User adjusts scenario (route detail → scenario editing page) and retests
   without losing the tester context (endpoint stays selected).

### 5.4 Manage access (API keys, CORS)

1. Endpoint detail → **Access** grouping (API keys + CORS origins) with a
   one-line explanation that both are per-endpoint (brief §4.6).
2. Create API key → secret shown once in a dialog with copy action; list shows
   name, status (Active/Revoked/Expired), expiry — existing behavior in
   `EndpointApiKeysSection`, restyled only.
3. CORS: exact origins only, credentials off by default, no wildcard with
   credentials (enforced copy near the control, matching backend rules).

### 5.5 Account and recovery

1. Settings → General (done), Appearance (done), Danger zone (done).
2. Session expiry mid-work: `AppShell` already gates and redirects; the
   redesign batch only harmonizes the loading/error/redirecting screens with
   semantic tokens (today the error screen uses `border-error/40 bg-error/10`).

---

## 6. Page-by-page recommendations

Global rules for every page below: `.type-*` utilities only for headings and
supporting text, 24px between page groups, contained `p-5` panels for work
areas, semantic status triples, square corners on page blocks, `px-3` table
cells, `min-w-0` on grid children that hold tables. No `clip-angular` outside
primary buttons/brand. No new tokens without a separate approval.
Foundations are not a standalone batch: apply approved `.type-*` utilities,
semantic status triples, surface hierarchy, square page/panel geometry,
consistent spacing and table conventions, and remove inappropriate
`clip-angular` during the relevant page batch (§13). No new tokens or
dependencies.

### 6.1 Landing `/` (new page, Batch 5)

- Replace placeholder with a restrained product page: wordmark, one-line value
  proposition from the brief (mock endpoints + failure simulation + history),
  primary CTA “Create account”, secondary “Sign in”, and a static API-flow
  visual (deferred presentation item in `DESIGN.md` §7 — CSS/SVG only, no new
  library).
- Must use the same tokens/fonts so dark/light works without extra theming.
- Signed-in users hitting `/` should be offered Dashboard (link), not forced
  redirect, to keep public sharing simple. Decide and test the exact signed-in
  navigation behavior in Batch 5; do not change routing behavior in earlier
  batches.

### 6.2 Sign-in / Sign-up (Batch 4)

- Adopt `.type-page-title` scale appropriately for a focused auth card, remove
  `font-display text-2xl font-bold` one-offs, use shared `Input`/`Button`,
  inline field errors linked to fields, error summary on failed submit with
  focus moved to it (UI/UX Pro Max forms guidance; also WCAG).
- Keep email/password only until Google OAuth is verified end to end. If the
  button ships later, it enters here, not in the shell.
- Preserve password-manager friendliness (real `type=password`, autocomplete
  attributes, no paste blocking — none observed).

### 6.3 Dashboard (done — protect it)

- No structural changes. Only opportunistic fixes if separately approved:
  32px-high Routes/History links.
- Treat dashboard panels as the reference for table headers (600 weight),
  empty states, and error-with-retry.

### 6.4 Endpoints registry `/endpoints` (Batch 1 foundations alignment)

- Title → `.type-page-title`; subtitle → `.type-supporting`; section headings
  → `.type-section-title`. Remove inline `font-display` sizes.
- Keep search + status filter and `EndpointRegistryTable`; restyle table to
  the dashboard standard (elevated header row, `px-3`, dividers, hover,
  sideways scroll inside `min-w-0`).
- Keep **New endpoint** dialog (name field only). After create, navigate to
  the new endpoint detail (verify current behavior in batch; if it stays on
  the list, changing that is a behavior decision to flag, not a styling fix).
- Empty states: distinguish “no endpoints in this project” (create CTA) from
  “no matches for search/filter” (clear filters), matching the existing
  `handleClearFilters` behavior.

### 6.5 Endpoint detail `/endpoints/[endpointId]` (Batch 1, highest priority)

Restructure from stacked clipped boxes to the approved pattern:

```
← Back to Endpoints                     Project: {name}   (open header, hairline)
{Endpoint name}  [Enabled]              [Test] [Disable] [Rename] [Delete]
{publicId mono, copy} · created date

Routes panel (contained, primary work area)
  Route rows: METHOD badge · path (mono) · scenarios count · enabled · actions
  [Add route]  → dialog
  Row click / Open → route detail `/routes/[routeId]` (§6.6, §7)
  Mobile: card list (keep existing sm:hidden pattern)

Access panel (contained)
  API keys sub-section; CORS origins sub-section (labeled per-endpoint)

History panel (contained)
  RequestHistorySection + pagination (filters only if verified, see below)
```

Specific fixes:

- Remove all `clip-angular` and `p-6` sections; one panel style (`p-5`,
  square, hairline border) like dashboard.
- Header actions: Test (primary, deep link), Enable/Disable, Rename
  (secondary), Delete (destructive, existing confirm dialog). Keep public ID
  mono 12px with copy.
- Replace `border-error/40 bg-error/10` blocks with `border-error-border
  bg-error-bg text-error` triples; keep retry buttons.
- Loading: per-section quiet status lines inside panels (dashboard pattern),
  not full-width clipped boxes.
- History filters (status, method, failure): expose existing backend filters
  only if existing backend and frontend API client support is verified in
  Batch 1. If not verified, do not add filters or change the API contract;
  raise the gap for approval.
- This page has two known pre-existing test failures; Batch 1 must first
  make the suite green or explicitly quarantine failures owned outside the
  batch, then restyle. Do not claim success on a red suite.

### 6.6 Route detail `/endpoints/[endpointId]/routes/[routeId]` (new, Batch 2)

- Breadcrumb context: endpoint name · method · path (mono).
- Route information panel: method, path, enabled state, and route actions
  supplied by the existing route dialogs where that pattern still fits.
- Scenarios panel: ordered list by evaluation priority (default first, then
  priority desc), each row: name, kind (Default or Conditional), priority for
  conditional scenarios, status badge, condition count for conditional
  scenarios, failure badge if set, Edit/Test actions. Edit navigates to
  `/endpoints/[endpointId]/routes/[routeId]/scenarios/[scenarioId]`.
  **New scenario** navigates to
  `/endpoints/[endpointId]/routes/[routeId]/scenarios/new`.
- Default row badged “Default” and marked non-deletable (backend rule).
  Default editing shows response configuration only. Conditional editing
  shows response configuration, conditions, and priority.
- Delete scenario: existing confirm dialog pattern (conditional only).

### 6.7 Scenario creation and editing pages (Batch 2, see §7)

Both operations are dedicated pages under route detail, not dialogs and not
drawers:

- Creation: `/endpoints/[endpointId]/routes/[routeId]/scenarios/new`
  (conditional scenario: name, priority, conditions, response configuration).
- Editing: `/endpoints/[endpointId]/routes/[routeId]/scenarios/[scenarioId]`
  (default: response configuration only; conditional: response configuration,
  conditions, and priority).

After saving in either page, return to route detail
(`/endpoints/[endpointId]/routes/[routeId]`). Preserve browser back navigation
and provide explicit Cancel navigation to route detail. Preserve all existing
backend validation and behavior. Default scenarios cannot be deleted.

Shared `ScenarioResponseFields` (status, delay, failure, headers, body) is
used by both default and conditional forms. The conditions builder appears
only for conditional scenarios. JSON body: keep `<textarea>` in this redesign
(Batch 2 adds no code-editor dependency), but give it mono 12px, enough rows,
an inline parse-error region, and a byte-size hint against the 1 MiB limit
(brief §4.4). A real code editor is a future dependency decision, not part of
this plan.

### 6.8 Request Tester `/tester` (Batch 3)

- Two-column workbench on desktop (builder left, inspector right), stacked on
  mobile with inspector below; response region keeps a stable minimum height
  so states do not jump.
- Builder: project context line, endpoint select, method select, path field,
  headers and body editors, Send button with loading state. Support deep-link
  preselect (`endpointId`, plus `method`/`path` when added by endpoint/route
  pages).
- Inspector: status badge (semantic), duration + configured delay (mono),
  headers list, body preview (mono, inset well per `DESIGN.md` §5), and a
  clear failure presentation for timeout/connection reset (error triple, plain
  language, no raw exception text).
- Preserve existing abort/generation stale-response protection in
  `tester/page.tsx`; presentation changes only.
- After a send, offer “View in history” (endpoint detail history anchor) —
  small linking gain, no new data.

### 6.9 Settings (done — protect it)

- No changes in this redesign except the shell error-screen token fix in
  `AppShell` (§5.5), which belongs to Batch 4.
- Keep: General section, appearance (`light|dark|system`), danger zone with
  typed-email confirmation as a safeguard only.

### 6.10 Shell (sidebar, topbar, mobile nav, switcher) (Batch 4)

- Keep structure and persistence (`shadowapi.sidebar.collapsed`).
- Fixes: replace the mono “Active Project” eyebrow labels in `Sidebar` and
  `MobileNav` (`font-mono text-[11px] uppercase`) with Inter technical-label
  per the approved hierarchy (badges/labels are Inter; mono is for technical
  values). Same class of fix exists in drawer eyebrows (`Drawer.tsx` line 87)
  and scenario drawer headings — normalize all to `.type-technical-label`.
- Verify collapsed tooltips and switcher popovers visually (open items in
  `FRONTEND_INVENTORY_REPORT.md` §2) during Batch 4 — with screenshots
  or a signed-in browser pass, not by assumption.
- Topbar breadcrumb: keep `Projects / {project} / {section}`. Optionally the
  endpoint pages can supply endpoint name via page header only; do not build
  a generic breadcrumb system in this redesign.

---

## 7. Scenario and endpoint workflow decision: dedicated pages, not drawer, not modal

**Decision: a dedicated route detail page, plus dedicated scenario creation
and editing pages nested under it. Dialogs remain for short tasks only
(create endpoint, create/edit route, and confirmations/deletions). Scenario
creation and editing are never dialogs or drawers.**

Approved paths:

```text
/endpoints/[endpointId]/routes/[routeId]/scenarios/new
/endpoints/[endpointId]/routes/[routeId]/scenarios/[scenarioId]
```

After saving in either scenario page, return to route detail
(`/endpoints/[endpointId]/routes/[routeId]`). Preserve browser back navigation
and provide explicit Cancel navigation to route detail.

Default versus conditional scenarios:

- **Default scenario:** response configuration only. It cannot be deleted.
- **Conditional scenario:** response configuration, conditions, and priority.
- Preserve all existing backend validation and behavior in both editors.

Trade-off analysis against the actual form (939-line conditional drawer):

| Criterion | Modal/Dialog | Side drawer (current) | Dedicated nested scenario pages (approved) |
|---|---|---|---|
| Form size (name, priority, ≤20 conditions, status, delay, failure, ≤50 headers, 1 MiB JSON body) | Too small; scrolling inside scrolling | 448–680px wide; cramped JSON textarea; two internal scroll regions | Full content width; room for conditions rows and validation text |
| Context (route path, sibling scenarios, priority order) | Hidden behind overlay | Partially visible, not comparable | Route detail is the return page; scenario pages link back by Cancel, Save, and browser back |
| Focus and dismissal safety | Easy accidental loss; Escape semantics fight long forms | Same dialog semantics | Browser navigation; explicit Save/Cancel to route detail |
| Deep-linking / sharing / back button | None | None | `/scenarios/new` and `/scenarios/[scenarioId]` are URL-addressable; Back returns to route detail predictably |
| Mobile | Poor | Full-screen sheet = worst case | Responsive stacking; editor sections collapse naturally |
| Implementation cost | Reuses current dialogs | Already built | New nested pages + reuse of drawer form internals as page forms; delete two drawers after parity |

Why not keep the drawer with a wider size? Width is not the core problem:
context loss and dismissal risk are. Dedicated nested pages solve both and
match the resource hierarchy Project → Endpoint → Route → Scenario. The
evaluator guidance agrees: complex, multi-section builders belong on pages;
drawers suit shorter edits where the underlying list must stay visible;
modals suit short confirmations.

Endpoint creation stays a dialog: it is a one-field task (name) whose output
(public ID) is server-generated; a page would add navigation without adding
information. Route create/edit stays a dialog: method + path + enabled.
Scenario delete (conditional only) and endpoint/project/account delete stay
confirmation dialogs.

Migration shape (Batch 2):

1. Add route detail
   (`/endpoints/[endpointId]/routes/[routeId]`), scenario creation
   (`/endpoints/[endpointId]/routes/[routeId]/scenarios/new`), and scenario
   editing
   (`/endpoints/[endpointId]/routes/[routeId]/scenarios/[scenarioId]`).
2. Extract shared response-fields component from the two drawers; conditions
   builder moves as-is functionally. Default editing keeps response
   configuration only; conditional editing adds conditions and priority.
3. Rewire `RouteScenariosSection` actions to navigate to the creation and
   editing pages instead of opening drawers. After saving, navigate to route
   detail. Provide explicit Cancel navigation to route detail and preserve
   browser back.
4. Remove `ConditionalScenarioDrawer` and `DefaultScenarioDrawer` only after
   behavior parity is verified with ported tests (see §12).
5. Preserve validation messages and limits exactly (brief §4.4–4.5), keep the
   default-scenario delete protection, and do not present the guard
   `path_param` source as functioning (runtime matching is not implemented —
   brief §4.5 forbids presenting it as functioning).

## 8. Shared component and interaction recommendations

Keep the existing `ui/` APIs (`DESIGN.md` §8: do not redesign
`ThemeProvider`, dialog controller, sidebar, switcher, auth flows, data
fetching). Additions are allowed only inside page batches, with tests:

1. **Shared table recipe, not a new Table component (yet).** Codify the
   dashboard cell recipe (`px-3`, elevated header, dividers, hover, 600-weight
   technical-label headings, `min-w-[...]` + internal scroll) as the standard
   for registry, history, and route lists. Extract a `Panel`/`SectionHeader`
   pair only if Batch 1/2 duplication proves it necessary.
2. **`ScenarioResponseFields`** (new, endpoints domain): status, delay,
   failure simulation, headers editor, JSON body with parse state. Used by
   default and conditional editors. This kills the current duplication between
   the two 600–900-line drawers.
3. **`CopyButton` pattern:** copy-public-ID appears on dashboard, endpoint
   detail, and history contexts. Standardize on the dashboard pattern
   (visible focus via global `:focus-visible`, `p-0.5` hit padding, copied/
   failed feedback as polite status text).
4. **Form error pattern:** inline errors under fields (`text-error`, linked by
   `aria-describedby`), plus an error summary region on long forms (scenario
   creation/editing pages, auth) that receives focus on failed submit. One
   pattern, reused.
5. **Empty/loading/error block pattern:** quiet centered empty state inside the
   panel; loading as `role="status"` line; error as status-triple panel with
   Retry when a retry action exists, or a pointer to the owning surface when
   it does not (dashboard Recent Requests copy is the model).
6. **Badges:** only via shared `Badge` (Inter 12px/500). No page-local badge
   typography. Status mapping stays: 2xx success, 4xx warning, 5xx error,
   null outline; method uses `info`; failure uses `warning` (existing
   `statusBadgeVariant` logic — extract once if Batch 1/2 touches both history
   copies in `RequestHistorySection` and `RecentRequestsPanel`).
7. **Inputs:** shared `Input`/`Select` everywhere; numeric fields (priority,
   delay, status) keep text input with validation (current approach) rather
   than spinners that fight the 1–1000/0–30000 ranges.
8. **Dialogs:** keep `Dialog` for ≤1-screen tasks; every dialog gets a labelled
   title, described destructive action, and focus return to the invoker
   (existing `useDialogController` behavior — preserve and test).
9. **Icons:** `lucide-react` only (already the set). Shell hand-drawn inline
   SVGs in `Sidebar` are acceptable legacy; do not churn them in this redesign
   except the label typography fix.
10. **No toast system in this redesign.** Success feedback is in-place
    (navigation to the updated list/page, inline status text). Adding toasts
    is a separate product decision.

---

## 9. Visual design direction

### 9.1 What UI/UX Pro Max suggested, and what was rejected

The skill’s design-system search for “developer tool API dashboard” returned a
generic slate/green system (primary `#0F172A`, accent `#22C55E`, IBM Plex Sans)
with an FAQ-landing pattern. **Rejected:** colors (conflicts with the verified
terracotta/cool-neutral tokens, `DESIGN.md` §3), fonts (conflicts with the
approved Space Grotesk/Inter/JetBrains Mono stack), and the FAQ landing pattern
(ShadowAPI has no support-ticket use case). **Accepted as principles only:**
minimal functional style, subtle 150–250ms transitions, visible focus,
reduced-motion support, dense-but-readable data display, and page-over-modal
for complex editors. Every accepted item already matches `DESIGN.md`; the skill
added evaluation confidence, not new direction.

### 9.2 Direction (unchanged identity, extended consistently)

- **Identity:** terracotta primary, cool-neutral light theme, preserved dark
  theme, Space Grotesk display + Inter interface + JetBrains Mono technical.
- **Typography hierarchy** (already approved; apply everywhere):
  page title 32px/600 Space Grotesk; section/panel headings 18px/600;
  stat values Inter 30px/600 tabular; table headings Inter 12px/600; table
  content Inter 14px/400–500; supporting Inter 13px/400; technical JetBrains
  Mono 12px/400; status badges Inter 12px/500. Uppercase `ACTIVE`/`SWITCH`
  style labels are Inter, never mono. Mono eyebrows in shell/drawers are
  defects to fix (§6.10).
- **Surfaces:** open sections on page background for furniture/readable groups;
  contained `surface` panels (`p-5`, square, hairline) for work areas;
  `surface-elevated` only for header rows and active rows; `surface-inset`
  code wells; no nested bordered cards; status alerts use triples and are not
  cards. Remove `clip-angular` from page blocks (19 files) — keep it only where
  `DESIGN.md` §5 allows (primary button, brand).
- **Color/status:** semantic tokens only. Success/warning/error/info triples
  for badges and alerts. No opacity-mix error styling anywhere. No new colors.
- **Shape/motion:** square page blocks, 6px controls, 8px overlays (existing
  radius tokens). Motion only answers input; `motion-reduce` respected; no
  entrance animation, no hover transforms. No gradients, no decorative shadows
  on page content (`shadow-menu`/`shadow-overlay` only where `DESIGN.md` §5
  already allows).
- **Density:** developer-tool density is fine; do not compress below the
  approved sizes to fit more. Prefer hierarchy and detail-on-demand (route
  detail instead of everything-on-one-page) over smaller text.

### 9.3 Per-page visual targets

- Endpoint detail becomes visually “dashboard-grade”: open header, three
  contained panels (Routes, Access, History), no clipped corners.
- Route detail and scenario creation/editing pages (Batch 2) reuse the same
  panel recipe; JSON body in an inset well visually matches the tester
  response preview.
- Tester: two panels, builder and inspector; response body in the same well
  style as scenario JSON, so edit-view and test-view read as one surface family.

---

## 10. Responsive behavior

- Breakpoints already in use: mobile drawer nav below `lg`; sidebar rail
  collapse at `lg`; dashboard grid at `md`/`xl`/`2xl`; content max-width
  1680px with `px-4 sm:px-6 lg:px-8 2xl:px-10`. Keep all of them.
- Tables scroll sideways inside their panel (`min-w-0` parents,
  `overflow-x-auto`); the page never scrolls horizontally. Route lists may
  use the existing mobile card pattern (`EndpointRoutesSection` already does);
  apply the same choice deliberately per list, not by accident.
- Scenario creation and editing pages (`/scenarios/new`, `/scenarios/[scenarioId]`):
  single column on mobile, condition rows stack
  (source/operator/value full-width), headers editor rows stack; sticky
  Save/Cancel bar only if it does not obscure fields or focus (test with
  keyboard at 375px).
- Tester: builder above inspector on mobile; inspector min-height stable;
  long URLs/paths wrap in mono or scroll inside their well, never push the
  page wide.
- Touch targets: aim ≥36–40px height for row actions on mobile (existing
  shell buttons use `min-h-[36px]`); icon-only copy buttons keep ≥28px visual
  with padding and must pass keyboard focus visibility. Do not shrink below
  current dashboard values in this redesign.
- Verify at 375px, 768px, 1024px, 1440px in light and dark for every batch
  (matches `DESIGN.md` §12 and the skill checklist).

---

## 11. Accessibility considerations

Baseline already strong: skip link, landmarks, labelled icon buttons,
`aria-current` nav state, dialog controller with focus handling, global
`:focus-visible` 2px outline, WCAG AA token pairs (`DESIGN.md` §3.5),
`motion-reduce` transitions. Redesign must not regress any of it. Additions:

1. **Forms:** every field labelled; errors inline and associated
   (`aria-describedby`); long forms (scenario creation/editing pages, auth)
   get an error summary that receives focus on failed submit and links to
   fields.
2. **Overlays:** dialogs/drawers keep labelled titles, Escape/backdrop rules,
   and focus return. Removing scenario drawers removes a whole class of
   focus-trap risk on mobile.
3. **Tables:** header cells keep `scope="col"`; row actions have accessible
   names including the row subject (e.g. “Edit route GET /users”, not “Edit”
   repeated); status is text via Badge, never color alone.
4. **Copy feedback:** `role="status"` polite announcements (dashboard pattern);
   copy buttons keep visible keyboard focus inside panels.
5. **Motion:** all new transitions use `motion-reduce:transition-none` where
   the pattern already does; no continuous animation in the app.
6. **Contrast:** any new pairing (e.g. tester failure panel) must use existing
   verified triples; check dark independently, never infer from light.
7. **Keyboard:** sidebar rail tooltips appear on focus as well as hover
   (already implemented); scenario condition rows must be fully operable by
   keyboard (add/remove buttons are native buttons — keep them native).
8. **Headings:** one `h1` per page (`.type-page-title`), panel headings `h2`
   (`.type-section-title`), sub-sections `h3` (`.type-card-title`). Endpoint
   detail currently mixes `font-display` sizes; normalize in Batch 1.

---

## 12. Testing requirements

Every batch (Batch 1–5, §13) must include:

- Relevant component and page tests for the changed surfaces.
- Frontend typecheck.
- Production build when routing or build configuration changes.
- `git diff --check`.
- Light and dark theme verification.
- Desktop and mobile verification.
- Keyboard and visible-focus verification.

Do not claim visual verification unless it was actually performed. Record what
was actually checked in the batch report, including viewports and themes.
Existing test files are the safety net; extend, do not replace, assertions
when markup changes.

Batch-specific test obligations:

- **Batch 1 (endpoint detail workspace):** first resolve or explicitly
  quarantine the two known pre-existing failures in
  `endpoints/[endpointId]/page.test.tsx`; update selectors only where
  classes/structure legitimately changed; add assertions for: header actions,
  Routes/Access/History panel regions, error triple classes, retry wiring,
  route row actions, mobile card list presence, and shared endpoint component
  behavior. Expose existing history filters only if existing backend and
  frontend API client support is verified; test the filters only in that case.
- **Batch 2 (route detail and scenario editor):** port drawer behavior tests
  (`ConditionalScenarioDrawer`, `DefaultScenarioDrawer` suites) to page-level
  tests for both `/scenarios/new` and `/scenarios/[scenarioId]`: create and
  edit conditional (conditions, priority, response), edit default (response
  only, no conditions/priority fields), condition add/remove, validation
  messages for priority/delay/status/header/body limits, delete protection
  for the default scenario, Save returns to route detail, explicit Cancel
  returns to route detail, and browser back behavior where testable. Retire
  the old scenario drawers only after this parity is verified. Tester
  deep-link params are covered in Batch 3 tests.
- **Batch 3 (Request Tester workbench):** builder validation, deep-link
  preselect (endpoint/route), send/abort/stale-response (existing
  protections), inspector states for success, HTTP error, timeout, and
  connection reset; stable layout assertions where feasible.
- **Batch 4 (authentication and shell polish):** auth submit, accessible
  error summary and focus behavior; sidebar collapsed tooltips (hover +
  focus), mobile navigation open/close and focus return, project switcher,
  and user menu. Record the actual visual verification performed.
- **Batch 5 (landing page):** production build (routing/build surface
  changes), signed-in navigation behavior to Dashboard, light/dark and
  desktop/mobile visual verification as actually performed.
- **All batches:** no behavior change to data fetching, abort/generation
  guards, quota/history recording, failure simulation, or API client
  contracts. Any batch that needs such a change stops and asks for approval
  first (see boundaries in §4 and §13).

## 13. Implementation sequence (five approved batches)

Ordered by dependency and risk. Each batch ends with a review checkpoint; do
not start the next batch until the previous batch passes §12 and any visual
verification claimed for it was actually performed.

Foundations are not a standalone batch. Apply the approved foundations during
the relevant page batch, wherever that batch touches the surface:

- Approved `.type-*` typography utilities.
- Semantic status color triples (foreground/background/border).
- Approved surface hierarchy (open furniture, contained work panels,
  elevated header/active rows, inset code wells).
- Square page and panel geometry.
- Consistent spacing (24px page groups, 20px panel padding) and table
  conventions (`px-3` cells, dividers, hover, internal sideways scroll).
- Remove inappropriate `clip-angular` outside approved brand/button contexts.

Do not introduce new design tokens or dependencies in any batch.

### Batch 1 — Endpoint detail workspace

- Endpoint detail redesign per §6.5: open header with hairline, then
  contained Routes, Access, and History panels.
- Shared endpoint components extracted or aligned only where the endpoint
  workspace requires them; registry typography/table alignment (§6.4) is
  included here as endpoint-surface foundations work.
- Apply shared typography, surface, spacing, and semantic status conventions
  wherever relevant on these surfaces.
- Existing history filters may be exposed only if existing backend and
  frontend API client support is verified. If verification fails, do not add
  filters or change the API contract; raise the gap for approval.
- Fix or explicitly quarantine the two pre-existing endpoint-detail test
  failures before claiming this batch green (see §12).

### Batch 2 — Route detail and scenario editor

- New route detail page
  (`/endpoints/[endpointId]/routes/[routeId]`): route information and
  scenarios ordered by evaluation priority (§6.6).
- Dedicated scenario creation page
  (`/endpoints/[endpointId]/routes/[routeId]/scenarios/new`) and scenario
  editing page
  (`/endpoints/[endpointId]/routes/[routeId]/scenarios/[scenarioId]`), per §7.
  No dialog or drawer for either operation.
- Shared response-fields component (`ScenarioResponseFields`):
  default = response configuration only; conditional = response
  configuration, conditions, and priority. Default scenarios cannot be
  deleted. Preserve all existing backend validation and behavior.
- Save returns to route detail. Preserve browser back navigation and provide
  explicit Cancel navigation to route detail.
- Migrate existing drawer behavior without losing functionality. Retire the
  old scenario drawers after behavior parity is verified (§12).
- “Test route” deep links from route/scenario rows to `/tester`.

### Batch 3 — Request Tester workbench

- Two-panel desktop layout (builder + stable response inspector) and
  responsive mobile layout per §6.8.
- Stable response inspector across empty, loading, success, and failure
  states; clear failure presentation.
- Endpoint/route preselection through deep links.
- Failure presentation and history navigation (“View in history”).

### Batch 4 — Authentication and shell polish

- Sign-in and sign-up visual redesign per §6.2: approved typography, shared
  controls, form validation, and accessible error summaries with focus moved
  to the summary on failed submit.
- Shared shell typography and remaining approved design-system corrections
  (§6.10): replace mono eyebrow labels, replace opacity-mix error styling
  (including the `AppShell` session-error screen) with semantic triples.
- Visual verification of sidebar, mobile navigation, project switcher, and
  user menu, in light and dark themes at desktop and mobile sizes. Record
  only verification actually performed.
- No Google OAuth UI until end-to-end integration is verified.

### Batch 5 — Landing page

- Replace the placeholder home page (`/`) per §6.1.
- Use existing design tokens and fonts only. No new dependencies and no new
  assets beyond in-code SVG/CSS visuals.
- Preserve appropriate signed-in navigation behavior (offer Dashboard to
  signed-in users; decide and test the exact behavior in this batch).

Dashboard and Settings remain protected from structural redesign in all
batches.

Explicitly out of scope for all batches, unless approved first:

- Backend changes and API contract changes.
- Unrelated refactoring.
- New dependencies (including code editors and toast/animation libraries)
  and new design tokens.
- New top-level routes beyond the nested route/scenario pages in Batch 2.
- A global request-history page.
- Changes to existing authentication/authorization behavior, request abort
  and stale-response protections, or quota, request-history, and
  failure-simulation behavior.
- Moving API keys or CORS away from endpoint scope.
- Presenting `path_param` matching as functional.
- Google OAuth UI before end-to-end verification.
- Staging or committing without instruction.

---

## Appendix — evidence index

- Routes: `apps/web/src/app/**/page.tsx` (8 pages + settings).
- Legacy shape: `clip-angular` in 19 files; definitions at
  `apps/web/src/app/globals.css` lines 263–296.
- Endpoint detail legacy structure: `apps/web/src/app/(app)/endpoints/[endpointId]/page.tsx`
  lines 334–516 (sections at 382, 388, 397, 416, 435, 441, 462).
- Scenario complexity: `ConditionalScenarioDrawer.tsx` (939 lines; conditions
  section line 602; JSON textarea line 839), `DefaultScenarioDrawer.tsx`
  (669 lines; textarea line 645). Drawer sizes: `ui/Drawer.tsx` lines 25–29.
- Mono eyebrow defects: `shell/Sidebar.tsx` (“Active Project” label),
  `shell/MobileNav.tsx` (same), `ui/Drawer.tsx` line 87.
- History filters supported by backend, absent in UI: `PRODUCT_BRIEF.md` §4.8;
  UI: `components/endpoints/RequestHistorySection.tsx`.
- Placeholder home: `apps/web/src/app/page.tsx` (8 lines, inline styles).
- Auth without Google UI: `sign-in/page.tsx`, `sign-up/page.tsx` (no
  `signIn.social`); roadmap pending item in `ROADMAP.md` Phase 2.
- Approved scenario hierarchy (planned, §4/§7):
  `/endpoints/[endpointId]/routes/[routeId]/scenarios/new` and
  `/endpoints/[endpointId]/routes/[routeId]/scenarios/[scenarioId]`; after
  saving, return to route detail. Default = response only and non-deletable;
  conditional = response, conditions, and priority.
- Reference implementations to preserve: dashboard panels, `settings/page.tsx`,
  `ui/Badge.tsx`/`ui/Button.tsx` token adoption, `DESIGN.md` §§3–5, 12.
