# ShadowAPI — Design System

Status: authoritative specification. `apps/web/src/app/globals.css` is the
only implementation. If this document and the code disagree, the code values
below are the ones that must ship; fix whichever side is wrong in the same
change.

Last reconciled: 2026-12-12. This revision replaced the warm beige light
theme with a refined cool-neutral light palette, corrected the dark theme
table to the values the code already used, and added the token layers
(required by the approved design direction) for inset/hover surfaces,
status background pairs, destructive fills, focus, radius, and shadows.

## 1. Design philosophy

ShadowAPI should feel like a modern, reliable developer tool:

- Technical precision.
- Reliability and control.
- Simplicity without looking generic.

Grounding: ShadowAPI sends a request through mock endpoints, routes, and
failure simulations, then shows what came back. The interface is a quiet
test bench for that journey. The one distinctive gesture — the cut-corner
("angular clip") shape on the primary action and the brand mark — stays.
Everything around it stays calm, square-cornered, and separated by spacing
and hairlines rather than by stacked boxes.

Rules that follow from this:

- Content sits on the page background. A bordered container appears only
  when content must be separated as one unit, grouped as a repeatable set,
  or shown as code.
- Never a card inside a card.
- Hierarchy comes from contrast, spacing, and type size — not from border
  weight.
- No gradients, no decorative motion in the authenticated app, no shadows
  on page content.

## 2. Brand identity

- Name: ShadowAPI.
- Visual direction: minimal, technical, restrained. Distinctive through
  the cut-corner primary action, the terracotta accent, and the hexagon
  brand mark — not through decoration.
- Accent: terracotta. Dark theme `#D97757` (hover `#C66A4B`). Light theme
  fill `#A94F30` (hover `#8F4527`) with `#FFFFFF` text; `#A94F30` is also
  the light-mode text accent. See section 3.5 for why `#D97757` must not be
  used as text on light surfaces.
- Default theme: the user's system preference (`system`), persisted. Dark
  and light are both first-class.

## 3. Color system

### 3.1 Token names

Defined in `globals.css` as `--shadowapi-*` custom properties, switched by
the `dark` class on `<html>`, and exposed to Tailwind v4 through
`@theme inline` (so classes like `bg-surface-inset`, `text-accent`,
`bg-success-bg`, `shadow-menu`, `rounded-control` exist).

| Role | CSS variable | Tailwind token |
|---|---|---|
| Page background | `--shadowapi-bg` | `background` |
| Primary surface | `--shadowapi-surface` | `surface` |
| Raised row/header layer | `--shadowapi-elevated` | `surface-elevated` |
| Code inset ("well") | `--shadowapi-inset` | `surface-inset` |
| Interactive hover surface | `--shadowapi-hover` | `surface-hover` |
| Subtle row hover surface | `--shadowapi-hover-subtle` | `surface-hover-subtle` |
| Hairline border | `--shadowapi-border` | `border` |
| Strong border (controls only) | `--shadowapi-border-strong` | `border-strong` |
| Primary text | `--shadowapi-text` | `foreground` |
| Muted text | `--shadowapi-text-muted` | `muted-foreground` |
| Brand fill | `--shadowapi-primary` | `primary` |
| Brand fill hover | `--shadowapi-primary-hover` | `primary-hover` |
| Text on brand fill | `--shadowapi-primary-foreground` | `primary-foreground` |
| Text accent (links, active nav) | `--shadowapi-accent-text` | `accent` |
| Success / warning / error / info | `--shadowapi-{success,warning,error,info}` | same names |
| Status subtle backgrounds | `--shadowapi-*-bg` | `*-bg` |
| Status subtle borders | `--shadowapi-*-border` | `*-border` |
| Destructive fill/text, bg, border | `--shadowapi-destructive{,-bg,-border}` | `destructive{,-bg,-border}` |
| Focus indicator | `--shadowapi-focus` | `focus` |
| Modal backdrop | `--shadowapi-overlay` | `overlay` |

Role notes:

- `surface-elevated` keeps its historical name so existing components keep
  working. In light theme it is now a pale layer slightly raised from the
  page (`#F4F6F5`), under `surface` (white). It is for table headers and
  quiet raised rows — not a well and not a card-within-a-card.
- `surface-inset` is the only "well": code, JSON, and response bodies. In
  light theme it is the palest layer (`#F7FAF9`); in dark theme it is the
  page background (`#050706`), so code reads as cut into the page.
- `border-strong` is only for functional controls (inputs, selects, toggle
  tracks) and focus-adjacent outlines. Decorative structure always uses the
  hairline `border`.

### 3.2 Light theme

| Token | Value | Previous value |
|---|---|---|
| Background | `#EEF1EF` | `#EDEBE7` (warm beige) |
| Surface | `#FFFFFF` | `#FFFFFF` |
| Elevated | `#F4F6F5` | `#F1EFEB` |
| Inset | `#F7FAF9` | — (was `bg-background`) |
| Hover | `#E6EBE8` | — |
| Hover subtle (interactive rows) | `#F5F7F6` | — |
| Border (hairline) | `#DCE3DF` | `#D8D2C7` |
| Border strong | `rgba(16,24,23,0.52)` | `rgba(38,32,26,0.42)` |
| Text | `#101817` | `#26201A` |
| Muted text | `#556561` | `#5C554B` |
| Primary (fill) | `#A94F30` | `#C25E3C` |
| Primary hover (fill) | `#8F4527` | `#A94F30` |
| Primary foreground | `#FFFFFF` | page bg color reused |
| Accent text | `#A94F30` | `#C25E3C` |
| Success | `#047857` on `#E6F6F0`, border `#A7D8C6` | `#2F7A63` (fg only) |
| Warning | `#9A5B00` on `#FEF4DF`, border `#D9BE8A` | `#B45309` (fg only) |
| Error | `#B91C1C` on `#FDECEC`, border `#E5A3A3` | `#DC2626` (fg only) |
| Info | `#1D4ED8` on `#EBF2FE`, border `#A9C6F5` | `#2563EB` (fg only) |
| Destructive | `#B91C1C` on `#FDECEC`, border `#E5A3A3` | hard-coded red classes |
| Focus | `#A94F30` | primary |
| Overlay | `rgba(5,7,6,0.45)` | `bg-background/80` |
| Shadow overlay / menu | `0 24px 64px rgba(5,7,6,0.28)` / `0 12px 32px rgba(5,7,6,0.18)` | `shadow-2xl` |

### 3.3 Dark theme

Values preserved from the running application. Only new layers (inset,
hover, status pairs, destructive, focus, overlay, shadows) were added; no
existing dark value changed.

| Token | Value |
|---|---|
| Background | `#050706` |
| Surface | `#0A0E0C` |
| Elevated | `#101513` |
| Inset | `#050706` |
| Hover | `#18201D` |
| Hover subtle (interactive rows) | `#0E1311` |
| Border (hairline) | `#18201D` |
| Border strong | `rgba(233,239,236,0.40)` (was `0.28`) |
| Text | `#E9EFEC` |
| Muted text | `#98A6A0` |
| Primary (fill) | `#D97757` |
| Primary hover (fill) | `#C66A4B` |
| Primary foreground | `#050706` |
| Accent text | `#D97757` |
| Success | `#55B89A` on `#0D2B22`, border `#1F5C47` |
| Warning | `#FBBF24` on `#2B210B`, border `#6B5310` |
| Error | `#F87171` on `#2D1215`, border `#7F2D33` |
| Info | `#60A5FA` on `#102338`, border `#1E4A75` |
| Destructive | `#F87171` on `#2D1215`, border `#7F2D33` |
| Focus | `#D97757` |
| Overlay | `rgba(5,7,6,0.72)` |
| Shadow overlay / menu | `0 24px 64px rgba(0,0,0,0.55)` / `0 12px 32px rgba(0,0,0,0.45)` |

The one intentional dark change is `border-strong` alpha `0.28 → 0.40`.
At `0.28` it blended to about `2.26:1` against the surface, below the 3:1
floor for functional boundaries. At `0.40` it is about `3.42:1`. The
hairline `border` is unchanged.

### 3.4 Semantic status usage

- Success: `2xx` responses, admitted requests, saved configurations,
  passed checks.
- Warning: `4xx` responses, `429` quota exhaustion, artificial delays,
  the `path_param` runtime-deferred notice.
- Error/destructive: `5xx` responses, `http_error` / `timeout` (`504`) /
  `connection_reset` simulations, validation errors, delete and revoke
  actions.
- Info: `3xx` redirects, HTTP method tags, neutral callouts, in-progress
  states.

Always render status as the foreground/background/border triple
(`text-{status}`, `bg-{status}-bg`, `border-{status}-border`). The border
is a fixed token, never an opacity mix, so the badge looks the same on
every surface. Status borders are decorative edges; text contrast comes
from the foreground/background pair.

Error and destructive are one semantic group and share the same colors in
both themes: light `#B91C1C` on `#FDECEC` with border `#E5A3A3`; dark
`#F87171` on `#2D1215` with border `#7F2D33`. A destructive action button
and an error status badge therefore look identical by color; the label
carries the meaning, and they appear in different roles (action vs.
status).

### 3.5 Contrast (verified 2026-12-12, WCAG relative luminance)

Normal text needs 4.5:1, large text 3:1, functional boundaries 3:1.

Light theme:

- Text `#101817`: 15.85:1 on background, 18.02:1 on surface, 17.16:1 on
  inset, 14.95:1 on hover.
- Muted `#556561`: 5.40:1 on background, 6.14:1 on surface, 5.85:1 on
  inset, 5.66:1 on elevated, 5.09:1 on hover.
- Primary foreground `#FFFFFF` on fill `#A94F30`: 5.46:1; on hover fill
  `#8F4527`: 6.89:1.
- Accent text `#A94F30`: 5.46:1 on surface, 4.80:1 on background.
- Status pairs: success 4.91:1, warning 4.97:1, error 5.66:1, info 5.96:1.
  On plain surface: 5.48:1 / 5.43:1 / 6.47:1 / 6.70:1.
- Focus `#A94F30` on background: 4.80:1 (non-text, needs 3:1).
- Strong border: blended `rgba(16,24,23,0.52)` is about 3.64:1 on white
  and 3.53:1 on the page background (needs 3:1).
- Hairline `#DCE3DF` on white is 1.30:1. This is correct: decorative
  dividers do not need 3:1 where surface contrast already defines the
  region.

Dark theme:

- Text `#E9EFEC`: 17.34:1 on background.
- Muted `#98A6A0`: 7.98:1 on inset, 7.68:1 on surface, 7.29:1 on elevated,
  6.57:1 on hover.
- Primary foreground `#050706` on `#D97757`: 6.47:1; on hover `#C66A4B`:
  5.35:1.
- Accent text `#D97757`: 6.22:1 on surface, 5.91:1 on elevated.
- Status pairs: success 6.28:1, warning 9.49:1, error 6.28:1, info
  6.26:1.
- Strong border: blended `rgba(233,239,236,0.40)` on surface is about
  3.42:1.

Rejected alternatives, measured: `#D97757` as text on white is 3.12:1 —
below 4.5:1 for normal text, so light theme darkens the terracotta for
fills and text. Dark text (`#101817`) on the light fill `#A94F30` is
3.30:1, so light theme uses white on the fill instead. The old light
accent `#C25E3C` on white was 4.23:1 — also below 4.5:1.

### 3.6 Disagreements this revision fixed

1. Documented dark palette (`#090D10` / `#11191C` / `#192326` / `#263735`)
   did not match the code (`#050706` / `#0A0E0C` / `#101513` / `#18201D`).
   The code values were correct and are now documented.
2. Documented light accent `#087F69` did not match the code (`#C25E3C`).
   Both are retired; light accent is now the darkened terracotta above,
   which keeps the brand identity the application actually ships.
3. The warm beige light ramp in code (`#EDEBE7` etc.) contradicted the
   documented cool-neutral direction and read heavy. Retired.
4. Documented status pairs existed only in the document; the code had
   single foreground tokens and components faked backgrounds with opacity.
   Pairs are now real tokens in both themes.
5. The document required AA contrast and 3:1 functional boundaries; two
   code values failed: old light accent text (4.23:1) and dark strong
   border (2.26:1 blended). Both fixed.
6. Documented "dark is the default theme" while the provider defaults to
   `system`. Document corrected: system is the default, persisted.
7. Documented fonts matched the code (Space Grotesk / Inter / JetBrains
   Mono), but the code applied the display font to every heading. Roles
   are now defined below; component adoption follows in page work.
8. The document listed `shadcn/ui` as "planned, not initialized". It is
   still not initialized. Components remain hand-built on native elements
   (`<dialog>`, `<button>`, `<input>`). No change.

## 4. Typography

Loaded in `layout.tsx` via `next/font/google` and bound to CSS variables
(`--font-display`, `--font-sans`, `--font-mono`).

| Role | Font | Size / line-height | Weight | Use |
|---|---|---|---|---|
| Page title | Space Grotesk | 32 / 38px | 600 | One per page |
| Section / panel heading | Space Grotesk | 18 / 24px | 600 | Section headings; panel headings inside work-area panels |
| Card title | Inter | 14 / 20px | 600 | Subordinate titles, such as empty-state headings |
| Statistic value | Inter | 30px | 600 | Dashboard overview values |
| Body | Inter | 14 / 21px | 400 | Default text, forms, descriptions |
| Supporting | Inter | 13 / 22px | 400 | Muted secondary text |
| Technical label | Inter | 12 / 16px | 500 | Field group labels and muted counts. Table headings use Inter at 600 (dashboard treatment; the utility itself stays 500) |
| Table heading | Inter | 12 / 16px | 600 | Table column headings. Inter, never JetBrains Mono |
| Table content | Inter | 14px | 400–500 | Main table cells; first column 500 |
| Technical information | JetBrains Mono | 12 / 16px | 400 | URLs, IDs, methods, paths, durations, timestamps, JSON |
| Status badge | Inter | 12px | 500 | Shared `Badge` base (`font-sans text-xs font-medium`). Badges are status, not technical information |

Rules:

- Space Grotesk is for the page title, section/panel headings, and the
  brand wordmark. Do not put the display font on card titles or body text.
- Mono means technical information: code and data values such as URLs,
  IDs, methods, paths, durations, and timestamps. Do not use mono for
  status badges, prose, or general labels. Table headings and field
  labels are Inter, sentence case, muted; they never use JetBrains Mono.
- The words `ACTIVE` and `SWITCH` in the Recent Projects panel are the
  one documented uppercase exception: the active project must be named
  in words, not shown by color alone.
- No all-caps eyebrow labels above headings. The topbar breadcrumb already
  names the section and project.
- No number chips (`01`, `02`…) unless the content is a real sequence.
- Keep prose under about 80 characters per line; body line-height 1.5.
- Utility classes `.type-page-title` … `.type-code` in `globals.css`
  implement this scale. Pages adopt them during page redesign; until then
  existing inline classes remain and are superseded page by page.

## 5. Surfaces, containers, and shape

- Open page section: the page header and simple grouped content sit
  directly on `background`, separated by space and a hairline. Use this
  when content is page furniture (title, actions) or a short group the
  user reads rather than works in.
- Contained work-area panel: one bordered `surface` area (20px padding,
  square corners, no shadow) for one unit of work the user acts in, such
  as a list with its actions or a table with its heading. The panel
  heading sits inside the panel. Use a panel when separate groups would
  otherwise blend together on the page background.
- Compact statistic card: one bordered `surface` card (20px padding,
  square corners, no shadow) per summary value, laid out in a responsive
  row (1 column on mobile, 2 when space permits, 3 at desktop widths).
  The section heading and any scope label sit outside the cards, on the
  page. Card height follows its content; do not stretch cards to fill a
  row.
- Card: only for a repeatable set (rows of items) or one visual object
  (code block). One hairline border, `surface` background. Never nested.
- Internal table and row surfaces: inside a panel or card, separate rows
  and headers with fill changes and hairline dividers only —
  `surface-elevated` for a table header row or the active row,
  `surface-hover-subtle` only when the row itself is clickable or
  navigable (data rows with individual action controls and static
  information rows stay calm at rest without full-row hover). Never put a second bordered `surface`
  box inside the first (no card inside a card). A status alert using the
  status triple (for example `error-border`/`error-bg`) inside a card is
  an alert, not a nested card.
- Table: sits inside its work-area panel when it is a work area, or
  directly on the page otherwise. Header row uses the `surface-elevated`
  fill and technical-label style, hairline row dividers, and
  `surface-hover-subtle` only on rows that are themselves interactive. Wide tables scroll sideways inside their container on
  narrow screens; the page itself never scrolls sideways.
- Code inset: `surface-inset` fill, hairline border, mono text. The only
  well in the system.
- Border strength: hairline for structure; strong only for inputs,
  selects, and toggle tracks.
- Radius (implemented as tokens `--radius-control: 6px`,
  `--radius-overlay: 8px`): page blocks and tables square; controls and
  menus 6px; dialogs/drawers 8px; avatars and status dots full. The
  angular clip (`clip-angular*`) is reserved for the primary button and
  brand contexts. Existing `rounded-lg/xl` menu usage migrates to these
  tokens during page work.
- Shadow: none on page content. Menus use `shadow-menu`; dialogs and
  drawers use `shadow-overlay`. Backdrop uses the `overlay` token.
- Hover: background change only (`surface-hover`), never border color.
- Focus: one indicator everywhere — 2px outline in the `focus` token,
  2px offset (`:focus-visible` in `globals.css`). No per-component
  exceptions.
- Danger zone: error-tinted band without a full frame. Heading and text on
  the page, destructive button at right, one hairline above.

## 6. Spacing

One scale. Values are Tailwind spacing units (1 unit = 4px).

- Page sections: 32px apart (`space-y-8`); the dashboard uses 24px
  (`space-y-6`) between its groups.
- Section heading to its content: 16px.
- Card/panel padding: 20px (`p-5`).
- Form fields: 16px apart; label to control: 6px.
- Table cells: 16px horizontal, 12px vertical.
- Shell (sidebar 260/72px, topbar 64px, content max-width 1680px with
  `px-4 sm:px-6 lg:px-8 2xl:px-10`): unchanged.

## 7. Motion

- Motion answers a user action only (open, expand, confirm). No entrance
  animations per section, no hover transforms on cards.
- Respect `prefers-reduced-motion`: disable non-essential transitions.
- No continuous animation inside the authenticated app. The landing-page
  API Flow visual (CSS/SVG, particles along paths) remains a landing-page
  concern, deferred to its presentation phase.

## 8. Shared components

Existing shared components in `apps/web/src/components/ui/` (`Button`,
`Input`, `Select`, `Badge`, `Dialog`, `Drawer`) keep their APIs and
behavior. Token adoption happens in the component-fix step of the approved
plan, not in the token step:

- `Button` destructive variant moves from hard-coded red classes to the
  `destructive` tokens.
- `Badge` uses the status foreground/background/border triples
  (`text-success`, `bg-success-bg`, `border-success-border`, and the same
  pattern for warning, error, and info), not opacity mixes. The `default`
  and `outline` variants use the hairline `border` token.
- `Dialog`/`Drawer` move to `surface`, `overlay` backdrop, overlay shadow,
  and the radius tokens.
- `Input`/`Select` keep strong borders and error states on the new tokens.

Do not redesign: `ThemeProvider`, the pre-paint theme script, the dialog
controller hook, sidebar collapse, project switching, auth flows, and all
data fetching.

## 9. Theme behavior

- Preference: `light | dark | system`, stored in `localStorage` under
  `shadowapi.theme`. Default `system`.
- The pre-paint script in `layout.tsx` applies the `dark` class before
  first paint; `ThemeProvider` syncs state after mount and follows system
  changes while preference is `system`.
- Tailwind `dark:` variant is class-based via
  `@custom-variant dark (&:where(.dark, .dark *))`.
- There is no Tailwind config file. Tailwind v4 is configured in CSS
  (`@theme inline` in `globals.css`, PostCSS via `@tailwindcss/postcss`).

## 10. Accessibility

- WCAG AA: 4.5:1 normal text, 3:1 large text and functional boundaries.
  Decorative hairlines are exempt where surface contrast defines the
  region. Verified pairs are in section 3.5.
- Visible focus everywhere (section 5).
- Semantic landmarks, accessible names for icon buttons, labelled forms
  with described errors, keyboard-operable menus and dialogs, skip link.
- `prefers-reduced-motion` respected.

## 11. Technical constraints

- Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS v4
  (`@tailwindcss/postcss`, CSS-first tokens).
- `lucide-react` is the icon set. No additional icon, animation, or 3D
  libraries.
- Colors go through semantic tokens. No hard-coded hex in components
  (known remaining exceptions are listed in the milestone report and are
  removed during component/page work).
- The landing page is designed later (Phase 7 portfolio stage). Core app
  pages come first. Do not present deferred backend capabilities (such as
  runtime `path_param` condition matching) as functioning UI features.

## 12. Page pattern (applies as pages are redesigned)

```
[Page title                    ] [Primary action]
[One-line description          ]
---------------------------------  hairline
Section heading (quiet, small)
...content directly on page background...
---------------------------------  hairline
Next section
```

The diagram below shows the open-section pattern. Work-area panels and
compact statistic cards follow section 5 and sit inside this pattern
without changing it.

Dashboard, Endpoints, endpoint detail, Request Tester, and Settings all
follow this pattern, in this order of work: tokens → shared components →
Dashboard → Endpoints → Request Tester → Settings → shell polish →
sign-in/sign-up. Verify each step in light and dark, desktop and mobile:
build, typecheck, affected tests, focus visibility, no horizontal overflow.
