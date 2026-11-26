"""Alerts people subscribe to, one-click reports with public links, and leadership questions."""

from pydantic import SecretStr

from app.core.config import get_settings
from app.database.base import session_factory
from app.integrations.slack import SlackClient
from app.services import alerts
from tests.seed import seed_scenario_a, send_signal


def _settings(**kw):
    return get_settings().model_copy(update={"smtp_host": "mailpit",
                                             "secret_key": SecretStr("k" * 48), **kw})


def test_email_alert_is_sent_once_for_a_matching_incident(ctx, monkeypatch):
    seed_scenario_a(ctx)
    s = _settings()
    sent = []
    monkeypatch.setattr(alerts, "send_email", lambda _s, to, m: sent.append((to, m.subject)))
    ctx.client.app.dependency_overrides[get_settings] = lambda: s
    r = ctx.client.post(ctx.url("/alerts"), headers=ctx.observer,
                        json={"channel": "email", "events": ["incident_opened"],
                              "min_severity": "high"})
    assert r.status_code == 201, r.text
    assert r.json()["target"] == "obs@example.com"
    send_signal(ctx)
    with session_factory()() as session:
        assert alerts.dispatch(session, s, SlackClient) == 1
        assert alerts.dispatch(session, s, SlackClient) == 0  # never twice
    assert sent and sent[0][0] == "obs@example.com" and "Incident opened" in sent[0][1]
    mine = ctx.client.get(ctx.url("/alerts"), headers=ctx.observer).json()
    assert mine["deliveries"][0]["ok"] is True
    # Other people never see someone else's subscriptions.
    assert ctx.client.get(ctx.url("/alerts"), headers=ctx.ic).json()["subscriptions"] == []


def test_severity_filter_and_teams_url_is_never_returned(ctx, monkeypatch):
    seed_scenario_a(ctx)
    s = _settings()
    posted = []
    monkeypatch.setattr(alerts, "post_json", lambda url, body: posted.append(url))
    ctx.client.app.dependency_overrides[get_settings] = lambda: s
    url = "https://example.webhook.office.com/workflows/abc123secret"
    r = ctx.client.post(ctx.url("/alerts"), headers=ctx.observer,
                        json={"channel": "teams", "target": url, "events": ["incident_opened"],
                              "min_severity": "critical"})
    assert r.status_code == 201 and "abc123secret" not in r.text
    send_signal(ctx)  # severity high: below the critical threshold
    with session_factory()() as session:
        alerts.dispatch(session, s, SlackClient)
    assert posted == []


def test_reports_generate_share_publicly_and_revoke(ctx):
    seed_scenario_a(ctx)
    send_signal(ctx)
    inc = ctx.client.get(ctx.url("/incidents"), headers=ctx.owner).json()[0]
    r = ctx.client.post(ctx.url("/reports"), headers=ctx.owner,
                        json={"template": "post_incident", "incident_id": inc["id"],
                              "notes": "Vendor key rotated."})
    assert r.status_code == 201, r.text
    rid = r.json()["id"]
    full = ctx.client.get(ctx.url(f"/reports/{rid}"), headers=ctx.owner).json()
    kinds = [x["type"] for x in full["snapshot"]["sections"]]
    assert "kpis" in kinds and "timeline" in kinds
    shared = ctx.client.post(ctx.url(f"/reports/{rid}/share"), headers=ctx.owner,
                             json={"days": 7}).json()
    token = shared["share_token"]
    pub = ctx.client.get(f"/api/v1/public/reports/{token}")
    assert pub.status_code == 200 and pub.json()["title"].startswith("Post-incident review")
    ctx.client.delete(ctx.url(f"/reports/{rid}/share"), headers=ctx.owner)
    assert ctx.client.get(f"/api/v1/public/reports/{token}").status_code == 404
    for t in ("monthly", "vendor_risk"):
        assert ctx.client.post(ctx.url("/reports"), headers=ctx.owner,
                               json={"template": t, "days": 30}).status_code == 201
    log = ctx.client.get(ctx.url("/audit"), headers=ctx.owner).json()
    assert {"report.generated", "report.shared", "report.unshared"} <= {e["action"] for e in log}


def test_leadership_asks_about_a_service_from_a_preset(ctx):
    seed_scenario_a(ctx)
    r = ctx.client.post(ctx.url("/requests"), headers=ctx.observer, json={
        "kind": "question", "title": "Why don't we have a backup for this?",
        "subject_type": "service", "subject_key": "fireworks-ai", "topic": "why_no_backup"})
    assert r.status_code == 201, r.text
    body = r.json()
    assert body["owner_role"] == "commander" and body["subject_type"] == "service"
    assert body["subject"] and body["topic"] == "why_no_backup"
    bad = ctx.client.post(ctx.url("/requests"), headers=ctx.observer, json={
        "kind": "question", "title": "About nothing", "subject_type": "service",
        "subject_key": "no-such-service"})
    assert bad.status_code == 404


def test_catalog_adds_watched_vendors_and_bulk_import(ctx):
    seed_scenario_a(ctx)
    cat = ctx.client.get(ctx.url("/catalog"), headers=ctx.observer).json()
    assert any(c["id"] == "openai" for c in cat) and len(cat) > 40
    assert ctx.client.post(ctx.url("/catalog"), headers=ctx.observer,
                           json={"vendors": ["stripe"]}).status_code == 403
    r = ctx.client.post(ctx.url("/catalog"), headers=ctx.developer,
                        json={"vendors": ["openai", "twilio", "nope"]})
    assert r.status_code == 201 and r.json()["created"] == ["openai", "twilio"]
    res = {x["key"]: x for x in ctx.client.get(ctx.url("/resources"), headers=ctx.owner).json()}
    assert res["openai"]["kind"] == "ai_provider" and res["openai"]["health"] == "unknown"
    b = ctx.client.post(ctx.url("/resources/import"), headers=ctx.developer, json={"rows": [
        {"key": "billing-api", "name": "Billing API", "criticality": "critical"},
        {"key": "Bad Key", "name": "x"}, {"key": "openai"}]}).json()
    assert b["created"] == ["billing-api"] and len(b["skipped"]) == 2


def test_reports_and_alerts_follow_roles(ctx, monkeypatch):
    seed_scenario_a(ctx)
    s = _settings()
    ctx.client.app.dependency_overrides[get_settings] = lambda: s
    eng = ctx.client.get(ctx.url("/reports"), headers=ctx.developer).json()["templates"]
    assert {t["id"] for t in eng} == {"post_incident", "vendor_risk"}
    r = ctx.client.post(ctx.url("/reports"), headers=ctx.developer,
                        json={"template": "monthly", "days": 30})
    assert r.status_code == 403
    rid = ctx.client.post(ctx.url("/reports"), headers=ctx.developer,
                          json={"template": "vendor_risk", "days": 30}).json()["id"]
    assert ctx.client.post(ctx.url(f"/reports/{rid}/share"), headers=ctx.developer,
                           json={"days": 7}).status_code == 403
    caps = ctx.client.get(ctx.url("/alerts"), headers=ctx.developer).json()["capabilities"]
    ids = {e["id"] for e in caps["events"]}
    assert "approval_needed" not in ids and "backup_failed" in ids
    assert caps["shared_channels"] is False
    t = ctx.client.post(ctx.url("/alerts"), headers=ctx.developer, json={
        "channel": "teams", "target": "https://example.webhook.office.com/x",
        "events": ["incident_opened"]})
    assert t.status_code == 403
