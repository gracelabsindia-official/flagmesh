"""Intake authentication, dedup, Alertmanager mapping, RBAC and tenant isolation."""

import time

from app.core.config import Settings
from app.database.base import session_factory
from app.database.models import AuditEvent
from app.services import audit
from tests.seed import post, seed_scenario_a, send_signal, signed


def test_webhook_rejects_bad_signature_and_replay(ctx):
    seed_scenario_a(ctx)
    body = {"fingerprint": "x", "resource_key": "fireworks-ai", "status": "firing"}
    bad = signed(ctx, body, secret="wrong")
    assert ctx.client.post(f"/api/v1/intake/webhook/{ctx.ws}", **bad).status_code == 401
    old = signed(ctx, body, ts=int(time.time()) - 3600)
    assert ctx.client.post(f"/api/v1/intake/webhook/{ctx.ws}", **old).status_code == 401


def test_duplicate_signals_are_deduplicated(ctx):
    seed_scenario_a(ctx)
    a = send_signal(ctx).json()["incidents"]
    b = send_signal(ctx).json()["incidents"]
    c = send_signal(ctx, fingerprint="fw-2").json()["incidents"]
    assert a == b == c  # same open incident for the same resource
    detail = ctx.client.get(ctx.url(f"/incidents/{a[0]}"), headers=ctx.ic).json()
    assert len(detail["signals"]) == 2
    assert {s["receive_count"] for s in detail["signals"]} == {2, 1}


def test_alertmanager_mapping_and_ignored_alerts(ctx):
    seed_scenario_a(ctx)
    payload = {"version": "4", "status": "firing", "alerts": [
        {"status": "firing", "fingerprint": "am-1",
         "labels": {"alertname": "ProviderDown", "flagmesh_resource": "fireworks-ai",
                    "severity": "critical", "flagmesh_health": "unavailable"},
         "annotations": {"summary": "Fireworks 5xx > 50%"}},
        {"status": "firing", "labels": {"alertname": "NoLabel"}},
        {"status": "firing", "labels": {"alertname": "Unknown", "flagmesh_resource": "nope"}},
    ]}
    url = f"/api/v1/intake/alertmanager/{ctx.ws}"
    assert ctx.client.post(url, json=payload).status_code == 401
    r = ctx.client.post(url, json=payload,
                        headers={"Authorization": f"Bearer {ctx.intake_secret}"})
    out = r.json()
    assert out["accepted"] == 1 and len(out["incidents"]) == 1
    assert {i.get("reason") for i in out["ignored"]} == {
        "missing flagmesh_resource label", "resource not registered"}
    res = ctx.client.get(ctx.url("/resources"), headers=ctx.ic).json()
    fw = next(r for r in res if r["key"] == "fireworks-ai")
    assert fw["health"] == "unavailable"
    inc = ctx.client.get(ctx.url(f"/incidents/{out['incidents'][0]}"), headers=ctx.ic).json()
    assert inc["severity"] == "critical" and inc["state"] == "alert"


def test_unknown_health_is_default_and_never_healthy(ctx):
    post(ctx, "/resources", {"key": "idp", "name": "IdP", "kind": "identity_provider"})
    res = ctx.client.get(ctx.url("/resources"), headers=ctx.ic).json()
    assert res[0]["health"] == "unknown"


def test_rbac_and_authentication(ctx):
    feature = {"key": "f1", "name": "F1"}
    assert ctx.client.post(ctx.url("/features"), json=feature).status_code == 401
    bad = {"Authorization": "Bearer fm_invalid"}
    assert ctx.client.post(ctx.url("/features"), json=feature, headers=bad).status_code == 401
    r = ctx.client.post(ctx.url("/features"), json=feature, headers=ctx.observer)
    assert r.status_code == 403 and r.json()["error"]["code"] == "forbidden"
    assert ctx.client.post(ctx.url("/features"), json=feature,
                           headers=ctx.developer).status_code == 201
    assert ctx.client.post(ctx.url("/features"), json=feature,
                           headers=ctx.developer).status_code == 409
    # Engineers may raise incidents (only the unknown service stops this one); leadership may not.
    body = {"title": "x outage", "resource_keys": ["a"]}
    r = ctx.client.post(ctx.url("/incidents"), json=body, headers=ctx.developer)
    assert r.status_code == 404
    r = ctx.client.post(ctx.url("/incidents"), json=body, headers=ctx.observer)
    assert r.status_code == 403


def test_tenant_isolation(ctx):
    from app import cli
    with session_factory()() as s:
        _, other_token, _ = cli.bootstrap(s, "other", "Other", "o@example.com")
    other = {"Authorization": f"Bearer {other_token}"}
    assert ctx.client.get(ctx.url("/features"), headers=other).status_code == 404
    assert ctx.client.get("/api/v1/workspaces/other/features", headers=ctx.owner).status_code == 404


def test_audit_chain_detects_tampering(ctx):
    seed_scenario_a(ctx)
    with session_factory()() as s:
        ws_id = s.query(AuditEvent).first().workspace_id
        assert audit.verify_chain(s, ws_id) == (True, None)
        event = s.query(AuditEvent).order_by(AuditEvent.seq).offset(2).first()
        event.details = {"tampered": True}
        s.commit()
        ok, seq = audit.verify_chain(s, ws_id)
        assert ok is False and seq == event.seq


def test_correlation_id_round_trip(ctx):
    r = ctx.client.get(ctx.url("/me"), headers={**ctx.ic, "X-Correlation-ID": "abc-123"})
    assert r.headers["X-Correlation-ID"] == "abc-123"
    me = r.json()
    assert me["role"] == "commander"
    assert me["integrations"]["flagsmith"] == {"configured": True,
                                               "ui_url": "https://app.flagsmith.com"}
    assert "test-key" not in r.text


def test_old_role_names_still_parse():
    from app.domain.enums import Role
    from app.security.rbac import Permission, has_permission

    assert Role("owner") is Role.ADMIN and Role("platform_admin") is Role.ADMIN
    assert Role("release_manager") is Role.COMMANDER and Role("data_owner") is Role.ENGINEER
    assert Role("observer") is Role.LEADERSHIP
    assert has_permission("incident_commander", Permission.ACTION_APPROVE)
    assert not has_permission("leadership", Permission.ACTION_PROPOSE)
    assert not has_permission("nobody", Permission.READ)


def test_flagsmith_ui_address():
    from app.api.v1.routers.workspace import flagsmith_ui
    from app.core.config import Settings

    def ui(**kw):
        return flagsmith_ui(Settings(**kw))
    assert ui(flagsmith_api_url="https://api.flagsmith.com/api/v1") == "https://app.flagsmith.com"
    assert ui(flagsmith_api_url="https://flags.example.com/api/v1") == "https://flags.example.com"
    assert ui(flagsmith_api_url="http://localhost:8000/api/v1") == "http://localhost:8000"
    # An internal Docker name means nothing to a browser: no link rather than a broken one.
    assert ui(flagsmith_api_url="http://flagsmith:8000/api/v1") == ""
    assert ui(flagsmith_api_url="http://flagsmith:8000/api/v1",
              flagsmith_ui_url="http://localhost:8000/") == "http://localhost:8000"


def test_hosted_postgres_urls_use_psycopg_driver():
    want = "postgresql+psycopg://u:p@db:5432/fm"
    for url in ("postgres://u:p@db:5432/fm", "postgresql://u:p@db:5432/fm", want):
        assert Settings(database_url=url).database_url == want
    assert Settings(database_url="sqlite:///x.db").database_url == "sqlite:///x.db"
