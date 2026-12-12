# ShadowAPI — Design System

## 1. Design Philosophy

ShadowAPI should feel like a modern, reliable developer tool.

The visual identity should communicate:
- Technical precision.
- Reliability and control.
- Modern engineering.
- Simplicity without looking generic.

The design should be visually distinctive without sacrificing usability.

## 2. Brand Identity

- Brand name: ShadowAPI
- Visual direction: Minimal futuristic.
- Primary accent: Warm terracotta (`#D97757`, hover `#C66A4B`).
- Signature visual: API Flow.
- Default theme: Dark.
- Supported themes: Dark and Light.

## 3. Color System

### Dark Theme (Default)

| Token | Value |
|---|---|
| Background | `#090D10` |
| Surface | `#11191C` |
| Elevated Surface | `#192326` |
| Primary Text | `#F4F8F7` |
| Secondary Text | `#9AAEAA` |
| Accent | `#D97757` |
| Accent Hover | `#C66A4B` |
| Border | `#263735` |

### Light Theme

| Token | Value |
|---|---|
| Background | `#F7F9F8` |
| Surface | `#FFFFFF` |
| Elevated Surface | `#EDF3F1` |
| Primary Text | `#101817` |
| Secondary Text | `#556561` |
| Accent | `#087F69` |
| Border | `#DFE8E4` |

### Semantic Status Tokens

Semantic status tokens communicate HTTP outcomes, failure simulations, validation feedback, and system notifications while meeting WCAG AA (`>= 4.5:1`) contrast against both theme surfaces and subtle badge/alert backgrounds.

#### Dark Theme Status Tokens

| Token | Foreground | Subtle Background | Typical Usage |
|---|---|---|---|
| Success | `#34D399` | `#0D2B22` | `2xx` HTTP responses, admitted requests, saved configs, passed checks |
| Warning | `#FBBF24` | `#2B210B` | `4xx` responses, `429` quota exhaustion, artificial response delays, `path_param` runtime-deferred notice |
| Error / Destructive | `#F87171` | `#2D1215` | `5xx` responses, `http_error` / `timeout` (`504`) / `connection_reset` simulations, validation errors, delete/revoke actions |
| Info | `#60A5FA` | `#102338` | `3xx` redirects, HTTP method tags, neutral status callouts, in-progress states |

#### Light Theme Status Tokens

| Token | Foreground | Subtle Background | Typical Usage |
|---|---|---|---|
| Success | `#047857` | `#E6F6F0` | `2xx` HTTP responses, admitted requests, saved configs, passed checks |
| Warning | `#9A5B00` | `#FEF4DF` | `4xx` responses, `429` quota exhaustion, artificial response delays, `path_param` runtime-deferred notice |
| Error / Destructive | `#B91C1C` | `#FDECEC` | `5xx` responses, `http_error` / `timeout` (`504`) / `connection_reset` simulations, validation errors, delete/revoke actions |
| Info | `#1D4ED8` | `#EBF2FE` | `3xx` redirects, HTTP method tags, neutral status callouts, in-progress states |

### Token Implementation Rules

- Colors must be implemented through semantic CSS custom properties and Tailwind CSS v4 `@theme` tokens (in `apps/web/src/app/globals.css`) rather than hardcoded hex values throughout components.
- Text and semantic status foreground/background combinations must maintain WCAG AA contrast (`>= 4.5:1` for normal text, `>= 3:1` for large text).
- **Terracotta Accent Contrast:** Dark Theme Accent (`#D97757`) achieves `6.25:1` on `#090D10` and `5.70:1` on `#11191C` (`#090D10` text on `#D97757` is `6.25:1`, and `5.17:1` on `#C66A4B` hover). On Light Theme surfaces (`#FFFFFF` / `#F7F9F8` / `#EDF3F1`), `#D97757` is `<= 3.12:1` and must not be used for normal-sized text on light backgrounds; keep `#087F69` for light-mode text accents (not directly on `#EDF3F1`, where it is `4.40:1`) or place `#101817` dark text on `#D97757` surfaces.
- **Functional UI Boundaries vs. Decorative Borders:** Functional UI boundaries required to identify interactive controls (such as input borders, checkboxes, toggle tracks, and focus indicators) must meet at least `3:1` non-text contrast against adjacent colors. Purely decorative dividers, card hairlines, and structural separators where content/surface contrast already defines the region do not universally require `3:1` contrast.

## 4. Typography

- Display: `Space Grotesk`
- Body: `Inter`
- Monospace: `JetBrains Mono`

Usage:
- Display: Hero headings and major section titles.
- Body: Navigation, descriptions, forms, and dashboard content.
- Monospace: Endpoint URLs, HTTP methods, headers, status codes, and JSON responses.

Implementation & Readability:
- Load via `next/font/google` in `apps/web/src/app/layout.tsx` and bind to CSS variables consumed by Tailwind v4 typography tokens.
- Typography must remain readable at mobile sizes without horizontal clipping.

## 5. Visual Direction

### API Flow

ShadowAPI's signature visual represents an API request moving through a system.

Visual elements:
- Connected geometric nodes.
- Subtle animated connection lines.
- Small moving request particles.
- Translucent request and response panels.
- Layered depth and perspective.
- Warm terracotta lighting and restrained depth.

Technical implementation:
- Implement initially using **CSS (transforms, perspective, opacity, transitions) and SVG (paths, nodes, particles)**.
- Preserve the intended depth, perspective, layered objects, animated connections, and moving request particles without installing external 3D or animation libraries.
- Real 3D rendering may be evaluated later only if future design iterations demonstrate a clear need.

The visual should communicate API behavior rather than resemble a generic technology background. Avoid excessive decoration and complicated network diagrams.

## 6. Theme Support

Both themes must receive intentional design treatment.

Requirements:
- Dark theme is the default.
- Users can switch between Light and Dark themes.
- Theme preference persists across visits (using SSR/hydration-safe persistence, such as `localStorage` paired with a pre-hydration theme script or cookie, to prevent flash of incorrect theme).
- All major components support both themes.
- The API Flow CSS/SVG visual adapts its surfaces, strokes, and lighting to the selected theme.
- Text and interactive elements maintain WCAG AA contrast in both themes.

## 7. Motion and Animation

Use animation purposefully.

Approved directions:
- Subtle floating objects and layered CSS perspective shifts.
- Request particles moving along SVG paths through the API Flow visual.
- Scroll-triggered section reveals.
- Smooth hover interactions.
- Theme transition effects.
- Subtle interface feedback.

Requirements:
- Respect `prefers-reduced-motion` (disable continuous particle/floating motion and fall back to static state transitions).
- Avoid unnecessary continuous animations, especially inside the dashboard.
- Keep mobile performance in mind.
- Avoid delaying access to important content.

## 8. Component Language

Shared visual language:
- Moderately rounded corners.
- Thin, subtle borders.
- Restrained shadows.
- Consistent spacing.
- Clear typography hierarchy.
- Warm terracotta accents (`#D97757`, hover `#C66A4B`) for primary actions and active navigation/focus states.
- Semantic status tokens for HTTP status badges, failure simulation tags, inline validation errors, and toast/banner notifications.

Reusable components should include:
- Buttons.
- Navigation.
- Cards and panels.
- Inputs and dropdowns.
- Modals.
- Notifications.
- Status indicators (HTTP status codes, enabled/disabled states, failure simulation modes).
- Code and JSON viewers.

## 9. Landing Page

The landing page should be expressive and product-focused.

Proposed sections:
1. Navigation.
2. Hero with API Flow visual.
3. Interactive product demonstration.
4. How ShadowAPI works.
5. Failure simulation capabilities.
6. Request history demonstration.
7. Final call to action.
8. Footer.

The product demonstration should be a major visual focus.

### Sequencing
- The landing page may be designed and explored now as part of the design system.
- **Implementation priority:** Core application functionality—specifically the authenticated dashboard, endpoint/route/scenario management UI, **Request Tester UI (Stage 2)**, and **request history dashboard views** (Phase 4)—takes priority first.
- Full landing page implementation belongs to the **Phase 7 portfolio presentation stage**, after essential application functionality is complete.

## 10. Dashboard

The dashboard should prioritize functionality and clarity over decorative motion.

Requirements:
- Clear navigation.
- Readable data tables (projects, endpoints, routes, scenarios, API keys, CORS rules, request history).
- Structured endpoint management.
- Accessible forms with clear validation error states (using Error/Destructive tokens).
- Clear request and response previews (using Monospace typography and Semantic Status badges for `2xx`, `4xx`, `5xx`, `timeout`, `connection_reset`, and `429` quota states).
- Useful empty states.
- Consistent loading and error states.

Avoid decorative layered/perspective backgrounds and distracting animations in the dashboard.

## 11. Responsive Design

Design for:
- Desktop.
- Tablet.
- Mobile.

Requirements:
- Navigation adapts cleanly to smaller screens.
- Tables and code/JSON previews remain usable (responsive wrapping or contained horizontal scroll).
- Interactive elements have appropriate touch targets.
- Layered perspective and animated API Flow effects can be simplified or reduced on mobile.
- No page-level horizontal overflow.

## 12. Accessibility

- Semantic HTML landmarks and controls.
- Keyboard-accessible interactions across navigation, tables, modals, and forms.
- Visible focus states (`Accent` focus rings meeting `>= 3:1` non-text contrast).
- WCAG AA color contrast across text, semantic status indicators, meaningful icons, and functional UI boundaries (decorative dividers do not universally require `3:1`).
- Accessible form labels, descriptions, and error associations.
- `prefers-reduced-motion` support.

## 13. Technical Constraints

Existing frontend stack (`apps/web`):
- Next.js 16 (App Router)
- React 19
- TypeScript
- Tailwind CSS v4 (`@tailwindcss/postcss`, CSS-first `@theme` in `apps/web/src/app/globals.css`)
- `shadcn/ui` (planned component foundation; not yet initialized in `apps/web`)

Constraints:
- Prefer existing project dependencies.
- Do not introduce additional animation or 3D libraries (CSS and SVG are sufficient for the initial API Flow and interface motion).
- Keep frontend data fetching aligned with existing same-origin Next.js proxy boundaries (`PRODUCT_BRIEF.md`, `DECISIONS.md` ADR-004 and ADR-022).
- Do not present deferred backend capabilities (such as runtime `path_param` condition matching) as functioning UI features.

## 14. Design Consistency

The landing page and dashboard must share:
- Brand colors and semantic status tokens.
- Typography (`Space Grotesk`, `Inter`, `JetBrains Mono`).
- Component language.
- Spacing principles.
- Theme behavior (Dark default, Light supported, persisted preference).

Their layouts and visual intensity may differ according to their purpose.

This document is the initial design reference and may evolve as the actual designs are reviewed.
