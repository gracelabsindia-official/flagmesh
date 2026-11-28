# Datasets

Real data for demos, tests and evaluation, so FlagMesh is not judged only on data we made up.

## Vendor incidents (`vendor-incidents/`)

Real incident histories from the public status pages of 18 vendors that apps commonly depend
on: AI providers (OpenAI, Anthropic, Cohere), a vector database (Pinecone), payments data (Plaid),
messaging (Twilio, Mailgun, Discord), cloud and edge (Cloudflare, Vercel, DigitalOcean, Elastic),
hosted databases (Supabase, MongoDB Atlas), developer services (GitHub, npm, Sentry) and Flagsmith
Cloud itself.

Snapshot of 2026-11-20: **787 incidents, 3,120 status updates, 277 rated major or critical by the
vendor, median duration 99 minutes**, from 2020-10-08 to 2026-11-19 (most vendors cover the last
few months; the API returns each page's 50 most recent incidents). 5 were still open at fetch
time.

| File | Contents |
|---|---|
| `incidents.jsonl` | One incident per line (schema below) |
| `summary.csv` | Per vendor: count, major/critical count, date range, median / p90 / longest minutes |
| `sources.json` | Source URL, FlagMesh resource kind and fetch time per vendor |

Each line of `incidents.jsonl`:

| Field | Meaning |
|---|---|
| `vendor`, `id` | Vendor id (see `fetch_vendor_incidents.py`) and the status page's incident id |
| `name` | Incident title as published |
| `impact` | Vendor-assigned: `none`, `minor`, `major`, `critical` |
| `started_at`, `created_at`, `resolved_at` | ISO 8601 UTC; `resolved_at` is null while open |
| `duration_minutes` | `resolved_at - started_at`, null while open |
| `components` | Affected status-page components |
| `updates` | `[{status, at, body}]` in time order: investigating, identified, monitoring, resolved… (bodies cut at 1,000 characters) |
| `url` | Link to the incident page, when the vendor provides one |

**Refresh:** `python datasets/fetch_vendor_incidents.py` (or name vendors). New incidents are merged
by id, so the file grows over time instead of being replaced. Standard library only.

**Caveats.** Vendors decide what to post, how to rate impact and when to call something
resolved, so durations measure the public record, not true customer impact. Coverage windows
differ per vendor (see `summary.csv`), so do not compare raw counts across vendors. The text is
the vendors' own public posts, kept for testing and research with a link back to each source.

## Using it

**Replay a real outage into FlagMesh.** Each status update becomes a signed webhook signal, so the
incident, blast radius, backup proposal and approval flow run on a real timeline:

```bash
python datasets/replay_incident.py --list openai                # pick an incident
python datasets/replay_incident.py openai --resource fireworks-ai --gap 5
python datasets/replay_incident.py openai --resource openai --step 1     # open it, resolve later with --step 2 --step 3
```

`--resource` is the FlagMesh service to report on (it must be registered); the default is the
vendor id. The latest major or critical incident is used unless you pass `--id`. Updates map
investigating/identified/monitoring to `firing` and resolved to `resolved`; vendor impact maps to
severity and health (major/critical: unavailable, minor: degraded).

**Sizing backups.** `summary.csv` gives realistic outage lengths per vendor type: half of all
incidents last over an hour and a half, and the p90 for several AI and cloud vendors is over a
day. That is the window in which a feature without a backup stays broken.

## Research used by Reliability

Eight industry benchmarks, the newest edition of each we could verify (2026 where one exists:
New Relic, Splunk, Uptime; DORA 2025 is its latest survey; PagerDuty and ITIC 2024 have no newer
edition). Checked on 2026-11-22; the app shows each with its link.

| Figure | Source |
|---|---|
| Mean high-impact outage $1.85M per hour, $74M a year | [New Relic Observability Forecast 2026](https://www.businesswire.com/news/home/20260922268747/en/) |
| $794,000 per customer-facing incident, incidents up 43% | [PagerDuty 2024](https://www.businesswire.com/news/home/20240627388939/en) |
| $600B a year of downtime for the Global 2000 | [Splunk and Oxford Economics 2026](https://newsroom.cisco.com/content/r/newsroom/en/us/a/y2026/m05/the-600-billion-wake-up-call-new-splunk-research-reveals-downtime-is-a-systemic-business-crisis.html) |
| Over $300,000 per hour for 90% of firms | [ITIC 2024](https://itic-corp.com/itic-2024-hourly-cost-of-downtime-part-2/) |
| 57% of operators: latest major outage cost over $100,000 | [Uptime Institute Annual Outage Analysis 2026](https://www.businesswire.com/news/home/20260513289344/en/Uptime-Announces-Annual-Outage-Analysis-Report-2026) |
| 80% of outages better process would have prevented | [Uptime Institute 2025](https://www.businesswire.com/news/home/20250506733553/en/Uptime-Announces-Annual-Outage-Analysis-Report-2025) |
| Recovery-time and change-failure distributions | [DORA 2025, State of AI-assisted Software Development](https://dora.dev/research/2025/dora-report/) (pp. 20-21; no 2026 survey published) |
| Microsoft 365, 12 Nov 2026, about 24 h | [Summary of Microsoft's preliminary report MO1550821](https://www.365fanatic.com/m365-outage-12-november-2026/) |
| GitHub Copilot 28 Oct 2026 (76 min), Actions 5 Oct 2026 (218 min) | [GitHub availability report, October 2026](https://github.blog/news-insights/company-news/github-availability-report-october-2026/) |
| Control D DNS, 11 Oct 2026, 54 min | [Control D incident report](https://controld.com/blog/incident-october-11-2026/) |
| AWS us-east-1, 20 Oct 2025, 14.5 h | [AWS post-event summary](https://aws.amazon.com/message/101925/) |
| Google Cloud, 12 Jun 2025, 7.5 h, change not feature-flag protected | [Google Cloud incident report](https://status.cloud.google.com/incidents/ow5i3PPK96RduMcb1SsW) |

Durations are the provider's stated impact window. The Microsoft figure comes from a summary of
its preliminary report; the final report replaces it.

## Live outage radar (no files: fetched by the server)

`app/backend/app/integrations/outage_feed.py` reads these public sources, each with its own
refresh interval, and keeps only the last 72 hours (ongoing items always stay). All answered
without an account on 2026-11-20 unless noted.

| Source | What | Every |
|---|---|---|
| Atlassian Statuspage `/api/v2/incidents.json` | Incidents from about 60 vendors (AI providers, clouds, dev tools, payments, SaaS) | 3 min |
| `status.cloud.google.com/incidents.json` | Google Cloud incidents with affected products | 3 min |
| `health.aws.amazon.com/public/currentevents` | AWS Health events now (JSON in UTF-16) | 3 min |
| Azure status RSS | Azure incidents now (usually empty) | 3 min |
| Slack status API v2, Heroku status API v4 | Active incidents | 3 min |
| IODA (Georgia Tech) `/v2/outages/events` | Internet outages by country, region and network, detected from BGP, active probing and telescope data | 10 min |
| Hacker News (Algolia search) | Stories about outages, filtered to outage words, 2+ points | 5 min |
| GDELT DOC 2.0 | News articles about outages; rate-limited (one request per 5 s), so cached 30 min and often reports HTTP 429 | 30 min |
| Cloudflare Radar outage annotations | Internet outages with cause; needs a free API token (`FLAGMESH_CLOUDFLARE_RADAR_TOKEN`) | 10 min |

Not used: Downdetector, IsDown and StatusGator (paid or no public API), Reddit (blocks automated
clients), status pages run on incident.io or custom software unless they expose the Statuspage
API (PayPal's did not answer with JSON).

## Not included

- **UCI "Incident management process enriched event log"** (real ServiceNow ITSM events, CC BY
  4.0): its download server had an expired TLS certificate on 2026-11-20. Worth adding for human
  response-time distributions once it is reachable.
- **Kaggle** datasets need a Kaggle account and API token on the machine; none was configured.
