"""Self sign-up (new or existing company), the read-only demo, the Slack join prompt
and partial vendor incidents."""

import httpx
from sqlalchemy import select

from app.core.config import Settings, get_settings
from app.database.base import session_factory
from app.database.models import Workspace
from app.integrations.slack import SlackClient, get_slack_factory
from app.services import status_watch
from tests.seed import seed_scenario_a

PASSWORD = "a long enough password"


def _open(ctx, joinable=True, **extra):
    s = Settings(secret_key="s" * 40, self_signup=True, **extra)
    ctx.client.app.dependency_overrides[get_settings] = lambda: s
    if joinable:
        with session_factory()() as db:
            db.scalar(select(Workspace).where(Workspace.slug == "acme")).open_signup = True
            db.commit()
    return s


def _register(ctx, role="engineer", email="new@example.com", **company):
    body = {"email": email, "display_name": "New Person", "password": PASSWORD, "role": role,
            "company": "join", "workspace": "acme", **company}
    return ctx.client.post("/api/v1/auth/register", json=body)


def test_signup_is_off_by_default(ctx):
    ctx.client.app.dependency_overrides[get_settings] = lambda: Settings(secret_key="s" * 40)
    assert _register(ctx).status_code == 404
    assert ctx.client.get("/api/v1/auth/providers").json()["signup_roles"] == []
    assert ctx.client.get("/api/v1/auth/companies").json() == []


def test_joining_a_company_gives_the_picked_role_and_a_session(ctx):
    _open(ctx)
    assert ctx.client.get("/api/v1/auth/providers").json()["signup_roles"] == [
        "engineer", "commander", "leadership"]
    assert ctx.client.get("/api/v1/auth/companies").json() == [{"slug": "acme", "name": "Acme"}]
    r = _register(ctx, role="commander")
    assert r.status_code == 201, r.text
    body = r.json()
    assert body["workspaces"] == [{"slug": "acme", "name": "Acme", "role": "commander"}]
    me = {"Authorization": f"Bearer {body['token']}"}
    assert ctx.client.get(ctx.url("/incidents"), headers=me).status_code == 200
    login = ctx.client.post("/api/v1/auth/login",
                            json={"email": "new@example.com", "password": PASSWORD})
    assert login.status_code == 200
    audit = ctx.client.get(ctx.url("/audit"), headers=ctx.owner).json()
    events = audit["items"] if isinstance(audit, dict) else audit
    assert any(e["action"] == "member.self_registered" for e in events)


def test_creating_a_company_makes_you_its_admin_without_the_server_flagsmith(ctx):
    _open(ctx, joinable=False)
    r = _register(ctx, role="engineer", company="new", company_name="Globex Shop")
    assert r.status_code == 201, r.text
    ws = r.json()["workspaces"]
    assert ws == [{"slug": "globex-shop", "name": "Globex Shop", "role": "admin"}]
    me = {"Authorization": f"Bearer {r.json()['token']}"}
    out = ctx.client.get("/api/v1/workspaces/globex-shop/me", headers=me).json()
    assert out["integrations"]["flagsmith"]["configured"] is False
    # the next person can join it; a second company with the same name gets its own slug
    assert {"slug": "globex-shop", "name": "Globex Shop"} in ctx.client.get(
        "/api/v1/auth/companies").json()
    again = _register(ctx, email="b@example.com", company="new", company_name="Globex Shop")
    assert again.json()["workspaces"][0]["slug"] == "globex-shop-2"


def test_private_and_read_only_workspaces_cannot_be_joined(ctx):
    _open(ctx, joinable=False)
    assert _register(ctx).status_code == 404  # acme was made by an admin: private
    _open(ctx, read_only_workspaces="acme")
    assert ctx.client.get("/api/v1/auth/companies").json() == []
    assert _register(ctx).status_code == 404


def test_signup_never_grants_admin_and_rejects_duplicates_and_weak_passwords(ctx):
    _open(ctx)
    assert _register(ctx, role="admin").status_code == 422
    assert _register(ctx, email="owner@example.com").status_code == 409
    weak = ctx.client.post("/api/v1/auth/register", json={
        "email": "weak@example.com", "display_name": "W", "password": "short", "role": "engineer"})
    assert weak.status_code == 422


def test_a_signed_up_engineer_cannot_approve_or_administer(ctx):
    _open(ctx)
    me = {"Authorization": f"Bearer {_register(ctx).json()['token']}"}
    assert ctx.client.get(ctx.url("/slack"), headers=me).status_code == 403
    assert ctx.client.get(ctx.url("/members"), headers=me).status_code in (200, 403)
    assert ctx.client.post(ctx.url("/members"), headers=me, json={
        "email": "x@example.com", "role": "admin", "sign_in": "password"}).status_code == 403


def test_a_read_only_workspace_can_be_read_but_not_changed(ctx, monkeypatch):
    monkeypatch.setenv("FLAGMESH_READ_ONLY_WORKSPACES", "acme")
    get_settings.cache_clear()
    s = Settings(secret_key="s" * 40, read_only_workspaces="acme")
    ctx.client.app.dependency_overrides[get_settings] = lambda: s
    try:
        assert ctx.client.get(ctx.url("/incidents"), headers=ctx.owner).status_code == 200
        me = ctx.client.get(ctx.url("/me"), headers=ctx.owner).json()
        assert me["workspace"]["read_only"] is True and me["permissions"] == ["read"]
        r = ctx.client.post(ctx.url("/resources"), headers=ctx.owner,
                            json={"key": "x", "name": "X", "kind": "vendor_api"})
        assert r.status_code == 403 and r.json()["error"]["code"] == "read_only"
    finally:
        monkeypatch.delenv("FLAGMESH_READ_ONLY_WORKSPACES")
        get_settings.cache_clear()


def test_slack_me_says_whether_the_email_is_in_slack(ctx):
    _open(ctx, slack_invite_url="https://join.slack.com/t/example/shared_invite/abc")
    # not connected: the prompt can still offer the invite link
    out = ctx.client.get(ctx.url("/slack/me"), headers=ctx.developer).json()
    assert out == {"connected": False, "joined": None,
                   "invite_url": "https://join.slack.com/t/example/shared_invite/abc"}
    known = {"dev@example.com"}

    def handler(req: httpx.Request) -> httpx.Response:
        path = req.url.path
        if path.endswith("auth.test"):
            return httpx.Response(200, json={"ok": True, "team": "Example", "user_id": "UB"})
        if path.endswith("conversations.info"):
            return httpx.Response(200, json={"ok": True, "channel": {"name": "incidents"}})
        if path.endswith("users.lookupByEmail"):
            if req.url.params.get("email") in known:
                return httpx.Response(200, json={"ok": True, "user": {"id": "U1"}})
            return httpx.Response(200, json={"ok": False, "error": "users_not_found"})
        return httpx.Response(200, json={"ok": True})

    transport = httpx.MockTransport(handler)
    ctx.client.app.dependency_overrides[get_slack_factory] = (
        lambda: lambda token: SlackClient(token, transport=transport))
    r = ctx.client.put(ctx.url("/slack"), headers=ctx.owner, json={
        "channel_id": "C0123456789", "bot_token": "xoxb-test-token",
        "signing_secret": "secret-123"})
    assert r.status_code == 200, r.text
    assert ctx.client.get(ctx.url("/slack/me"), headers=ctx.developer).json()["joined"] is True
    assert ctx.client.get(ctx.url("/slack/me"), headers=ctx.observer).json()["joined"] is False
    assert ctx.client.get(ctx.url("/slack/me")).status_code == 401


def _claude(components):
    return {"id": "anthropic:inc-9", "source": "anthropic", "source_name": "Anthropic",
            "kind": "vendor", "vendor": "Anthropic", "vendor_id": "anthropic", "impact": "major",
            "status": "monitoring", "ongoing": True,
            "title": "Claude for Microsoft 365 add-in missing for some users", "detail": "",
            "url": "https://status.claude.com/incidents/inc-9", "components": components}


def test_vendor_incident_on_another_component_is_partial_not_down(ctx):
    seed_scenario_a(ctx)
    ctx.client.post(ctx.url("/resources"), headers=ctx.owner, json={
        "key": "anthropic-api", "name": "Anthropic API", "kind": "ai_provider",
        "criticality": "high"})
    with session_factory()() as s:
        done = status_watch.run(s, [_claude(["claude.ai"])])
    assert done and done[0]["resource"] == "anthropic-api"
    rs = ctx.client.get(ctx.url("/resources"), headers=ctx.ic).json()
    assert next(r["health"] for r in rs if r["key"] == "anthropic-api") == "degraded"
    with session_factory()() as s:  # same item next poll: nothing new
        assert status_watch.run(s, [_claude(["claude.ai"])]) == []
    with session_factory()() as s:  # the vendor now names the API too: health follows
        again = status_watch.run(s, [_claude(["claude.ai", "Claude API"])])
    assert len(again) == 1
    rs = ctx.client.get(ctx.url("/resources"), headers=ctx.ic).json()
    assert next(r["health"] for r in rs if r["key"] == "anthropic-api") == "unavailable"


def test_scope_only_applies_when_the_vendor_names_other_parts():
    class R:
        key, name = "anthropic-api", "Anthropic API"
    assert status_watch.scope({"components": ["claude.ai"]}, R()) == "claude.ai"
    assert status_watch.scope({"components": ["Claude API", "claude.ai"]}, R()) is None
    assert status_watch.scope({"components": []}, R()) is None

    class Catalog:  # added from the vendor catalog: keyed by vendor id, kind says it is an API
        key, name, kind = "anthropic", "Anthropic", "ai_provider"
    assert status_watch.scope({"components": ["claude.ai"]}, Catalog()) == "claude.ai"

    class Site:
        key, name, kind = "marketing-site", "Marketing site", "service"
    assert status_watch.scope({"components": ["claude.ai"]}, Site()) is None
