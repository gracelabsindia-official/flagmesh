# Incident Register

Confidence levels are defined in [findings.md](findings.md). "Missed opportunity" describes where an
additional operational control *could* have reduced impact. It is not a finding of fault.

## Recent incidents (last 12 months)

### INC-2026-001 — Cursor security incident via Fireworks AI access key
| Field | Value |
|---|---|
| Date | 29 Oct 2026 (malicious extension cached); last attacker activity 1 Nov 2026. Update published 13 Nov 2026 |
| Organization | Cursor (Anysphere); third party Fireworks AI |
| Category | Third-party credential exposure → data access → supply-chain tampering |
| Root cause | An access key Cursor issued to Fireworks was exposed by Fireworks; used to copy a shared read-only bucket of coding-agent traces, some containing unredacted credentials, which enabled access to select SaaS tools. Malicious copies of the Claude Code extension (2.1.312/2.1.313) were placed on Cursor's marketplace cache |
| Affected services | Shared trace bucket, select internal SaaS tools, marketplace cache. Cursor states production systems, app updates and signing keys were not affected |
| Customer impact | <0.05% of non-Privacy-Mode users had traces exposed; <0.01% of customers had API credentials exposed; at most 5,000 users requested the malicious cached versions during a ~11 h window |
| Dependency chain | Cursor → Fireworks (inference provider + data share) → shared bucket → traces → customer credentials → SaaS tools; Cursor marketplace cache → Open VSX mirror |
| Existing mitigations | Moved all inference off Fireworks, deactivated its key, cut dataset access, rotated credentials, rebuilt marketplace, secret scanning, network restrictions for providers, forensics |
| Missed opportunity | Cursor states it "temporarily disabled internal and product services well beyond what the evidence required". A maintained map of which features depend on which provider and data share could have supported narrower, feature-level containment and a documented provider switch |
| FlagMesh applicability | Vendor dependency inventory; feature-to-provider mapping; approved provider fallback via Flagsmith; incident timeline |
| Limitations | FlagMesh cannot detect key exposure, remove malware, clean extension caches or rotate third-party credentials |
| Sources | https://cursor.com/blog/security-incident-update |
| Confidence | Verified (investigation described as two weeks old; details may change) |

### INC-2026-002 — Fireworks AI incidents (two)
| Field | Value |
|---|---|
| Date | Incident 1: 3 Aug – 7 Oct 2026. Incident 2: 23 Oct – 30 Oct 2026. Bulletins 10 Oct, 9 Nov, 17 Nov 2026 |
| Organization | Fireworks AI |
| Category | Credential theft and service vulnerability (1); third-party cloud provider compromise → dev machines → partial production (2) |
| Root cause | (1) "stolen Fireworks credentials and a vulnerability in one of our services"; evaluation-job environment variables accessed. (2) Attacker reached Fireworks development machines hosted on a third-party cloud provider that had its own incident, then part of production |
| Affected services | Evaluation jobs, customer secrets, datasets, models, account/billing data |
| Customer impact | Secrets/datasets/models for a small number of customers; account and billing info for accounts created before 30 Oct (no card numbers). Downstream customers (Cursor; reporting cites Notion) affected |
| Dependency chain | Third-party cloud provider → Fireworks R&D → Fireworks production → customer secrets → customers' own downstream systems |
| Existing mitigations | Key revocation and rotation, isolation, tightened data access, logging; disabled self-serve dataset uploads/downloads for Batch Inference and dataset-based training while keeping the Training SDK available |
| Missed opportunity | Fireworks' own response is an example of feature-level containment (disabling a specific capability while others remain). Customers needed to know which of their features held Fireworks-scoped secrets and could switch providers |
| FlagMesh applicability | Customer-side: provider inventory, blast radius of a vendor bulletin, approved fallback and audit |
| Limitations | Cannot rotate secrets held by the vendor; cannot assess vendor-side forensics |
| Sources | https://fireworks.ai/security-bulletins |
| Confidence | Preliminary (second incident's forensics ongoing per 17 Nov bulletin) |

### INC-2026-003 — FBI FLASH-20261113-001: ARTEX autonomous intrusion framework
| Field | Value |
|---|---|
| Date | Activity since at least Aug 2026; FLASH published 13 Nov 2026 |
| Organization | Multiple victims; issuer FBI |
| Category | Threat advisory (LLM-driven autonomous intrusion tooling) |
| Root cause | Open-source agentic penetration framework weaponized; uses external LLM providers. Reported intrusions reaching privileged access in under three hours; ConnectWise Cloud Backup supply-chain compromise with sign-in attempts against >2,250 downstream tenants |
| Affected services | Internet-facing peripheral apps, partner portals, cloud identities, OAuth apps |
| Customer impact | e.g. personal information of ~67,000 individuals at South Korean financial institutions (per advisory) |
| Dependency chain | Vendor integration (OAuth app / service principal) → customer tenants |
| Existing mitigations | Advisory recommends inventorying internet-facing and third-party integrations, least privilege, keeping affected vendor app connections disabled until restoration instructions, preserving evidence before irreversible changes |
| Missed opportunity | The recommendation "keep affected ConnectWise application connections disabled until … formal restoration instructions" is a dependency-scoped containment plus a gated recovery — the workflow shape FlagMesh targets at the application-feature level |
| FlagMesh applicability | Dependency inventory; vendor-advisory intake as a *suspected* incident; containment and gated recovery with evidence |
| Limitations | Not a detection product. Consumes verified signals from SIEM/EDR/vendor advisories |
| Sources | https://www.ic3.gov/CSA/2026/261113.pdf |
| Confidence | Verified (advisory text) |

### INC-2026-004 — Microsoft 365 / Exchange Online outage (MO1550821, EX1550543)
| Field | Value |
|---|---|
| Date | 12 Nov 2026 16:20 UTC – 13 Nov 2026 16:10 UTC. Preliminary PIR dated 15 Nov 2026 |
| Organization | Microsoft |
| Category | Availability — latent defect, capacity, cascading failure |
| Root cause | Latent defect in Microsoft's networking gateway (rolled out from July); Teams traffic failed over onto the primary gateway ~15 h earlier; ~14% of gateway capacity already out of service; at the lowest point >80% of servers did not respond |
| Affected services | Exchange Online most affected; Teams, Copilot, SharePoint, OneDrive, Defender, Purview, Intune, Power BI and others named |
| Customer impact | Global, varying by region; mail queues at risk of non-delivery (delivery window extended) |
| Dependency chain | Gateway → Exchange Online → identity/mail-dependent downstream apps (e.g. email-based sign-in, notifications, approvals) |
| Existing mitigations | Reverted defective code path; region-by-region return to service; added capacity; extended monitoring |
| Missed opportunity | For Microsoft 365 *customers*: knowing which internal features depend on Exchange/Teams (e.g. email OTP, approval notifications) and switching them to degraded modes |
| FlagMesh applicability | External-dependency mapping; degraded modes; emergency access independent of the affected IdP/mail |
| Limitations | Cannot affect Microsoft's recovery |
| Sources | https://www.365fanatic.com/wp-content/uploads/2026/11/PostIncidentReport.pdf (summary of Microsoft PIR) |
| Confidence | Preliminary (Microsoft marks report preliminary) |

### INC-2026-005 — GitHub October 2026 availability incidents
| Field | Value |
|---|---|
| Date | 5, 6, 7 (×2), 19, 21, 28, 30 Oct 2026. Report published 12 Nov 2026 |
| Organization | GitHub |
| Category | Availability — connection-pool exhaustion, routing misconfiguration, retry storms, upstream credential failure |
| Root cause | Examples: 6 Oct importer exhausted shared DB connections ("did not reduce its load"); 7 Oct write-routing machine published routes to retired servers ("Incorrect settings passed our existing validation"); 19 Oct synchronized reconnect storm; 28 Oct upstream model-provider credential became invalid; 30 Oct shared connection pool exhausted |
| Affected services | Git pushes, PRs/merges (up to ~43% merge failures on 30 Oct), API writes, webhooks, Actions, Copilot |
| Customer impact | e.g. 7 Oct: peak 8.9–9.3% failures, >11–12k organizations |
| Dependency chain | Shared DB pool → many github.com services; Copilot → upstream model provider |
| Existing mitigations | Backoff, connection-rate limits, randomized reconnects, alerts, auto model selection |
| Missed opportunity | 28 Oct: "Code scanning autofix and code quality were hit hardest because they have no alternative model." Knowing in advance which features lack a fallback is exactly a dependency-registry question |
| FlagMesh applicability | Fallback-coverage reporting per feature; provider switch via flag; distinguishing "dependency unavailable" from "check passed" in release gating |
| Limitations | Cannot fix pool sizing or routing validation |
| Sources | https://github.blog/news-insights/company-news/github-availability-report-october-2026/ |
| Confidence | Verified |

### INC-2026-006 — Cloudflare BYOIP prefix withdrawal
| Field | Value |
|---|---|
| Date | 20 Feb 2026, 17:56–23:03 UTC (page also cites 17:48 start; 6 h 7 min). Published 21 Feb 2026 |
| Organization | Cloudflare |
| Category | Automated configuration change — not a cyberattack |
| Root cause | Cleanup sub-task called `/v1/prefixes?pending_delete` with no value; server treated it as "all BYOIP prefixes"; ~1,100 prefixes (~25% of BYOIP) withdrawn and service bindings deleted |
| Affected services | CDN/security, Spectrum, Dedicated Egress, Magic Transit, 1.1.1.1 website (resolver unaffected) |
| Customer impact | BYOIP customers' services unreachable; slow restoration where bindings were deleted |
| Dependency chain | Addressing API → task runner → BGP advertisements → customer services |
| Existing mitigations | Schema validation, snapshots deployed through health-mediated pipeline, circuit breaker for large withdrawals, "Code Orange: Fail Small" |
| Missed opportunity | Tests "did not cover a scenario where the task-runner service would independently execute changes". Blast-radius limits on automated change are the stated remediation |
| FlagMesh applicability | Customer-side: provider-outage intake and feature fallback. Principle adopted internally: FlagMesh's own actions are rate-limited and blast-radius-bounded |
| Limitations | Cannot restore BGP advertisements |
| Sources | https://blog.cloudflare.com/cloudflare-outage-february-20-2026/ |
| Confidence | Verified |

### INC-2026-007 — Optimizely Web Experimentation malicious JavaScript
| Field | Value |
|---|---|
| Date | Reported 16 Nov 2026; status-page "Monitoring" 17 Nov 2026 01:02 UTC; update 18 Nov 14:49 UTC |
| Organization | Optimizely |
| Category | Third-party script supply-chain compromise (experimentation/feature-delivery vendor) |
| Root cause | Per Optimizely status page: an attacker exploited a flaw in the Web Experimentation account signup flow to impersonate users on targeted accounts and insert malicious JavaScript into customer projects. Optimizely states it was not a credentials breach |
| Affected services | Web Experimentation snippet delivery to customer websites |
| Customer impact | Optimizely: fewer than 5% of customers. Third-party reporting cites 178 organizations (not confirmed by Optimizely) |
| Dependency chain | Vendor project config → vendor CDN snippet → customer pages → end users |
| Existing mitigations | Vulnerability closed within three hours of detection; injected code removed; accounts secured |
| Missed opportunity | Customers needed to know which pages load the vendor snippet and to disable that integration quickly and verifiably |
| FlagMesh applicability | Third-party script registered as a dependency; a pre-implemented flag that stops loading the snippet; approval + audit |
| Limitations | Cannot detect injected code or clean vendor projects |
| Sources | https://status.optimizely.com/ ; secondary: BleepingComputer, SecurityWeek |
| Confidence | Preliminary (incident unresolved on status page at research time) |

### INC-2026-008 — UK FCA/PRA/BoE consultation GC26/9 / CP17/26
| Field | Value |
|---|---|
| Date | Published 19 Nov 2026; closes 26 Feb 2027 |
| Organization | FCA, PRA, Bank of England |
| Category | Regulatory guidance (not an incident) |
| Content | Clarifies existing rules; expects firms to "keep an up-to-date inventory of their key assets, third-party dependencies and cyber risks", have "a tested plan to respond to and recover from attacks", named senior-manager accountability |
| FlagMesh applicability | Supporting evidence for dependency inventory, tested playbooks and auditable response. **Not** a compliance claim |
| Sources | https://www.fca.org.uk/publications/guidance-consultations/gc26-9-cyber-risk-resilience-management ; https://www.bankofengland.co.uk/prudential-regulation/publication/2026/november/cyber-risk-and-resilience-management-consultation-paper |
| Confidence | Verified (landing pages; full draft guidance not read) |

## Historical landmark incidents

| ID | Incident | Date | Verified root cause | FlagMesh applicability | Limitation | Source | Confidence |
|---|---|---|---|---|---|---|---|
| INC-H-001 | AWS us-east-1 DynamoDB DNS | 19–20 Oct 2025 (06:48–21:20 UTC) | Latent race between two DNS Enactors removed all IPs for the regional DynamoDB endpoint; cascaded to EC2 launches (DWFM), NLB health checks, Lambda, STS | Map features → AWS region/service; degraded modes; recovery gated on fresh evidence (NLB flapping shows "healthy" signals can be misleading) | Cannot fix provider DNS | https://aws.amazon.com/message/101925/ | Verified |
| INC-H-002 | Cloudflare global outage | 18 Nov 2025 (11:20–17:06 UTC) | ClickHouse permission change duplicated rows in Bot Management feature file; file exceeded 200-feature limit; proxy panicked. "not caused … by a cyber attack" | Cloudflare committed to "more global kill switches for features" — supports the value of feature-level controls | Cannot fix provider config pipeline | https://blog.cloudflare.com/18-november-2025-outage/ | Verified |
| INC-H-003 | CrowdStrike Channel File 291 | 19 Jul 2024 | Template-type field count not validated at compile time; missing runtime bounds check; remediation includes staged deployment of content | Principle: staged, health-gated change. Customer-side: little — endpoint crash below application layer | Kernel-level failure; flags irrelevant | CrowdStrike RCA PDF (outline readable only) | Secondary for date/impact; outline Verified |
| INC-H-004 | Snowflake customer data theft (UNC5537) | Apr–Jun 2024 | Stolen customer credentials from infostealers; no MFA; no network allowlists; ~165 orgs notified; no evidence of Snowflake platform breach | Data-dependency inventory; feature fallback when a warehouse integration is suspended | Not a detection or identity tool | https://cloud.google.com/blog/topics/threat-intelligence/unc5537-snowflake-data-theft-extortion | Verified |
| INC-H-005 | GitHub 24-hour degradation | 21 Oct 2018 | Network partition during maintenance triggered cross-coast MySQL failover; writes in two sites required reconciliation | Degraded read-only modes declared per feature | Cannot fix replication topology | GitHub blog "October 21 post-incident analysis" | Secondary |
| INC-H-006 | SolarWinds Orion compromise | Disclosed Dec 2020 | Build-system compromise inserted SUNBURST into signed updates | Vendor inventory answers "where do we run it?" | Detection and eradication out of scope | CISA ED 21-01 | Secondary |
| INC-H-007 | Okta support system compromise | Oct 2023 | Stolen credential for support case system; HAR files containing session tokens accessed | Identity-provider dependency mapping; break-glass independent of IdP | Not an IdP security product | Okta security blog | Secondary |
| INC-H-008 | Change Healthcare ransomware | Feb 2024 | Compromised remote-access credentials without MFA (per congressional testimony); prolonged outage of claims processing | Downstream healthcare orgs needed dependency inventory and manual fallbacks | Business continuity far beyond feature flags | UnitedHealth testimony, May 2024 | Secondary |

Secondary entries must be re-verified against primary sources before any external publication.

## Case analyses

## Analysis: Cursor and Fireworks AI incidents (Aug–Nov 2026)

Register IDs: INC-2026-001, INC-2026-002. Confidence: Verified / Preliminary.

1. **What happened?** An access key that Cursor issued to Fireworks AI was exposed through
   Fireworks. It was used to copy a shared bucket of coding-agent traces. Some traces held
   unredacted credentials, which gave access to select Cursor SaaS tools. Malicious copies of the
   Claude Code extension were then placed on Cursor's marketplace cache. Fireworks separately
   disclosed two incidents: stolen credentials plus a service vulnerability (Aug–Oct), and a
   compromise through a third-party cloud provider hosting its development machines (Oct 23–30).
2. **When?** The Fireworks incidents ran 3 Aug – 7 Oct and 23–30 Oct 2026. The malicious cache
   entries were placed on 29 Oct. Cursor's last observed attacker activity was 1 Nov.
   Cursor published its update on 13 Nov. Fireworks published bulletins on 10 Oct, 9 Nov and 17 Nov.
3. **Verified root cause.** Credential exposure at the provider, together with credentials stored
   in traces shared with that provider. Cursor's secret scanning and redaction did not cover the
   shared traces.
4. **Affected services.** A shared data bucket, internal SaaS tools, the marketplace cache, and
   Fireworks' evaluation jobs, datasets, models and billing data.
5. **Affected customers.** Fewer than 0.05% of non-Privacy-Mode Cursor users had traces exposed.
   Fewer than 0.01% had API credentials exposed. At most 5,000 users may have received the
   malicious extension.
6. **Company response.** Cursor moved all inference off Fireworks, revoked its key and rotated
   credentials. It rebuilt the marketplace, added secret scanning and engaged forensics. Fireworks
   rotated keys, isolated systems and disabled specific self-serve dataset features.
7. **What took time.** Two weeks of investigation, and reviewing every internal service before
   restoring it. Cursor disabled services "well beyond what the evidence required", which
   suggests it could not quickly narrow the scope.
8. **Dependencies that mattered.** The inference provider, the data share with that provider,
   the trace store, credentials embedded in data, and the marketplace mirror cache.
9. **Missing or fragmented information.** Which product features used Fireworks; which data
   shares existed per vendor; which features had a tested alternative provider.
10. **Existing tools that help.** Secret scanners (GitHub Advanced Security, Semgrep and others),
    CSPM (Wiz), forensics, and incident-management catalogs (incident.io, FireHydrant).
11. **What FlagMesh adds.** A dependency registry joined to Flagsmith features. When a provider
    is declared compromised, FlagMesh lists every dependent feature and environment. It separates
    features with a tested fallback from those without one, proposes an approved provider switch
    or disablement, executes it through Flagsmith, verifies the result and records the timeline.
12. **What FlagMesh would not have prevented.** The key exposure, the data copy, the malicious
    extension, credential rotation and forensics.
13. **Realistic workflow.**
    1. A security engineer opens a *suspected* incident for dependency `fireworks-ai`.
    2. Blast radius shows `ai_completion` (fallback: `provider=anthropic`, last tested 12 days ago)
       and `trace_upload` (no fallback; only action: disable).
    3. The Incident Commander approves.
    4. FlagMesh patches the Flagsmith feature states, re-reads them to verify, and posts a
       Feature Health `unhealthy` event.
    5. Recovery requires fresh evidence and a second approval.
14. **Evidence.** Cursor's statement about over-broad disabling, and Fireworks' own
    capability-level disablement. Neither proves customers would adopt a tool; that needs
    discovery interviews (see [findings.md](findings.md)).

Sources: https://cursor.com/blog/security-incident-update , https://fireworks.ai/security-bulletins

## Analysis: GitHub availability incidents, October 2026

Register ID: INC-2026-005. Confidence: Verified. Published 12 Nov 2026.

1. **What happened?** Eight incidents. The most relevant here:
   - Shared database connection exhaustion (6 Oct, 30 Oct).
   - Write-routing misconfiguration (7 Oct, twice).
   - A synchronized reconnect storm (19 Oct).
   - An event-streaming overload that delayed webhooks and audit logs (21 Oct).
   - An invalid upstream model-provider credential (28 Oct).
2. **When?** 5–30 Oct 2026. Several header durations differ from the durations in the report
   body; both are recorded in the register.
3. **Root causes.** Loads that did not back off ("The importer did not reduce its load"). Routing
   settings that "passed our existing validation and took effect immediately". Retries from every
   server at once. A rejected upstream credential surfaced to clients as authentication errors.
4. **Affected services.** Git, PRs and merges, API writes, webhooks, Actions, Codespaces, Copilot.
5. **Affected customers.** For example, on 7 Oct more than 12,000 and more than 11,000
   organizations at peak, and on 30 Oct about 43% of merge attempts failed at worst.
6. **Company response.** Backoff, limits on connection rate, randomized reconnects, new alerts,
   stronger credential management, and a second destination for webhook data.
7. **What took time.** Detecting partial network failure, audit-log catch-up (6 h 46 min), and
   recovery of the failover region's capacity.
8. **Dependencies.** A shared connection pool used by many services, a cache region, an upstream
   model provider.
9. **Missing information.** On 28 Oct, "code scanning autofix and code quality were hit hardest
   because they have no alternative model". Knowing which features lack a fallback before an
   incident is a registry question.
10. **Existing tools.** Observability tools (Datadog, Grafana) and model gateways with automatic
    model selection.
11. **What FlagMesh adds.**
    - A *fallback coverage* report: features whose critical dependency has no tested fallback.
    - Provider switching through a flag.
    - For customers who depend on GitHub, release gating that treats an "unavailable GitHub API"
      as *unknown*, never as a passing check.
12. **What FlagMesh would not prevent.** Pool exhaustion, routing errors, retry storms.
13. **Workflow (customer side).** A GitHub status signal arrives and is linked to dependency
    `github-api`. Blast radius shows two release gates and one feature, `pr_bot_comments`. That
    feature's fallback is a queued mode. After approval it is switched, and later restored when
    fresh evidence shows the dependency is healthy.
14. **Evidence.** GitHub's own statement about features with no alternative model.

Source: https://github.blog/news-insights/company-news/github-availability-report-october-2026/

## Analysis: Cloud provider outages — Microsoft 365 (Nov 2026), Cloudflare (Feb 2026, Nov 2025), AWS (Oct 2025)

Register IDs: INC-2026-004, INC-2026-006, INC-H-001, INC-H-002.

### What happened, when, and why

| Incident | Window (UTC) | Verified cause | Was it an attack? |
|---|---|---|---|
| Microsoft 365 | 12 Nov 16:20 – 13 Nov 16:10, 2026 | Latent networking-gateway defect, triggered by a traffic failover onto the primary gateway while ~14% of capacity was already out | No (preliminary PIR) |
| Cloudflare BYOIP | 20 Feb 2026, ~17:56 – 23:03 | Empty `pending_delete` query parameter interpreted as "all prefixes"; ~1,100 prefixes withdrawn | No |
| Cloudflare global | 18 Nov 2025, 11:20 – 17:06 | Permissions change doubled the size of the Bot Management feature file, which exceeded a hard limit | No ("not caused … by a cyber attack") |
| AWS us-east-1 | 20 Oct 2025, 06:48 – 21:20 | Race condition in DynamoDB DNS automation removed the endpoint's records; cascaded into EC2, NLB, Lambda and STS | No |

### Common lessons

1. **Automated changes with an unbounded blast radius.** Every provider's remediation adds a
   velocity limit or circuit breaker:
   - Cloudflare: a circuit breaker for large withdrawals.
   - AWS: a velocity control on NLB capacity removal.
   - Cloudflare: health-mediated snapshot deployment.

   FlagMesh adopts this for its *own* actions. It limits the number of features one approval can
   change, executes in a fixed order, and stops on the first failed verification.
2. **"Healthy" signals can be wrong during recovery.** AWS NLB health checks flapped while network
   state propagated. Microsoft returned servers "in groups, region by region". Recovery in FlagMesh
   therefore needs *fresh* evidence plus approval, and restores step by step.
3. **Kill switches are a stated remedy.** Cloudflare committed to "more global kill switches for
   features" after Nov 2025. That validates feature-level control as a mitigation primitive. It is
   not evidence that a separate coordination product is needed.
4. **Customer-side impact needs a dependency map.** For Microsoft 365 customers, the question
   "which of our features need Exchange or Teams?" is not answered by Microsoft's status page.
   Examples are email OTP, approval notifications and calendar sync.

### What FlagMesh could and could not do

- **Could:** take in the provider status as a signal, list dependent features with owners and
  fallbacks, propose approved degraded modes, keep emergency access that does not depend on the
  affected identity or mail provider, and gate recovery.
- **Could not:** restore BGP, DNS or gateway capacity, or shorten the provider's recovery.

### Realistic workflow

1. An Alertmanager rule (`probe_success{target="graph.microsoft.com"} == 0`) fires.
2. FlagMesh deduplicates by fingerprint and opens an *alert* on dependency `m365-exchange`.
3. A responder confirms it, which moves it to *confirmed incident*.
4. Blast radius shows `email_otp_login` (fallback: TOTP, tested), `approval_emails` (fallback:
   in-app only) and `calendar_sync` (no fallback, unknown owner — flagged).
5. After approval, Flagsmith flags change, FlagMesh verifies them and the audit trail is written.

### Sources
- https://www.365fanatic.com/wp-content/uploads/2026/11/PostIncidentReport.pdf
- https://blog.cloudflare.com/cloudflare-outage-february-20-2026/
- https://blog.cloudflare.com/18-november-2025-outage/
- https://aws.amazon.com/message/101925/

## Analysis: Supply-chain and threat-advisory cases — Optimizely (Nov 2026), FBI ARTEX FLASH (Nov 2026)

Register IDs: INC-2026-007, INC-2026-003.

### Optimizely Web Experimentation (Preliminary)

- **What and when.** Per Optimizely's status page, posted at 17 Nov 2026 01:02 UTC: "an
  unauthorized party exploited a vulnerability in Experimentation and used it to add malicious
  JavaScript". The cause was a flaw in the account signup flow that let the attacker impersonate
  users on targeted accounts. Optimizely says this was not a credentials breach. The
  vulnerability was closed within three hours of detection, and fewer than 5% of customers were
  affected.
- **Why it matters for FlagMesh.** The compromised component is itself an
  *experimentation/feature-delivery vendor*. Customer websites loaded trusted third-party
  JavaScript that had been tampered with.
- **What customers needed.**
  1. Which properties load the snippet?
  2. Can loading be stopped without a deploy?
  3. Who approved that, and when was it restored?
- **What FlagMesh could do.** Register the snippet as a vendor dependency of features such as
  `marketing_experiments`. The application must already gate the script tag behind a Flagsmith
  flag. FlagMesh then proposes, approves, executes and verifies disabling that flag.
- **Design consequence.** A FlagMesh deployment depends on Flagsmith in the same way. FlagMesh
  must never inject client-side code, and the Flagsmith Management API key must never reach a
  browser.
- **What FlagMesh cannot do.** Detect injected code, scan vendor projects, or remove malicious
  scripts.

### FBI FLASH-20261113-001 — ARTEX (Verified)

- **What.** An open-source, LLM-driven autonomous penetration framework that threat actors have
  weaponized. Activity since at least August 2026. Some intrusions reached privileged access in
  under three hours. A supply-chain compromise led to sign-in attempts against more than 2,250
  downstream tenants.
- **Relevant recommendations in the advisory.**
  - Inventory all internet-facing applications, including "third-party integrations".
  - "Keep affected ConnectWise application connections disabled until ConnectWise provides formal
    restoration instructions".
  - "do not delete enterprise applications as first response (preserve configuration and evidence
    before irreversible changes)".
- **Mapping to FlagMesh.** These three practices map onto three FlagMesh mechanisms:
  - The dependency inventory.
  - Dependency-scoped containment, where recovery is gated on an external condition.
  - Reversible actions that capture prior state before any change.

  FlagMesh records the prior feature state before each mitigation, so recovery restores exactly
  that state.
- **Boundaries.**
  - FlagMesh does not detect ARTEX activity.
  - An advisory is entered as a *suspected* incident with a link to the source, never
    auto-confirmed.
  - The advisory's attack speed (hours) argues for pre-approved, pre-tested playbooks. It does not
    argue for autonomous action: the default remains human approval.

### Sources
- https://status.optimizely.com/
- https://www.ic3.gov/CSA/2026/261113.pdf

