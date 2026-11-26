"""Interactive sign-in: password + lockout, OIDC against a mock identity provider, expiry."""

import json
import time
from datetime import timedelta
from urllib.parse import parse_qs, urlparse

import httpx
import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa
from jwt.algorithms import RSAAlgorithm

from app import cli
from app.api.v1.routers.auth import get_oidc_client
from app.core.clock import utcnow
from app.core.config import Settings, get_settings
from app.database.base import session_factory
from app.database.models import ApiToken
from app.integrations.oidc import OidcClient

ISSUER = "https://idp.test"
PASSWORD = "correct horse battery staple"


class MockIdP:
    """Discovery, JWKS and a token endpoint that signs ID tokens with an RSA key."""

    def __init__(self) -> None:
        self.key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        jwk = json.loads(RSAAlgorithm.to_jwk(self.key.public_key()))
        self.jwks = {"keys": [jwk | {"kid": "k1", "alg": "RS256", "use": "sig"}]}
        self.claims: dict = {}
        self.nonce = ""

    def id_token(self) -> str:
        now = int(time.time())
        claims = {"iss": ISSUER, "aud": "client-1", "sub": "subject-1", "iat": now,
                  "exp": now + 300, "nonce": self.nonce, "email": "owner@example.com",
                  "email_verified": True, "name": "Owner"} | self.claims
        return jwt.encode(claims, self.key, algorithm="RS256", headers={"kid": "k1"})

    def handler(self, request: httpx.Request) -> httpx.Response:
        path = request.url.path
        if path == "/.well-known/openid-configuration":
            return httpx.Response(200, json={
                "issuer": ISSUER, "authorization_endpoint": f"{ISSUER}/authorize",
                "token_endpoint": f"{ISSUER}/token", "jwks_uri": f"{ISSUER}/jwks"})
        if path == "/jwks":
            return httpx.Response(200, json=self.jwks)
        if path == "/token":
            form = parse_qs(request.content.decode())
            if form.get("client_secret") != ["secret-1"]:
                return httpx.Response(401, json={"error": "invalid_client"})
            if form.get("code") != ["good-code"]:
                return httpx.Response(400, json={"error": "invalid_grant"})
            return httpx.Response(200, json={"id_token": self.id_token()})
        return httpx.Response(404)


@pytest.fixture
def idp(ctx):
    mock = MockIdP()
    settings = Settings(oidc_generic_issuer=ISSUER, oidc_generic_client_id="client-1",
                        oidc_generic_client_secret="secret-1", max_failed_logins=3)
    app = ctx.client.app
    app.dependency_overrides[get_settings] = lambda: settings
    app.dependency_overrides[get_oidc_client] = lambda: OidcClient(
        transport=httpx.MockTransport(mock.handler))
    with session_factory()() as s:
        cli.set_password(s, "owner@example.com", PASSWORD)
    return mock


def _login(ctx, password: str, email: str = "owner@example.com"):
    return ctx.client.post("/api/v1/auth/login", json={"email": email, "password": password})


def _start(ctx, mock: MockIdP) -> str:
    r = ctx.client.post("/api/v1/auth/oidc/oidc/authorize")
    assert r.status_code == 200, r.text
    query = parse_qs(urlparse(r.json()["authorization_url"]).query)
    assert query["code_challenge_method"] == ["S256"]
    assert query["redirect_uri"] == ["http://localhost:3000/auth/sso/callback"]
    mock.nonce = query["nonce"][0]
    return r.json()["state"]


def test_providers_report_configuration(ctx, idp):
    body = ctx.client.get("/api/v1/auth/providers").json()
    by_id = {p["id"]: p for p in body["providers"]}
    assert body["password"] is True
    assert by_id["oidc"]["configured"] is True
    assert by_id["microsoft"]["configured"] is False
    assert "setup_hint" not in by_id["microsoft"]
    r = ctx.client.post("/api/v1/auth/oidc/microsoft/authorize")
    assert r.status_code == 503 and r.json()["error"]["code"] == "sso_not_configured"


def test_password_login_session_and_logout(ctx, idp):
    r = _login(ctx, PASSWORD)
    assert r.status_code == 200, r.text
    token = r.json()["token"]
    assert r.json()["workspaces"][0]["slug"] == "acme"
    h = {"Authorization": f"Bearer {token}"}
    assert ctx.client.get("/api/v1/auth/me", headers=h).status_code == 200
    assert ctx.client.post("/api/v1/auth/logout", headers=h).status_code == 204
    assert ctx.client.get("/api/v1/auth/me", headers=h).status_code == 401


def test_wrong_password_is_generic_and_locks_out(ctx, idp):
    unknown = _login(ctx, PASSWORD, "nobody@example.com")
    wrong = _login(ctx, "not the password")
    assert unknown.status_code == wrong.status_code == 401
    assert unknown.json()["error"]["message"] == wrong.json()["error"]["message"]
    _login(ctx, "not the password")
    _login(ctx, "not the password")
    locked = _login(ctx, PASSWORD)
    assert locked.status_code == 429


def test_expired_session_is_rejected(ctx, idp):
    token = _login(ctx, PASSWORD).json()["token"]
    with session_factory()() as s:
        row = s.query(ApiToken).filter(ApiToken.kind == "session").one()
        row.expires_at = utcnow() - timedelta(minutes=1)
        s.commit()
    r = ctx.client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert r.status_code == 401


def test_oidc_sign_in_links_existing_user_and_state_is_single_use(ctx, idp):
    state = _start(ctx, idp)
    r = ctx.client.post("/api/v1/auth/oidc/callback", json={"state": state, "code": "good-code"})
    assert r.status_code == 200, r.text
    assert r.json()["user"]["email"] == "owner@example.com"
    again = ctx.client.post("/api/v1/auth/oidc/callback",
                            json={"state": state, "code": "good-code"})
    assert again.status_code == 401


@pytest.mark.parametrize("claims, reason", [
    ({"nonce": "forged"}, "nonce"),
    ({"aud": "someone-else"}, "audience"),
    ({"email_verified": False}, "verified"),
    ({"email": "stranger@other.test", "sub": "subject-2"}, "No FlagMesh account"),
])
def test_oidc_rejects_bad_tokens(ctx, idp, claims, reason):
    state = _start(ctx, idp)
    idp.claims = claims
    r = ctx.client.post("/api/v1/auth/oidc/callback", json={"state": state, "code": "good-code"})
    assert r.status_code == 401
    assert reason.lower() in r.json()["error"]["message"].lower()


def test_oidc_rejects_token_signed_by_another_key(ctx, idp):
    state = _start(ctx, idp)
    idp.key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    r = ctx.client.post("/api/v1/auth/oidc/callback", json={"state": state, "code": "good-code"})
    assert r.status_code == 401


def test_sso_check_is_admin_only_and_probes_credentials(ctx, idp):
    url = ctx.url("/sso/oidc/check")
    assert ctx.client.post(url, headers=ctx.observer).status_code == 403
    lines = ctx.client.post(url, headers=ctx.owner).json()
    assert [ln["status"] for ln in lines] == ["ok", "ok", "ok"]
    ms = ctx.client.post(ctx.url("/sso/microsoft/check"), headers=ctx.owner).json()
    assert ms[-1]["status"] == "fail"


def test_sso_configured_from_settings_without_env(ctx, idp):
    settings = Settings(secret_key="k" * 40)  # no FLAGMESH_OIDC_* at all
    ctx.client.app.dependency_overrides[get_settings] = lambda: settings
    body = {"client_id": "client-1", "client_secret": "secret-1-long-enough", "issuer": ISSUER,
            "display_name": "Okta"}
    url = ctx.url("/sso/oidc")
    assert ctx.client.put(url, json=body, headers=ctx.observer).status_code == 403
    assert ctx.client.post("/api/v1/auth/oidc/oidc/authorize").status_code == 503

    saved = ctx.client.put(url, json=body, headers=ctx.owner).json()
    oidc_row = next(r for r in saved if r["id"] == "oidc")
    assert oidc_row["connected"] and oidc_row["source"] == "settings"
    assert oidc_row["secret_hint"] == "…ough" and "secret-1" not in str(saved)

    providers = ctx.client.get("/api/v1/auth/providers").json()["providers"]
    by_id = {p["id"]: p for p in providers}
    assert by_id["oidc"]["configured"] and by_id["oidc"]["name"] == "Okta"
    assert ctx.client.post("/api/v1/auth/oidc/oidc/authorize").status_code == 200

    # Saving again without a secret keeps the stored one.
    again = ctx.client.put(url, json={"client_id": "client-1", "issuer": ISSUER},
                           headers=ctx.owner)
    assert again.status_code == 200

    bad = ctx.client.put(ctx.url("/sso/microsoft"), json={"client_id": "x", "client_secret": "y"},
                         headers=ctx.owner)
    assert bad.status_code == 400

    ctx.client.delete(url, headers=ctx.owner)
    assert ctx.client.post("/api/v1/auth/oidc/oidc/authorize").status_code == 503


def test_demo_accounts_shown_only_when_configured(ctx):
    app = ctx.client.app
    assert ctx.client.get("/api/v1/auth/providers").json()["demo"] == []

    owner = {"label": "Owner", "email": "admin@example.com", "password": "demo-pass"}
    token = {"method": "token", "label": "Break-glass", "workspace": "demo", "token": "fm_x"}
    app.dependency_overrides[get_settings] = lambda: Settings(demo_accounts=[owner, token])
    demo = ctx.client.get("/api/v1/auth/providers").json()["demo"]
    assert [d["method"] for d in demo] == ["password", "token"]
    assert demo[0]["password"] == "demo-pass" and demo[1]["token"] == "fm_x"

    # Password demos follow the password switch; token demos stay.
    off = Settings(demo_accounts=[owner, token], password_login_enabled=False)
    app.dependency_overrides[get_settings] = lambda: off
    demo = ctx.client.get("/api/v1/auth/providers").json()["demo"]
    assert [d["method"] for d in demo] == ["token"]

    with pytest.raises(ValueError, match="needs workspace, token"):
        Settings(demo_accounts=[{"method": "token", "label": "x"}])
