"""Team directory and member management from the UI (Team & access)."""

from app import cli
from app.database.base import session_factory
from app.domain.enums import Role


def _find(rows: list[dict], email: str) -> dict:
    return next(r for r in rows if r.get("email") == email)


def test_everyone_sees_the_directory_but_only_admins_see_sign_in(ctx):
    rows = ctx.client.get(ctx.url("/members"), headers=ctx.observer).json()
    assert [r["role"] for r in rows] == ["admin", "commander", "engineer", "leadership"]
    assert _find(rows, "obs@example.com")["you"] is True
    assert "sign_in" not in rows[0] and "last_login_at" not in rows[0]
    assert [r for r in rows if "email" in r] == [_find(rows, "obs@example.com")]  # names only
    admin_view = ctx.client.get(ctx.url("/members"), headers=ctx.owner).json()
    assert _find(admin_view, "owner@example.com")["sign_in"] == []


def test_admin_adds_a_person_with_a_one_time_password_who_can_then_sign_in(ctx):
    body = {"email": "New.Person@Example.com", "display_name": "New Person", "role": "engineer"}
    r = ctx.client.post(ctx.url("/members"), json=body, headers=ctx.owner)
    assert r.status_code == 201, r.text
    out = r.json()
    assert out["member"]["email"] == "new.person@example.com"
    assert out["member"]["role"] == "engineer" and out["secret"]["kind"] == "password"
    login = ctx.client.post("/api/v1/auth/login", json={"email": "new.person@example.com",
                                                        "password": out["secret"]["value"]})
    assert login.status_code == 200
    again = ctx.client.post(ctx.url("/members"), json=body, headers=ctx.owner)
    assert again.status_code == 409
    actions = [e["action"] for e in ctx.client.get(ctx.url("/audit"), headers=ctx.owner).json()]
    assert "member.added" in actions


def test_break_glass_is_always_a_responder_with_a_token(ctx):
    body = {"email": "glass@example.com", "role": "admin", "sign_in": "token"}
    out = ctx.client.post(ctx.url("/members"), json=body, headers=ctx.owner).json()
    assert out["member"]["role"] == "commander" and out["member"]["break_glass"] is True
    token = {"Authorization": f"Bearer {out['secret']['value']}"}
    assert ctx.client.get(ctx.url("/me"), headers=token).json()["role"] == "commander"
    uid = out["member"]["id"]
    r = ctx.client.put(ctx.url(f"/members/{uid}"), json={"role": "admin"}, headers=ctx.owner)
    assert r.status_code == 400


def test_non_admins_cannot_manage_and_get_a_plain_message(ctx):
    body = {"email": "x@example.com", "role": "leadership"}
    for headers in (ctx.ic, ctx.developer, ctx.observer):
        r = ctx.client.post(ctx.url("/members"), json=body, headers=headers)
        assert r.status_code == 403
        assert "can't change workspace settings or members" in r.json()["error"]["message"]


def test_role_change_and_removal_guard_the_admin_themself(ctx):
    rows = ctx.client.get(ctx.url("/members"), headers=ctx.owner).json()
    me, dev = _find(rows, "owner@example.com"), _find(rows, "dev@example.com")
    assert ctx.client.put(ctx.url(f"/members/{me['id']}"), json={"role": "leadership"},
                          headers=ctx.owner).status_code == 409
    assert ctx.client.delete(ctx.url(f"/members/{me['id']}"), headers=ctx.owner).status_code == 409
    r = ctx.client.put(ctx.url(f"/members/{dev['id']}"), json={"role": "commander"},
                       headers=ctx.owner)
    assert r.status_code == 200 and r.json()["role"] == "commander"
    assert ctx.client.delete(ctx.url(f"/members/{dev['id']}"), headers=ctx.owner).status_code == 204
    # Their only workspace is gone, so their token no longer works anywhere.
    assert ctx.client.get(ctx.url("/me"), headers=ctx.developer).status_code == 401
    actions = [e["action"] for e in ctx.client.get(ctx.url("/audit"), headers=ctx.owner).json()]
    assert {"member.role_changed", "member.removed"} <= set(actions)


def test_password_reset_stays_inside_the_admins_workspaces(ctx):
    with session_factory()() as s:
        cli.bootstrap(s, "other", "Other", "boss@example.com")
        cli.add_user(s, "other", "ic@example.com", Role.LEADERSHIP)
    rows = ctx.client.get(ctx.url("/members"), headers=ctx.owner).json()
    shared, dev = _find(rows, "ic@example.com"), _find(rows, "dev@example.com")
    r = ctx.client.post(ctx.url(f"/members/{shared['id']}/password"), headers=ctx.owner)
    assert r.status_code == 403
    r = ctx.client.post(ctx.url(f"/members/{dev['id']}/password"), headers=ctx.owner)
    assert r.status_code == 200 and len(r.json()["value"]) >= 12
    login = ctx.client.post("/api/v1/auth/login", json={"email": "dev@example.com",
                                                        "password": r.json()["value"]})
    assert login.status_code == 200


def test_old_role_names_still_parse_as_the_new_ones():
    from app.domain.enums import Role
    assert Role("responder") is Role.COMMANDER and Role("viewer") is Role.LEADERSHIP
    assert Role("incident_commander") is Role.COMMANDER and Role("observer") is Role.LEADERSHIP
