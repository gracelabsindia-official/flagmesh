"""Reliability numbers for leadership: yours, published industry benchmarks, and live vendors.

- **Yours** come from this workspace's own incidents and backups. With no data the value is
  ``None`` (shown as "not enough data"), never zero.
- **Published** benchmarks are quoted with source, year and link. They describe other
  organisations and are labelled that way; they are not your numbers.
- **Live vendor** numbers come from vendors' public status pages, fetched now
  (``app/integrations/statuspage.py``).
"""

from datetime import UTC, datetime, timedelta
from statistics import median

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database.models import ActionRequest, Approval, Feature, Incident
from app.domain.enums import Decision, RequestKind, RequestStatus

PUBLISHED = [
    {"id": "dora-recovery", "metric": "Failed deployment recovery time",
     "explain": "Share of teams in each band, from the 2025 survey of about 5,000 technology "
     "professionals. In 2025 DORA replaced its Elite/High/Medium/Low tiers with these "
     "distributions and seven team profiles. Figures as summarised from the report "
     "(pp. 20-21) by Multitudes and re-cinq.",
     "tiers": [{"label": "Under 1 hour", "value": "21.3% of teams", "max_minutes": 60},
               {"label": "Under 1 day", "value": "35.3%", "max_minutes": 1440},
               {"label": "1 day to 1 week", "value": "28.0%", "max_minutes": 10080},
               {"label": "1 week to 1 month", "value": "9.4%", "max_minutes": 43200},
               {"label": "Over 1 month", "value": "5.9%"}],
     "source": "DORA, State of AI-assisted Software Development 2025",
     "url": "https://dora.dev/research/2025/dora-report/"},
    {"id": "dora-cfr", "metric": "Change failure rate",
     "explain": "Share of teams by the share of their production changes that need an "
     "immediate fix (2025 distribution).",
     "tiers": [{"label": "0-2%", "value": "8.5% of teams"}, {"label": "2-4%", "value": "8.1%"},
               {"label": "4-8%", "value": "19.6%"}, {"label": "8-16%", "value": "26.0%"},
               {"label": "16-32%", "value": "19.5%"}, {"label": "32-64%", "value": "12.5%"},
               {"label": "Over 64%", "value": "5.9%"}],
     "source": "DORA, State of AI-assisted Software Development 2025",
     "url": "https://dora.dev/research/2025/dora-report/"},
    {"id": "nr-cost-hour", "metric": "Mean cost of a high-impact outage",
     "value": "$1.85M per hour", "explain": "$30,833 a minute; $74M a year per business. 36% "
     "of companies have a high-impact outage weekly or more.",
     "source": "New Relic Observability Forecast 2026 (September 2026)",
     "url": "https://www.businesswire.com/news/home/20260922268747/en/"},
    {"id": "pd-incident", "metric": "Cost of one customer-facing incident",
     "value": "$794,000", "explain": "$4,537 a minute over a 175-minute average resolution. "
     "Customer-facing incidents rose 43% in a year. 500 IT leaders, US, UK and Australia.",
     "source": "PagerDuty, Cost of Incidents survey 2024",
     "url": "https://www.businesswire.com/news/home/20240627388939/en"},
    {"id": "splunk-g2000", "metric": "Unplanned downtime, Global 2000, per year",
     "value": "$600B", "explain": "Up 50% in two years (2024 edition: $400B, 9% of profits, "
     "$9,000 a minute). Survey of 2,000 executives with Oxford Economics.",
     "source": "Splunk and Oxford Economics, The Hidden Costs of Downtime 2026",
     "url": "https://newsroom.cisco.com/content/r/newsroom/en/us/a/y2026/m05/"
            "the-600-billion-wake-up-call-new-splunk-research-reveals-downtime-is-a-systemic-"
            "business-crisis.html"},
    {"id": "itic-hour", "metric": "Cost of one hour of downtime",
     "value": "Over $300,000", "explain": "For more than 90% of mid-size and large firms; 41% "
     "put it at $1M to over $5M. Over 1,000 firms worldwide.",
     "source": "ITIC 2024 Hourly Cost of Downtime survey",
     "url": "https://itic-corp.com/itic-2024-hourly-cost-of-downtime-part-2/"},
    {"id": "uptime-100k", "metric": "Most recent major outage cost over $100,000",
     "value": "57%", "explain": "Up from 54% a year earlier; for the second year running, one in "
     "five cost more than $1 million. Outage frequency per site fell for a fifth year.",
     "source": "Uptime Institute Annual Outage Analysis 2026 (May 2026)",
     "url": "https://www.businesswire.com/news/home/20260513289344/en/"
            "Uptime-Announces-Annual-Outage-Analysis-Report-2026"},
    {"id": "uptime-preventable", "metric": "Outages better process would have prevented",
     "value": "80%", "explain": "Operators' own view of their most recent outage.",
     "source": "Uptime Institute Annual Outage Analysis 2025",
     "url": "https://www.businesswire.com/news/home/20250506733553/en/"
            "Uptime-Announces-Annual-Outage-Analysis-Report-2025"},
]

# Real outages, timed from each provider's own post-incident report. Every app that depended on
# the provider without a backup was affected for about this long.
POSTMORTEMS = [
    {"id": "m365-2026-11", "vendor": "Microsoft 365", "date": "2026-11-12", "minutes": 1430,
     "what": "A gateway defect plus a load surge took Exchange, Teams and more down; Microsoft "
             "could not revert it through rollback or feature flags (MO1550821).",
     "url": "https://www.365fanatic.com/m365-outage-12-november-2026/"},
    {"id": "copilot-2026-10", "vendor": "GitHub Copilot", "date": "2026-10-28", "minutes": 76,
     "what": "The credential for an upstream model provider became invalid; 1 in 10 requests to "
             "those models failed.",
     "url": "https://github.blog/news-insights/company-news/github-availability-report-october-2026/"},
    {"id": "controld-2026-10", "vendor": "Control D DNS", "date": "2026-10-11", "minutes": 54,
     "what": "An API update saved a value the DNS servers could not read, and they stopped.",
     "url": "https://controld.com/blog/incident-october-11-2026/"},
    {"id": "actions-2026-10", "vendor": "GitHub Actions", "date": "2026-10-05", "minutes": 218,
     "what": "A cloud provider's partial network failure cut job assignment off from its "
             "databases.",
     "url": "https://github.blog/news-insights/company-news/github-availability-report-october-2026/"},
    {"id": "aws-2025-10", "vendor": "AWS us-east-1", "date": "2025-10-20", "minutes": 872,
     "what": "A DNS race condition emptied DynamoDB's regional endpoint; EC2 and load balancers "
             "followed.",
     "url": "https://aws.amazon.com/message/101925/"},
    {"id": "gcp-2025-06", "vendor": "Google Cloud", "date": "2025-06-12", "minutes": 447,
     "what": "A new quota check crashed Service Control worldwide. Google: it was not "
             "feature-flag protected.",
     "url": "https://status.cloud.google.com/incidents/ow5i3PPK96RduMcb1SsW"},
]


def _minutes(a: datetime | None, b: datetime | None) -> float | None:
    if not a or not b:
        return None
    if a.tzinfo is None:
        a = a.replace(tzinfo=UTC)
    if b.tzinfo is None:
        b = b.replace(tzinfo=UTC)
    return max((b - a).total_seconds() / 60, 0.0)


def _stat(values: list[float]) -> dict:
    if not values:
        return {"median_minutes": None, "n": 0}
    return {"median_minutes": round(median(values), 1), "n": len(values)}


# DORA 2025 recovery bands: (upper bound in minutes, label, share of teams at or faster).
DORA_BANDS = ((60, "Under 1 hour", 21), (1440, "Under 1 day", 57), (10080, "1 day to 1 week", 85),
              (43200, "1 week to 1 month", 94))


def dora_tier(minutes: float | None) -> str | None:
    """The DORA 2025 recovery band a time falls in ("Under 1 hour"), or None without data."""
    if minutes is None:
        return None
    return next((label for top, label, _ in DORA_BANDS if minutes < top), "Over 1 month")


def dora_top_share(minutes: float | None) -> int | None:
    """Percent of DORA 2025 teams that recover this fast or faster (21 for under an hour)."""
    if minutes is None:
        return None
    return next((share for top, _, share in DORA_BANDS if minutes < top), 100)


def yours(session: Session, ws_id: str, days: int = 90) -> dict:
    since = datetime.now(UTC) - timedelta(days=days)
    incidents = {i.id: i for i in session.scalars(
        select(Incident).where(Incident.workspace_id == ws_id, Incident.detected_at >= since))}
    requests = list(session.scalars(select(ActionRequest).where(
        ActionRequest.workspace_id == ws_id, ActionRequest.created_at >= since,
        ActionRequest.dry_run.is_(False))))
    to_backup: dict[str, float] = {}
    for r in requests:
        inc = incidents.get(r.incident_id)
        if (inc and r.kind == RequestKind.MITIGATION and r.status == RequestStatus.SUCCEEDED
                and r.completed_at):
            m = _minutes(inc.detected_at, r.completed_at)
            if m is not None and (r.incident_id not in to_backup or m < to_backup[r.incident_id]):
                to_backup[r.incident_id] = m
    approvals: list[float] = []
    by_req = {r.id: r for r in requests}
    if by_req:
        for a in session.scalars(select(Approval).where(
                Approval.request_id.in_(list(by_req)), Approval.decision == Decision.APPROVE)):
            m = _minutes(by_req[a.request_id].created_at, a.created_at)
            if m is not None:
                approvals.append(m)
    done = [r for r in requests if r.status in (RequestStatus.SUCCEEDED, RequestStatus.FAILED)]
    failed = sum(r.status == RequestStatus.FAILED for r in done)
    resolve = [m for i in incidents.values()
               if (m := _minutes(i.detected_at, i.resolved_at)) is not None]
    backup = _stat(list(to_backup.values()))
    features = list(session.scalars(select(Feature).where(Feature.workspace_id == ws_id)))
    return {
        "window_days": days,
        "incidents": len(incidents),
        "open_incidents": sum(i.resolved_at is None for i in incidents.values()),
        "time_to_backup": {**backup, "dora_tier": dora_tier(backup["median_minutes"]),
                           "dora_top_share": dora_top_share(backup["median_minutes"])},
        "time_to_approve": _stat(approvals),
        "time_to_resolve": _stat(resolve),
        "backup_change_failure_rate": {"value": round(failed / len(done), 3) if done else None,
                                       "n": len(done)},
        "features": len(features),
    }
