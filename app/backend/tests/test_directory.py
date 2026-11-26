"""Directory sync: SCIM 2.0 as Microsoft Entra ID and Okta send it, and Google Workspace pull."""

import json

import httpx
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa

from app.api.v1.routers.directory import google_factory
from app.integrations.google_directory import GoogleDirectory

SCIM = "/api/v1/scim/v2"
USER_SCHEMA = "urn:ietf:params:scim:schemas:core:2.0:User"
PATCH = "urn:ietf:params:scim:api:messages:2.0:PatchOp"


def _connect(ctx, provider="entra") -> dict:
    r = ctx.client.post(ctx.url("/directory"), json={"provider": provider}, headers=ctx.owner)
    assert r.status_code == 201, r.text
    return {"Authorization": f"Bearer {r.json()['token']}", "Content-Type": "application/scim+json"}


def _patch(ctx, h, path: str, *ops: dict):
    body = {"schemas": [PATCH], "Operations": list(ops)}
    return ctx.client.patch(f"{SCIM}{path}", headers=h, json=body)


def _role_of(ctx, email):
    rows = ctx.client.get(ctx.url("/members"), headers=ctx.owner).json()
    return next((m["role"] for m in rows if m["email"] == email), None)


def _entra_user(upn: str, given: str, family: str, ext: str) -> dict:
    # Shape from Microsoft's SCIM provisioning docs (Entra "Create User" request).
    return {"schemas": [USER_SCHEMA, "urn:ietf:params:scim:schemas:extension:enterprise:2.0:User"],
            "externalId": ext, "userName": upn, "active": True, "displayName": f"{given} {family}",
            "emails": [{"primary": True, "type": "work", "value": upn}],
            "meta": {"resourceType": "User"}, "name": {"formatted": f"{given} {family}",
                                                       "familyName": family, "givenName": given},
            "roles": []}


def test_scim_needs_its_own_token(ctx):
    _connect(ctx)
    assert ctx.client.get(f"{SCIM}/Users").status_code == 401
    r = ctx.client.get(f"{SCIM}/Users", headers=ctx.owner)  # a user API token is not a SCIM token
    assert r.status_code == 401 and r.json()["schemas"][0].endswith(":Error")
    # Non-admins never see or create a directory.
    assert ctx.client.get(ctx.url("/directory"), headers=ctx.ic).status_code == 403


def test_entra_flow_groups_decide_roles_and_offboarding_wins(ctx):
    h = _connect(ctx, "entra")
    # Entra first looks the person up, then creates them.
    r = ctx.client.get(f"{SCIM}/Users", params={"filter": 'userName eq "sam.oncall@corp.example"'},
                       headers=h)
    assert r.json()["totalResults"] == 0
    sam_body = _entra_user("sam.oncall@corp.example", "Sam", "Oncall", "e-1")
    sam = ctx.client.post(f"{SCIM}/Users", headers=h, json=sam_body).json()
    lee = ctx.client.post(f"{SCIM}/Users", headers=h,
                          json=_entra_user("lee.dev@corp.example", "Lee", "Dev", "e-2")).json()
    assert ctx.client.post(f"{SCIM}/Users", headers=h, json=_entra_user(
        "sam.oncall@corp.example", "Sam", "Oncall", "e-1")).status_code == 409
    # No mapped group and no default role yet: provisioned, but no access.
    assert _role_of(ctx, "sam.oncall@corp.example") is None

    grp = ctx.client.post(f"{SCIM}/Groups", headers=h, json={
        "schemas": ["urn:ietf:params:scim:schemas:core:2.0:Group"], "externalId": "g-1",
        "displayName": "SRE On-call", "members": []}).json()
    _patch(ctx, h, f"/Groups/{grp['id']}", {"op": "Add", "path": "members",
                                             "value": [{"value": sam["id"]}, {"value": lee["id"]}]})
    directory = ctx.client.get(ctx.url("/directory"), headers=ctx.owner).json()
    gid = directory["groups"][0]["id"]
    assert directory["groups"][0]["members"] == 2
    r = ctx.client.put(ctx.url(f"/directory/groups/{gid}"), json={"role": "commander"},
                       headers=ctx.owner)
    assert r.status_code == 200
    assert _role_of(ctx, "sam.oncall@corp.example") == "commander"

    # Entra removes a member with a value filter path.
    _patch(ctx, h, f"/Groups/{grp['id']}",
           {"op": "Remove", "path": f'members[value eq "{lee["id"]}"]'})
    assert _role_of(ctx, "lee.dev@corp.example") is None

    # Entra deactivates with a string boolean; access ends at once.
    r = _patch(ctx, h, f"/Users/{sam['id']}", {"op": "Replace", "path": "active", "value": "False"})
    assert r.status_code == 200 and r.json()["active"] is False
    assert _role_of(ctx, "sam.oncall@corp.example") is None
    actions = [e["action"] for e in ctx.client.get(ctx.url("/audit"), headers=ctx.owner).json()]
    assert {"member.added", "member.removed", "directory.group_role_changed"} <= set(actions)


def test_okta_put_updates_and_default_role(ctx):
    h = _connect(ctx, "okta")
    u = ctx.client.post(f"{SCIM}/Users", headers=h, json={
        "schemas": [USER_SCHEMA], "userName": "ana@corp.example", "active": True,
        "name": {"givenName": "Ana", "familyName": "Lopez"},
        "emails": [{"primary": True, "value": "ana@corp.example", "type": "work"}]}).json()
    ctx.client.put(ctx.url("/directory/default-role"), json={"role": "leadership"},
                   headers=ctx.owner)
    assert _role_of(ctx, "ana@corp.example") == "leadership"
    # Okta sends the full user with PUT, including deactivation.
    r = ctx.client.put(f"{SCIM}/Users/{u['id']}", headers=h, json={
        "schemas": [USER_SCHEMA], "id": u["id"], "userName": "ana@corp.example", "active": False,
        "name": {"givenName": "Ana", "familyName": "Lopez-Diaz"}, "emails": u["emails"]})
    assert r.json()["name"]["familyName"] == "Lopez-Diaz" and r.json()["active"] is False
    assert _role_of(ctx, "ana@corp.example") is None


def test_directory_never_removes_the_last_admin(ctx):
    h = _connect(ctx)
    # The bootstrap admin is also in the company directory, then gets deactivated there.
    owner_body = _entra_user("owner@example.com", "Owner", "Person", "e-9")
    owner = ctx.client.post(f"{SCIM}/Users", headers=h, json=owner_body).json()
    _patch(ctx, h, f"/Users/{owner['id']}", {"op": "replace", "value": {"active": False}})
    assert _role_of(ctx, "owner@example.com") == "admin"
    d = ctx.client.get(ctx.url("/directory"), headers=ctx.owner).json()
    assert d["last_sync_ok"] is False and "last admin" in d["last_sync_detail"]


def test_directory_people_are_managed_there_and_disconnect_keeps_access(ctx):
    h = _connect(ctx)
    u = ctx.client.post(f"{SCIM}/Users", headers=h,
                        json=_entra_user("kim@corp.example", "Kim", "Ng", "e-3")).json()
    ctx.client.put(ctx.url("/directory/default-role"), json={"role": "engineer"}, headers=ctx.owner)
    row = next(m for m in ctx.client.get(ctx.url("/members"), headers=ctx.owner).json()
               if m["email"] == "kim@corp.example")
    assert row["source"] == "directory"
    r = ctx.client.put(ctx.url(f"/members/{row['id']}"), json={"role": "admin"}, headers=ctx.owner)
    assert r.status_code == 409 and "Entra" in r.json()["error"]["message"]
    assert ctx.client.delete(ctx.url("/directory"), headers=ctx.owner).status_code == 204
    assert _role_of(ctx, "kim@corp.example") == "engineer"
    assert ctx.client.get(f"{SCIM}/Users/{u['id']}", headers=h).status_code == 401


def _google_transport(suspended: bool = False):
    calls = []

    def handler(req: httpx.Request) -> httpx.Response:
        calls.append(req.url.path)
        if req.url.host == "oauth2.googleapis.com":
            return httpx.Response(200, json={"access_token": "ya29.test", "expires_in": 3600})
        path = req.url.path.removeprefix("/admin/directory/v1")
        if path == "/groups/sre@corp.example":
            group = {"id": "g1", "email": "sre@corp.example", "name": "SRE"}
            return httpx.Response(200, json=group)
        if path == "/groups/sre@corp.example/members":
            return httpx.Response(200, json={"members": [
                {"id": "u1", "email": "pat@corp.example", "type": "USER", "status": "ACTIVE"},
                {"id": "x", "email": "nested@corp.example", "type": "GROUP"}]})
        if path == "/users/u1":
            return httpx.Response(200, json={"id": "u1", "primaryEmail": "pat@corp.example",
                                             "suspended": suspended,
                                             "name": {"fullName": "Pat Kim", "givenName": "Pat"}})
        return httpx.Response(404, json={"error": {"message": "Resource Not Found"}})
    return httpx.MockTransport(handler), calls


def _key() -> str:
    pem = rsa.generate_private_key(public_exponent=65537, key_size=2048).private_bytes(
        serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption())
    return json.dumps({"type": "service_account", "client_id": "123",
                       "client_email": "sync@proj.iam.gserviceaccount.com",
                       "private_key": pem.decode(),
                       "token_uri": "https://oauth2.googleapis.com/token"})


def test_google_workspace_pull_sync(ctx, monkeypatch):
    monkeypatch.setenv("FLAGMESH_SECRET_KEY", "x" * 40)
    from app.core.config import get_settings
    get_settings.cache_clear()
    state = {"suspended": False}

    def factory():
        return lambda key, admin: GoogleDirectory(key, admin, transport=_google_transport(
            state["suspended"])[0])
    ctx.client.app.dependency_overrides[google_factory] = factory
    body = {"service_account_json": _key(), "admin_email": "admin@corp.example",
            "groups": [{"email": "sre@corp.example", "role": "commander"}]}
    r = ctx.client.put(ctx.url("/directory/google"), json=body, headers=ctx.owner)
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["provider"] == "google" and d["people"] == 1 and d["last_sync_ok"] is True
    assert "private_key" not in json.dumps(d)
    assert _role_of(ctx, "pat@corp.example") == "commander"
    state["suspended"] = True  # suspended in Google: access ends on the next sync
    ctx.client.post(ctx.url("/directory/sync"), headers=ctx.owner)
    assert _role_of(ctx, "pat@corp.example") is None
    bad = {**body, "groups": [{"email": "missing@corp.example"}]}
    r = ctx.client.put(ctx.url("/directory/google"), json=bad, headers=ctx.owner)
    assert r.status_code == 400 and "Not found" in r.json()["error"]["message"]
    get_settings.cache_clear()
