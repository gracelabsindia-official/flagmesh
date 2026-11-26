# FlagMesh Research Findings

Research baseline: **19 November 2026**. Working record of the evidence used to define FlagMesh; not marketing material. Incidents are in [incidents.md](incidents.md).

## Method

1. Primary sources first: official postmortems, vendor security bulletins, regulator
   publications, government advisories. News coverage is used only for discovery.
2. Incident dates and publication dates are recorded separately.
3. Each claim carries a confidence level:
   - **Verified** — read directly in a primary source during this research session.
   - **Preliminary** — read in a primary source that is itself marked preliminary or ongoing.
   - **Secondary** — taken from reporting or prior knowledge; primary source not re-read in
     this session. Must be re-verified before external use.
4. FlagMesh applicability is stated as *could have reduced / improved / shortened*. No entry
   claims FlagMesh would have prevented an incident.

## Source access log (19 Nov 2026)

| Source | Result |
|---|---|
| cursor.com/blog/security-incident-update | Read |
| fireworks.ai/blog/security-incident | HTTP 404; official bulletins found at fireworks.ai/security-bulletins and read |
| ic3.gov/CSA/2026/261113.pdf | Downloaded; text extracted locally with pdftotext |
| 365fanatic.com PostIncidentReport.pdf | Read (summary of Microsoft's preliminary PIR) |
| github.blog October 2026 availability report | Read |
| blog.cloudflare.com February 20, 2026 outage | Read |
| FCA GC26/9 and Bank of England CP17/26 pages | Read (landing pages only; full PDFs not read) |
| status.optimizely.com | Read |
| aws.amazon.com/message/101925 | Read |
| blog.cloudflare.com/18-november-2025-outage | Read |
| CrowdStrike Channel File 291 RCA PDF | Only metadata and outline were readable |
| Mandiant UNC5537 (Snowflake) | Read |
| Flagsmith docs, OpenAPI spec and source (GitHub) | Read |

## Industry Trends and Repeated Failure Patterns

Derived only from the incidents in [incidents.md](incidents.md).

| # | Pattern | Evidence | Implication for FlagMesh |
|---|---|---|---|
| T1 | **Third-party AI providers are now critical-path dependencies with security as well as availability risk** | Fireworks (two incidents), Cursor via Fireworks, GitHub 28 Oct upstream model credential | Model providers must be first-class dependency types, with per-feature fallback status |
| T2 | **Containment is coarse when dependency scope is unknown** | Cursor disabled services "well beyond what the evidence required" | The core value hypothesis: precise, feature-level containment needs a maintained feature→dependency map |
| T3 | **Some features have no fallback, and teams learn this during the incident** | GitHub: autofix had "no alternative model" | Fallback coverage should be visible before incidents (a readiness report), not discovered during them |
| T4 | **Automated changes need blast-radius limits** | Cloudflare BYOIP circuit breaker; AWS NLB velocity control; Cloudflare health-mediated deploys | FlagMesh's own actions must be bounded, ordered, verified and stoppable |
| T5 | **Recovery is a distinct, risky phase** | AWS congestive collapse during lease re-establishment; Microsoft staged regional return; FBI advises keeping vendor connections disabled until formal restoration | Recovery needs fresh evidence, approval and staged restoration — not "alert resolved → flip back" |
| T6 | **Trusted vendor channels are supply-chain vectors** | Optimizely snippet; Cursor marketplace cache; ConnectWise OAuth apps (ARTEX) | Vendor integrations should be registered with a pre-built off switch |
| T7 | **Attack speed is compressing** | ARTEX: privileged access in under three hours | Pre-approved and pre-tested playbooks matter more. Human approval stays the default; speed comes from preparation, not autonomy |
| T8 | **Kill switches are a recognised remediation** | Cloudflare Nov 2025: "more global kill switches for features" | Feature flags are an accepted control primitive; FlagMesh builds on Flagsmith rather than inventing one |
| T9 | **Regulators expect dependency inventories and tested response plans** | FCA/PRA GC26/9 / CP17/26 | Evidence and audit exports have buyer value in regulated sectors. No compliance claims |
| T10 | **Many outages are not attacks** | Cloudflare (both), AWS, Microsoft explicitly state non-malicious causes | Incident model must not presume compromise; categories must include availability, misconfiguration and security |

## Competitive Landscape

Status: initial pass, 19 Nov 2026. Pricing changes often and was **not** verified in this pass;
it is omitted rather than guessed. Rows marked † were checked against vendor documentation or
search results in this session. Other rows reflect general product knowledge and need
re-verification before external use.

### The closest overlaps

| Product | What it already does | Overlap with FlagMesh | Gap relevant to FlagMesh |
|---|---|---|---|
| **Flagsmith** † (BSD-3 core) | Flags, environments, segments, rollouts, **Feature Health** (Webhook and Grafana/Alertmanager providers; marks features unhealthy), Release Pipelines, audit log | Feature Health already links alerts to features | Feature Health records *that* a feature is unhealthy. It has no model of *why* — vendors, services, data — no blast radius across features, and no approval-gated mitigation/recovery workflow |
| **LaunchDarkly** † | Guarded rollouts: monitor metrics during a rollout and automatically roll back on regression (Guardian plan) | Automated flag action on health signals | Scoped to a *release in progress*. Does not cover long-lived features failing because a vendor is compromised |
| **incident.io** † | Catalog with custom types; "Affected features" fields; derives affected teams from feature owners; workflows | Feature catalog tied to incidents | Catalog is for coordination and communication. No native flag-state execution, verification or gated recovery (workflows can call webhooks — a team could approximate) |
| **FireHydrant** † | Service catalog with functionalities, service dependency graph, impacted components, runbooks | Dependency graph and impact during incidents | Impact is declared by responders. Runbooks are generic; no feature-flag-aware fallback validation |
| **PagerDuty** † | Business services over technical services; impact on status dashboards; Business Impact reports | Business-level impact mapping | Communication-oriented; no feature-level containment |
| **Backstage** | Software catalog with ownership and component relations | Ownership and dependency metadata | No incident or flag execution; FlagMesh should *import* from it later rather than duplicate it |
| **DataHub** | Metadata, ownership, lineage, impact analysis for data assets | Data lineage and ownership | Data-centric; no feature-flag link. FlagMesh should read lineage from DataHub, not rebuild it |

### Adjacent categories (no plan to rebuild)

| Category | Products | Relationship |
|---|---|---|
| Feature management | Unleash, ConfigCat, GrowthBook, OpenFeature | Alternatives to Flagsmith. OpenFeature is a possible future abstraction; out of MVP scope |
| Observability | Prometheus/Alertmanager, Grafana, Datadog, New Relic, Dynatrace, Sentry | Signal *sources*. FlagMesh ingests their alerts |
| Incident management | PagerDuty, Rootly, incident.io, FireHydrant, Opsgenie (legacy) | Coordination layer. FlagMesh should send updates to them, not replace paging or comms |
| Security | Wiz, Snyk, Semgrep, GitHub Advanced Security, Aikido, SIEM/SOAR | Detection sources. FlagMesh consumes *verified* findings only |
| Data orchestration and quality | Airflow, Dagster, Kestra, dbt, Great Expectations, Soda | Evidence sources for data-aware release readiness |
| Delivery and IaC | Argo CD, Kubernetes, Terraform, Spacelift | Deployment layer; out of scope |

### Where FlagMesh can create value (hypothesis)

The intersection that no reviewed product appears to cover end to end:

> **Dependency incident → affected Flagsmith features → *pre-declared, tested* fallback →
> approval → execution through Flagsmith → verification → gated recovery → audit.**

This is a narrow wedge. A capable team can approximate it with an incident.io catalog plus
workflows plus Flagsmith webhooks. FlagMesh's argument must therefore be:

- An integrated model, so fallbacks are validated against actual Flagsmith feature definitions.
- Recovery discipline.
- Open source and self-hostable, alongside self-hosted Flagsmith.

It is not that "nobody can do this". This must be validated in customer discovery.

### Reuse rather than rebuild

- Flagsmith Feature Health webhook, for health signalling.
- Flagsmith Management API, for state changes and audit.
- Alertmanager's webhook format, for alert intake.
- DataHub lineage and ownership, and DataHub's own Airflow ingestion.
- Backstage catalog, as a future import source.
- Incident-management tools, for paging and comms.

Sources: https://docs.flagsmith.com/advanced-use/feature-health ;
https://launchdarkly.com/docs/home/releases/guarded-rollouts ;
https://docs.incident.io/catalog/what-data ; https://docs.firehydrant.com/docs/marking-impacted-components ;
https://support.pagerduty.com/docs/business-impact-insights

## Problem Discovery

### Problem statement (hypothesis)

When an external or internal dependency fails or is compromised, engineering teams cannot
quickly and confidently answer:

- Which customer-facing features are affected?
- Which of those features have a tested fallback?
- Who may authorise switching to the fallback?
- How do we safely restore?

The result is either over-broad containment (Cursor) or features that turn out to have no
fallback (GitHub).

### Candidate opportunities, ranked

| Option | Evidence strength | Decision |
|---|---|---|
| 1. Feature-centric incident response (dependency → features → controlled Flagsmith action) | Strongest: T2, T3, T6, T8 | **MVP core** |
| 2. Third-party dependency impact analysis | Strong, but overlaps with catalogs (incident.io, FireHydrant, Backstage) | Included as the *input* to option 1, not sold alone |
| 3. Controlled feature-level degradation | Same as 1 | Merged into 1 |
| 4. Data-aware feature delivery (release readiness) | Moderate. Supported by the founder's data-platform work; fewer incident-level citations | **Second module**, sharing the same dependency and evidence model |

### Assumptions to validate

| ID | Assumption | How to test |
|---|---|---|
| A1 | Teams lack an up-to-date feature→vendor map | Interviews: "show me how you found affected features in your last vendor incident" |
| A2 | Teams already gate vendor-dependent features behind flags | Count flags per service in a Flagsmith instance (with permission) |
| A3 | Approval and audit of emergency flag changes matter to buyers | Ask about postmortem action items and audit findings |
| A4 | Teams will maintain dependency declarations | Measure declaration staleness in pilot deployments |
| A5 | Self-hosting matters | Ask about deployment constraints; watch adoption in open source |

### Customer discovery framework

**Target roles.** Staff and Platform Engineers, SREs, Incident Commanders, Data Engineers, Heads
of Platform, Engineering Directors, Security Engineering leads.

**Interview script.** Ask only about past incidents. Never ask "would you use FlagMesh?"

1. Tell me about the last incident caused by something you depend on but do not run.
2. How did you discover it? How long until you knew which customer features were affected?
3. Which systems did you open to work that out?
4. How did you choose the mitigation? Did a fallback exist? Had it been tested?
5. Who approved it? How was that recorded?
6. How did you decide it was safe to restore? What went wrong during restoration?
7. What did the incident cost (time, customers, revenue, regulatory)?
8. What would have changed the outcome?

**Evidence log.** Record each interview with: date, role, organisation size (bucketed),
verbatim quotes and assumption IDs touched. **No interviews have been conducted yet.**

### Baseline metrics to capture (no targets until baselined)

- Time from signal to list of affected features.
- Time from list to approved mitigation.
- Time from approval to verified Flagsmith state.
- Percentage of critical dependencies with a verified owner.
- Percentage of features with a fallback tested in the last 30 days.

### Open questions

- Does Flagsmith Feature Health require a paid plan for SaaS customers? (It is in the BSD-3
  self-hosted core; the docs invite Beta enrolment.)
- Are Release Pipelines GA for self-hosted users? The code is in core and the endpoints are in
  the OpenAPI spec. Not used in the MVP.
- Will buyers accept a separate product, or expect this inside Flagsmith or incident.io?

