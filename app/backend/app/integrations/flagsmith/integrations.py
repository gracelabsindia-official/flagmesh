"""Flagsmith's own integrations, read and configured through its Management API.

Flagsmith already sends flag changes to Datadog, New Relic, Grafana, Dynatrace, analytics tools
and webhooks, and takes alerts from Grafana and Prometheus Alertmanager through Feature Health.
A platform admin can see and change all of that from FlagMesh Settings instead of clicking
through each Flagsmith project. Every write goes through the Management API and is audited by
the caller; secret fields are never returned, only a short hint.

Paths were checked against a Flagsmith 2.x instance. A path that errors is reported as
``unknown`` for that integration, never as "not connected".
"""

from dataclasses import dataclass, field
from typing import Any

from app.core.errors import AppError
from app.integrations.flagsmith.client import FlagsmithClient


@dataclass(frozen=True)
class Field:
    name: str
    label: str
    secret: bool = False
    required: bool = True
    kind: str = "text"  # text | url | bool
    placeholder: str = ""


@dataclass(frozen=True)
class Spec:
    id: str
    name: str
    scope: str  # project | environment
    path: str  # under the project or environment
    category: str
    does: str
    fields: tuple[Field, ...] = field(default_factory=tuple)
    docs: str = ""
    writable: bool = True


_URL = Field("base_url", "API URL", kind="url")
_KEY = Field("api_key", "API key", secret=True)
_DOCS = "https://docs.flagsmith.com/third-party-integrations/"

SPECS: tuple[Spec, ...] = (
    Spec("grafana", "Grafana", "project", "integrations/grafana/", "Observability",
         "Adds an annotation to your Grafana dashboards every time a flag changes.",
         (Field("base_url", "Grafana URL", kind="url", placeholder="https://grafana.example.com"),
          Field("api_key", "Service account token", secret=True)),
         _DOCS + "observability-and-monitoring/grafana"),
    Spec("datadog", "Datadog", "project", "integrations/datadog/", "Observability",
         "Sends every flag change to your Datadog event stream.",
         (Field("base_url", "Datadog site URL", kind="url",
                placeholder="https://api.datadoghq.com/"), _KEY,
          Field("use_custom_source", "Use Flagsmith as the event source", required=False,
                kind="bool")),
         _DOCS + "observability-and-monitoring/datadog"),
    Spec("new-relic", "New Relic", "project", "integrations/new-relic/", "Observability",
         "Records every flag change as a New Relic deployment marker.",
         (Field("base_url", "API URL", kind="url", placeholder="https://api.newrelic.com/"),
          _KEY, Field("app_id", "Application ID")),
         _DOCS + "observability-and-monitoring/new-relic"),
    Spec("dynatrace", "Dynatrace", "environment", "integrations/dynatrace/", "Observability",
         "Sends flag changes in this environment to Dynatrace as events on matching entities.",
         (Field("base_url", "Environment URL", kind="url"), _KEY,
          Field("entity_selector", "Entity selector", placeholder="type(SERVICE)")),
         _DOCS + "observability-and-monitoring/dynatrace"),
    Spec("sentry", "Sentry", "environment", "integrations/sentry/", "Observability",
         "Shows flag changes in this environment in Sentry's change tracking.",
         (Field("webhook_url", "Sentry webhook URL", kind="url"),
          Field("secret", "Webhook secret", secret=True)),
         _DOCS + "observability-and-monitoring/sentry"),
    Spec("webhooks", "Webhooks", "environment", "webhooks/", "Automation",
         "Posts a signed HTTP request to your URL whenever a flag in this environment changes.",
         (Field("url", "Webhook URL", kind="url"),
          Field("secret", "Signing secret", secret=True, required=False),
          Field("enabled", "Enabled", required=False, kind="bool")),
         _DOCS + "webhook"),
    Spec("amplitude", "Amplitude", "environment", "integrations/amplitude/", "Analytics",
         "Sends flag values per user to Amplitude so you can split metrics by flag.",
         (_KEY, Field("base_url", "API URL", kind="url", required=False)),
         _DOCS + "analytics/amplitude"),
    Spec("segment", "Segment", "environment", "integrations/segment/", "Analytics",
         "Sends flag values per user to Segment.",
         (_KEY, Field("base_url", "API URL", kind="url", required=False)),
         _DOCS + "analytics/segment"),
    Spec("mixpanel", "Mixpanel", "environment", "integrations/mixpanel/", "Analytics",
         "Sends flag values per user to Mixpanel.", (_KEY,), _DOCS + "analytics/mixpanel"),
    Spec("heap", "Heap", "environment", "integrations/heap/", "Analytics",
         "Sends flag values per user to Heap.",
         (_KEY, Field("base_url", "API URL", kind="url", required=False)),
         _DOCS + "analytics/heap"),
    Spec("rudderstack", "RudderStack", "environment", "integrations/rudderstack/", "Analytics",
         "Sends flag values per user to RudderStack.",
         (_KEY, Field("base_url", "Data plane URL", kind="url", required=False)),
         _DOCS + "analytics/rudderstack"),
    Spec("slack", "Slack (flag change messages)", "environment", "integrations/slack/",
         "Automation", "Posts flag changes to a Slack channel. Connected with OAuth in Flagsmith.",
         (), _DOCS + "project-management/slack", writable=False),
)
BY_ID = {s.id: s for s in SPECS}
# Provider names Flagsmith accepts (2.287.0: FeatureHealthProviderName). FlagMesh posts through
# "Webhook"; "Grafana" takes Grafana and Alertmanager alerts directly.
FEATURE_HEALTH_PROVIDERS = ("Grafana", "Webhook")


def _base(spec: Spec, project_id: int, environment_key: str | None) -> str:
    if spec.scope == "project":
        return f"/projects/{project_id}/{spec.path}"
    if not environment_key:
        raise AppError(f"{spec.name} is set per environment: choose an environment")
    return f"/environments/{environment_key}/{spec.path}"


def _hint(value: Any) -> str | None:
    text = str(value or "")
    if not text:
        return None
    return f"…{text[-4:]}" if len(text) >= 12 else "set"


def _masked(spec: Spec, row: dict[str, Any]) -> dict[str, Any]:
    out: dict[str, Any] = {"id": row.get("id")}
    for f in spec.fields:
        out[f.name] = _hint(row.get(f.name)) if f.secret else row.get(f.name)
    return out


def _rows(data: Any) -> list[dict[str, Any]]:
    if isinstance(data, dict):
        data = data.get("results", [])
    return [r for r in (data or []) if isinstance(r, dict)]


def describe(fs: FlagsmithClient, project_id: int, environment_key: str | None) -> list[dict]:
    """Every integration with ``state`` connected | off | unknown and masked values."""
    out = []
    for spec in SPECS:
        item = {"id": spec.id, "name": spec.name, "scope": spec.scope, "category": spec.category,
                "does": spec.does, "docs": spec.docs, "writable": spec.writable,
                "fields": [f.__dict__ for f in spec.fields], "configs": [], "state": "unknown",
                "error": None}
        if spec.scope == "environment" and not environment_key:
            item["error"] = "Choose an environment"
        else:
            try:
                rows = _rows(fs.call("GET", _base(spec, project_id, environment_key)))
                item["configs"] = [_masked(spec, r) for r in rows]
                item["state"] = "connected" if rows else "off"
            except AppError as exc:
                item["error"] = exc.message
        out.append(item)
    return out


def _clean(spec: Spec, values: dict[str, Any], creating: bool) -> dict[str, Any]:
    body: dict[str, Any] = {}
    for f in spec.fields:
        raw = values.get(f.name)
        if f.kind == "bool":
            if raw is not None:
                body[f.name] = bool(raw)
            continue
        text = str(raw).strip() if raw is not None else ""
        if not text:
            if creating and f.required:
                raise AppError(f"{f.label} is required")
            continue
        if len(text) > 500:
            raise AppError(f"{f.label} is too long")
        if f.kind == "url" and not text.startswith(("https://", "http://")):
            raise AppError(f"{f.label} must start with https://")
        body[f.name] = text
    return body


def save(fs: FlagsmithClient, spec_id: str, project_id: int, environment_key: str | None,
         values: dict[str, Any], config_id: int | None = None) -> dict[str, Any]:
    spec = BY_ID.get(spec_id)
    if spec is None or not spec.writable:
        raise AppError("This integration can't be set from FlagMesh")
    base = _base(spec, project_id, environment_key)
    if config_id is None:
        row = fs.call("POST", base, json=_clean(spec, values, creating=True))
    else:
        row = fs.call("PATCH", f"{base}{int(config_id)}/", json=_clean(spec, values, False))
    return _masked(spec, row or {})


def remove(fs: FlagsmithClient, spec_id: str, project_id: int, environment_key: str | None,
           config_id: int) -> None:
    spec = BY_ID.get(spec_id)
    if spec is None or not spec.writable:
        raise AppError("This integration can't be changed from FlagMesh")
    fs.call("DELETE", f"{_base(spec, project_id, environment_key)}{int(config_id)}/")


def feature_health(fs: FlagsmithClient, project_id: int) -> dict[str, Any]:
    """Feature Health providers on the project. Webhook URLs are secret: only hints are shown."""
    try:
        rows = _rows(fs.call("GET", f"/projects/{project_id}/feature-health/providers/"))
    except AppError as exc:
        return {"state": "unknown", "providers": [], "error": exc.message}
    return {"state": "connected" if rows else "off", "error": None,
            "flagmesh": any(r.get("name") == "Webhook" for r in rows),
            "providers": [{"name": r.get("name"), "webhook_hint": _hint(r.get("webhook_url"))}
                          for r in rows]}


def add_feature_health(fs: FlagsmithClient, project_id: int, name: str) -> dict[str, Any]:
    """Creates a provider and returns its webhook URL once, for the admin to paste."""
    if name not in FEATURE_HEALTH_PROVIDERS:
        raise AppError("Unknown Feature Health provider")
    row = fs.call("POST", f"/projects/{project_id}/feature-health/providers/",
                  json={"name": name}) or {}
    return {"name": row.get("name", name), "webhook_url": row.get("webhook_url")}
