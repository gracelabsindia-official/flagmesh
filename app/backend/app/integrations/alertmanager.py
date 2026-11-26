"""Prometheus Alertmanager webhook (payload version 4) normalisation.

An alert maps to a FlagMesh resource through the `flagmesh_resource` label. Alerts without it
are reported back as ignored rather than guessed. Optional label `flagmesh_health` sets the
observed health (degraded, unavailable, compromised); firing alerts default to `degraded`.
"""

from datetime import datetime
from typing import Any

from pydantic import BaseModel, Field, ValidationError

from app.domain.enums import Health, Severity, SignalStatus
from app.schemas.incidents import WebhookSignalIn

_SEVERITY = {s.value: s for s in Severity} | {
    "warning": Severity.MEDIUM, "error": Severity.HIGH, "page": Severity.HIGH,
}


class AMAlert(BaseModel):
    status: str
    labels: dict[str, str] = Field(default_factory=dict)
    annotations: dict[str, str] = Field(default_factory=dict)
    startsAt: datetime | None = None  # noqa: N815 - Alertmanager field name
    generatorURL: str | None = None  # noqa: N815
    fingerprint: str | None = None


class AMPayload(BaseModel):
    version: str = "4"
    status: str
    alerts: list[AMAlert]


def normalise(payload: dict[str, Any]) -> tuple[list[WebhookSignalIn], list[dict[str, Any]]]:
    parsed = AMPayload.model_validate(payload)
    signals: list[WebhookSignalIn] = []
    ignored: list[dict[str, Any]] = []
    for alert in parsed.alerts:
        resource = alert.labels.get("flagmesh_resource")
        name = alert.labels.get("alertname", "alert")
        if not resource:
            ignored.append({"alertname": name, "reason": "missing flagmesh_resource label"})
            continue
        fingerprint = alert.fingerprint or f"{name}:{sorted(alert.labels.items())}"
        health = alert.labels.get("flagmesh_health")
        try:
            signals.append(WebhookSignalIn(
                fingerprint=fingerprint[:200],
                resource_key=resource,
                status=SignalStatus.RESOLVED if alert.status == "resolved" else SignalStatus.FIRING,
                severity=_SEVERITY.get(alert.labels.get("severity", ""), Severity.MEDIUM),
                summary=(alert.annotations.get("summary")
                         or alert.annotations.get("description") or name)[:2000],
                evidence_url=alert.generatorURL or None,
                starts_at=alert.startsAt,
                health=Health(health) if health in {h.value for h in Health} else None,
            ))
        except ValidationError as exc:
            ignored.append({"alertname": name, "reason": exc.errors()[0]["msg"]})
    return signals, ignored
