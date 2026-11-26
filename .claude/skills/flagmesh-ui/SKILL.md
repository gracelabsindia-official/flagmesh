---
name: flagmesh-ui
description: Build or change FlagMesh product UI (app/frontend) or website (website/) pages. Use for any new page, component, status display or style change so tokens, honesty rules and accessibility stay consistent.
---

# FlagMesh UI

Read `docs/design/design-system.md` first. It is the source of truth for tokens, components and
interaction patterns.

## Non-negotiable rules

1. **Never show unknown as healthy.** Missing health → `HealthBadge` with `null` → "unknown".
   Empty blast radius → "nothing declared", never "no impact".
2. **No fake live data.** Fixtures and illustrations are labelled. Unbuilt modules show an
   honest "not available in v0.1" state, not sample data.
3. **No credentials in the browser.** The browser calls only `/api/fm/*`; the Next.js route
   attaches the httpOnly session token. Flagsmith keys never leave the backend.
4. **Status = word + icon + colour.** Use the badge components; don't hand-roll status colours.
5. **Tokens only.** Use Tailwind classes mapped to tokens (`bg-surface`, `text-muted`,
   `text-unavailable`…). No raw hex in components. Change tokens in both `tokens.css` copies.
6. **No personal details** about anyone in UI copy, docs or fixtures.

## Engineering conventions

- Pages in `src/app/w/[ws]/<slug>/page.tsx` stay thin; logic lives in `src/features/<area>/`.
- Data via `useApi(() => api.x(ws), [ws], { pollMs })` and `AsyncBlock` for loading, error and
  empty states. Render must stay pure (no `Date.now()` in render; use `fetchedAt`).
- Keep files under 600 lines (`scripts/validation/check_file_lengths.py`).
- Role checks in the UI mirror `app/backend/app/security/rbac.py`; the backend is authoritative.

## Before finishing

```bash
cd app/frontend && npm run lint && npm run typecheck && npm test && npm run build
```

Then check the changed page at 390 px wide in both themes, with the keyboard, and with the
browser console open. For the website: `docker build -f deployment/docker/website.Dockerfile -t flagmesh-website .`
(Astro 7 needs Node ≥ 22.23).
