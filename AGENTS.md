# Working on FlagMesh

Notes for coding agents and new contributors. Product docs are in [README.md](README.md); what is
built and verified is in [decisions/BUILDLOG.md](decisions/BUILDLOG.md); design is in
[decisions/ARCHITECTURE.md](decisions/ARCHITECTURE.md) and
[docs/design/design-system.md](docs/design/design-system.md).

## The product in one paragraph

Features depend on services; each feature has a backup (a Flagsmith flag change). When a service
fails, FlagMesh shows what breaks, proposes the backups, needs a second person to approve, applies
them through Flagsmith's Management API, verifies them and logs everything in a hash-chained
activity log. Keep the UI in those words: feature, service, backup, incident, approval.

## Layout

| Path | What |
|---|---|
| `app/backend` | FastAPI API (`app/api/v1/routers`), services, Alembic migrations, pytest suite |
| `app/workers` | Job worker that applies approved Flagsmith changes |
| `app/frontend` | Next.js UI. Pages in `src/app/w/[ws]/<slug>/page.tsx` stay thin; logic in `src/features/<area>/` |
| `website` | Astro marketing site, hosted separately (not in the Compose stack) |
| `datasets` | Real vendor outage histories, `fetch_vendor_incidents.py`, `replay_incident.py` |
| `contrib` | Airflow notifier and DataHub action (FlagMesh intake and Flagsmith Feature Health) |
| `scripts` | `quickstart.py` (local stack), seed and validation scripts |
| `deployment` | Dockerfiles, nginx config |

## Run it

```bash
python scripts/quickstart.py up        # UI :3000, API :8080 (/api/v1/docs), Flagsmith :8000
docker compose up -d --build --force-recreate api worker migrate frontend   # after code changes
cd website && npm run dev                                                   # site on :4321, separate from the app
python datasets/replay_incident.py openai --resource fireworks-ai          # real outage into the demo
```

Verify UI changes on the production container: the Next dev server is unreliable here. Use
`localhost`, not `127.0.0.1`.

## Checks before you finish

```bash
cd app/backend && .venv/Scripts/python -m pytest -q && .venv/Scripts/ruff check .   # bin/ on Linux/macOS
cd app/frontend && npm run lint && npm run typecheck && npm test && npm run build
docker build -f deployment/docker/website.Dockerfile -t flagmesh-website .  # website, built alone
python scripts/validation/check_file_lengths.py
```

Then look at the changed page at 390 px wide in both themes, with the keyboard, console open.

## Rules

- **Never show unknown as healthy.** Missing evidence is UNKNOWN; an empty blast radius is
  "nothing declared", not "no impact".
- **No fake live data.** Fixtures are labelled; unbuilt things are absent or say so.
- **No credentials in the browser.** The browser calls `/api/fm/*`; the Next.js server attaches
  the session. Flagsmith keys never leave the backend.
- **Flagsmith only through its Management API.** Never its database. Every write is audited.
- **UI tokens only** (`bg-surface`, `text-muted`…), status as word + icon + colour, files under
  600 lines. The `flagmesh-ui` skill in `.claude/skills` has the details.
- **Role checks** in the UI mirror `app/backend/app/security/rbac.py`; the backend decides. Every
  new action gets a permission or a per-role rule there (report templates and alert events are
  per role), a 403 test, and an update to `features/governance/roles.ts` and `tests/roles.test.ts`.
- **No personal details** of anyone in code, copy, docs or fixtures.
- **Lean docs.** Update README, BUILDLOG, ARCHITECTURE or `datasets/README.md`; don't add new
  markdown files.
- **Git.** Commit only when asked. No CI workflows.

## Gotchas

- Astro scoped styles do not reach elements built with `innerHTML`; use `<style is:global>`
  under a wrapper class. Keyframe names are global: prefix new ones.
- A global `.actions { display:flex }` beats `[hidden]` on the site; add
  `[hidden]{display:none !important}` locally when needed.
- Browsers cache 301s: hard refresh after redirect changes.
- On Windows consoles, scripts must not crash on non-ASCII output (see `quickstart.py`).
