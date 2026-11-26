"""Live checks against tools a platform admin connects in Settings.

Each check is one read-only GET to the tool's own health or version endpoint, with a short
timeout and no redirects. The result is what the tool said, or why it could not be reached;
a tool that does not answer is reported as unreachable, never as fine.

Tokens: ``user:password`` is sent as HTTP Basic (Airflow 2 default), anything else as Bearer.
"""

import base64
import time
from dataclasses import dataclass
from typing import Any

import httpx

KINDS: dict[str, dict[str, Any]] = {
    "prometheus": {"name": "Prometheus", "paths": ["/api/v1/status/buildinfo"],
                   "placeholder": "http://prometheus:9090"},
    "alertmanager": {"name": "Alertmanager", "paths": ["/api/v2/status"],
                     "placeholder": "http://alertmanager:9093"},
    "grafana": {"name": "Grafana", "paths": ["/api/health"],
                "placeholder": "https://grafana.example.com"},
    "airflow": {"name": "Apache Airflow", "paths": ["/api/v2/monitor/health", "/api/v1/health"],
                "placeholder": "https://airflow.example.com"},
    "datahub": {"name": "DataHub", "paths": ["/config", "/health"],
                "placeholder": "https://datahub-gms.example.com"},
    "flagsmith": {"name": "Flagsmith account", "paths": ["/projects/"],
                  "placeholder": "https://api.flagsmith.com/api/v1"},
}


@dataclass
class ProbeResult:
    ok: bool
    detail: str
    latency_ms: int | None = None
    version: str | None = None
    extra: dict[str, Any] | None = None


def _headers(token: str | None, kind: str = "") -> dict[str, str]:
    if not token:
        return {}
    if kind == "flagsmith":
        return {"Authorization": f"Api-Key {token}"}
    if ":" in token and " " not in token:
        return {"Authorization": "Basic " + base64.b64encode(token.encode()).decode()}
    return {"Authorization": f"Bearer {token}"}


def _version(kind: str, data: Any) -> str | None:
    if not isinstance(data, dict):
        return None
    if kind == "prometheus":
        return (data.get("data") or {}).get("version")
    if kind == "alertmanager":
        return (data.get("versionInfo") or {}).get("version")
    if kind == "grafana":
        return data.get("version")
    if kind == "datahub":
        versions = data.get("versions") or {}
        first = next(iter(versions.values()), {}) if isinstance(versions, dict) else {}
        return first.get("version") if isinstance(first, dict) else None
    return None


def _airflow_detail(data: Any) -> tuple[bool, str]:
    if not isinstance(data, dict):
        return True, "Airflow answered"
    parts, ok = [], True
    for comp in ("metadatabase", "scheduler", "triggerer", "dag_processor"):
        status = (data.get(comp) or {}).get("status")
        if status:
            parts.append(f"{comp.replace('_', ' ')} {status}")
            ok = ok and status == "healthy"
    return ok, ", ".join(parts) or "Airflow answered"


def probe(kind: str, base_url: str, token: str | None, timeout: float = 5.0,
          transport: httpx.BaseTransport | None = None) -> ProbeResult:
    spec = KINDS.get(kind)
    if spec is None:
        return ProbeResult(False, f"Unknown connection '{kind}'")
    base = base_url.rstrip("/")
    last = "No response"
    with httpx.Client(timeout=timeout, follow_redirects=False, headers=_headers(token, kind),
                      transport=transport) as client:
        for path in spec["paths"]:
            started = time.monotonic()
            try:
                r = client.get(base + path)
            except httpx.HTTPError as exc:
                return ProbeResult(False, f"Unreachable: {exc.__class__.__name__}")
            ms = int((time.monotonic() - started) * 1000)
            if r.status_code in (401, 403):
                return ProbeResult(False, f"Reached it, but the token was refused (HTTP "
                                          f"{r.status_code})", ms)
            if r.status_code == 404:
                last = f"{path} not found"
                continue
            if r.status_code >= 400:
                return ProbeResult(False, f"{spec['name']} returned HTTP {r.status_code}", ms)
            try:
                data = r.json()
            except ValueError:
                data = None
            if kind == "flagsmith":
                n = len(data.get("results", []) if isinstance(data, dict) else data or [])
                plural = "s" if n != 1 else ""
                return ProbeResult(True, f"Flagsmith answered: {n} project{plural}", ms)
            if kind == "airflow":
                ok, detail = _airflow_detail(data)
                return ProbeResult(ok, detail, ms)
            version = _version(kind, data)
            detail = f"{spec['name']} {version}" if version else f"{spec['name']} answered"
            return ProbeResult(True, detail, ms, version)
    return ProbeResult(False, last)


def peek(kind: str, base_url: str, token: str | None, timeout: float = 5.0,
         transport: httpx.BaseTransport | None = None) -> dict[str, Any] | None:
    """A small live sample: firing alerts, failed DAG runs, or Flagsmith orgs and projects."""
    base = base_url.rstrip("/")
    with httpx.Client(timeout=timeout, follow_redirects=False, headers=_headers(token, kind),
                      transport=transport) as client:
        try:
            if kind == "prometheus":
                data = client.get(base + "/api/v1/alerts").json()
                alerts = (data.get("data") or {}).get("alerts") or []
                firing = [a for a in alerts if a.get("state") == "firing"]
                return {"firing": len(firing), "mapped": sum(
                    1 for a in firing if (a.get("labels") or {}).get("flagmesh_resource"))}
            if kind == "flagsmith":
                def rows(path: str) -> list[dict]:
                    r = client.get(base + path)
                    d = r.json() if r.status_code == 200 else []
                    return d.get("results", []) if isinstance(d, dict) else d
                return {"projects": [x.get("name") for x in rows("/projects/")][:10],
                        "organisations": [o.get("name") for o in rows("/organisations/")][:5]}
            if kind == "airflow":
                for path in ("/api/v2/dags/~/dagRuns", "/api/v1/dags/~/dagRuns"):
                    r = client.get(base + path, params={"state": "failed", "limit": 10})
                    if r.status_code == 404:
                        continue
                    runs = (r.json() or {}).get("dag_runs") or []
                    return {"failed_runs": [{"dag_id": x.get("dag_id"),
                                             "run_id": x.get("dag_run_id"),
                                             "end": x.get("end_date")} for x in runs[:10]]}
        except (httpx.HTTPError, ValueError, AttributeError):
            return None
    return None
