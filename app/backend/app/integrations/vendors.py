"""Native webhook formats from monitoring and on-call tools, normalised to FlagMesh signals.

Every adapter needs to know which registered dependency an alert is about. Each tool carries it
the way that tool allows:

- Grafana: label ``flagmesh_resource`` (same as Alertmanager; Grafana's payload is compatible).
- Datadog: tag ``flagmesh_resource:<key>`` in the monitor; use FlagMesh's payload template.
- PagerDuty: the PagerDuty service name, slugified, or ``[<key>]`` in the incident title.
- Opsgenie: tag ``flagmesh_resource:<key>`` or details field ``flagmesh_resource``.
- incident.io: custom field ``flagmesh_resource``, or ``[<key>]`` in the incident name.

Alerts that cannot be mapped are reported back as ignored rather than guessed.
"""

import re
from typing import Any

from pydantic import ValidationError

from app.domain.enums import Severity, SignalStatus
from app.integrations import alertmanager
from app.schemas.incidents import WebhookSignalIn

Result = tuple[list[WebhookSignalIn], list[dict[str, Any]]]
_BRACKET = re.compile(r"\[([a-z0-9][a-z0-9._-]{0,99})\]")


def slug(value: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", value.lower()).strip("-")[:100]


def _tag(tags: Any, name: str = "flagmesh_resource") -> str | None:
    items = tags.split(",") if isinstance(tags, str) else (tags or [])
    for t in items:
        t = str(t).strip()
        if t.startswith(f"{name}:"):
            return t.split(":", 1)[1].strip() or None
    return None


def _bracket(text: str | None) -> str | None:
    m = _BRACKET.search(text or "")
    return m.group(1) if m else None


def _signal(out: Result, *, fingerprint: str, resource: str | None, firing: bool,
            severity: Severity, summary: str, url: str | None, label: str) -> None:
    signals, ignored = out
    if not resource:
        ignored.append({"alert": label[:120], "reason": "no FlagMesh resource on the alert"})
        return
    try:
        signals.append(WebhookSignalIn(
            fingerprint=fingerprint[:200], resource_key=resource[:100],
            status=SignalStatus.FIRING if firing else SignalStatus.RESOLVED,
            severity=severity, summary=summary[:2000], evidence_url=url or None))
    except ValidationError as exc:
        ignored.append({"alert": label[:120], "reason": exc.errors()[0]["msg"]})


def grafana(payload: dict[str, Any]) -> Result:
    return alertmanager.normalise(payload)


_DD_PRIORITY = {"p1": Severity.CRITICAL, "p2": Severity.HIGH, "p3": Severity.MEDIUM,
                "p4": Severity.LOW, "p5": Severity.INFO, "normal": Severity.MEDIUM,
                "low": Severity.LOW}


def datadog(payload: dict[str, Any]) -> Result:
    out: Result = ([], [])
    transition = str(payload.get("transition", "Triggered"))
    title = str(payload.get("title") or "Datadog monitor")
    _signal(out, fingerprint=f"dd:{payload.get('alert_id') or payload.get('id') or title}",
            resource=_tag(payload.get("tags")), firing=transition.lower() not in {"recovered",
                                                                                 "resolved"},
            severity=_DD_PRIORITY.get(str(payload.get("priority", "")).lower(), Severity.MEDIUM),
            summary=title, url=payload.get("link"), label=title)
    return out


def pagerduty(payload: dict[str, Any]) -> Result:
    out: Result = ([], [])
    event = payload.get("event") or {}
    kind = str(event.get("event_type", ""))
    data = event.get("data") or {}
    skip = {"incident.annotated", "incident.priority_updated"}
    if not kind.startswith("incident.") or kind in skip:
        out[1].append({"alert": kind or "event", "reason": "event type not used"})
        return out
    title = str(data.get("title") or "PagerDuty incident")
    service = (data.get("service") or {}).get("summary") or ""
    _signal(out, fingerprint=f"pd:{data.get('id') or title}",
            resource=_bracket(title) or (slug(service) if service else None),
            firing=kind != "incident.resolved",
            severity=Severity.HIGH if data.get("urgency") == "high" else Severity.MEDIUM,
            summary=title, url=data.get("html_url"), label=title)
    return out


_OG_PRIORITY = {"P1": Severity.CRITICAL, "P2": Severity.HIGH, "P3": Severity.MEDIUM,
                "P4": Severity.LOW, "P5": Severity.INFO}


def opsgenie(payload: dict[str, Any]) -> Result:
    out: Result = ([], [])
    action = str(payload.get("action", ""))
    alert = payload.get("alert") or {}
    if action not in {"Create", "Close", "Escalate", "UnAcknowledge"}:
        out[1].append({"alert": action or "event", "reason": "action not used"})
        return out
    message = str(alert.get("message") or "Opsgenie alert")
    details = alert.get("details") or {}
    _signal(out, fingerprint=f"og:{alert.get('alertId') or alert.get('alias') or message}",
            resource=_tag(alert.get("tags")) or details.get("flagmesh_resource"),
            firing=action != "Close",
            severity=_OG_PRIORITY.get(str(alert.get("priority", "")), Severity.MEDIUM),
            summary=message, url=None, label=message)
    return out


def incident_io(payload: dict[str, Any]) -> Result:
    out: Result = ([], [])
    kind = str(payload.get("event_type", ""))
    body = payload.get(kind) or {}
    inc = body.get("incident") or {}
    if not inc:
        out[1].append({"alert": kind or "event", "reason": "event type not used"})
        return out
    name = str(inc.get("name") or "incident.io incident")
    resource = _bracket(name)
    for entry in inc.get("custom_field_entries") or []:
        if (entry.get("custom_field") or {}).get("name") == "flagmesh_resource":
            values = entry.get("values") or [{}]
            resource = values[0].get("value_text") or resource
    category = ((inc.get("incident_status") or {}).get("category") or "").lower()
    sev = ((inc.get("severity") or {}).get("name") or "").lower()
    _signal(out, fingerprint=f"iio:{inc.get('id') or name}", resource=resource,
            firing=category not in {"closed", "resolved", "post-incident", "canceled"},
            severity={"critical": Severity.CRITICAL, "major": Severity.HIGH,
                      "minor": Severity.LOW}.get(sev, Severity.MEDIUM),
            summary=name, url=inc.get("permalink"), label=name)
    return out


_AIRFLOW_FIRING = {"failed", "up_for_retry", "upstream_failed", "sla_miss"}
_AIRFLOW_RESOLVED = {"success", "skipped"}


def airflow(payload: dict[str, Any]) -> Result:
    """Airflow DAG and task callbacks (``contrib/airflow/flagmesh_notifier.py``).

    The dependency is ``flagmesh_resource`` on the payload, a DAG tag
    ``flagmesh_resource:<key>``, or the DAG id slugified.
    """
    out: Result = ([], [])
    dag = str(payload.get("dag_id") or "")
    state = str(payload.get("state") or "").lower()
    if not dag or state not in _AIRFLOW_FIRING | _AIRFLOW_RESOLVED:
        out[1].append({"alert": dag or "event", "reason": f"state '{state}' not used"})
        return out
    task = payload.get("task_id")
    where = f"{dag}.{task}" if task else dag
    summary = f"Airflow {where} {state.replace('_', ' ')}"
    if payload.get("exception"):
        summary += f": {str(payload['exception'])[:300]}"
    _signal(out, fingerprint=f"af:{dag}:{task or '*'}",
            resource=payload.get("flagmesh_resource") or _tag(payload.get("tags")) or slug(dag),
            firing=state in _AIRFLOW_FIRING,
            severity=Severity.HIGH if state in {"failed", "upstream_failed"} else Severity.MEDIUM,
            summary=summary, url=payload.get("log_url"), label=where)
    return out


_URN_NAME = re.compile(r"urn:li:dataset:\(urn:li:dataPlatform:[^,]+,([^,]+),[^)]+\)")


def _dataset_urn(params: dict[str, Any], urn: str) -> str | None:
    """The dataset an event is about: the entity itself, the assertee, or the incident's entities.

    DataHub sends ``entities`` as a list or as a string like ``"[urn:li:dataset:(…)]"``.
    """
    for candidate in (urn, params.get("asserteeUrn"), str(params.get("entities") or "")):
        m = _URN_NAME.search(str(candidate or ""))
        if m:
            return m.group(0)
    return None


def datahub(payload: dict[str, Any]) -> Result:
    """DataHub incidents and assertion runs, as ``contrib/datahub/flagmesh_action.py`` sends them.

    Incident ``ACTIVE`` (or ``ADD``) fires and ``RESOLVED`` (or ``REMOVE``) resolves; an assertion
    run (category ``RUN``) with ``assertionResult`` ``FAILURE``/``ERROR`` fires and ``SUCCESS``
    resolves. The service is ``flagmesh_resource`` in the parameters, else the dataset name,
    slugified: ``urn:li:dataset:(…,analytics.orders,PROD)`` → ``analytics-orders``.
    """
    out: Result = ([], [])
    event = payload.get("event") if isinstance(payload.get("event"), dict) else payload
    category = str(event.get("category") or "").upper()
    op = str(event.get("operation") or "").upper()
    params = event.get("parameters") or {}
    urn = str(event.get("entityUrn") or "")
    if category == "INCIDENT":
        firing, resolved = op in {"ACTIVE", "ADD", "CREATE"}, op in {"RESOLVED", "REMOVE"}
        what = str(params.get("title") or "DataHub incident")
    elif category in {"RUN", "ASSERTION"}:
        # DataHub puts pass/fail in assertionResult; runResult only says the run is COMPLETE.
        result = str(params.get("assertionResult") or params.get("runResult")
                     or params.get("result") or "").upper()
        firing, resolved = result in {"FAILURE", "ERROR"}, result == "SUCCESS"
        what = f"DataHub assertion {result.lower() or 'run'}"
    else:
        firing = resolved = False
        what = category or "event"
    if not (firing or resolved):
        out[1].append({"alert": f"{category}/{op}"[:120], "reason": "event not used"})
        return out
    dataset = _dataset_urn(params, urn)
    name = _URN_NAME.search(dataset or "")
    resource = params.get("flagmesh_resource") or (slug(name.group(1)) if name else None)
    _signal(out, fingerprint=f"dh:{category}:{urn or dataset}",
            resource=resource, firing=firing,
            severity=Severity.HIGH if category == "INCIDENT" else Severity.MEDIUM,
            summary=f"{what} on {name.group(1) if name else urn or 'dataset'}",
            url=params.get("url"), label=urn or what)
    return out


ADAPTERS = {"grafana": grafana, "datadog": datadog, "pagerduty": pagerduty,
            "opsgenie": opsgenie, "incident_io": incident_io, "airflow": airflow,
            "datahub": datahub}
