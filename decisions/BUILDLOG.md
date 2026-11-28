# FlagMesh Build Log

Factual record of what was built, how it was verified, and what is known to be missing.
Entries are dated; results are copied from actual runs, not estimates.

## 2026-11-28, companies at sign-up, read-only demo, redirect host

- **Sign-up registers a company.** `POST /auth/register` takes `company: new | join`. New: a
  workspace (`open_signup`, migration 0014) with the person as admin, audited
  `workspace.created`; it shows Flagsmith as not connected until it adds its own account. Join:
  `GET /auth/companies` lists sign-up companies only; admin-made and read-only workspaces are 404.
  `FLAGMESH_SELF_SIGNUP_WORKSPACE` is replaced by `FLAGMESH_SELF_SIGNUP`.
- **Read-only demo.** `FLAGMESH_READ_ONLY_WORKSPACES`: middleware refuses every non-GET under
  `/workspaces/{slug}/` (assistant questions excepted) with `403 read_only`; `/me` returns
  `read_only: true` and permissions `["read"]`; the app shell shows a banner. Demo accounts were
  removed from Northwind, so they reach the demo only.
- **0.0.0.0 redirect.** Route handlers built redirects from `req.url`, which is the container's
  listen address; they now use the Host / X-Forwarded-Host header (`lib/requestUrl.ts`).
- Verified: pytest `tests/test_self_signup.py` 10 passed; live API (new company → admin, demo
  join 404, demo write 403 `read_only`); browser at localhost: sign-up form, banner, redirect.

## 2026-11-28, sign-up, Slack join prompt, budgets, partial vendor incidents

- **Create an account.** `POST /auth/register`, on only when `FLAGMESH_SELF_SIGNUP_WORKSPACE` is
  set. Roles engineer, commander, leadership (admin is a 422), 12+ character password, duplicate
  email 409, 30 sign-ups an hour, audited as `member.self_registered`. The sign-in page shows
  **Create an account** with a role picker only when the server offers roles.
- **Join Slack prompt.** `GET /slack/me` says whether the signed-in email has a member in the
  connected Slack (`users.lookupByEmail`); unknown stays unknown. The app shell shows the prompt
  with `FLAGMESH_SLACK_INVITE_URL` until it is true.
- **Budget decisions.** New permission `budget.decide` (leadership, admin). `POST /budget/{service}`
  adds to or cuts a service's monthly budget with a reason, optionally closing the engineer's
  "vendor, budget or capacity" request; `GET /budget` lists decisions from the activity log.
  Services page shows them; leadership gets **Add or cut** there and **Decide budget** on requests.
- **Partial vendor incidents.** Statuspage components are read; when a vendor's incident names
  only parts that are not its API (Claude for Microsoft 365 on claude.ai) and the service is the
  API, the service goes DEGRADED with "Partial for this service", not UNAVAILABLE. A service is
  treated as an API by its kind (`ai_provider`, `vendor_api`) or "api" in its key or name, and a
  firing signal is re-evaluated each poll, so health follows a scope change instead of sticking.
- **Imported features get dependencies.** The feature drawer has an "It depends on…" picker
  (one click per service, `POST /dependencies`), so features imported from Flagsmith flags can be
  mapped without the API.
- **Leadership requests.** Leadership gets the "For my role" tab on Requests (budget requests
  land there), defaulting to the to-do list.
- **Join our Slack.** The workspace's shared invite link is set in `.env` (the app's join
  prompt now has a **Join Slack** button), in the README, and on the website footer and closing call to action.
- **Replay one update at a time.** `replay_incident.py --step N` (repeatable) sends only those
  updates, so an outage can be opened, worked and resolved in separate steps; titles carry the
  vendor's name ("OpenAI: …").
- Verified: backend pytest all pass, `ruff check` clean; frontend lint, typecheck, 17 tests pass.

## 2026-11-28, website hero flag

- **Flip the flag.** The home page headline carries a pixel-art toggle (`FlagToggle.astro`, same
  art as the app's sign-in scene). Flipping it swaps the site accent from purple to amber, the way
  a flag swaps what users see; the choice is kept per browser (`fm-accent`). A real `switch` with
  `aria-checked`, works from the keyboard.
- Verified: `astro check` 0 errors, `npm run build` 8 pages, file lengths OK; at 390 px in light
  and dark, Enter on the focused toggle sets `data-accent="orange"`, no horizontal scroll, no
  console errors.

## 2026-11-22 (afternoon), Flagsmith up front, no invented data

- **No invented data.** `seed_demo.py` now seeds the example app only (features, services,
  backups), without the "(demo fixture)" suffix, without costs (money is only what a team types
  in) and without the made-up `--incident` option. Incidents come from the live status watch, a
  real replayed outage (`datasets/replay_incident.py`) or the `contrib/` Airflow and DataHub
  payloads. The running demo was cleaned the same way.
- **Open in Flagsmith.** New `FLAGMESH_FLAGSMITH_UI_URL` (empty: SaaS API -> app.flagsmith.com,
  a self-hosted API URL -> same host, an internal Docker name -> no link). `/me` returns it; the
  feature drawer links the flag and each environment's live state to Flagsmith's own page.
  Quickstart sets it to http://localhost:8000.
- **README.** "In 60 seconds" table at the top (run, break, fix, undo, each with what you see in
  Flagsmith) and an environment-variable table under Try it, as the Track 03 brief asks.
- **Website.** "Real data" becomes "Live, and real": it watches about 70 status pages now, and
  replays a real past outage when there is none. The assistant's answer says the same.

## 2026-11-22 (day), import features, costs, requests between roles, Reliability as charts

- **Import features** (`services/feature_import.py`, `ImportFeatures.tsx`): from **Flagsmith
  flags** (every flag not yet linked, one click each), a **service catalog** (Backstage
  `catalog-info.yaml`, the shape Port, OpsLevel and Cortex also export: `Component` becomes a
  feature, `Resource` and `API` become services, `dependsOn` becomes the map, a `tier` label sets
  criticality, a `flagsmith.com/flag` annotation links the flag; preview before import) or a
  **spreadsheet** (CSV/JSON with `depends_on`). Dependencies on unknown services are reported back,
  never invented. `POST /features/import`, `/import/backstage/preview`, `/import/backstage`.
- **Costs** (migration 0013): `resources.monthly_cost` and `features.hour_cost`, typed in by the
  team (null = "Not set"). New permission `cost.write` for admins, engineers and leadership
  (leadership holds the budget); commanders read. `PUT /resources/{key}/cost`,
  `PUT /features/{key}/cost`, both audited. Services show monthly spend, per year, spend on
  services no feature uses and the top five; Features show what an hour down costs, how much of it
  has no backup, and a day down without one.
- **Requests between roles**: people who can't edit ask from the drawer ("Request a backup",
  "Request mapping", "Request a service"); once asked the button becomes "Requested 2h ago,
  waiting on engineers" and cards carry a "Requested" badge. Engineers get a "N requests waiting on
  you" banner and an "Asked for" box in the drawer. New `resource` request kind ("Request a
  vendor, budget or capacity"), raised by engineers, decided by leadership.
- **Logos**: 68 more brand marks (Simple Icons 13.21.0, CC0, brand colour added; list in
  `public/integrations/README.txt`); anything without a mark shows initials, never a generic icon.
  Feature cards show the logos of the services they depend on.
- **Reliability** is one Overview screen (the Industry tab merged in): six KPIs, a race with
  multipliers, DORA 2025 distributions (flip recovery / change failure) with "You", published
  cost-of-downtime numbers, services over 24 hours, vendor fix times (flip live / post-mortems)
  and weekly impact, in three rows.
- **Website dark mode**: diagram spotlights use new `--highlight` / `--highlight-fg` tokens (both
  `tokens.css` copies) instead of a fixed pale yellow under white text; buttons on the accent use
  `--accent-fg`; the flow diagram's failure chip uses status tokens; integration logos sit on a
  light chip in dark mode so navy and purple marks stay visible.
- **Website footer**: brand plus four even columns (product, engineering, reliability, project),
  "Open source, Apache-2.0" and "Live status watch" tags, copyright left and trademark notice
  right on one row. Links stay on this site (plus Flagsmith); the repository link is added at
  publish time (`PUBLIC_GET_STARTED_URL`; "Get started" defaults to /how-it-works/ until then).

## 2026-11-22 (night), alerts, reports, asking from dropdowns, a live Command center, DORA 2025

- **Alerts** (`services/alerts.py`, `routers/comms.py`, worker thread): per-person subscriptions to
  Slack (DM by email lookup or a channel), email (SMTP; Mailpit in compose) or Teams (encrypted
  Workflows webhook). Events come from the activity log with a cursor per subscription; each
  (subscription, event) is delivered once and every attempt is stored. One-click "Email me" and
  "Slack me" send a test. Migration 0012.
- **Reports** (`services/reports.py`): four templates (executive incident brief, post-incident
  review, reliability report, vendor risk review) frozen into generic sections; public read-only
  links at `/r/<token>` that expire and can be turned off (views counted); email and Slack send;
  print to PDF. "Executive brief" button on incidents.
- **Requests**: new `question` kind owned by incident commanders; requests are about a picked
  service, feature or incident (`subject_type`, `subject_key`) with a preset question (`topic`) or
  custom text. `AskDialog` replaces the free-text form; "Ask about this" on services, features and
  incidents.
- **Command center per role**: live ticker from the outage radar and 24-hour status-page bars per
  service (`GET /insights/uptime`, built from recorded health changes; unknown stays grey);
  commanders get a ticking incident clock; engineers get "Your work".
- **Compact page headers**: one line with a "?" for the explanation, on every page.
- **Features and Services for every role**, with filters, coverage bar, exposure per service and
  24-hour bars.
- **Benchmarks**: DORA moved from the 2024 tiers to the 2025 distributions (recovery under 1 hour:
  21.3% of teams; change failure bands); Elite/High labels removed. Vendor dataset refreshed: 800
  incidents, 687 from 2026, latest 2026-11-20.

- **Later the same night**: leadership home gets a **live pulse** (heartbeat line per key service
  driven by recorded health, flat grey for no evidence; sliding activity-log line; ticking time since
  the last incident; outages worldwide); the alerts and report panels moved off it to Reports &
  alerts. **Connect your stack** on Services: `GET/POST /catalog` (about 60 vendors the outage
  radar already reads, each becomes a service the status watch covers) and
  `POST /resources/import` (CSV or JSON rows, audited, bad rows reported). Reports & alerts
  redesigned: template cards with their own Generate, a library table with access state, channel
  cards, a rules table, a delivery log. Reports use the FlagMesh logo. **RBAC**: new permissions
  `report.share` and `alert.channel`; report templates and alert events per role
  (`rbac.REPORT_TEMPLATES`, `ALERT_EVENT_NEEDS`); share, unshare and send need `report.share`;
  Teams and Slack channels need `alert.channel`; UI mirrors it. Reliability text cut to numbers
  with tooltips and bars that grow in.

Verified (final): backend 100 tests passed, ruff clean; frontend lint, typecheck, 17 tests, production build; website build; 319 files under 600 lines; on the rebuilt stack: one-click executive brief for leadership, engineer sees only post-incident and vendor risk templates, Connect your stack dialog; earlier: live on the stack: a test
alert arrived in Mailpit, a reliability report was generated, shared and opened logged out at
`/r/<token>`, the ask dialog built a preset question; screenshots of leadership, engineer and
commander Command centers, Reliability, Services, Features and Reports at 1440 light and 390 dark,
no console errors.

## 2026-11-22 (later), leadership dashboard rebuilt, radar loader

- `services/business.py` adds availability (union of affected minutes over the window), the
  previous period for every total, a response timeline (median detect, approve, backup, resolve,
  DORA tier, backup change failure rate), coverage by criticality, incidents by detection source
  and critical features per vendor.
- `features/overview/BusinessView.tsx` + `business/charts.tsx` replace the old leadership lens:
  four KPI tiles with deltas and weekly sparklines, weekly impact columns (affected vs on a
  backup, hover and table view), response bars against live vendor fix times (log scale),
  readiness ring and criticality bars, severity mix, detection sources, a vendor risk table
  (features, critical, exposed, live status, the vendor's median fix) and the costliest incidents.
- Outage radar: a sweeping radar loader on first load, a spinning icon while it refreshes.

Verified: backend 93 tests + ruff; frontend lint, typecheck, 17 tests; containers rebuilt;
screenshots at 1440 light and 390 dark, no console errors.

## 2026-11-22, status watch, incident commander and leadership, approvals revamp

- **Status watch** (`services/status_watch.py`, worker thread in `workers/worker.py`): every 120 s
  the worker reads the outage radar; an ongoing vendor or cloud incident about a registered
  service becomes a `status_page` signal through `incidents.ingest_signal` (dedup by the vendor's
  incident id, health set, incident opened or joined, audited). Resolved closes it; history and
  news never open anything. Live check: 101 radar items, 8 ongoing vendor/cloud incidents, none
  about the demo's services, so nothing opened (correct).
- **Roles**: `responder` became `commander` (Incident commander) and `viewer` became `leadership`
  (migration 0010 rewrites memberships, directory defaults, group roles and request owners; old
  names still parse). New permission `incident.declare`: engineers and commanders raise incidents;
  engineers still never approve. UI, Slack text, quickstart and docs renamed.
- **Leadership business view** (`services/business.py`, `GET /insights/business`,
  `PUT /insights/hour-cost`, migration 0011 `workspaces.hour_cost`): minutes users were affected
  and minutes on a backup per week, money as a labelled estimate only after an admin sets the hour
  cost (audited), recovery readiness (features with a backup, backups tested in 90 days), vendor
  concentration from the blast radius, costliest incidents. `features/overview/BusinessView.tsx`.
- **Approvals** revamp: card grid with status tabs, search, type and time filters, pages; a card
  opens a drawer with **ChangePreview** (before/after slider over service, feature and flag, from
  the request's recorded states; recovery requests read "on its backup" to "back to normal") and
  the full request card. **Incidents**: search, severity and time filters; Declare shown only to
  roles with `incident.declare`.
- **Benchmarks**: Uptime entry moved to the 2026 Annual Outage Analysis (57% over $100,000).
- **Website**: smaller system map (5 chapters, logos for vendors, alerts, team and Flagsmith) and
  a trademark notice in the footer.

Verified: backend 92 tests + ruff; frontend lint, typecheck, 17 tests, build; website build;
file lengths; migrations 0010 and 0011 applied on the local stack (roles: 2 admin, 3 commander,
2 engineer, 1 leadership); screenshots at 1440 light and 390 dark of the leadership view,
approvals, the approval drawer (before and after) and incidents, no console errors.

## 2026-11-21 (evening), a view per role, and team requests

- **Sidebar per role** (`components/layout/nav.ts` `navFor`, also the Ctrl+K palette). Viewer:
  Command center, Reliability, Incidents, Requests, Activity log. Engineer and responder add
  Approvals, Features, Services, Dependency map. Admin adds Settings and Team & access. The first
  group has no "See" heading (saves a row; the sidebar no longer scrolls at 900 px).
- **Directory privacy.** `GET /members` gives non-admins names and roles only; emails, source and
  added date are for admins (and your own row).
- **Requests** (`/w/{ws}/requests`, `team_requests` table, migration 0009,
  `services/team_requests.py`). Six kinds, each owned by a role: backup and dependency
  (engineers), problem report and incident review (responders), access and tools (admins).
  Open, in progress, done, declined (needs a reason) or withdrawn (by the asker). Access requests
  are visible only to the asker and admins, and nobody closes their own. Each step is audited
  (`request.*`) and reads in plain words in the activity log and incident timeline.
- **Incident timeline** shows names and roles instead of user ids (shared `actor()` with the log).
- Verified: backend 3 new tests (85 total pass, ruff clean); frontend lint, typecheck, 17 tests,
  production build; all four roles signed in on the rebuilt stack at 1440 px and 390 px with no
  console errors; a viewer asked for an incident review in the UI and a responder picked it up.
  Fixed on the way: the `/api/fm` proxy did not forward PATCH.

## 2026-11-21 (afternoon), who is signed in, and who did what

- **Signed-in card.** The sidebar shows the signed-in person's name and workspace role above
  Sign out (`components/layout/SignedInAs.tsx`, from `GET /workspaces/{ws}/me`); collapsed rail
  shows initials with the name as a tooltip.
- **Activity log names.** The "Who" column shows the member's name and role instead of a user
  id, "via Slack" for decisions made in Slack, and "FlagMesh worker" / "Webhook intake" for
  automation. The sequence number moved under the time; the table's first column had a
  `min-w-48` that made the log look gappy.

**Verified.** Frontend lint, typecheck and tests (17) pass; container rebuilt; checked on the
production container with SAV (Engineer) and JARS (Responder): sidebar card and activity log
entries ("JARS, Responder · via Slack", "SAV, Engineer", "FlagMesh worker"). Not checked: 390 px
width and dark theme for these two changes.

## 2026-11-21, Slack approvals prepared for a real Slack workspace

- **Names, not emails.** Slack messages now say "Asked by" and "by" with the member's display
  name. Emails are still how a Slack user is matched to a FlagMesh member, but they are never
  posted to the channel. Test: `test_messages_name_people_without_emails`.
- **`FLAGMESH_SLACK_PUBLIC_URL`.** Optional base URL for Slack's button clicks only, so a
  self-hosted FlagMesh can expose that one endpoint (for example through a tunnel) while the UI
  stays internal. "Open in FlagMesh" and Feature Health links keep `FLAGMESH_PUBLIC_URL`.
  Test: `test_slack_request_url_can_differ_from_public_url`.

- **Environment names in Slack.** Each flag line says "in Production" (the fallback's
  environment name) instead of the environment key, which read like a secret on screen.

**Verified.** Backend pytest 82 passed, ruff clean. A cloudflared quick tunnel through a filter
that forwards only `POST /api/integrations/slack/<workspace>` reached the API; `/`, `/login` and
`/api/fm/*` return 404 through the tunnel. **Real Slack, end to end:** a replayed OpenAI outage;
an Engineer marked it suspected and proposed three backups in the UI; the request appeared in a
real Slack channel; a Responder (matched by Slack email) clicked Approve in Slack; the message
updated to "Approved ... by <name>"; the worker applied and verified all three flags in
Flagsmith. After the replayed "resolved" update, the recovery went through Slack the same way
and every flag was restored and verified. Done on three incidents. Not tried: a requester
clicking Approve on their own request in real Slack (covered by `test_slack_cannot_bypass_the_rules`).

## 2026-11-20 (late), Airflow and DataHub adapters checked against the real tools

Ran both adapters in the official images against the local Flagsmith 2.287.0 and FlagMesh.
Three bugs that unit tests with guessed payloads could not catch:

- **Airflow 3 DAG-level callbacks.** Airflow 3.3 passes a task instance whose state is `None`;
  the outcome is on `dag_run.state`. The notifier read the task state, so FlagMesh ignored the
  event and the Flagsmith notifier would have marked a successful DAG unhealthy. It now falls
  back to the DAG run state, uses the documented `airflow.sdk` import, and drops Airflow's
  `reason` ("success") from success messages.
- **DataHub assertion results.** Real `RUN`/`COMPLETED` events carry `runResult: COMPLETE`; the
  pass or fail is `assertionResult`. The action and FlagMesh's intake read `runResult`, so a real
  failing assertion was ignored. Both read `assertionResult` now; the backend test uses the
  captured event.
- **DataHub incidents.** Open-source DataHub 1.5.0.6 emits no incident change event (tag, docs
  and lifecycle events do arrive). Incidents come as `incidentInfo` change-log records, so the
  action now reads `MetadataChangeLogEvent_v1` too, and the recipes no longer filter to change
  events.

**Verified live.** Airflow 3.3.0 with the scheduler: a failing DAG marked
`personalised_recommendations` Unhealthy in Flagsmith (error text, "Airflow log" link) and sent
FlagMesh a firing signal for `embeddings-pipeline` (from the DAG tag) at task and DAG level; a
green run marked it Healthy and resolved the signal. `airflow dags test` runs the task-level
callbacks only (DAG-level ones fail inside Airflow's `BaseNotifier` template rendering), now
noted in the docstring. DataHub 1.5.0.6 with auth on, the repo's two recipes in the
`datahub-actions` image, a real `analytics.orders` dataset tagged
`flagsmith_feature:personalised_recommendations`: raising and resolving an incident and reporting
FAILURE then SUCCESS for an assertion turned the flag Unhealthy, Healthy, Unhealthy, Healthy in
Flagsmith, and FlagMesh opened an incident for `analytics-orders`. Backend pytest 80 passed, ruff
clean. **Not checked:** Airflow 2.x, DataHub Cloud's event source.

## 2026-11-20 (night, later), Flagsmith Feature Health end to end, judge path checked

- **Feature Health, for real.** When a backup is applied, FlagMesh marks each changed flag
  Unhealthy in Flagsmith (environment named, reason, link to the incident) and Healthy again after
  recovery. It finds the project's "Webhook" provider through the Management API and posts to the
  API URL it already reaches (Flagsmith returns `localhost` URLs). The Flagsmith account card has a
  Feature Health switch; the quickstart turns it on. `FLAGMESH_FLAGSMITH_FEATURE_HEALTH_URL` is now
  only an override. Fixed: the provider name was "Sample", which Flagsmith 2.287.0 rejects
  (`Webhook` and `Grafana` are its choices).
- **Engineer proposes, Responder approves, from a real alert.** A replayed outage arrives as an
  alert, which only responders could triage, so the documented flow failed at step one. Anyone
  who can propose backups can now mark a new alert suspected (not confirm or resolve); approval
  still needs a second person with approve permission.
- **Fixes from the walk-through.** A service's drawer and card now count features that need it
  through another service ("via Summarizer service") instead of "Nothing declared yet".
  "Propose recovery" is hidden once a recovery exists.
- **Honest claims.** "Proposed upstream to Flagsmith" is gone everywhere: the Airflow and DataHub
  adapters are written to be contributed, not yet proposed.
- **README** leads with how FlagMesh uses Flagsmith (a table of every call) and a five-step "Try
  it" path; the demo-video script and shot plan are rewritten around the Flagsmith loop.
- **Verified.** pytest 80 (new: Feature Health events with environment, link and no API key
  sent; recovery marks healthy; the switch creates the provider and is admin-only and audited;
  engineers can mark suspected but not confirm), ruff; frontend lint, typecheck, 17 tests
  (new: indirect dependents), production build in Docker; file lengths. Against the real local
  Flagsmith 2.287.0: `e2e_local.py` now recovers through FlagMesh and checks Unhealthy then
  Healthy in Flagsmith (all PASS); the Airflow notifier's Flagsmith variant marked a flag
  unhealthy and healthy. A copy of exactly the files a commit would include ran `quickstart.py
  up` in 124 s with cached images and passed `e2e_local.py`. In the browser on that copy: replayed
  OpenAI outage, Engineer marked suspected and proposed, Responder approved, Flagsmith's Health tab
  showed the FlagMesh event with its incident link, recovery approved by the Admin, Health tab
  cleared. A scripted run showed recovery refused (409) until the replay's "resolved" update,
  then succeeding. Headless Edge at 390 px, light and dark: Directory, Flagsmith account drawer,
  incident, service drawer and Approvals have no horizontal overflow and no console errors.
- **Not verified.** First-run time on a machine without cached images; the DataHub action
  against a live DataHub (same payload as the Airflow notifier).

## 2026-11-20 (late night), Company directory sync, role-scoped demo accounts, website out of the stack

- **Directory sync.** Team & access has a **Directory** tab for admins: Microsoft Entra ID, Okta
  and other SCIM 2.0 providers push people and groups to `/api/scim/v2` with a token made there
  (shown once, hash stored); Google Workspace is pulled every 30 minutes through the Admin SDK
  with a service account and domain-wide delegation (key encrypted). Each provider card has the
  real admin-console steps. Groups get roles (highest wins), a default role covers everyone else
  (No access by default), deactivation removes access, the last admin is never removed (warning
  shown instead), synced people carry a **directory** badge and are managed there, and
  disconnecting keeps roles. Migration 0008.
- **Demo accounts** on the sign-in page say what each role is for and its home view and limit,
  from the same role model as Team & access (Viewer = Leadership, read-only).
- **Website out of the app stack.** The `website` service is gone from Compose; a judge running
  the app gets only the app. The site builds alone from `deployment/docker/website.Dockerfile`.
- **Website dark mode.** The pixel landscape at the bottom of the CTA cards turns to night with a
  moon and a night sky, matching the app's sign-in illustration.
- **Fixes.** Removing a member no longer shows "Internal Server Error" (the proxy built a 204
  with a body). The Add person dialog focuses the email field.
- **Verified.** pytest 77 (6 new for directory sync: Entra flow, Okta PUT, last-admin guard,
  directory-managed members, Google pull with a mocked Admin SDK), ruff; frontend lint,
  typecheck, 14 tests, production build; website image built alone; file lengths. In the
  browser: Entra connect, SCIM users and groups pushed through `/api/scim/v2`, group roles,
  directory badge and drawer, disconnect; Viewer gets no Directory tab; console clean, both
  themes. Not checked at 390 px this round (the browser window could not be resized); the
  Directory layout was reviewed for small screens in code.

## 2026-11-20 (night), Team directory, role-shaped UI, tidy root

- **Team & access.** The CLI commands on the page are gone. **People** is a directory of cards
  (search, role filter, drawer); admins add people with a one-time password, SSO or a
  break-glass token (shown once, hash stored), change roles, reset passwords and remove people.
  **Roles** shows each role as a card: Command center views, what it can and cannot do, how many
  people hold it, and who approves backups. New API: `GET/POST /members`,
  `PUT/DELETE /members/{id}`, `POST /members/{id}/password`, all audited.
- **Each role sees its own product.** Viewers get Leadership only, responders and engineers
  On-call only, admins both with the switch. Settings hides Connections, Sign-in, Slack and AI
  assistant from non-admins; Ctrl+K hides Connections; the setup guide shows only to roles that
  set things up. A 403 is a calm "Not part of your role" note with the server's plain sentence
  (it used to be red with "lacks permission 'workspace.admin'"). Incident screens show names
  instead of ID prefixes and say who can approve, by name.
- **Tidy root.** 12 stray QA screenshots moved to `assets/screenshots/` (git-ignored).
- **Verified.** pytest 71 (6 new for members), ruff; frontend lint, typecheck, 14 tests;
  file lengths.

## 2026-11-20 (evening), Outage radar, four roles, lighter theme, scrollbars

- **Outage radar.** `integrations/outage_feed.py` merges live outages from 68 public sources:
  60 Statuspage vendors, Google Cloud, AWS Health, Azure RSS, Slack, Heroku, IODA internet outage
  detection, Hacker News and GDELT news, plus Cloudflare Radar with a free token. Per-source TTLs
  (3 to 30 minutes), background refresh in a thread pool, at most 6 s per request; failures are
  reported per source and add no items. `GET /insights/outage-feed` marks items about a vendor the
  workspace registered as a service. On-call's live feed has **Outages worldwide | This
  workspace**; Reliability has a **Live outages** tab with filters, paging, a detail drawer and a
  source grid showing when each source was checked. First live run: 66 of 68 sources answered
  (GDELT returned 429, Cloudflare Radar needs a token), 107 items, 11 ongoing, 9 about the demo's
  Fireworks AI and Anthropic services. PayPal's status page dropped (no JSON).
- **Four roles.** Admin, Responder, Engineer, Viewer replace the seven v0.1 roles. The old names
  still parse as the role they became; migration 0007 rewrote stored memberships. Quickstart
  creates one demo person per role (engineer@ and viewer@ are new) and keeps
  `FLAGMESH_DEMO_ACCOUNTS` in step. The sign-in page's demo dialog lists all four with their
  email and password and the flow: Engineer proposes, Responder approves, FlagMesh applies and
  checks. Team & access shows the four roles with what each does.
- **Theme.** Light rail (warm off-white with dark text) and a slate hero instead of deep purple;
  the accent colour is unchanged.
- **Scrollbars.** The stray scrollbar with arrows came from tab bars: a 1 px underline offset
  inside `overflow-x-auto` made a 1 px vertical overflow, and `scrollbar-width: thin` makes
  Chromium on Windows draw arrow buttons. Tab bars now clip vertically and hide their bar;
  horizontal scrollers clip vertically; scrollbars use the WebKit pseudo-elements with no buttons
  (Firefox keeps `scrollbar-width: thin`). The sidebar's expand button sits where the collapse
  button is.
- **Verified.** Backend: pytest 65 passed (new: radar parsing and failure reporting, "your vendors"
  marking, old role names), ruff clean. Frontend: lint, typecheck, 11 tests, Docker build; website
  Docker build; file lengths 0 over 600. Headless Edge, zero-tolerance probe (any 1 px overflow
  counts) on 23 pages and tabs: at 1440×900 no page scroll and no inner scroller; at 1366×768 no
  inner scroller, five pages scroll the page by 36 to 124 px. 390 px: no horizontal overflow on
  Command center, Live outages, Team & access. No console errors.
- **Not verified.** Cloudflare Radar with a real token; GDELT on a run where it is not
  rate-limited.

## 2026-11-20 (late afternoon), Workspaces and Flagsmith accounts, no-scroll pass, cleanup

- **Several Flagsmith organisations.** A workspace can use its own Flagsmith account (API URL plus
  organisation API key, encrypted, masked, audited) from the Flagsmith account card at the top of
  Settings, Connections; without one it uses the server's. Every Flagsmith call (catalogue,
  integrations, mitigations and the worker applying them) uses the workspace's client
  (`dependencies/flagsmith.py`). New `GET /workspaces` lists your workspaces; `POST /workspaces`
  (owners and platform admins) adds one and makes you its owner. Settings has a Workspaces tab;
  the sidebar workspace pill switches between them.
- **Shell.** The sidebar collapses to a 72 px icon rail with tooltips (remembered per browser).
  Ask moved into the header. The Ctrl+K palette shows every page in two columns with hints, with
  no inner scroll and no focus box on the input.
- **Assistant.** No text box until an AI provider is set: built-in answers only. With a provider,
  the system prompt refuses anything not about FlagMesh and the current page.
- **No scrolling.** Incidents and Services became card grids with drawers (Services' drawer:
  health, features that break, report status, What if). The Reliability vendors tab became logo
  tiles with a drawer; benchmarks re-laid out; Activity log pages 10 events; the role table and
  code samples wrap. Thin scrollbars everywhere, with no arrow buttons.
- **Removed.** Unused `HealthDonut`, `ActivityBars`, `Donut`, `Bars`, `HeatStrip`, `RESOURCE_ICON`,
  `ApiErrorBody`, the old `Tabs` component, `api.addDependency` and `COLLAPSED_GROUPS`.
- **Verified.** Backend: pytest 62 passed (3 new: Flagsmith probe sends `Api-Key`, a workspace's own
  account is used, adding a workspace needs admin), ruff clean. Frontend: lint, typecheck, 11
  tests, Docker build, file lengths (242 files, 0 over 600). Headless Edge at 1440×900 on 24 pages
  and tabs: no page scroll, no inner scrollbars, no console errors; collapsed rail survives reload;
  palette list does not scroll; assistant has no text box without a provider.
- **Not verified.** A second, real Flagsmith organisation (tested with mocked HTTP only).

## 2026-11-20 (afternoon), Redesign, Connections, Airflow and DataHub, live benchmarks

- **Shell.** Dark navigation rail with 10 items (See, Respond, Protect, Platform); everything else
  through a Ctrl+K palette. Pages that moved (Connections, Vendor status, What if, Recent flag
  changes) light up their parent.
- **Command center.** Status hero on hero tokens with features affected now (walks the graph
  from troubled or incident services), time to backup and vendors with issues. Leadership view:
  DORA tier gauge, coverage ring, 14-day incident bars, recovery comparison and a vendor weather
  grid of logos. On-call view: one "Needs you" list (incidents and approvals) and the live feed.
- **Cards and drawers.** Features and Connections are card grids; a card opens a side drawer
  with the detail. Settings and Reliability use top line tabs instead of a second sidebar.
- **Connections** (`/connections`, platform admins): one card per tool, so Grafana, Datadog,
  Prometheus, webhooks and Slack are no longer listed twice. Tool checks (Prometheus,
  Alertmanager, Grafana, Airflow, DataHub) with encrypted tokens; Flagsmith's own integrations
  and Feature Health providers saved through its Management API; all audited.
- **Airflow and DataHub.** Intake adapters, `contrib/` notifier and action, and
  `scripts/demo_data_pipeline.py`. Written to be contributed to Flagsmith as Feature Health
  integrations (not yet proposed there).
- **Reliability.** Your speed, Vendors live (18 Statuspage APIs) and Industry benchmarks:
  New Relic Observability Forecast 2026, PagerDuty 2024, Splunk with Oxford Economics 2026, ITIC
  2024, Uptime Institute 2025, DORA tiers, and provider post-incident reports from October and
  November 2026 (Microsoft 365, GitHub Copilot, GitHub Actions, Control D) plus AWS and Google
  Cloud 2025. Every figure links to its source; missing data reads "Not enough data".
- **Dependency map.** Lanes (Features, Services, Vendors and data), ordered to reduce crossings,
  logos, red lines into failing services, full path on hover, detail drawer, fits the screen.
- **Login.** Dark theme draws the scene at night so the copy stays readable.
- **Verified.** Backend `pytest` 59 passed, `ruff` clean. Frontend lint, typecheck and 11 tests
  pass; production build in Docker.

## 2026-11-20, Simpler product, create from the UI, live Flagsmith state, real outage data

- **Simpler app.** Navigation cut from 13 items to Respond (Home, Incidents, Approvals, Activity
  log) and Set up (Features, Services, Integrations, Settings), with deeper tools under a
  collapsed More. Home opens with one status sentence and the one button that helps, then a
  four-step setup guide computed from real data. The empty "Releases" placeholder is gone.
- **Create from the UI.** New feature: name, Flagsmith flag (pick an existing one, create a new
  one in Flagsmith, or leave unlinked), the services it needs, and a backup, saved by
  `POST /features/setup` in one transaction (all or nothing). Add backup and Add service dialogs.
  New `GET /flagsmith/catalog` (projects, environments, flags, live states) and
  `POST /flagsmith/flags` (registry.write, audited as `flagsmith.flag_created`).
- **Flagsmith in depth.** Feature cards show each flag's live state per environment (on/off,
  value, last changed); backups show the current state they would change. New page "Recent flag
  changes" lists every flag state newest-first from Flagsmith's feature states. The Flagsmith
  audit-log endpoint returned HTTP 500 on the local instance, so it is not used.
- **Paging.** Every data table pages at 25 rows; the activity log adds server cursor paging
  (`before_seq`) via "Load older events"; the features list pages at 10.
- **Demo sign-in.** "Use a demo account" shows every method (Email, Microsoft, Google, SSO,
  Token) as tiles with one-click sign-in per account. Accounts take an optional `note`. The
  quickstart now creates a platform admin (`platform@example.com`, role `platform_admin`) and
  writes `FLAGMESH_DEMO_ACCOUNTS` to `.env` itself.
- **Real data.** `datasets/` holds 787 real incidents (3,120 status updates) from 18 vendors'
  public status pages, fetched 2026-11-19 UTC, with a fetcher that merges by id and a replay tool
  that sends an incident's updates as signed webhook signals. Replays of an OpenAI and an
  Anthropic incident into the local stack opened incidents as expected. The UCI ITSM event log
  could not be downloaded (expired TLS certificate); Kaggle needs credentials that were not set up.
- **Website.** The home page's simulated "Break it" demo is replaced by the system map as one
  looping story (alert, approval and apply, recovery, sign-in) with the explanation centred under
  the map; the architecture page uses the same component. New "Real data" section built from the
  dataset at build time.
- Incident titles now use only the first line of a signal's summary.
- Keycloak mentions removed; it was only ever an example OIDC provider.
- Verified: backend 50 tests (5 new: catalog with live states, Flagsmith errors reported not
  raised, flag creation needs registry.write and is audited, setup saves everything, setup is
  all or nothing) and ruff clean; frontend lint, typecheck, 11 tests, production build; website
  build 0 errors; `check_file_lengths.py` 0 over 600; `e2e_local.py` all checks pass against the
  local stack (now scoped to the seeded demo features). In headless Edge: a feature with a new
  Flagsmith flag, a dependency and a backup created through the UI, the flag present in
  Flagsmith and its live state shown on the card; one-click demo sign-in as Owner and Platform
  admin; no horizontal scroll at 390 px on Home, Features, Services, Recent flag changes,
  Activity log, login and the website home; no console errors.

## 2026-11-19, SSO from Settings, vendor alert intake, plain-language UI

- Single sign-on (Microsoft Entra ID, Google Workspace, any OIDC provider such as Okta, Auth0
  or Authentik) can be connected in Settings, Sign-in, with no restart. Client secrets are encrypted
  with the server secret key and shown only as a masked hint. Saved settings take precedence over
  environment variables. Migration 0004 adds `sso_provider_configs`.
- Built-in alert intake for Grafana, Datadog, PagerDuty, Opsgenie and incident.io at
  `POST /api/v1/intake/{vendor}/{workspace}`, authenticated with the workspace intake secret as a
  bearer token or `?token=`. Each vendor maps an alert to a resource by label, tag, custom field
  or a `[key]` in the title. Unmapped alerts are reported as ignored.
- Slack approvals. A connected Slack app posts each proposed change to a channel with Approve
  and Reject buttons, and updates the message when anyone decides. Clicks arrive signed
  (Slack signing secret, five-minute window), the Slack user is matched to a FlagMesh member by
  email, and the existing rules apply unchanged: approve permission, no self-approval, audit log.
  Slack failures never block a response; they are recorded as `slack.notify_failed`. Migration
  0005. Tested against a mocked Slack API only.
- Login, integrations and website copy rewritten in plain language. The website hero is an
  interactive, clearly labelled simulation instead of a screenshot.
- Vendor adapters are tested with representative payloads only, not against live vendor accounts.

## 2026-11-19, Sign-in, assistant, local stack with Flagsmith

### Built

- **Sign-in**: OIDC single sign-on (Microsoft Entra ID single-tenant, Google Workspace with
  optional hosted-domain restriction, any OIDC provider) using authorization code + PKCE, with
  server-side single-use state and nonce; email and password (scrypt, lockout); expiring
  session tokens revoked on sign-out; API tokens kept for automation and break-glass. Login page
  lists every provider and says inline when one is not configured. Admin "Test configuration"
  check per provider (redirect URI, discovery, client credentials). Migration `0002`.
- **Assistant**: "Ask" panel on every page with static per-page guidance and built-in answers;
  optional AI provider per workspace (Anthropic or OpenAI-compatible), key encrypted with
  `FLAGMESH_SECRET_KEY` (Fernet) and never returned to a browser. Migration `0003`.
- **UI**: warmer light theme, tinted sidebar, softer panels; Overview explains the
  map → detect → respond workflow and shows setup progress computed from real data.
- **Local stack**: `scripts/quickstart.py` (and `make up`) starts FlagMesh with Flagsmith
  2.287.0 (pinned), bootstraps Flagsmith through its REST API, creates a demo workspace with an
  owner and an approver, and seeds demo data. Ports: Flagsmith 8000, API 8080, UI 3000,
  website 4321. `scripts/validation/e2e_local.py` exercises the workflow against it.

### Verified

| Check | Result |
|---|---|
| Backend tests (pytest, SQLite) | 33 passed (adds password, lockout, expiry, OIDC against a mock IdP with RS256 JWKS, bad nonce/audience/unverified email/unknown key, SSO check, assistant settings and proxy) |
| Alembic 0001 → 0003 upgrade, downgrade to 0001, upgrade (fresh SQLite) | Succeeded |
| Ruff; frontend lint, typecheck, vitest | Clean; 8 tests passed |
| `python scripts/quickstart.py up` on Docker Desktop (Windows) | Exit 0; all containers healthy |
| `scripts/validation/e2e_local.py` against local Flagsmith 2.287.0 | Password sign-in for two users; incident declared; blast radius found both AI features; prior state read from Flagsmith; self-approval refused (403); second-person approval; worker wrote both flags and verified by read-back; values confirmed directly in Flagsmith; audit chain intact |
| Headless Edge, 1440 px and 390 px | Login through the form, Overview, Blast Radius, Integrations, Settings, assistant answer; light and dark; no console errors; no horizontal overflow on mobile login |
| File length check | 169 files, 0 over 600 lines |

### Not verified

- SSO against real Microsoft Entra ID or Google: tested only against a mock identity provider.
- The AI provider path against a live model: tested with a stubbed OpenAI-compatible endpoint.

## 2026-11-19, v0.1 vertical slice

### Built

- **Backend** (`app/backend`, FastAPI, SQLAlchemy 2, Alembic, PostgreSQL): registry of features,
  resources, dependencies and fallbacks; incident lifecycle with enforced transitions; reverse-BFS
  blast radius with path confidence and coverage gaps; mitigation and recovery requests with
  two-person approval; hash-chained audit log; Alertmanager and HMAC-signed webhook intake;
  RBAC with seven roles; CLI for bootstrap, members and break-glass tokens.
- **Worker** (`app/workers/worker.py`): PostgreSQL job queue (`FOR UPDATE SKIP LOCKED`, backoff,
  dead state), executes approved requests through the Flagsmith Management API with drift check
  before and read-back verification after each write; stops on first failure.
- **Product UI** (`app/frontend`, Next.js 16, React 19, Tailwind 4): 13 workspace pages
  (Overview, Incidents + incident workspace, Blast Radius, Approvals, Feature Registry,
  Dependency Graph, Response Playbooks, Evidence, Releases, Audit Timeline, Integrations,
  Teams & Access, Settings), token sign-in with httpOnly cookies, server-side API proxy,
  light and dark themes.
- **Website** (`website/`, Astro 7): 9 pages plus 404, static, no third-party scripts.
- **Deployment**: `docker compose up --build` from the repository root (postgres, migrate, api,
  worker, frontend; optional `flagsmith` and `website` profiles).
  Hosted: Railway for the backend (`deployment/railway/api.json` with pre-deploy migrations,
  `worker.json`; Postgres from Railway) and Vercel for
  `app/frontend` (`vercel.json`; standalone output only outside Vercel). The API listens on
  `$PORT` and `postgres://` database URLs are rewritten to the psycopg driver.
- **Docs**: `decisions/` (this file, ARCHITECTURE, PRODUCT-CHARTER), `docs/research/`
  (findings, incidents), `docs/design/design-system.md`, `.claude/skills/flagmesh-ui`.

### Verified

| Check | Result |
|---|---|
| Backend tests (pytest) on SQLite | 17 passed |
| Backend tests on PostgreSQL 16 | 17 passed |
| Alembic upgrade → downgrade → upgrade on PostgreSQL; `alembic check` | Round trip succeeded; no model drift |
| Ruff | All checks passed (generated migration revisions excluded) |
| Frontend lint, typecheck, unit tests (vitest) | 0 errors; 8 tests passed |
| Frontend production build | Succeeded; 19 routes |
| Live smoke test: API + UI + seeded demo workspace on PostgreSQL | All 13 pages 200 with session, 307 to login without; proxy 401 without session; blast radius returned 2 transitive features and gaps; proposing without Flagsmith configured returned 503 `flagsmith_not_configured`; audit chain verified intact |
| Browser check (Chrome, desktop) | Sign-in, overview, incident workspace, response tab, dark theme, graph node selection |
| Headless Edge at 390 × 844, light and dark | 13/13 pages without horizontal overflow; no console errors; first Tab stop is the skip link |
| `docker compose build` | api, worker, migrate, frontend images built |
| Website (in `node:22-alpine`) | `astro check` 0 errors; 10 pages built; 0 broken internal links |
| File length check | 147 files, 0 over 600 lines |

### Fixed during verification

- Duplicate registry keys raised an integrity error instead of 409; now flushed inside the
  uniqueness guard.
- Connecting to PostgreSQL via `localhost` stalled ~5 s per connection on IPv6; tests use `127.0.0.1`.
- Graph node clicks were swallowed by pointer capture; capture now starts only after a drag.
- Coverage gaps listed stale relationships by internal ID; now `source -> target` keys.
- Three pages overflowed at 390 px (tab rows, key/value grids, role matrix); fixed.
- The "Flagsmith not configured" error named the wrong environment variable.

### Known limitations

- Feature Health posting is untested against a live instance. (Execution is now verified
  against a local Flagsmith 2.287.0; see the entry above.)
- Environments with Flagsmith v2 feature versioning are refused for mitigation and recovery.
- Releases module is a placeholder.
- Workspace intake secrets are stored in plaintext in the database.
- Local Node 22.12 is below Astro 7's minimum (22.23.4); the website builds only in the container.
  jsdom is pinned to 26.1.0 for the same reason.
- No customer interviews yet; every product assumption in PRODUCT-CHARTER.md is unvalidated.
- Licence: Apache-2.0, LICENSE file added at the repo root.
