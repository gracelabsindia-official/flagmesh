"""Settings → Connections, live probes, Flagsmith integrations, and leadership insights."""

import httpx

from app.core.config import Settings, get_settings
from app.integrations import probes, statuspage, vendors
from app.integrations.flagsmith import integrations as fsi
from app.integrations.flagsmith.client import FlagsmithClient
from app.services import insights


def test_connections_are_admin_only_and_never_return_tokens(ctx):
    ctx.client.app.dependency_overrides[get_settings] = lambda: Settings(secret_key="x" * 40)
    url = ctx.url("/connections/prometheus")
    body = {"base_url": "http://prometheus:9090", "token": "super-secret-token-1234"}
    assert ctx.client.put(url, json=body, headers=ctx.ic).status_code == 403
    r = ctx.client.put(url, json=body, headers=ctx.owner)
    assert r.status_code == 200, r.text
    assert r.json()["token_hint"] == "…1234" and "super-secret" not in r.text
    listed = ctx.client.get(ctx.url("/connections"), headers=ctx.owner).json()
    prom = next(t for t in listed["tools"] if t["kind"] == "prometheus")
    assert prom["connected"] and prom["last_check_ok"] is None  # untested is not "healthy"
    assert "super-secret" not in str(listed)
    sources = {s["source"]: s for s in listed["intake"]}
    assert sources["airflow"]["last_received_at"] is None and sources["datahub"]["signals_30d"] == 0
    audit = ctx.client.get(ctx.url("/audit"), headers=ctx.owner).json()
    assert any(e["action"] == "connection.saved" for e in audit)


def test_bad_url_is_rejected(ctx):
    ctx.client.app.dependency_overrides[get_settings] = lambda: Settings(secret_key="x" * 40)
    r = ctx.client.put(ctx.url("/connections/airflow"), json={"base_url": "ftp://airflow.x"},
                       headers=ctx.owner)
    assert r.status_code == 400


def _transport(routes: dict[str, httpx.Response]) -> httpx.MockTransport:
    def handle(request: httpx.Request) -> httpx.Response:
        return routes.get(request.url.path, httpx.Response(404))
    return httpx.MockTransport(handle)


def test_probe_reports_what_the_tool_said():
    ok = probes.probe("prometheus", "http://p:9090", None, transport=_transport(
        {"/api/v1/status/buildinfo": httpx.Response(200, json={"data": {"version": "3.1.0"}})}))
    assert ok.ok and ok.version == "3.1.0"
    refused = probes.probe("grafana", "http://g", "t", transport=_transport(
        {"/api/health": httpx.Response(401)}))
    assert not refused.ok and "refused" in refused.detail
    # Airflow 3 path missing, Airflow 2 path answers with an unhealthy scheduler.
    af = probes.probe("airflow", "http://a", "admin:admin", transport=_transport(
        {"/api/v1/health": httpx.Response(200, json={
            "metadatabase": {"status": "healthy"}, "scheduler": {"status": "unhealthy"}})}))
    assert not af.ok and "scheduler unhealthy" in af.detail


def test_airflow_and_datahub_mapping():
    signals, ignored = vendors.airflow({"dag_id": "Orders Daily", "state": "success"})
    assert signals[0].resource_key == "orders-daily" and signals[0].status == "resolved"
    _, ignored = vendors.airflow({"dag_id": "x", "state": "running"})
    assert ignored and "not used" in ignored[0]["reason"]
    # The shape open-source DataHub 1.5 emits: pass/fail is in assertionResult.
    def run(result: str | None) -> dict:
        params = {"runResult": "COMPLETE", "runId": "1795193224557", "asserteeUrn":
                  "urn:li:dataset:(urn:li:dataPlatform:bigquery,analytics.orders,PROD)"}
        if result:
            params["assertionResult"] = result
        return {"event": {"entityUrn": "urn:li:assertion:1", "entityType": "assertion",
                          "category": "RUN", "operation": "COMPLETED", "parameters": params}}
    signals, _ = vendors.datahub(run("FAILURE"))
    assert signals[0].resource_key == "analytics-orders" and signals[0].status == "firing"
    signals, _ = vendors.datahub(run("SUCCESS"))
    assert signals[0].status == "resolved"
    _, ignored = vendors.datahub(run(None))  # a run that only says COMPLETE is not a verdict
    assert ignored and ignored[0]["reason"] == "event not used"
    resolved, _ = vendors.datahub({"entityUrn": "urn:li:incident:9", "category": "INCIDENT",
                                   "operation": "RESOLVED", "parameters": {"entities": [
                                       "urn:li:dataset:(urn:li:dataPlatform:hive,a.b,PROD)"]}})
    assert resolved[0].resource_key == "a-b" and resolved[0].status == "resolved"


def test_flagsmith_integrations_mask_secrets_and_errors_are_unknown():
    seen: list[tuple[str, str]] = []

    def handle(request: httpx.Request) -> httpx.Response:
        seen.append((request.method, request.url.path))
        if request.url.path.endswith("/integrations/grafana/"):
            if request.method == "POST":
                return httpx.Response(201, json={"id": 7, **__import__("json").loads(
                    request.content)})
            return httpx.Response(200, json=[{"id": 7, "base_url": "https://g",
                                              "api_key": "glsa_abcdefgh1234"}])
        if "/environments/" in request.url.path:
            return httpx.Response(500)
        return httpx.Response(200, json=[])

    fs = FlagsmithClient("https://fs.test/api/v1", "k", transport=httpx.MockTransport(handle))
    items = {i["id"]: i for i in fsi.describe(fs, 1, "envkey")}
    assert items["grafana"]["state"] == "connected"
    assert items["grafana"]["configs"][0]["api_key"] == "…1234"
    assert items["datadog"]["state"] == "off"
    assert items["amplitude"]["state"] == "unknown" and items["amplitude"]["error"]
    row = fsi.save(fs, "grafana", 1, None, {"base_url": "https://g", "api_key": "glsa_x" * 3})
    assert row["api_key"].startswith("…")
    assert ("POST", "/api/v1/projects/1/integrations/grafana/") in seen


def test_insights_without_data_are_unknown_not_zero(ctx, monkeypatch):
    def offline(url):
        raise httpx.ConnectError("offline")
    monkeypatch.setattr(statuspage, "_http_get", offline)
    statuspage._cache.clear()
    r = ctx.client.get(ctx.url("/insights/benchmarks"), headers=ctx.observer)
    assert r.status_code == 200, r.text
    assert r.json()["vendors_live"]["pooled_median_minutes"] is None
    mine = r.json()["yours"]
    assert mine["time_to_backup"]["median_minutes"] is None and mine["time_to_backup"]["n"] == 0
    assert mine["backup_change_failure_rate"]["value"] is None
    assert insights.dora_tier(None) is None and insights.dora_tier(12) == "Under 1 hour"


def test_statuspage_summary_and_benchmark_with_fake_fetch():
    statuspage._cache.clear()

    def fetch(url: str):
        if "openai" in url and url.endswith("summary.json"):
            return {"status": {"indicator": "minor", "description": "Partial outage"},
                    "components": [{"name": "API", "status": "degraded_performance"}],
                    "incidents": [{"name": "Elevated errors", "impact": "minor",
                                   "status": "investigating", "shortlink": "https://stspg.io/x"}]}
        if url.endswith("incidents.json"):
            return {"incidents": [
                {"created_at": "2026-11-01T10:00:00Z", "resolved_at": "2026-11-01T10:30:00Z"},
                {"created_at": "2026-11-02T10:00:00Z", "resolved_at": "2026-11-02T12:00:00Z"}]}
        raise httpx.ConnectError("down")

    rows = {r["id"]: r for r in statuspage.summaries(fetch)}
    assert rows["openai"]["indicator"] == "minor" and rows["openai"]["degraded"][0]["name"] == "API"
    assert rows["github"]["indicator"] == "unknown"  # no answer is unknown, never operational
    bench = statuspage.resolution_benchmark(fetch)
    assert bench["pooled_median_minutes"] == 75.0 and bench["pooled_within_hour"] == 0.5
    statuspage._cache.clear()


def test_flagsmith_probe_sends_api_key_and_lists_projects():
    seen: list[str] = []

    def handle(request: httpx.Request) -> httpx.Response:
        seen.append(request.headers.get("authorization", ""))
        if request.url.path.endswith("/projects/"):
            return httpx.Response(200, json=[{"id": 1, "name": "Shop"}])
        return httpx.Response(200, json={"results": [{"name": "Acme"}]})
    t = httpx.MockTransport(handle)
    assert probes.probe("flagsmith", "http://fs/api/v1", "org-key", transport=t).ok
    sample = probes.peek("flagsmith", "http://fs/api/v1", "org-key", transport=t)
    assert sample == {"projects": ["Shop"], "organisations": ["Acme"]}
    assert set(seen) == {"Api-Key org-key"}


def test_workspace_uses_its_own_flagsmith_account(ctx):
    from app.api.v1.dependencies.flagsmith import account_client
    from app.database.models import Workspace

    ctx.client.app.dependency_overrides[get_settings] = lambda: Settings(secret_key="x" * 40)
    mine = ctx.client.get("/api/v1/workspaces", headers=ctx.owner).json()
    assert [w["flagsmith"] for w in mine] == ["server default"]
    r = ctx.client.put(ctx.url("/connections/flagsmith"), headers=ctx.owner,
                       json={"base_url": "https://flagsmith.example.org/api/v1",
                             "token": "org-key-9876"})
    assert r.status_code == 200 and "org-key" not in r.text
    after = ctx.client.get("/api/v1/workspaces", headers=ctx.owner).json()
    assert after[0]["flagsmith"] == "own account"
    from sqlalchemy import select

    from app.database.base import session_factory
    with session_factory()() as s:
        ws = s.scalar(select(Workspace).where(Workspace.slug == "acme"))
        client = account_client(s, ws.id, Settings(secret_key="x" * 40))
        assert client is not None and client.configured


def test_adding_a_workspace_needs_admin_and_makes_you_owner(ctx):
    body = {"slug": "payments", "name": "Payments team"}
    assert ctx.client.post("/api/v1/workspaces", json=body, headers=ctx.observer).status_code == 403
    r = ctx.client.post("/api/v1/workspaces", json=body, headers=ctx.owner)
    assert r.status_code == 201 and r.json()["role"] == "admin"
    assert ctx.client.post("/api/v1/workspaces", json=body, headers=ctx.owner).status_code == 409
    slugs = {w["slug"] for w in ctx.client.get("/api/v1/workspaces", headers=ctx.owner).json()}
    assert "payments" in slugs
    me = ctx.client.get("/api/v1/workspaces/payments/me", headers=ctx.owner).json()
    assert me["role"] == "admin"


def test_turning_on_feature_health_creates_the_webhook_provider(ctx):
    """The Flagsmith account card's switch: off, then on through Flagsmith's API, audited."""
    ctx.fs.add("prod-env", "ai_summary_provider", True, "fireworks")
    state = ctx.client.get(ctx.url("/connections/flagsmith"), headers=ctx.owner).json()
    assert state["feature_health"]["flagmesh"] is False
    r = ctx.client.post(ctx.url("/connections/flagsmith-feature-health"), headers=ctx.owner,
                        json={"project_id": 1, "name": "Webhook"})
    assert r.status_code == 200 and r.json()["name"] == "Webhook"
    state = ctx.client.get(ctx.url("/connections/flagsmith"), headers=ctx.owner).json()
    assert state["feature_health"]["flagmesh"] is True
    assert "tok" not in str(state["feature_health"])  # webhook URLs are secret: hints only
    events = ctx.client.get(ctx.url("/audit"), headers=ctx.owner).json()
    assert any(e["action"] == "flagsmith.feature_health_added" for e in events)
    r = ctx.client.post(ctx.url("/connections/flagsmith-feature-health"), headers=ctx.developer,
                        json={"project_id": 1, "name": "Webhook"})
    assert r.status_code == 403
