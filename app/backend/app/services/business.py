"""Business view for leadership: impact, speed, readiness and risk, from this workspace's data.

Everything is measured from incidents, approved backups and the dependency map. Money is an
estimate only when an admin has set what one hour of a user-facing outage costs this business
(``workspaces.hour_cost``); without it, money fields are null and the UI says so. Nothing is
invented to fill a chart.

Definitions (shown in the UI next to each number):
- Minutes affected: detection to the first verified backup, or to resolution if no backup landed
  (still open: to now).
- Minutes protected: first verified backup to resolution (to now while open): the time users were
  on a backup instead of a broken feature.
- Availability: share of the window with no incident affecting users (overlapping incidents
  count once).
- Response times are medians: detect (vendor start to FlagMesh detection), approve (proposal to
  approval), backup (detection to verified backup), resolve (detection to resolution).
"""

from collections import Counter
from datetime import UTC, datetime, timedelta
from statistics import median

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database.models import (
    ActionRequest,
    AuditEvent,
    FallbackAction,
    Feature,
    Incident,
    Resource,
    Workspace,
)
from app.domain.enums import RequestKind, RequestStatus
from app.services import blast_radius, insights

VENDOR_KINDS = (
    "ai_provider", "vendor_api", "cloud_service", "database", "identity_provider",
    "infrastructure", "third_party_script",
)
TESTED_DAYS = 90
CRITICALITY = ("critical", "high", "medium", "low")


def _utc(d: datetime | None) -> datetime | None:
    return d if d is None or d.tzinfo else d.replace(tzinfo=UTC)


def _mins(a: datetime | None, b: datetime | None) -> float:
    a, b = _utc(a), _utc(b)
    return max(0.0, (b - a).total_seconds() / 60) if a and b else 0.0


def _union_minutes(spans: list[tuple[datetime, datetime]]) -> float:
    total, cur_s, cur_e = 0.0, None, None
    for s, e in sorted(spans):
        if cur_e is None or s > cur_e:
            if cur_e is not None:
                total += _mins(cur_s, cur_e)
            cur_s, cur_e = s, e
        else:
            cur_e = max(cur_e, e)
    if cur_e is not None:
        total += _mins(cur_s, cur_e)
    return total


def _first_backups(session: Session, ws_id: str) -> dict[str, datetime]:
    backed: dict[str, datetime] = {}
    for r in session.scalars(select(ActionRequest).where(
            ActionRequest.workspace_id == ws_id, ActionRequest.kind == RequestKind.MITIGATION,
            ActionRequest.status == RequestStatus.SUCCEEDED, ActionRequest.dry_run.is_(False))):
        done = _utc(r.completed_at)
        if done and (r.incident_id not in backed or done < backed[r.incident_id]):
            backed[r.incident_id] = done
    return backed


def _period(session: Session, ws_id: str, start: datetime, end: datetime,
            backed: dict[str, datetime]) -> tuple[list[dict], float]:
    """Incident rows detected in [start, end) and the union of affected minutes, clipped."""
    rows, spans = [], []
    for i in session.scalars(select(Incident).where(
            Incident.workspace_id == ws_id, Incident.detected_at >= start,
            Incident.detected_at < end)):
        stop = min(_utc(i.resolved_at) or end, end)
        backup = backed.get(i.id)
        affected_end = min(backup, stop) if backup else stop
        det = _utc(i.detected_at)
        spans.append((det, max(det, affected_end)))
        rows.append({
            "id": i.id, "title": i.title, "severity": i.severity, "source": i.source,
            "detected_at": det.isoformat(), "open": i.resolved_at is None,
            "minutes_affected": round(_mins(det, affected_end), 1),
            "minutes_protected": round(_mins(backup, stop) if backup and backup < stop else 0.0, 1),
            "minutes_to_detect": round(_mins(i.started_at, det), 1) if i.started_at else None,
            "backed_up": backup is not None,
        })
    return rows, _union_minutes(spans)


def _totals(rows: list[dict], union: float, window_min: float, money) -> dict:
    affected = sum(r["minutes_affected"] for r in rows)
    protected = sum(r["minutes_protected"] for r in rows)
    return {
        "incidents": len(rows), "open": sum(r["open"] for r in rows),
        "backed_up": sum(r["backed_up"] for r in rows),
        "minutes_affected": round(affected, 1), "minutes_protected": round(protected, 1),
        "cost_affected": money(affected), "cost_protected": money(protected),
        "availability": round(max(0.0, 1 - union / window_min), 5) if window_min else None,
    }


def report(session: Session, ws_id: str, days: int = 90, now: datetime | None = None) -> dict:
    now = now or datetime.now(UTC)
    since = now - timedelta(days=days)
    ws = session.get(Workspace, ws_id)
    hour_cost = ws.hour_cost if ws else None

    def money(minutes: float) -> float | None:
        return round(minutes / 60 * hour_cost) if hour_cost else None

    backed = _first_backups(session, ws_id)
    rows, union = _period(session, ws_id, since, now, backed)
    prev_rows, prev_union = _period(session, ws_id, since - timedelta(days=days), since, backed)
    window_min = days * 1440.0

    weeks: dict[str, dict] = {}
    for w in range(days // 7, -1, -1):
        start = (now - timedelta(days=now.weekday() + 7 * w)).date().isoformat()
        weeks[start] = {"week_start": start, "incidents": 0, "minutes_affected": 0.0,
                        "minutes_protected": 0.0, "critical": 0, "high": 0, "other": 0}
    for r in rows:
        d = datetime.fromisoformat(r["detected_at"])
        wk = weeks.get((d - timedelta(days=d.weekday())).date().isoformat())
        if wk:
            wk["incidents"] += 1
            wk["minutes_affected"] = round(wk["minutes_affected"] + r["minutes_affected"], 1)
            wk["minutes_protected"] = round(wk["minutes_protected"] + r["minutes_protected"], 1)
            sev = r["severity"] if r["severity"] in ("critical", "high") else "other"
            wk[sev] += 1
        r["cost_affected"] = money(r["minutes_affected"])

    speed = insights.yours(session, ws_id, days)
    detect = [r["minutes_to_detect"] for r in rows if r["minutes_to_detect"] is not None]
    response = {
        "detect": round(median(detect), 1) if detect else None,
        "approve": speed["time_to_approve"]["median_minutes"],
        "backup": speed["time_to_backup"]["median_minutes"],
        "resolve": speed["time_to_resolve"]["median_minutes"],
        "dora_tier": speed["time_to_backup"]["dora_tier"],
        "dora_top_share": speed["time_to_backup"]["dora_top_share"],
        "change_failure_rate": speed["backup_change_failure_rate"]["value"],
    }

    features = list(session.scalars(select(Feature).where(Feature.workspace_id == ws_id)))
    fallbacks = list(session.scalars(
        select(FallbackAction).where(FallbackAction.workspace_id == ws_id)))
    covered = {f.feature_id for f in fallbacks}
    by_crit = {c: {"criticality": c, "features": 0, "with_backup": 0} for c in CRITICALITY}
    for f in features:
        row = by_crit.get(f.criticality)
        if row:
            row["features"] += 1
            row["with_backup"] += f.id in covered
    tested_since = now - timedelta(days=TESTED_DAYS)

    concentration = []
    for res in session.scalars(select(Resource).where(
            Resource.workspace_id == ws_id, Resource.kind.in_(VENDOR_KINDS))):
        br = blast_radius.compute(session, ws_id, [res.key])
        if br.features:
            concentration.append({
                "key": res.key, "name": res.name, "kind": res.kind, "health": res.health,
                "features": len(br.features),
                "unprotected": sum(1 for f in br.features if not f.fallbacks),
                "critical": sum(1 for f in br.features if f.criticality == "critical"),
            })
    concentration.sort(key=lambda c: (-c["features"], c["key"]))

    return {
        "window_days": days,
        "hour_cost": hour_cost,
        "totals": _totals(rows, union, window_min, money),
        "previous": _totals(prev_rows, prev_union, window_min, money),
        "response": response,
        "by_severity": dict(Counter(r["severity"] for r in rows)),
        "by_source": dict(Counter(r["source"] for r in rows)),
        "weekly": list(weeks.values()),
        "top_incidents": sorted(rows, key=lambda r: -r["minutes_affected"])[:6],
        "readiness": {
            "features": len(features),
            "with_backup": len(covered & {f.id for f in features}),
            "backups": len(fallbacks),
            "backups_tested": sum(1 for f in fallbacks
                                  if f.last_tested_at and _utc(f.last_tested_at) >= tested_since),
            "tested_days": TESTED_DAYS,
            "by_criticality": list(by_crit.values()),
        },
        "concentration": concentration[:8],
    }


HEALTH_ORDER = {"unknown": 0, "healthy": 1, "degraded": 2, "unavailable": 3, "compromised": 4}


def uptime(session: Session, ws_id: str, hours: int = 24, buckets: int = 48,
           now: datetime | None = None) -> dict:
    """Status-page style history per service: the worst recorded health in each time slot.

    Built from the activity log's health changes. Before a service's first recorded evidence
    the slot is "unknown", never "healthy". Healthy share counts only slots with evidence."""
    now = now or datetime.now(UTC)
    start = now - timedelta(hours=hours)
    step = timedelta(hours=hours) / buckets
    out = []
    for res in session.scalars(select(Resource).where(Resource.workspace_id == ws_id)
                               .order_by(Resource.name)):
        changes = session.scalars(select(AuditEvent).where(
            AuditEvent.workspace_id == ws_id, AuditEvent.action == "resource.health_changed",
            AuditEvent.target_id == res.id).order_by(AuditEvent.seq)).all()
        before = [c for c in changes if _utc(c.at) < start]
        state = (before[-1].details or {}).get("to", "unknown") if before else (
            (changes[0].details or {}).get("from", "unknown") if changes else res.health)
        inside = [c for c in changes if _utc(c.at) >= start]
        slots, i = [], 0
        for b in range(buckets):
            s_end = start + step * (b + 1)
            worst = state
            while i < len(inside) and _utc(inside[i].at) < s_end:
                state = (inside[i].details or {}).get("to", "unknown")
                if HEALTH_ORDER.get(state, 0) > HEALTH_ORDER.get(worst, 0):
                    worst = state
                i += 1
            slots.append(worst)
        known = [x for x in slots if x != "unknown"]
        out.append({"key": res.key, "name": res.name, "kind": res.kind, "health": res.health,
                    "slots": slots, "changes": len(inside),
                    "healthy_share": round(sum(x == "healthy" for x in known) / len(known), 4)
                    if known else None})
    return {"hours": hours, "buckets": buckets, "start": start.isoformat(),
            "services": out}


def set_hour_cost(session: Session, ws_id: str, value: int | None) -> None:
    ws = session.get(Workspace, ws_id)
    ws.hour_cost = value
