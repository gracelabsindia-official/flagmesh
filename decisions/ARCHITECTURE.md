# FlagMesh Architecture

Status: v0.1 (19 Nov 2026). Consistent with `PRODUCT-CHARTER.md`. Implementation state is
recorded in `BUILDLOG.md`.

## 1. System boundaries

```
 Signal sources                 FlagMesh                                  Control plane
 ──────────────   ┌───────────────────────────────────────────────┐   ─────────────────────
 Alertmanager ──▶ │ Intake ─▶ Correlation ─▶ Incident             │
 Signed webhook ─▶│                              │                │
 Manual (UI/API) ▶│ Registry (features, deps) ─▶ Blast radius     │
                  │                              │                │
                  │ Action request ─▶ Approval ─▶ Job queue ──────┼──▶ Flagsmith Management API
                  │                              │   (worker)     │      (feature states)
                  │ Verification ◀───────────────┘                ├──▶ Flagsmith Feature Health
                  │ Audit log (hash-chained)                      │      webhook
                  └───────────────────────────────────────────────┘
 Browser ──▶ Product frontend (Next.js) ──▶ FlagMesh API only (never Flagsmith directly)
```

| Owner | Responsibilities |
|---|---|
| **Flagsmith** | Feature definitions, environments, segments, evaluation, rollouts, experiments, Feature Health display |
| **FlagMesh** | Dependency graph, incident context and correlation, blast radius, fallback declarations, approvals, execution coordination, verification, recovery, audit, identity and access for its own users |
| **Application** | Implements every fallback behaviour behind a flag. FlagMesh never assumes a fallback exists unless it has been declared with a target flag state and test evidence |

FlagMesh never writes to Flagsmith's database. It uses only the Management API and the Feature
Health webhook.

## 2. Components and deployment units

| Unit | Technology | Scales |
|---|---|---|
| `website/` | Astro static site | CDN |
| `app/frontend/` | Next.js (App Router), TypeScript, Tailwind | Stateless, horizontal |
| `app/backend/` | FastAPI, Pydantic v2, SQLAlchemy 2, Alembic | Stateless, horizontal |
| `app/workers/` | Python worker using the shared backend package; Postgres-backed queue | Horizontal; `SKIP LOCKED` |
| PostgreSQL | System of record, including the job queue | Vertical, plus replicas later |
| Mailpit (local only) | SMTP catcher for email alerts and reports; replace with any SMTP server | n/a |

Redis or Kafka are **not** used in v0.1. Postgres `FOR UPDATE SKIP LOCKED` gives durable,
transactional jobs at the expected volumes: incident actions number tens per hour, not
thousands per second. Revisit only if measured queue latency or throughput requires it.

## 3. Domain model (relational)

- `workspaces`; `users`; `memberships(user, workspace, role)`; `api_tokens(hash, user, revoked)`.
- `features(key, name, flagsmith_project_id, flagsmith_feature_name, owner_team, criticality)`.
- `resources(key, name, kind, owner_team, criticality, health, health_source, health_observed_at)`.
  - Kinds: service, vendor_api, ai_provider, data_pipeline, dataset, database, cloud_service,
    identity_provider, infrastructure, third_party_script.
  - Health: `unknown | healthy | degraded | unavailable | compromised`. **Unknown is never
    rendered or treated as healthy.**
- `dependency_edges(source_kind ∈ {feature, resource}, source_id, target_resource_id,
  provenance ∈ {declared, integration}, confidence ∈ {verified, declared, inferred},
  verified_at, evidence_url, failure_mode)`.
- `fallback_actions(feature_id, environment_key, action_type ∈ {disable, enable, set_value},
  target_value, expected_behavior, mitigates_resource_id?, last_tested_at, test_evidence_url)`.
- `signals(source, fingerprint, resource_key, status, severity, payload, incident_id)`.
- `incidents(title, state, severity, category, correlation_key, started_at, detected_at,
  resolved_at)` and `incident_resources`.
- `action_requests(incident_id, kind ∈ {mitigation, recovery}, status, requested_by,
  required_approvals, dry_run, reason)`.
  - `action_items(fallback_action_id, environment_key, flagsmith_feature_state_id, prior_state,
    target_state, result, verified)`.
  - `approvals(request_id, user_id, decision, comment)`.
- `jobs(kind, payload, status, attempts, max_attempts, run_after, idempotency_key,
  last_error, correlation_id)`.
- `audit_events(seq, workspace_id, actor, action, target, outcome, details, prev_hash, hash)`.
  Append-only. Each hash covers the previous hash plus the canonical event JSON.

A graph database is not justified. Blast radius is a breadth-first traversal over
`dependency_edges`. That is cheap for the expected graph sizes (≤10⁴ edges per workspace) and
can move to recursive CTEs if needed.

## 4. Blast-radius model

Input: a set of affected resources.

1. Traverse edges in reverse (who depends on X) up to depth 6. This collects transitive
   resources and features, with the path, depth and *path confidence* (the weakest edge
   confidence along the path).
2. For each affected feature, attach owner, criticality, Flagsmith link and the fallback actions
   that mitigate an affected resource or are generic.
3. **Coverage gaps**, always returned:
   - Features with no declared dependencies (unmapped).
   - Affected resources with no owner.
   - Edges not verified within 90 days (stale).
   - Affected features with no fallback.
4. The output states that coverage is limited to declared relationships.

## 5. Incident ingestion and processing

| Path | Contract |
|---|---|
| `POST /api/v1/intake/alertmanager/{workspace}` | Alertmanager webhook v4. Bearer token per workspace intake secret. `labels.flagmesh_resource` maps an alert to a resource |
| `POST /api/v1/intake/webhook/{workspace}` | Generic JSON. HMAC-SHA256 over the raw body in `X-FlagMesh-Signature: sha256=…`, plus a timestamp header with a 5-minute window to prevent replay |
| `POST /api/v1/intake/{grafana,datadog,pagerduty,opsgenie,incident_io}/{workspace}` | Native vendor payloads, bearer intake secret (or `?token=`). Each adapter maps an alert to a resource by label, tag, custom field or `[key]` in the title; unmapped alerts are returned as ignored |

`datasets/replay_incident.py` drives the signed webhook with real vendor status-page incidents,
one signal per status update, so the whole path can be exercised with real outage timelines.

Processing rules:

- **Deduplication.** By `(source, fingerprint)`. Repeat firings update the signal, not the
  incident count.
- **Correlation.** An open incident (alert, suspected or confirmed) for the same resource absorbs
  the signal; otherwise a new incident is created in state **alert**. Resolved and closed
  incidents are never silently reopened by a signal.
- **No automatic confirmation.** State promotion to *suspected* or *confirmed* is a human action
  recorded in audit. A `resolved` signal marks the resource healthy-observed but does **not**
  resolve the incident or trigger recovery.

## 6. Response and recovery engine

1. **Propose.** Choose fallback actions for affected features. The service validates each one
   against Flagsmith:
   - The feature exists in the environment.
   - The environment does not use v2 feature versioning. v0.1 refuses v2 environments with an
     explicit error rather than writing incorrectly.
   - It records the current state as `prior_state`.
2. **Approve.** RBAC requires the `approve` permission. The requester may not approve their own
   request. `required_approvals` defaults to 1 and the workspace policy may raise it.
3. **Execute.** An approved request enqueues one job, keyed for idempotency on the request id.
   The worker then:
   1. Applies items in order, at most 25 items per request (blast-radius limit; trend T4).
   2. Re-reads each feature state and marks it verified only if it matches the target.
   3. Stops on the first failure, leaving later items unexecuted and the request `failed`.
   4. Posts Flagsmith Feature Health (`unhealthy` for mitigation, `healthy` after recovery) to
      the project's "Webhook" provider, found through the Management API and re-based onto the
      API URL FlagMesh already reaches. The event names the environment and links to the
      incident; Flagsmith shows it on the flag's Health tab. No provider means no event; a
      failed post is audited and never fails the request.
4. **Dry run.** Validates and records the plan without writing to Flagsmith.
5. **Recovery.**
   - Allowed only when every mitigated resource has health `healthy` observed after the
     mitigation completed.
   - Targets are the captured `prior_state`.
   - Separate approval is required.
   - If the Flagsmith state changed since mitigation (drift), the item fails verification
     pre-check and needs a human decision.

## 7. API design

- REST under `/api/v1`, OpenAPI generated by FastAPI.
- Thin routers; services hold the logic; repositories hold the queries; `integrations/` holds the
  external adapters.
- Errors use the shape `{"error": {"code", "message", "details", "correlation_id"}}`.
- `X-Correlation-ID` is accepted or generated, echoed back and logged.
- Pagination: `limit` (≤200) and `offset`; the audit log uses a `before_seq` cursor so the whole
  chain is reachable. The UI pages every table client-side at 25 rows.
- Composite writes are one transaction: `POST /workspaces/{ws}/features/setup` saves a feature,
  its dependency edges and its backups together, or nothing.
- Flagsmith reads and writes go through `integrations/flagsmith` only. `GET
  /workspaces/{ws}/flagsmith/catalog` returns projects, environments, flags and each flag's live
  environment-default state (enabled, value, updated_at); `POST /workspaces/{ws}/flagsmith/flags`
  creates a flag (registry.write, audited). Nothing from Flagsmith is cached in FlagMesh's database.
- Connections (`workspace.admin`, all writes audited): `GET /workspaces/{ws}/connections`;
  `PUT|DELETE /connections/{kind}` and `POST /connections/{kind}/test` for prometheus,
  alertmanager, grafana, airflow, datahub and flagsmith (token encrypted with the secrets box, probed from
  the server with a 5 s timeout and no redirects); `GET /connections/flagsmith`, `PUT
  /connections/flagsmith/{spec}`, `DELETE /connections/flagsmith/{spec}/{id}` and `POST
  /connections/flagsmith-feature-health` wrap Flagsmith's integration and Feature Health
  endpoints. Secrets come back masked.
- Insights (`read`): `GET /workspaces/{ws}/insights/benchmarks` returns your medians (time to
  backup, approval and resolve over 90 days, null when there is no data), the published research
  list with sources, provider post-incident reports and live vendor resolution times from
  Statuspage (`/api/v2/incidents.json`, cached 15 min); `GET /insights/vendor-status` returns
  each vendor's live summary (cached 60 s; a page that fails is `unknown`).

### Airflow and DataHub, and the Flagsmith upstream design

FlagMesh accepts Airflow task and DAG callbacks at `/intake/airflow` and DataHub events at
`/intake/datahub`. In open-source DataHub (checked on 1.5.0.6), assertion results are
`EntityChangeEvent_v1` RUN/COMPLETED events with the verdict in `assertionResult`, and incidents
come only as `MetadataChangeLogEvent_v1` for the `incidentInfo` aspect; the action turns both into
one `{category, operation, entityUrn, parameters}` shape. In Airflow 3 a DAG-level callback's
task instance has no state, so the notifier takes the outcome from the DAG run. The same events
can go straight to Flagsmith: `FlagsmithFeatureHealthNotifier` (flags passed as `features=[...]`)
and `FlagsmithFeatureHealthAction` (flags from the dataset's `flagsmith_feature:<name>` tags, the
label name Flagsmith's Grafana integration uses) post `{feature, status, environment, reason}` to
a Flagsmith Feature Health webhook. They are written to be contributed to Flagsmith as Feature
Health sources alongside Grafana (not yet proposed): data failures mark the features they feed
unhealthy, where Flagsmith users already look.

## 8. Identity, RBAC, tenancy

| Role | Permissions |
|---|---|
| admin | all, including workspace settings, connections and members |
| commander | declare and manage incidents, propose and approve backups (incident commander); every report template; share reports; channel alerts |
| engineer | edit the registry (features, services, links, vendor catalog, bulk import, feature import from Flagsmith flags, Backstage catalogs or spreadsheets), set costs (`cost.write`), declare incidents, propose backups; post-incident and vendor risk reports; alerts by email or Slack DM only |
| leadership | read (business view), raise requests, set costs (`cost.write`), add or cut service budgets and answer vendor or budget requests (`budget.decide`, `resource` requests); executive, reliability and vendor risk reports; share reports (`report.share`); channel alerts (`alert.channel`) |

Nobody approves their own change, whatever the role. Members are managed through
`/workspaces/{ws}/members` (`routers/members.py`, `services/members.py`): every member can list
the directory (sign-in methods and last sign-in only for admins); admins add, change roles, reset
passwords and remove, never for themselves, so a workspace always keeps an admin. Break-glass
accounts stay Incident commanders. A password reset is refused when the person also belongs to a workspace
the admin does not run. Removing someone's last membership revokes all their tokens. A 403 reads
"Your role (Leadership) can't approve backups", never a permission name. The UI's role model
(`features/governance/roles.ts`, tested against this table) also decides which Command center
views each role gets. The seven v0.1 role names (owner,
platform_admin, incident_commander, release_manager, developer, data_owner, observer) still parse
as the role they became (`domain/enums.py`); migration 0007 rewrote stored memberships.

**Directory sync** (`services/directory.py`, `directory_admin.py`, `scim.py`,
`routers/scim.py`, `routers/directory.py`, `integrations/google_directory.py`, migration 0008).
One directory per workspace. SCIM 2.0 (RFC 7643/7644) at `/api/v1/scim/v2`, published through
the Next.js route `/api/scim/v2` without a session: Users and Groups with GET (filter
`attr eq "…"`), POST, PUT, PATCH and DELETE, written against what Entra ID (string booleans,
`members[value eq "…"]` removal, dotted no-path replaces) and Okta (PUT updates, push groups)
send. The bearer token is `fmscim_…`, stored as SHA-256. Google Workspace is a pull: JWT bearer
grant for a service account with domain-wide delegation, read-only Directory API, members of
configured groups (nested included), run by the worker every 30 minutes; the key is
Fernet-encrypted. After every change `apply()` reconciles one person: inactive → no membership;
otherwise the highest role of their mapped groups, else the default role, else none. Memberships
it creates carry `source = directory`; a manual member found in a mapped group is taken over.
It never removes or demotes the last admin (audited `outcome = blocked`, shown on the page).
Members API refuses role changes, removal and password resets for directory-managed people.
Disconnect turns them back into manual members. Writes are audited as actor
`integration:directory:<provider>`.

- **v0.1 authentication.** Opaque API tokens, stored as SHA-256 hashes. These also serve as
  local break-glass credentials independent of any external identity provider.
- **Phase 8.** OIDC (authorization code + PKCE, state, nonce, issuer and audience validation)
  for Entra ID, Google Workspace and generic OIDC. Break-glass accounts remain local,
  permission-restricted and audited on every use.
- **Tenant isolation.** Every query is scoped by `workspace_id` derived from the authenticated
  membership, never from client input alone.
- **Outage radar.** `GET /insights/outage-feed` (read) returns live outages merged from about 70
  public sources (`integrations/outage_feed.py`): Statuspage vendors, Google Cloud, AWS Health,
  Azure, Slack, Heroku, IODA, Hacker News, GDELT and, with a token, Cloudflare Radar. Each source
  has its own TTL; stale ones refresh in a shared thread pool and a request waits at most 6 s, so
  slow sources land in the cache for the next poll. Every source reports `ok`, `error` and
  `checked_at`; failures contribute no items. Items whose vendor matches a registered service
  carry `mine`.
- **Workspaces and Flagsmith accounts.** `GET /workspaces` lists the caller's memberships;
  `POST /workspaces` (any admin) creates one with the caller as admin, audited
  in the new workspace. A workspace's `flagsmith` connection (API URL plus encrypted organisation
  key) replaces the server's Flagsmith client for that workspace in every router and in the
  worker (`api/v1/dependencies/flagsmith.py`), so one FlagMesh serves several Flagsmith
  organisations without mixing them.

## 9. Security

- The Flagsmith Management API key is server-side only, read from the environment or a secret
  file, never returned by the API.
- Webhook intake uses HMAC with replay protection and constant-time comparison.
- The audit log is append-only at the application layer and hash-chained for tamper evidence.
- FlagMesh consumes verified incident information; it is not a detection product.

## 10. Reliability and observability

- Jobs: exponential backoff (2ⁿ seconds, capped), max attempts, then `dead` status (dead
  letter). Timeouts on all outbound HTTP (10 s). Cancellation supported while queued.
- `/healthz` (liveness) and `/readyz` (database reachable).
- Structured JSON logs carrying correlation IDs.
- FlagMesh must stay usable when Flagsmith is down: reads and incident work continue, and
  execution jobs retry and surface the failure.

## 11. Tradeoffs

| Decision | Alternative | Reason |
|---|---|---|
| Modular monolith + worker | Microservices | Small team, shared transactions |
| Postgres queue | Redis/Celery | One fewer dependency, transactional enqueue |
| Relational graph | Neo4j | Graph size small; BFS sufficient |
| API tokens first | OIDC first | Break-glass path must exist regardless; OIDC follows |
| Refuse v2-versioned envs | Implement versions API | Correctness over coverage in v0.1 |
| SQLite for unit tests | Postgres only | Fast tests; Postgres used in compose and CI |
