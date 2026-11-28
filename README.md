# FlagMesh

**Kill switches that know what broke.** Open-source, self-hosted incident response for teams
using [Flagsmith](https://www.flagsmith.com/).

**The problem.** A shared dependency fails: an AI vendor, a search cluster, a payment provider.
Several features break at once, and during the incident nobody can say quickly which flags lean
on that dependency, which ones have a safe fallback, or who may change them. Flag changes made
under pressure go to the wrong environment, skip review and leave no record.

**What FlagMesh does.** Three ideas: your **features** depend on **services**, and each feature
has a **backup**, a flag change that keeps it safe when one of those services fails.

1. **Set up once.** In the app, add your services (vendors, AI providers, databases), then your
   features: pick each one's Flagsmith flag (or create it from FlagMesh), tick the services it
   needs, and describe its backup ("when the AI provider fails, switch `ai_summary_provider` to
   `anthropic`").
2. **Detect.** Alerts from Datadog, PagerDuty, Opsgenie, incident.io, Grafana, Alertmanager,
   Airflow, DataHub or a signed webhook mark a service as degraded. A service with no evidence
   stays UNKNOWN; it is never shown as healthy.
3. **Respond.** FlagMesh shows which features are affected (the blast radius, with paths and
   confidence) and dry-runs their backups against your live flags. Each role does its part: an
   **engineer** proposes, the **incident commander** approves in the app or with one tap in
   **Slack**, **leadership** follows the business view, and nobody approves their own change.
   FlagMesh then applies the change through Flagsmith's API, reads it back to verify, marks the flag unhealthy in Flagsmith, and records everything in a tamper-evident
   activity log. Recovery puts every flag back the same way and marks it healthy.

**[Join our Slack](https://join.slack.com/t/flagmesh/shared_invite/zt-4inxbjouo-6spPizhjCcOc6oIgDcbjCg)** for questions, feedback
and the live approval demo.

> v0.1. See [decisions/BUILDLOG.md](decisions/BUILDLOG.md) for exactly what is verified.

## In 60 seconds

| Step  | What you do                                                                     | What you see                                                                                                                                                    |
| ----- | ------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Run   | `python scripts/quickstart.py up` (Docker, Python 3.10+)                      | FlagMesh on :3000 and a self-hosted Flagsmith on :8000, already wired together, with an example app (features, services, backups)                               |
| Break | `python datasets/replay_incident.py openai --resource fireworks-ai --gap 300` | A real OpenAI outage arrives as live alerts; FlagMesh shows the two features it breaks                                                                          |
| Fix   | Engineer proposes the backups, Incident commander approves (app or Slack)       | In Flagsmith, `ai_summary_provider` now serves `anthropic`, `doc_enrichment` is off, and the flag's Health tab says Unhealthy with a link to the incident |
| Undo  | When OpenAI posts "resolved", approve recovery                                  | The flags go back to exactly what they were and Health clears                                                                                                   |

Take Flagsmith away and nothing happens: every backup *is* a Flagsmith flag change, read,
written and verified through its Management API. Incidents come from the live status watch (about
70 public status pages) or your alerting tools; the replay above uses a real past outage, so the
demo needs no invented data. Full walk-through in [Try it](#try-it).

## How it uses Flagsmith

Flagsmith stays the source of truth for flags. FlagMesh talks to it only through the Management
API with an organisation key kept on the server, never through its database, and every write is
in the activity log.

| When                       | FlagMesh asks Flagsmith to                                                                            |
| -------------------------- | ----------------------------------------------------------------------------------------------------- |
| You set up a feature       | list projects, environments and flags, or create a new flag                                           |
| You look at a feature      | show the flag's live state in every environment                                                       |
| A backup is proposed       | read the current state, which becomes the "before" and the dry-run                                    |
| The incident commander approves | check nothing drifted, write the state, read it back to verify                                        |
| The backup is on           | mark the flag **Unhealthy** in Feature Health, with a link to the incident                      |
| The service recovers       | put every flag back the same way and mark it **Healthy**                                        |
| An admin opens Connections | set up Flagsmith's own integrations (Grafana, Datadog, Slack and others) and Feature Health providers |

So someone looking at the flag in Flagsmith sees that it changed, why, and where the incident is.
The `contrib/` Airflow notifier and DataHub action also post to Flagsmith Feature Health on their
own, without FlagMesh.

## Try it

Needs Docker (with Compose v2) and Python 3.10+.

```bash
python scripts/quickstart.py up      # or: make up
```

This starts FlagMesh with a self-hosted Flagsmith 2.287.0 (pinned) and sets both up through their
APIs: a Flagsmith project with three flags and Feature Health, a FlagMesh workspace with one demo
person per role (admin, incident commander, engineer, leadership), and demo services, features and backups.

|                   | URL                               |
| ----------------- | --------------------------------- |
| FlagMesh UI       | http://localhost:3000             |
| FlagMesh API docs | http://localhost:8080/api/v1/docs |
| Flagsmith         | http://localhost:8000             |

Then break something and fix it:

1. Replay a real OpenAI outage into FlagMesh as live alerts, its three status-page updates five
   minutes apart so it stays live while you work:
   `python datasets/replay_incident.py openai --resource fireworks-ai --gap 300`.
2. At http://localhost:3000 choose **Use a demo account** and sign in as the **Engineer**. Open
   the incident, **Mark suspected**, and on its Response tab propose both backups.
3. Sign out, sign in as the **Incident commander** and approve in **Approvals**. FlagMesh applies the
   change through Flagsmith and reads it back to verify.
4. In Flagsmith (http://localhost:8000, sign-in in `.flagmesh/credentials.txt`), Demo app,
   Production: `ai_summary_provider` now serves `anthropic`, `doc_enrichment` is off, and the
   flag's **Health** tab shows an Unhealthy event from FlagMesh with a link to the incident.
5. Recover. Recovery needs evidence that the vendor is healthy *after* the backup went on:
   OpenAI's own "resolved" update arrives about ten minutes into the replay (or the Incident commander
   reports the service healthy in **Services**). Then the Engineer proposes recovery from
   **Approvals** and the Incident commander approves it. The flags go back and the Health tab clears.

`python scripts/validation/e2e_local.py` runs the same loop without a browser and checks every
step in Flagsmith directly.

Sign-in details are in `.flagmesh/credentials.txt` (git-ignored). **Use a demo account** appears
because the quickstart sets `FLAGMESH_DEMO_ACCOUNTS`; leave it empty in production, since anyone
who can open the sign-in page sees those passwords. Other commands: `status`, `logs`, `down`
(keeps data), `nuke --yes` (deletes local data). To use Flagsmith Cloud or your own Flagsmith
instead, set `FLAGMESH_FLAGSMITH_API_URL` and `FLAGMESH_FLAGSMITH_API_KEY` in `.env` and run
`docker compose up --build`.

| Variable                                  | Default                   | What it does                                                                        |
| ----------------------------------------- | ------------------------- | ----------------------------------------------------------------------------------- |
| `FLAGMESH_FLAGSMITH_API_URL`            | Flagsmith Cloud           | Management API of the Flagsmith that holds your flags (quickstart: the bundled one) |
| `FLAGMESH_FLAGSMITH_API_KEY`            | empty                     | Organisation API key; stays on the server, never in the browser                     |
| `FLAGMESH_FLAGSMITH_UI_URL`             | from the API URL          | Where "Open in Flagsmith" links point                                               |
| `FLAGMESH_FLAGSMITH_FEATURE_HEALTH_URL` | empty                     | Feature Health webhook, so incidents show on the flag in Flagsmith                  |
| `FLAGMESH_SECRET_KEY`                   | none                      | Signs sessions; quickstart generates one                                            |
| `FLAGMESH_PUBLIC_URL`                   | `http://localhost:3000` | Links in Slack, email and reports                                                   |
| `FLAGMESH_STATUS_WATCH_ENABLED`         | `true`                  | Watch vendor status pages and open incidents                                        |
| `FLAGMESH_DEMO_ACCOUNTS`                | `[]`                    | One-click demo sign-in; leave empty in production                                   |

Everything else (SSO, Slack, alerts) is optional and listed in [.env.example](.env.example).

## Using it

Each role gets its own sidebar: leadership sees Command center, Reliability, Incidents,
Requests and the Activity log; engineers and incident commanders add Approvals, Features, Services and the
map; only admins see Settings and Team & access. Non-admins see teammates' names and roles, not
their emails. The backend enforces every permission regardless of what the sidebar shows.

| Page                                         | What it is for                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Command center**                     | Every role starts with a **live strip**: a ticker of what the outage radar sees now (your vendors first) and status-page style bars for each service over the last 24 hours (grey where there is no evidence). Then a view per role: commanders get a ticking clock on the oldest open incident and "Needs you"; engineers get "Your work" (their proposals, requests for engineers, features with no backup). A status hero (incident, attention, all clear or not set up) with the one button that helps, features affected now, time to backup and vendors with issues. Two views: **Leadership** (business view: a **live pulse** with a heartbeat line per key service that beats at its recorded health (flat grey when there is no evidence), a sliding line of activity-log events per minute, outages worldwide and a ticking time since the last incident; then availability, estimated outage cost, time to safety and incidents, each against the previous period with a weekly trend; user impact week by week; how fast the team responds against vendors' own fix times; recovery readiness by criticality; severity mix; how incidents were detected; vendor risk; the costliest incidents) and **On-call** (what needs you, and a live feed: **Outages worldwide** from the outage radar, or **This workspace**).                                                                                                                                              |
| **Reliability**                        | One screen of charts, little text. **Overview**: availability ring, time to backup, approval and resolve, incidents and what each incident saved; a race (your time to backup vs DORA's top band vs vendors' own fix times vs the slowest vendor) with how many times faster you are; DORA 2025 recovery and change-failure distributions with "You" on your band; published cost-of-downtime numbers, each linked to its source; your services over 24 hours; vendor fix times live or provider post-mortems; weekly impact. Cards that answer the same question flip instead of stacking. **Live outages** (the outage radar: about 70 public sources, below) and **Vendor status** (18 public status pages, refreshed every minute).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| **Incidents**, **Approvals**     | The response: blast radius, proposed backups with dry-run, approval by role, execution and recovery. Both are card grids with search, time and type filters and pages. An approval opens in a drawer with a **before/after preview**: drag the slider and the service, feature and flag map redraws from the request's recorded states.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| **Reports & alerts**                   | **Reports**: a card per template with its incident or period and a Generate button, then a searchable library with who can see each report (private, or a link with its view count). One click from a template (executive incident brief, post-incident review, reliability report, vendor risk review) to a FlagMesh-branded, frozen snapshot of measured data. Share a read-only link that expires (1 to 90 days, revocable, views counted), email it, send it to Slack, or save it as a PDF. Incidents have an **Executive brief** button. **My alerts**: a card per channel (email, Slack, Teams) with one-click setup, a rules table and a delivery log. Each person picks Slack (a direct message or a channel), email or Microsoft Teams and the events (incident opens, backup needs approval, applied, failed, resolved, my request answered) with a severity floor; **Email me** and **Slack me** are one click and send a test. Every share, send and delivery is recorded. **By role**: leadership generates the executive brief, reliability and vendor risk reports; engineers the post-incident and vendor risk reviews; commanders and admins all four. Sharing a link or sending a report outside FlagMesh (`report.share`) and alerting a shared Slack channel or Teams (`alert.channel`) are for leadership, commanders and admins; engineers get email and Slack DMs. You only get alerts you can act on: "a backup needs approval" only for approvers. |
| **Requests**                           | Anyone asks the team from dropdowns, not a blank form: pick what (a question, a backup, a dependency, a problem, a review, access, a tool, a vendor or budget), pick the service, feature or incident it is about from a list, then a ready-made question ("Why don't we have a backup for this?", "What did this incident cost us?") or type your own. **Ask about this** is on every service, feature and incident. The role that owns the work picks it up and closes it. Access requests are seen only by the asker and admins and are never self-granted. All audited.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| **Features**                           | For every role (leadership reads, builders edit). A coverage bar, filters (at risk now, no backup, protected, criticality, search) and cards: protected, no backup or at risk now, with the services each needs. A card opens a drawer with dependencies, backups and the flag's **live state in every Flagsmith environment**. **New feature** creates the feature, its dependencies and a backup in one transaction. **Import** brings features in from Flagsmith flags (one click each), a Backstage `catalog-info.yaml` (also the Port, OpsLevel and Cortex shape: components, resources, `dependsOn`, tier, owner) or a spreadsheet. Cards show the logos of the services each feature needs and what an hour down costs; the page totals the hourly cost and how much of it has no backup. Anyone who can't edit asks for a backup from the drawer and engineers see "N requests waiting on you".                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| **Services**, **Dependency map** | **Connect your stack**: pick from about 60 vendors FlagMesh already watches (AI providers, clouds, data, dev tools, SaaS) and each becomes a service whose public status page opens incidents here, with no webhook to set up; or paste a CSV or JSON list from Backstage, a CMDB or a spreadsheet; or jump to the monitoring integrations (Datadog, Grafana, PagerDuty, Opsgenie, DataHub, Airflow). Health per service with a 24-hour bar on each card, filters (in trouble, features exposed, no evidence) and the features each one would break, marked where they have no backup; the map runs Features to Services to Vendors and data, lights the whole path on hover and colours lines into a failing service. Each service shows its monthly cost; the page totals spend, spend per year, spend on services no feature uses and the top five. Costs are typed in by engineers, leadership or admins (`cost.write`), never guessed. Engineers ask leadership for a second vendor, budget or capacity with a **Request vendor or budget** button; leadership answers with **Decide budget** (add to or cut a service's monthly budget, with a reason, `budget.decide`), and the page lists every decision.                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| **Settings**                           | Top tabs: General, Workspaces, Appearance; admins also see Connections, Sign-in, Slack approvals and AI assistant.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| **Team & access**                      | **People**: the team directory; admins add people (one-time password, SSO or break-glass token), change roles, reset passwords and remove people. **Roles**: what each role sees and can do. **Directory** (admins): sync people and groups from Microsoft Entra ID, Okta, Google Workspace or any SCIM 2.0 directory, and give each group a role.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| **Activity log**                       | Every change, hash-chained.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |

**Outage radar.** The server checks about 70 public sources on their own schedules and merges
what they report into one feed: about 60 vendor status pages (Atlassian Statuspage API), Google
Cloud, AWS Health, Azure, Slack and Heroku status, IODA internet outage detection (Georgia Tech),
Hacker News stories about outages and GDELT news. Cloudflare Radar outages join when
`FLAGMESH_CLOUDFLARE_RADAR_TOKEN` (a free Cloudflare API token) is set. Every source shows when it
was last checked and whether it answered; a source that fails says so and contributes nothing.
Items about a vendor you registered as a service are marked **You use it** and link to what
breaks. **Status watch:** the worker reads the radar every two minutes, and an ongoing vendor or
cloud incident about a registered service opens (or joins) an incident through the normal intake,
source `status_page`, deduplicated by the vendor's incident id; the vendor's "resolved" resolves
the signal. History never opens anything. `FLAGMESH_STATUS_WATCH_ENABLED` (true),
`FLAGMESH_STATUS_WATCH_SECONDS` (120), `FLAGMESH_STATUS_WATCH_MIN_IMPACT` (minor). Sources and limits are listed in [datasets/README.md](datasets/README.md).

**Roles.** Four: **Admin** (everything, including connections, sign-in and members),
**Incident commander** (opens and runs incidents, proposes and approves backups), **Engineer**
(maps features to services, raises incidents, proposes backups, never approves) and
**Leadership** (the business view; reads everything and raises requests). Nobody approves their
own change. The older names (responder, viewer, observer…) still parse. Each role sees only what
it uses: the Command center opens on **Leadership** for leadership, **On-call** for incident
commanders and engineers, and both (with a switch) for admins; admin-only settings are hidden from
other roles, and anything a role cannot do is replaced by one line naming who can. The
quickstart creates one demo person per role; **Use a demo account** on the sign-in page lists them
all with the demo flow: the Engineer proposes, the Incident commander approves, FlagMesh applies and checks.

Ctrl+K (or **Jump to…**) reaches everything else: what-if analysis, recent flag changes, backups
by service and raw health signals.

Every long list is paged. Flagsmith is read and written only through its Management API with
the key on the server; FlagMesh never stores a copy of your flags.

## Connections

**Settings → Connections** (admins) shows one card per tool. A card's drawer holds every
part of that tool: alerts into FlagMesh, FlagMesh checking the tool with a read-only call (URL and
token stored encrypted, shown masked), and the Flagsmith integration that sends flag changes to it
(Grafana, Datadog, New Relic, Dynatrace, Sentry, webhooks, Amplitude, Segment, Mixpanel, Heap,
RudderStack, Slack), saved through Flagsmith's Management API and audited. Prometheus' card also
adds a Flagsmith **Feature Health** provider so alerts mark flags unhealthy inside Flagsmith. The
Flagsmith account card turns on Feature Health for FlagMesh's own changes.
Untested connections show as unknown, never as connected.

**Several Flagsmith organisations.** The Flagsmith account card at the top of Connections sets
the account this workspace uses: API URL and organisation API key, stored encrypted. Without one,
the workspace uses the server's (`FLAGMESH_FLAGSMITH_API_KEY`). Add a workspace per organisation
or team in **Settings → Workspaces** and switch between them from the workspace pill in the
sidebar; each has its own features, incidents, approvals and activity log.

### Alert intake

Register the service in FlagMesh first, then point the tool at FlagMesh. Each call carries the
workspace's intake secret as `Authorization: Bearer <secret>` (or `?token=` for tools that cannot
set headers).

| Tool           | Endpoint                                    | How the alert names the service                                                               |
| -------------- | ------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Datadog        | `/api/v1/intake/datadog/{workspace}`      | tag `flagmesh_resource:<key>`                                                               |
| PagerDuty      | `/api/v1/intake/pagerduty/{workspace}`    | PagerDuty service name, or `[<key>]` in the title                                           |
| Opsgenie       | `/api/v1/intake/opsgenie/{workspace}`     | tag `flagmesh_resource:<key>`                                                               |
| incident.io    | `/api/v1/intake/incident_io/{workspace}`  | custom field `flagmesh_resource`, or `[<key>]` in the name                                |
| Grafana        | `/api/v1/intake/grafana/{workspace}`      | label `flagmesh_resource`                                                                   |
| Alertmanager   | `/api/v1/intake/alertmanager/{workspace}` | label `flagmesh_resource`                                                                   |
| Apache Airflow | `/api/v1/intake/airflow/{workspace}`      | `FlagMeshNotifier(resource=...)`, or DAG tag `flagmesh_resource:<key>`                    |
| DataHub        | `/api/v1/intake/datahub/{workspace}`      | dataset name (`analytics.orders` becomes `analytics-orders`), or `flagmesh_resource`    |
| Anything else  | `/api/v1/intake/webhook/{workspace}`      | HMAC-SHA256 signed JSON (`X-FlagMesh-Signature`, `X-FlagMesh-Timestamp`, 5-minute window) |

Alerts that cannot be matched to a registered service are reported back as ignored, not guessed.
Repeated alerts are de-duplicated on (source, fingerprint).

### Data pipelines: Airflow and DataHub

Flagsmith's Feature Health takes Grafana / Alertmanager alerts and a generic webhook; it has no
Airflow or DataHub source, yet that is where data-driven features (recommendations, AI) break.
Two adapters close that gap, each with a FlagMesh mode and a Flagsmith-only mode:

- `contrib/airflow/flagmesh_notifier.py`: an Airflow `BaseNotifier` (3.x, and 2.6+ import path)
  for DAG or task `on_failure_callback` / `on_success_callback`. `FlagMeshNotifier` sends the DAG,
  task, state, error and log link to FlagMesh; `FlagsmithFeatureHealthNotifier(features=[...])`
  marks those flags unhealthy in Flagsmith on failure and healthy on success.
- `contrib/datahub/flagmesh_action.py`: a DataHub Actions action. Assertion results arrive as
  `EntityChangeEvent_v1` (`RUN` / `COMPLETED`, verdict in `assertionResult`); incidents arrive as
  a `MetadataChangeLogEvent_v1` for the `incidentInfo` aspect (open-source DataHub emits no
  incident change event). `FlagsmithFeatureHealthAction` finds the dataset's
  `flagsmith_feature:<flag>` tags (the label name Flagsmith's Grafana integration uses) and marks
  those flags unhealthy or healthy; `FlagMeshAction` sends the event to FlagMesh.

Both post the documented Feature Health webhook payload, never fail the pipeline on a network
error, and are written to be contributed to Flagsmith. Checked live on 20 Nov 2026 against
Airflow 3.3.0 (scheduler and `airflow dags test`), DataHub 1.5.0.6 (real incidents and assertion
results) and Flagsmith 2.287.0. In Airflow 3.3, `airflow dags test` cannot run DAG-level notifier
callbacks (an Airflow limitation); task-level ones work there, and both work under the scheduler.
Try the FlagMesh side against the running demo with sample events:

```bash
python scripts/demo_data_pipeline.py setup     # pipeline, dataset, flag and feature with a backup
python scripts/demo_data_pipeline.py break     # Airflow DAG failure + DataHub incident -> incident
python scripts/demo_data_pipeline.py recover   # success + RESOLVED
```

## Slack approvals

The incident commander should not have to open a laptop to approve a backup. When an engineer
proposes one, FlagMesh posts it to your incident channel:

| In the Slack message | What it says                                                                         |
| -------------------- | ------------------------------------------------------------------------------------ |
| Title                | "Fallback plan needs approval" (or "Recovery plan…")                                 |
| Why, asked by        | the reason and the engineer who proposed it                                          |
| Each flag            | `ai_summary_provider` in Production: `openai` → **`anthropic`**                       |
| Buttons              | **Approve**, **Reject** (asks to confirm; nothing changes), **Open in FlagMesh** |

After a decision the message updates in place with who decided, and the buttons go away. Slack is
another place to click, never a way around the rules: the Slack user is matched to a FlagMesh
member by verified email, their role must allow approving (incident commander or admin), nobody
approves their own change, and every decision lands in the activity log, the same as in the app.
If Slack is down or misconfigured the incident goes on in the app; the failure is logged.

Set it up as an admin: Settings → **Slack approvals** shows an app manifest. Paste it into Slack
(**Create New App → From a manifest**), install it, then save the channel ID, bot token (`xoxb-…`)
and signing secret; they are stored encrypted and never shown again. Slack must reach
`{FLAGMESH_PUBLIC_URL}/api/integrations/slack/{workspace}` over HTTPS, so for a local stack use a
tunnel (for example `cloudflared tunnel --url http://localhost:3000`) and set
`FLAGMESH_PUBLIC_URL` to it. The same app also delivers personal alerts as direct messages (see
below), and each role only gets the events it may act on.

**Join Slack with the same email.** Slack users are matched to FlagMesh members by email, so until
your sign-in email is in the team's Slack, every page shows a prompt with the invite link
(`FLAGMESH_SLACK_INVITE_URL`) and an **I've joined** check. It goes away once Slack knows the
email; if Slack cannot answer, it stays (never assumed joined).

## Alerts and reports

The worker reads the activity log every 15 seconds (`FLAGMESH_ALERTS_SECONDS`) and sends each
person's alerts once: Slack through the connected app (a direct message found by email, or a
channel), Microsoft Teams through a Workflows webhook (stored encrypted, never shown again), email
over SMTP (`FLAGMESH_SMTP_HOST`, `_PORT`, `_USER`, `_PASSWORD`, `_STARTTLS`, `_FROM`). The compose
stack includes **Mailpit**, a local inbox at http://localhost:8025, so demo email never leaves the
machine. A shared report is served at `/r/<token>` without sign-in: only its frozen snapshot, until
it expires or is turned off.

## Real outage data

`datasets/` holds 800 real incidents (687 of them from 2026, refreshed 2026-11-22) from the public status pages of 18 vendors (OpenAI,
Anthropic, Cloudflare, GitHub, Twilio, Supabase and others), with every status update in order.
Replay one into a running FlagMesh as live alerts, or refresh the snapshot:

```bash
python datasets/replay_incident.py openai --resource fireworks-ai   # or: make replay VENDOR=openai RESOURCE=fireworks-ai
python datasets/fetch_vendor_incidents.py                           # or: make datasets
```

See [datasets/README.md](datasets/README.md) for sources, schema and caveats. Reliability also
fetches the last 50 incidents of each vendor live and shows eight published benchmarks, the newest
edition of each (DORA 2025, New Relic 2026, Splunk with Oxford Economics 2026, Uptime Institute
2026 and 2025, PagerDuty 2024, ITIC 2024) and real provider
post-incident reports, each with its link.

## Sign-in

All sign-in options end in a 12-hour server-side session kept in an httpOnly cookie.

- **Single sign-on (OIDC)**: Microsoft Entra ID, Google Workspace, or any OIDC provider (Okta,
  Auth0, Authentik). Authorization code flow with PKCE; ID tokens are checked for
  signature, issuer, audience, expiry and nonce. Unconfigured providers appear on the sign-in
  page as "Not configured", with the settings to add.
- **Email and password**: scrypt hashes, lockout after 5 failures. Set a password with
  `docker compose exec api python -m app.cli set-password --email you@example.com`.
- **API token**: for automation and break-glass accounts, which keep working when the identity
  provider is down.
- **Create an account**: with `FLAGMESH_SELF_SIGNUP=true`, the sign-in page offers **Create an
  account**. Either create a new company (you become its admin and connect your own Flagsmith
  account; the server's Flagsmith is never shared with it) or join a company created that way as
  Engineer, Incident commander or Leadership (never Admin). Capped at 30 sign-ups an hour, logged
  as `member.self_registered`. Off by default.
- **Read-only demo**: workspaces listed in `FLAGMESH_READ_ONLY_WORKSPACES` (for example `demo`)
  can be opened by anyone with a demo account and changed by nobody. The API refuses every write
  with `403 read_only`, the UI hides actions and shows a banner, and sign-up never offers them.

**Company directory sync.** Team & access, **Directory** keeps the team in step with the
directory you already run, so joiners, movers and leavers need no FlagMesh admin:

- **Microsoft Entra ID, Okta, other SCIM 2.0** push people and groups to
  `{FLAGMESH_PUBLIC_URL}/api/scim/v2` with a bearer token made on that page (shown once, stored
  as a hash). The page has the exact admin-console steps for each.
- **Google Workspace** is read every 30 minutes by the worker: a service account with
  domain-wide delegation and two read-only Admin SDK scopes, plus the groups to sync.
- Each group gets a role; the highest wins, and people in no mapped group get the default role
  (No access unless you choose one). Deactivated or suspended people lose access on the next
  change. The last admin is never removed or demoted; that is shown as a warning instead.
  Synced people are marked **directory** and their role is changed there, not by hand.
  Disconnecting keeps everyone's current role. Every change is in the activity log.

SSO users must be added first (Team & access, **Add person**, directory sync, or `python -m app.cli add-user`) unless their email domain is in
`FLAGMESH_SSO_ALLOWED_DOMAINS`, in which case they join `FLAGMESH_SSO_DEFAULT_WORKSPACE` with
`FLAGMESH_SSO_DEFAULT_ROLE` on first sign-in.

**Set it up from the app.** A workspace admin connects Microsoft, Google or any OIDC provider in
Settings → Sign-in, with no restart. Client secrets are encrypted with `FLAGMESH_SECRET_KEY` and
never sent back to a browser; settings saved there override the `FLAGMESH_OIDC_*` environment
variables below, which keep working for automated deployments.

The redirect URI to register with every provider is `{FLAGMESH_PUBLIC_URL}/auth/sso/callback`,
for example `http://localhost:3000/auth/sso/callback`.

### Microsoft Entra ID

1. Entra admin center → App registrations → New registration. Supported account types: *this
   organizational directory only*. Redirect URI: platform **Web**, the URI above.
2. Certificates & secrets → New client secret. Copy the value.
3. Set `FLAGMESH_OIDC_MICROSOFT_TENANT_ID` (Directory ID), `_CLIENT_ID` (Application ID) and
   `_CLIENT_SECRET` in `.env`, then `docker compose up -d api`.
4. Optional: Enterprise applications → the app → Properties → *Assignment required* = Yes, then
   assign the users or groups allowed to sign in.

Users are matched by their stable object ID after the first sign-in. Guests sign in with their
home email address.

### Google Workspace

1. Google Cloud Console → APIs & Services → OAuth consent screen: *Internal*.
2. Credentials → Create OAuth client ID → *Web application*, authorized redirect URI as above.
3. Set `FLAGMESH_OIDC_GOOGLE_CLIENT_ID`, `_CLIENT_SECRET` and, to accept only your domain,
   `FLAGMESH_OIDC_GOOGLE_HOSTED_DOMAIN`.

### Checking a provider

A workspace admin can test a provider without anyone signing in:
`POST /api/v1/workspaces/{workspace}/sso/{microsoft|google|oidc}/check`. It reports the redirect
URI to register, whether the issuer is reachable, and whether the client ID and secret are
accepted.

## Assistant

Every page has an **Ask** button (or Ctrl+/) that explains what the page does and answers common
questions with built-in answers. A workspace admin can add an AI provider in Settings: Anthropic,
or any OpenAI-compatible API (OpenAI, Azure OpenAI, a local Ollama). The key is encrypted with
`FLAGMESH_SECRET_KEY` on the server and never sent back to a browser. Only the question and the
page description go to the provider, not workspace data.

## Deploy: Railway and Vercel

The backend (Postgres, API, worker) runs on Railway; the UI runs on Vercel from `app/frontend`.
The browser only ever talks to Vercel: the Next.js server calls the API server-to-server, so
session cookies stay first-party and no CORS setup is needed.

1. **Railway project.** New Project, Deploy PostgreSQL. Then add two services from this GitHub
   repository, `flagmesh-api` and `flagmesh-worker`. In each service's Settings, set
   **Config-as-code** to `deployment/railway/api.json` or `deployment/railway/worker.json`.
   The API runs `alembic upgrade head` before each deploy and is health-checked on
   `/api/v1/readyz`; the worker runs `python worker.py` from the same image.
2. **Variables on `flagmesh-api`:**
   - `FLAGMESH_DATABASE_URL` = `${{Postgres.DATABASE_URL}}` (the `postgresql://` URL is
     rewritten to the psycopg driver)
   - `FLAGMESH_ENVIRONMENT` = `production`
   - `FLAGMESH_SECRET_KEY` = output of `python -c "import secrets; print(secrets.token_urlsafe(48))"`
   - `FLAGMESH_FLAGSMITH_API_KEY` = your Flagsmith Organisation API key
   - `FLAGMESH_PUBLIC_URL`: set in step 4

   Then Settings, Networking, **Generate Domain** (the API listens on Railway's `PORT`).
3. **Variables on `flagmesh-worker`**, referencing the API so they stay in step:
   `FLAGMESH_DATABASE_URL` = `${{Postgres.DATABASE_URL}}`, and
   `${{flagmesh-api.FLAGMESH_SECRET_KEY}}`, `${{flagmesh-api.FLAGMESH_FLAGSMITH_API_KEY}}`,
   `${{flagmesh-api.FLAGMESH_PUBLIC_URL}}` for the variables of the same name. The worker needs
   no domain.
4. **Vercel.** Add New, Project, this repository, **Root Directory** `app/frontend`
   (framework Next.js is detected; `vercel.json` pins the commands). Environment variable
   `FLAGMESH_API_URL` = the API's Railway domain, e.g. `https://flagmesh-api.up.railway.app`.
   Deploy, then set `FLAGMESH_PUBLIC_URL` on `flagmesh-api` to the Vercel URL and redeploy
   both Railway services. Register `{FLAGMESH_PUBLIC_URL}/auth/sso/callback` with your identity
   provider if you use SSO.
5. Create the first workspace and admin from the API service (`railway ssh`, or
   `railway run` locally):
   `python -m app.cli bootstrap --workspace acme --name "Acme" --email ops@example.com`
   (prints a token once), then `python -m app.cli set-password --email ops@example.com`.

Optional settings from `.env.example` (SMTP, OIDC, Cloudflare Radar, Slack) go on
`flagmesh-api`, and on `flagmesh-worker` too for those the worker uses (SMTP, Slack). Without
SMTP, email is off and the UI says so. Leave `FLAGMESH_DEMO_ACCOUNTS` empty in production.

## Repository

| Path             | Contents                                                                                                                                                   |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `app/backend`  | FastAPI API, domain services, Alembic migrations, tests                                                                                                    |
| `app/workers`  | Job worker that executes approved Flagsmith changes                                                                                                        |
| `app/frontend` | Next.js product UI                                                                                                                                         |
| `website`      | Astro site, hosted separately and not part of the app stack (`cd website && npm run dev`, or `docker build -f deployment/docker/website.Dockerfile .`) |
| `deployment`   | Dockerfiles and Compose                                                                                                                                    |
| `decisions`    | Product charter, architecture, build log                                                                                                                   |
| `docs`         | Research findings and the design system                                                                                                                    |
| `scripts`      | Quickstart, validation and development helpers                                                                                                             |
| `datasets`     | Real vendor outage histories, fetcher and replay tool                                                                                                      |
| `contrib`      | Airflow notifier and DataHub action for FlagMesh and Flagsmith Feature Health                                                                              |

## Development

```bash
# backend
cd app/backend && uv venv && uv pip install -e ".[dev]" && pytest && ruff check .
# frontend
cd app/frontend && npm ci && npm run lint && npm run typecheck && npm test && npm run build
# repo checks
python scripts/validation/check_file_lengths.py
```

See [CONTRIBUTING.md](CONTRIBUTING.md). FlagMesh is an independent project and is not affiliated
with Flagsmith.
