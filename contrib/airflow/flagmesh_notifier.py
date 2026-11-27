"""Airflow notifiers: tell FlagMesh, or Flagsmith directly, when a pipeline breaks or recovers.

Drop this file into your DAGs folder (Airflow 2.6+ or 3.x). Standard library only.

FlagMesh (opens an incident, proposes backups for every feature fed by the pipeline)::

    from flagmesh_notifier import FlagMeshNotifier

    with DAG("nightly_embeddings", tags=["flagmesh_resource:embeddings-pipeline"],
             on_failure_callback=FlagMeshNotifier(), on_success_callback=FlagMeshNotifier()):
        ...

    # FLAGMESH_INTAKE_URL=https://flagmesh.example.com/api/v1/intake/airflow/<workspace>
    # FLAGMESH_INTAKE_TOKEN=<workspace intake secret>

Flagsmith Feature Health (no FlagMesh needed; written to be contributed to Flagsmith). Uses
the documented Feature Health webhook payload, so it works with any Flagsmith that has
Feature Health::

    from flagmesh_notifier import FlagsmithFeatureHealthNotifier

    notify = FlagsmithFeatureHealthNotifier(features=["personalised_recommendations"],
                                            environment="Production")
    with DAG(..., on_failure_callback=notify, on_success_callback=notify):
        ...

    # FLAGSMITH_FEATURE_HEALTH_URL=<webhook URL of a Feature Health provider in Flagsmith>

Use it as a DAG-level or task-level callback (checked on Airflow 3.3 with the scheduler). In
Airflow 3.3, ``airflow dags test`` cannot run DAG-level notifier callbacks (Airflow fails while
rendering templates); task-level ones work there. Failures and retries mark the dependency down;
success marks it recovered. The service key for
FlagMesh is ``flagmesh_resource`` (argument), else a DAG tag ``flagmesh_resource:<key>``, else
the DAG id. Network errors are logged and never fail the task.
"""

from __future__ import annotations

import json
import logging
import os
import urllib.request
from typing import Any

try:  # Airflow 3: the public Task SDK path.
    from airflow.sdk import BaseNotifier
except ImportError:  # pragma: no cover - Airflow 2.6+
    from airflow.notifications.basenotifier import BaseNotifier

log = logging.getLogger(__name__)


def _post(url: str, body: dict[str, Any], token: str | None, timeout: float) -> None:
    headers = {"Content-Type": "application/json", "User-Agent": "flagmesh-airflow-notifier"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    req = urllib.request.Request(url, data=json.dumps(body).encode(), headers=headers,
                                 method="POST")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            log.info("Sent %s to %s: HTTP %s", body.get("state") or body.get("status"), url,
                     resp.status)
    except Exception as exc:  # noqa: BLE001 - alerting must never break the pipeline
        log.warning("Could not notify %s: %s", url, exc)


def _state(value: Any) -> str:
    """``TaskInstanceState.FAILED`` / ``DagRunState.SUCCESS`` / ``"failed"`` → ``"failed"``."""
    value = getattr(value, "value", value)
    return str(value or "").lower().rsplit(".", 1)[-1]


def _event(context: dict[str, Any]) -> dict[str, Any]:
    dag = context.get("dag")
    ti = context.get("task_instance") or context.get("ti")
    run = context.get("dag_run")
    # Task callbacks carry the task's state. DAG callbacks (Airflow 3) also pass a task
    # instance, but its state is None: the outcome is on the DAG run.
    state = _state(getattr(ti, "state", None)) or _state(getattr(run, "state", None))
    exc = context.get("exception")
    if not exc and state not in {"success", "skipped"}:
        exc = context.get("reason")  # DAG callbacks: e.g. "task_failure"
    return {
        "dag_id": getattr(dag, "dag_id", None) or getattr(run, "dag_id", None),
        "task_id": getattr(ti, "task_id", None),
        "run_id": getattr(run, "run_id", None),
        "state": state,
        "try_number": getattr(ti, "try_number", None),
        "logical_date": str(context.get("logical_date") or ""),
        "tags": sorted(getattr(dag, "tags", None) or []),
        "exception": str(exc)[:1000] if exc else None,
        "log_url": getattr(ti, "log_url", None),
    }


class FlagMeshNotifier(BaseNotifier):
    """Posts DAG and task outcomes to FlagMesh's Airflow intake."""

    template_fields = ("resource",)

    def __init__(self, resource: str | None = None, url: str | None = None,
                 token: str | None = None, timeout: float = 10.0) -> None:
        super().__init__()
        self.resource = resource
        self.url = url or os.environ.get("FLAGMESH_INTAKE_URL", "")
        self.token = token or os.environ.get("FLAGMESH_INTAKE_TOKEN")
        self.timeout = timeout

    def notify(self, context: dict[str, Any]) -> None:
        if not self.url:
            log.warning("FLAGMESH_INTAKE_URL is not set; skipping FlagMesh notification")
            return
        body = _event(context)
        if self.resource:
            body["flagmesh_resource"] = self.resource
        _post(self.url, body, self.token, self.timeout)


class FlagsmithFeatureHealthNotifier(BaseNotifier):
    """Marks Flagsmith flags unhealthy when the DAG fails and healthy when it succeeds."""

    def __init__(self, features: list[str], environment: str | None = None,
                 webhook_url: str | None = None, timeout: float = 10.0) -> None:
        super().__init__()
        self.features = features
        self.environment = environment
        self.webhook_url = webhook_url or os.environ.get("FLAGSMITH_FEATURE_HEALTH_URL", "")
        self.timeout = timeout

    def notify(self, context: dict[str, Any]) -> None:
        if not self.webhook_url:
            log.warning("FLAGSMITH_FEATURE_HEALTH_URL is not set; skipping Flagsmith")
            return
        ev = _event(context)
        healthy = ev["state"] in {"success", "skipped"}
        where = f"{ev['dag_id']}.{ev['task_id']}" if ev["task_id"] else ev["dag_id"]
        reason = {"text_blocks": [{"title": "Airflow",
                                   "text": f"{where} {ev['state'] or 'changed'}"
                                           + (f": {ev['exception']}" if ev["exception"] else "")}],
                  "url_blocks": ([{"title": "Airflow log", "url": ev["log_url"]}]
                                 if ev["log_url"] else [])}
        for feature in self.features:
            body: dict[str, Any] = {"feature": feature,
                                    "status": "healthy" if healthy else "unhealthy",
                                    "reason": reason}
            if self.environment:
                body["environment"] = self.environment
            _post(self.webhook_url, body, None, self.timeout)
