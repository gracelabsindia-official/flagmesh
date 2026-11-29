"""Status watch: a vendor's public incident opens yours.

The worker reads the outage radar (``integrations/outage_feed.py``) every few minutes. Any
ongoing vendor or cloud incident about a service a workspace registered becomes a signal from
source ``status_page``, through the same path as every webhook (``incidents.ingest_signal``):
deduplicated by the vendor's incident id, the resource marked degraded or unavailable, an
incident opened or joined, all of it in the activity log. When the vendor posts resolved, the
signal resolves and the resource health follows.

Only incidents that are ongoing when first seen open anything: history never does. A vendor
that does not answer contributes nothing, so silence is never read as healthy.
"""

from collections.abc import Iterable
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database.models import Resource, Signal, Workspace
from app.domain.enums import Health, Severity, SignalStatus
from app.schemas.incidents import WebhookSignalIn
from app.services import incidents as svc

SOURCE = "status_page"
WATCHED_KINDS = ("vendor", "cloud")
_RANK = {"none": 0, "minor": 1, "major": 2, "critical": 3}
SEVERITY = {"critical": Severity.CRITICAL, "major": Severity.HIGH, "minor": Severity.MEDIUM,
            "none": Severity.LOW}
HEALTH = {"critical": Health.UNAVAILABLE, "major": Health.UNAVAILABLE, "minor": Health.DEGRADED,
          "none": Health.DEGRADED}


def _norm(v: str) -> str:
    return v.lower().replace("-", "").replace(" ", "").replace("_", "")


def match_resource(vendor_id: str, resources: Iterable[Resource]) -> Resource | None:
    """The registered service a radar item is about: vendor id inside its key or name."""
    vid = _norm(vendor_id or "")
    if len(vid) <= 2:
        return None
    return next((r for r in resources if vid in _norm(r.key) or vid in _norm(r.name)), None)


def scope(item: dict[str, Any], resource: Resource) -> str | None:
    """When the vendor names the parts affected and none is the API this service uses, the
    incident is partial for us: e.g. claude.ai is degraded but the Claude API is not."""
    parts = [str(c) for c in item.get("components") or []]
    # A service is "the API" when it is named so, or registered as an AI provider or vendor API
    # (catalog vendors are keyed by vendor id, e.g. "anthropic").
    kind = str(getattr(resource, "kind", "") or "")
    uses_api = (kind.endswith(("ai_provider", "vendor_api"))
                or "api" in _norm(resource.key) or "api" in _norm(resource.name))
    if not parts or not uses_api or any("api" in _norm(c) for c in parts):
        return None
    return ", ".join(parts)


def _signal(item: dict[str, Any], resolved: bool, partial: str | None = None) -> WebhookSignalIn:
    impact = item.get("impact") or "minor"
    title = f"{item.get('vendor') or item['source_name']}: {item.get('title') or 'Incident'}"
    detail = (item.get("detail") or "").strip()
    url = item.get("url") if str(item.get("url") or "").startswith("http") else None
    return WebhookSignalIn(
        fingerprint=item["id"][:200], resource_key="placeholder",
        status=SignalStatus.RESOLVED if resolved else SignalStatus.FIRING,
        severity=SEVERITY.get(impact, Severity.MEDIUM),
        health=Health.HEALTHY if resolved else (
            Health.DEGRADED if partial else HEALTH.get(impact, Health.DEGRADED)),
        summary=(f"{title}\nPosted on the vendor's public status page "
                 f"({item.get('status') or 'investigating'})."
                 + (f" Partial for this service: the vendor lists only {partial}, not its API."
                    if partial else "") + f" {detail}")[:2000],
        evidence_url=url,
    )


def run(session: Session, items: list[dict[str, Any]], min_impact: str = "minor") -> list[dict]:
    """Turn radar items into signals for every workspace. Returns what it did. Commits."""
    floor = _RANK.get(min_impact, 1)
    watched = [i for i in items if i.get("kind") in WATCHED_KINDS]
    done: list[dict] = []
    for ws in session.scalars(select(Workspace)).all():
        resources = session.scalars(select(Resource).where(Resource.workspace_id == ws.id)).all()
        if not resources:
            continue
        for item in watched:
            resource = match_resource(item.get("vendor_id", ""), resources)
            if resource is None:
                continue
            existing = session.scalar(select(Signal).where(
                Signal.workspace_id == ws.id, Signal.source == SOURCE,
                Signal.fingerprint == item["id"][:200]))
            ongoing = bool(item.get("ongoing"))
            rank = _RANK.get(item.get("impact") or "minor", 1)
            if existing is None and (not ongoing or rank < floor):
                continue  # history, or below the threshold: never opens anything
            if existing is not None and existing.status == SignalStatus.RESOLVED and not ongoing:
                continue  # already closed
            signal = _signal(item, resolved=not ongoing, partial=scope(item, resource)).model_copy(
                update={"resource_key": resource.key})
            if (existing is not None and existing.status == SignalStatus.FIRING and ongoing
                    and resource.health == signal.health):
                continue  # nothing new; avoid re-touching every poll
            # Still firing but the vendor's scope changed what it means for us (e.g. it now
            # names only claude.ai): re-send so the service health follows the evidence.
            _, incident = svc.ingest_signal(session, ws.id, SOURCE, signal, {"radar_item": item})
            done.append({"workspace": ws.slug, "resource": resource.key, "item": item["id"],
                         "status": signal.status.value,
                         "incident": incident.id if incident else None})
        session.commit()
    return done
