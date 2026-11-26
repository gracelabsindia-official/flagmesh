# FlagMesh Design System

One reference for the visual identity, tokens, components and interaction rules shared by the
product UI (`app/frontend`) and the website (`website/`). Tokens live in
`app/frontend/src/styles/tokens.css`; the website keeps a copy in `website/src/styles/tokens.css`
and the two must stay identical.

## 1. Reference research

Three public sites were reviewed for craft, not to copy: jan.ai, flagsmith.com and datahub.com.
The browser extension was not connected at the time, so the review used the served HTML and
CSS (fetched and inspected for fonts, colour variables, radii and headline structure), not
screenshots.

| Site | Observed | Taken as a lesson | Deliberately not reused |
|---|---|---|---|
| jan.ai | Warm near-white neutrals (`#fafafa`/`#212121`), small radii (4–8 px), editorial serif headings, plain declarative copy | Restraint; short honest sentences; a "built in public" tone | Serif display type, custom brand fonts |
| flagsmith.com | Violet primary (`#7b51fb`), teal secondary, cream background (`#f6f3ee`), 10 px radius, slogan-led hero | Clear product-led hero with a direct CTA | Violet/teal palette, cream background, any Flagsmith mark. FlagMesh must not look like a Flagsmith product |
| datahub.com | Saturated blue (`#18a3ff`), dark slate, grotesque + serif pairing, 6 px radius, graph-centred messaging | Graph and lineage as the hero concept; dense technical credibility | Their blue, lineage visuals, typefaces |

Result: FlagMesh uses a cool indigo accent unrelated to all three, Inter for UI with JetBrains
Mono for identifiers, and a grey-warm neutral base.

## 2. Principles

1. **Truth over polish.** `unknown` is grey and dashed, never green. Missing data shows as a gap.
2. **Meaning never by colour alone.** Every status has a word and an icon.
3. **Dense but calm.** 14 px UI body, 32 px controls, tables over cards for lists.
4. **Every production change is legible.** Before/after values and expected behaviour are
   always shown before approval.
5. **Labelled provenance.** Live data is tagged `live API`; illustrations say they are illustrations.

## 3. Tokens

| Group | Light | Dark | Use |
|---|---|---|---|
| `--bg` / `--surface` / `--surface-2` | `#f7f7f5` / `#fff` / `#f1f1ee` | `#0e0f12` / `#15171b` / `#1b1e23` | Page, panels, insets |
| `--border` / `--border-strong` | `#e3e3de` / `#cfcfc8` | `#2a2d33` / `#3a3e46` | Dividers, control outlines |
| `--text` / `--text-muted` / `--text-subtle` | `#18181b` / `#55555d` / `#84848c` | `#ececee` / `#a3a3ab` / `#75757e` | Body, secondary, metadata |
| `--accent` | `#3049d9` | `#8292ff` | Primary actions, focus, selection |
| `--healthy` | `#1c7f45` | `#4cc47f` | Observed working |
| `--degraded` | `#a25f00` | `#eda640` | Reduced service; triage states |
| `--unavailable` | `#bf3127` | `#f2786d` | Down; failures; destructive |
| `--compromised` | `#8a2aab` | `#cf80ef` | Serving but untrustworthy |
| `--unknown` | `#66666f` | `#9d9da7` | No current observation |

Each status has a `-soft` background. Radii: 4 px (badges), 6 px (controls), 8 px (panels).
Type: Inter Variable (UI), JetBrains Mono Variable (keys, IDs, flag names, timestamps).
Scale: 11/12/14/16/20 px in the product; fluid 32–52 px headings on the website.
Theme: `data-theme` on `<html>`, light by default, set before paint from `localStorage`
(`fm-theme`: `light` | `dark` | `system`).

## 4. Components (app/frontend/src/components)

| Component | File | Notes |
|---|---|---|
| Button (primary, secondary, ghost, danger; sm/md) | `ui/primitives.tsx` | Disabled state always explains why nearby |
| Panel, PageHeader, Stat, KeyValue, Toolbar, Mono | `ui/primitives.tsx` | Panels are `min-w-0` so content never forces page overflow |
| Badge, HealthBadge, IncidentStateBadge, SeverityBadge, CriticalityBadge, ConfidenceBadge, RequestStatusBadge, SourceTag | `ui/badges.tsx` | `HealthBadge` maps null to `unknown` |
| DataTable | `ui/table.tsx` | Scrolls horizontally inside its own container on narrow screens |
| Field, Input, Select, Textarea, Dialog (native `<dialog>`), Tabs | `ui/forms.tsx` | Dialog gets focus trap and Escape from the platform |
| LoadingState, EmptyState, ErrorState, AsyncBlock | `ui/states.tsx` | Errors show the correlation ID and a retry |
| Timeline | `ui/timeline.tsx` | Absolute UTC plus relative time |
| AppShell, ThemeToggle, Logo, nav, CommandPalette, WorkspaceSwitcher | `layout/` | Dark rail (`--nav*` tokens); collapses to a 72 px icon rail with tooltips (`fm-nav` in localStorage) and becomes a drawer below 1024 px; Ctrl+K palette shows every page in two columns, no inner scroll; the workspace pill switches workspaces |
| LineTabs, Drawer | `ui/LineTabs.tsx` | Page-level tabs over a hairline; side drawer on native `<dialog>` (Escape, backdrop click) |
| Sparkbars, HeatStrip, TierGauge | `ui/visuals.tsx` | Small charts with a one-sentence `aria-label`; TierGauge is log-scaled DORA tiers |
| BrandTile | `ui/BrandTile.tsx` | Third-party logos from `public/integrations`; credits in its README |

## 5. Interaction patterns

- **Data fetching:** `useApi` with optional polling (5–30 s by view). Last good data stays
  visible when a refresh fails, with the error shown above it.
- **Propose → approve:** proposal shows Flagsmith target, environment, expected behaviour and
  last test date; approval shows before, target, and later observed state per item.
- **Requester ≠ approver:** the UI hides approve controls for the requester; the API enforces it.
- **Triage gate:** mitigation controls are disabled until an incident is suspected or confirmed,
  with the reason shown.
- **Cards open drawers:** Features, Services, Incidents, Connections and vendor status are card
  grids; detail and forms live in a side drawer so the grid stays one screen.
- **Live, honestly:** the outage radar's "Scanning N sources" line, pinging dot and source grid
  use real per-source `checked_at`; new rows slide in once (`fm-row-in`), both off under reduced
  motion. Nothing animates to suggest activity that did not happen.
- **No scrolling at 1440×900:** pages fit the viewport; long lists page (9 to 12 cards, 10 log
  rows) instead of scrolling inside a box. Scrollbars are thin with no arrow buttons. Phones scroll
  the page normally.
- **Tabs, not second sidebars:** Settings and Reliability use `LineTabs`; the tab is in the URL.
- **Hero:** the Command center opens on `--hero`/`--hero-2` with the status as word, icon and
  colour, and one button.
- **Graph:** lanes Features, Services, Vendors and data; hover lights the whole path, red lines
  lead into failing services, every node is a focusable button that opens a drawer.
- **Time:** every timestamp has an absolute UTC form (visible or in `title`).
- **Keyboard:** skip link first, visible `:focus-visible` ring, all actions reachable by Tab.
- **Motion:** none beyond colour transitions; disabled under `prefers-reduced-motion`.

## 6. Verified QA (19 Nov 2026)

Headless Edge at 390 × 844 across all 13 product pages in light and dark themes: no horizontal
overflow, no console errors, first Tab stop is the skip link. Desktop checked in Chrome. The
website builds with 0 `astro check` errors and 0 broken internal links across 10 pages.
