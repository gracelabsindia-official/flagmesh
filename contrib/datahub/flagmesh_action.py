"""DataHub Actions: send dataset incidents and assertion results to FlagMesh or to Flagsmith.

Install ``acryl-datahub-actions`` and run with one of the YAML files next to this module::

    datahub actions -c flagmesh_action.yaml            # → FlagMesh intake
    datahub actions -c flagsmith_feature_health.yaml   # → Flagsmith Feature Health (upstream)

Events used, as open-source DataHub 1.5 emits them (checked against a live DataHub):

- Assertion results: ``EntityChangeEvent_v1``, category ``RUN``, operation ``COMPLETED``;
  ``parameters.assertionResult`` is ``SUCCESS``/``FAILURE``/``ERROR`` (``runResult`` only says the
  run is ``COMPLETE``) and ``parameters.asserteeUrn`` is the dataset.
- Incidents: open-source DataHub emits no incident change event. They arrive as a
  ``MetadataChangeLogEvent_v1`` for the ``incidentInfo`` aspect: ``status.state`` ``ACTIVE`` or
  ``RESOLVED``, the datasets in ``entities``. An ``EntityChangeEvent_v1`` with category
  ``INCIDENT`` (``ACTIVE``/``RESOLVED``), where a DataHub sends one, is handled the same way.

Both are turned into one shape: ``{"category": "RUN"|"INCIDENT", "operation", "entityUrn",
"parameters"}``.

``FlagMeshAction`` forwards that shape; FlagMesh maps the dataset to a service
(``analytics.orders`` → ``analytics-orders``) and opens or resolves the incident.

``FlagsmithFeatureHealthAction`` looks up the dataset's tags in DataHub and, for every tag
``flagsmith_feature:<name>``, marks that Flagsmith flag unhealthy (or healthy again) through the
Feature Health webhook. This part needs no FlagMesh and is written to be contributed to Flagsmith.
"""

from __future__ import annotations

import json
import logging
import re
import urllib.request
from typing import Any

from datahub_actions.action.action import Action
from datahub_actions.event.event_envelope import EventEnvelope
from datahub_actions.pipeline.pipeline_context import PipelineContext

log = logging.getLogger(__name__)
DATASET = re.compile(r"urn:li:dataset:\(urn:li:dataPlatform:[^,]+,[^,]+,[^)]+\)")
TAG_PREFIX = "urn:li:tag:flagsmith_feature:"


def _post(url: str, body: dict[str, Any], token: str | None) -> None:
    headers = {"Content-Type": "application/json"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    req = urllib.request.Request(url, json.dumps(body).encode(), headers, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=10) as resp:
            log.info("Sent DataHub event to %s: HTTP %s", url, resp.status)
    except Exception as exc:  # noqa: BLE001 - one bad delivery must not stop the pipeline
        log.warning("Could not deliver DataHub event to %s: %s", url, exc)


def _aspect(value: Any) -> dict[str, Any]:
    if isinstance(value, (bytes, bytearray)):
        value = value.decode()
    try:
        return json.loads(value) if isinstance(value, str) else dict(value or {})
    except (TypeError, ValueError):
        return {}


def _change_event(envelope: EventEnvelope) -> dict[str, Any] | None:
    """An assertion result or incident change, in one shape; anything else is None."""
    if envelope.event_type == "MetadataChangeLogEvent_v1":
        mcl = envelope.event
        if (getattr(mcl, "entityType", None), getattr(mcl, "aspectName", None)) != (
                "incident", "incidentInfo"):
            return None
        info = _aspect(getattr(getattr(mcl, "aspect", None), "value", None))
        state = str((info.get("status") or {}).get("state") or "").upper()
        return {"category": "INCIDENT", "operation": state, "entityUrn": str(mcl.entityUrn),
                "parameters": {"entities": info.get("entities") or [],
                               "title": info.get("title")}}
    if envelope.event_type != "EntityChangeEvent_v1":
        return None
    event = json.loads(envelope.event.as_json())
    return event if event.get("category") in {"INCIDENT", "RUN"} else None


def _verdict(event: dict[str, Any]) -> bool | None:
    """True = unhealthy, False = healthy again, None = not a health event."""
    params = event.get("parameters") or {}
    if event.get("category") == "INCIDENT":
        return {"ACTIVE": True, "RESOLVED": False}.get(str(event.get("operation")).upper())
    result = str(params.get("assertionResult") or params.get("runResult") or "").upper()
    return True if result in {"FAILURE", "ERROR"} else False if result == "SUCCESS" else None


def _datasets(event: dict[str, Any]) -> list[str]:
    params = event.get("parameters") or {}
    text = " ".join(str(x) for x in (event.get("entityUrn"), params.get("asserteeUrn"),
                                     params.get("entities")) if x)
    return sorted(set(DATASET.findall(text)))


def _reason(change: dict[str, Any], dataset: str) -> str:
    params = change.get("parameters") or {}
    name = dataset.split(",")[1] if dataset.count(",") >= 2 else dataset
    if change.get("category") == "INCIDENT":
        title = params.get("title") or "incident"
        return f"DataHub incident {str(change.get('operation')).lower()} on {name}: {title}"
    return f"DataHub assertion {str(params.get('assertionResult') or '').lower()} on {name}"


class FlagMeshAction(Action):
    """Config: ``url`` (FlagMesh intake URL for DataHub) and ``token`` (intake secret)."""

    def __init__(self, config: dict[str, Any], ctx: PipelineContext) -> None:
        self.url, self.token, self.ctx = config["url"], config.get("token"), ctx

    @classmethod
    def create(cls, config_dict: dict, ctx: PipelineContext) -> Action:
        return cls(config_dict or {}, ctx)

    def act(self, event: EventEnvelope) -> None:
        change = _change_event(event)
        if change and _verdict(change) is not None:
            _post(self.url, change, self.token)

    def close(self) -> None:
        pass


class FlagsmithFeatureHealthAction(Action):
    """Config: ``webhook_url`` (Flagsmith Feature Health provider) and optional ``environment``."""

    def __init__(self, config: dict[str, Any], ctx: PipelineContext) -> None:
        self.webhook_url = config["webhook_url"]
        self.environment = config.get("environment")
        self.ctx = ctx

    @classmethod
    def create(cls, config_dict: dict, ctx: PipelineContext) -> Action:
        return cls(config_dict or {}, ctx)

    def _features(self, dataset_urn: str) -> list[str]:
        graph = getattr(self.ctx, "graph", None)
        if graph is None:
            return []
        from datahub.metadata.schema_classes import GlobalTagsClass

        tags = graph.graph.get_aspect(dataset_urn, GlobalTagsClass)
        return [t.tag[len(TAG_PREFIX):] for t in (tags.tags if tags else [])
                if t.tag.startswith(TAG_PREFIX)]

    def act(self, event: EventEnvelope) -> None:
        change = _change_event(event)
        unhealthy = _verdict(change) if change else None
        if unhealthy is None:
            return
        for dataset in _datasets(change):
            for feature in self._features(dataset):
                body: dict[str, Any] = {
                    "feature": feature, "status": "unhealthy" if unhealthy else "healthy",
                    "reason": {"text_blocks": [{"title": "DataHub", "text":
                               _reason(change, dataset)}], "url_blocks": []}}
                if self.environment:
                    body["environment"] = self.environment
                _post(self.webhook_url, body, None)

    def close(self) -> None:
        pass
