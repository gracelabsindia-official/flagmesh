# FlagMesh Product Charter

Status: v0.1 (19 Nov 2026). Evidence base: `docs/research/`.

## 1. Business problem

When something a product depends on fails or is compromised, engineering teams struggle to
answer four questions quickly and defensibly:

- Which customer-facing features are affected?
- Which of those have a fallback that actually works?
- Who may authorise the change?
- When is it safe to restore?

Two observed outcomes follow:

- **Over-broad containment.** Cursor, Nov 2026: services disabled "well beyond what the evidence
  required".
- **Discovering, mid-incident, that a feature has no fallback.** GitHub, Oct 2026: autofix had
  "no alternative model".

## 2. Product thesis

> **Understand the incident. Map the impact. Control the feature. Verify the recovery.**

FlagMesh connects dependency incidents to the Flagsmith features they affect. It then
coordinates pre-declared, tested fallback actions through Flagsmith, with approval, verification,
gated recovery and an audit trail.

FlagMesh is a coordination layer:

- **Flagsmith** controls feature behaviour.
- **Observability and security tools** detect problems.
- **The application** implements the fallbacks.

## 3. Research findings (summary)

See `docs/research/findings.md (industry trends)`. Key patterns:

| ID | Pattern |
|---|---|
| T1 | AI providers are critical-path dependencies with security risk |
| T2 | Coarse containment when scope is unknown |
| T3 | Missing fallbacks discovered during incidents |
| T4 | Automated changes need blast-radius limits |
| T5 | Recovery is a distinct, risky phase |
| T6 | Trusted vendor channels are supply-chain vectors |
| T8 | Kill switches are an accepted remedy |
| T9 | Regulators expect dependency inventories and tested response plans |

## 4. Target customers

- **Primary user.** Platform engineers and SREs at software companies with 50–2,000 engineers who
  already use Flagsmith, self-hosted or SaaS, and depend on external AI, identity, data or
  infrastructure providers.
- **Approver persona.** Incident Commander.
- **Economic buyer (hypothesis).** Head of Platform or Engineering Director. Regulated sectors
  (UK financial services under GC26/9) are a secondary hypothesis.

## 5. Customer pain (hypotheses, unvalidated)

| Assumption | Pain |
|---|---|
| A1 | The feature→vendor map lives in people's heads |
| A2 | Flags exist, but nobody knows which flag is the right fallback, or whether it was tested |
| A3 | Emergency flag changes are poorly authorised and recorded |
|, | Restoration is ad hoc |

See `docs/research/findings.md (problem discovery)`. **No customer interviews have been conducted yet.**

## 6. Differentiation

Reviewed products cover pieces of this:

- Flagsmith Feature Health marks a feature unhealthy.
- LaunchDarkly guarded rollouts roll back releases in progress.
- incident.io, FireHydrant and PagerDuty map incidents to catalog entities.

None reviewed connects *dependency incident → affected flags → validated fallback → approval →
Flagsmith execution → verification → gated recovery* in one open-source, self-hostable model.
The wedge is narrow, and a capable team could approximate it with an incident.io catalog,
workflows and webhooks. FlagMesh must win on:

- Integrated validation.
- Recovery discipline.
- Self-hosting.

## 7. Primary workflows

1. **Declare.** Register features (linked to Flagsmith), dependencies (services, vendors, AI
   providers, data assets, identity providers) and fallback actions. Each fallback carries its
   expected application behaviour and last-tested evidence.
2. **Detect (ingest).** Receive signals from Alertmanager, a signed generic webhook, or manual
   declaration. Deduplicate and correlate them into incidents with explicit states:
   *alert → suspected → confirmed → resolved → closed*.
3. **Assess.** Compute blast radius: direct and transitive dependents, affected features and
   environments, owners, available fallbacks, confidence. Unknowns are always listed.
4. **Respond.** Propose a mitigation built from declared fallbacks. Validate it against the live
   Flagsmith state. Require approval (default: one approver who is not the requester; policy can
   require two). Execute through the Flagsmith Management API, verify by re-reading, and post
   Flagsmith Feature Health.
5. **Recover.** Require fresh healthy evidence and a separate approval. Restore the exact
   captured prior state, verify it, and close with a timeline.

## 8. MVP scope (v0.1)

- Backend: workspaces, RBAC, API tokens, feature and dependency registry, blast radius, incident
  intake (Alertmanager + signed webhook + manual), action requests with approvals, Flagsmith
  execution and verification, Feature Health posting, recovery, hash-chained audit log, durable
  job queue.
- Product frontend: shell plus the incident-to-response workflow pages.
- Marketing website: static, factual.
- Docker Compose: Postgres, API, worker, frontend. Optional Flagsmith profile.

## 9. Non-goals

- Feature-flag evaluation, experimentation, or a reimplementation of Feature Health.
- Threat detection, SIEM, SOAR or EDR. Vulnerability scanning.
- Automatic dependency *discovery* without a real integration.
- Paging and on-call (left to PagerDuty, incident.io and similar).
- Autonomous production changes. Every production action has human approval by default.
- Claims of regulatory compliance.

## 10. Customer validation plan

- Fifteen discovery interviews using the script in `docs/research/findings.md`.
- Three design-partner pilots measuring baseline metrics before any improvement claims.

## 11. Business model hypotheses

- Open-source core (dependency registry, blast radius, incident workflow, Flagsmith execution).
- Possible commercial layers, *after* validation: managed hosting, SSO/SCIM and advanced policy,
  evidence exports for audits, support.
- Essential safety features (approval, audit, recovery) stay in the free core.

## 12. Success metrics

No improvement targets until baselines exist.

- Time from signal to affected-feature list.
- Time from list to approved mitigation.
- Time from approval to verified state.
- Percentage of critical dependencies with a verified owner.
- Percentage of fallbacks tested in the last 30 days.
- Number of releases blocked by real missing prerequisites (Module H).

## 13. Long-term direction

- Data-aware release readiness (Airflow and DataHub evidence) on the same dependency model.
- Imports from Backstage and DataHub.
- Outbound updates to incident-management tools.
- OpenFeature-compatible providers.
