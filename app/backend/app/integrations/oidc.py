"""OpenID Connect authorization-code flow with PKCE, for Microsoft Entra ID, Google and any
standards-compliant provider.

Security properties:
- Redirect URI is derived from FLAGMESH_PUBLIC_URL, never from the request.
- state, nonce and the PKCE verifier are stored server-side and are single use (10 min TTL).
- ID tokens are verified against the provider's JWKS: signature (RS256/ES256 only), issuer,
  audience, expiry and nonce.
"""

import base64
import hashlib
import secrets
import time
from dataclasses import dataclass
from urllib.parse import urlencode

import httpx
import jwt

from app.core.config import Settings
from app.core.errors import AppError, Unauthorized, UpstreamError

CALLBACK_PATH = "/auth/sso/callback"
ALLOWED_ALGS = ["RS256", "ES256"]
_DISCOVERY_TTL = 3600


class ProviderNotConfigured(AppError):
    status_code = 503
    code = "sso_not_configured"


@dataclass(frozen=True)
class Provider:
    id: str
    name: str
    issuer: str | None
    client_id: str | None
    client_secret: str | None
    extra_params: dict
    env_hint: str
    source: str | None = None  # "settings" | "environment" | None

    @property
    def configured(self) -> bool:
        return bool(self.issuer and self.client_id and self.client_secret)


NAMES = {"microsoft": "Microsoft", "google": "Google", "oidc": "Single sign-on"}
NOT_SET_UP = ("{name} sign-in isn't set up yet. An administrator can connect it in "
              "Settings, Sign-in.")
HINTS = {"microsoft": "FLAGMESH_OIDC_MICROSOFT_TENANT_ID, _CLIENT_ID, _CLIENT_SECRET",
         "google": "FLAGMESH_OIDC_GOOGLE_CLIENT_ID, _CLIENT_SECRET",
         "oidc": "FLAGMESH_OIDC_GENERIC_ISSUER, _CLIENT_ID, _CLIENT_SECRET"}


def _env(s: Settings) -> dict[str, dict]:
    secret = lambda v: v.get_secret_value() if v else None  # noqa: E731
    return {
        "microsoft": {"tenant_id": s.oidc_microsoft_tenant_id,
                      "client_id": s.oidc_microsoft_client_id,
                      "client_secret": secret(s.oidc_microsoft_client_secret)},
        "google": {"client_id": s.oidc_google_client_id,
                   "client_secret": secret(s.oidc_google_client_secret),
                   "hosted_domain": s.oidc_google_hosted_domain},
        "oidc": {"display_name": s.oidc_generic_name, "issuer": s.oidc_generic_issuer,
                 "client_id": s.oidc_generic_client_id,
                 "client_secret": secret(s.oidc_generic_client_secret)},
    }


def providers(s: Settings, overrides: dict[str, dict] | None = None) -> dict[str, Provider]:
    """Providers from the environment, replaced by any saved in Settings (``overrides``).

    Each override is {display_name, tenant_id, issuer, client_id, client_secret, hosted_domain}.
    """
    out: dict[str, Provider] = {}
    for pid, base in _env(s).items():
        cfg, source = base, ("environment" if base.get("client_id") else None)
        if overrides and pid in overrides:
            cfg, source = overrides[pid], "settings"
        if pid == "microsoft":
            tenant = cfg.get("tenant_id")
            issuer = f"https://login.microsoftonline.com/{tenant}/v2.0" if tenant else None
        elif pid == "google":
            issuer = "https://accounts.google.com"
        else:
            issuer = cfg.get("issuer")
        extra = {"hd": cfg["hosted_domain"]} if pid == "google" and cfg.get("hosted_domain") else {}
        name = (cfg.get("display_name") or NAMES[pid]) if pid == "oidc" else NAMES[pid]
        out[pid] = Provider(pid, name, issuer, cfg.get("client_id"), cfg.get("client_secret"),
                            extra, HINTS[pid], source)
    return out


def get_provider(s: Settings, provider_id: str,
                 overrides: dict[str, dict] | None = None) -> Provider:
    p = providers(s, overrides).get(provider_id)
    if p is None:
        raise AppError(f"Unknown sign-in provider '{provider_id}'")
    if not p.configured:
        raise ProviderNotConfigured(NOT_SET_UP.format(name=p.name))
    return p


def pkce_pair() -> tuple[str, str]:
    verifier = secrets.token_urlsafe(64)[:96]
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest())
    return verifier, challenge.rstrip(b"=").decode()


class OidcClient:
    def __init__(self, timeout: float = 10.0, transport: httpx.BaseTransport | None = None):
        self._http = httpx.Client(timeout=timeout, transport=transport)
        self._discovery: dict[str, tuple[float, dict]] = {}
        self._jwks: dict[str, tuple[float, dict]] = {}

    def _get_json(self, url: str) -> dict:
        try:
            r = self._http.get(url)
            r.raise_for_status()
            return r.json()
        except (httpx.HTTPError, ValueError) as e:
            raise UpstreamError(f"Identity provider request failed: {url}") from e

    def discovery(self, issuer: str) -> dict:
        cached = self._discovery.get(issuer)
        if cached and cached[0] > time.time():
            return cached[1]
        doc = self._get_json(issuer.rstrip("/") + "/.well-known/openid-configuration")
        if doc.get("issuer", "").rstrip("/") != issuer.rstrip("/"):
            raise UpstreamError("Identity provider discovery issuer mismatch")
        self._discovery[issuer] = (time.time() + _DISCOVERY_TTL, doc)
        return doc

    def authorization_url(self, p: Provider, redirect_uri: str, state: str, nonce: str,
                          challenge: str) -> str:
        endpoint = self.discovery(p.issuer)["authorization_endpoint"]
        params = {
            "response_type": "code", "client_id": p.client_id, "redirect_uri": redirect_uri,
            "scope": "openid email profile", "state": state, "nonce": nonce,
            "code_challenge": challenge, "code_challenge_method": "S256",
            "prompt": "select_account", **p.extra_params,
        }
        return f"{endpoint}?{urlencode(params)}"

    def exchange_code(self, p: Provider, code: str, redirect_uri: str, verifier: str) -> str:
        endpoint = self.discovery(p.issuer)["token_endpoint"]
        try:
            r = self._http.post(endpoint, data={
                "grant_type": "authorization_code", "code": code, "redirect_uri": redirect_uri,
                "client_id": p.client_id, "client_secret": p.client_secret,
                "code_verifier": verifier,
            }, headers={"Accept": "application/json"})
        except httpx.HTTPError as e:
            raise UpstreamError("Identity provider token request failed") from e
        if r.status_code != 200:
            raise Unauthorized("The identity provider rejected the sign-in code")
        id_token = r.json().get("id_token")
        if not id_token:
            raise Unauthorized("The identity provider returned no ID token")
        return id_token

    def probe_credentials(self, p: Provider, doc: dict, redirect: str) -> dict:
        if p.id == "microsoft":
            data = {"grant_type": "client_credentials",
                    "scope": "https://graph.microsoft.com/.default"}
        else:
            data = {"grant_type": "authorization_code", "code": "flagmesh-setup-check",
                    "redirect_uri": redirect, "code_verifier": "x" * 43}
        data |= {"client_id": p.client_id, "client_secret": p.client_secret}
        try:
            r = self._http.post(doc["token_endpoint"], data=data,
                                headers={"Accept": "application/json"})
        except httpx.HTTPError:
            return {"id": "credentials", "status": "fail",
                    "message": "Could not reach the provider's token endpoint"}
        try:
            body = r.json()
        except ValueError:
            body = {}
        error = str(body.get("error") or "")
        ok = r.status_code == 200 if p.id == "microsoft" else error not in (
            "invalid_client", "unauthorized_client", "")
        if ok:
            return {"id": "credentials", "status": "ok", "message": "Client ID and secret accepted"}
        reason = str(body.get("error_description") or error or f"HTTP {r.status_code}")
        reason = reason.splitlines()[0].split(" Trace ID:")[0][:200]
        return {"id": "credentials", "status": "fail",
                "message": f"Client ID or secret rejected: {reason}"}

    def _key(self, jwks_uri: str, kid: str | None) -> jwt.PyJWK:
        for refresh in (False, True):
            cached = self._jwks.get(jwks_uri)
            if refresh or not cached or cached[0] < time.time():
                self._jwks[jwks_uri] = (time.time() + _DISCOVERY_TTL, self._get_json(jwks_uri))
            for k in self._jwks[jwks_uri][1].get("keys", []):
                if kid is None or k.get("kid") == kid:
                    return jwt.PyJWK(k)
        raise Unauthorized("ID token signed with an unknown key")

    def verify_id_token(self, p: Provider, id_token: str, nonce: str) -> dict:
        doc = self.discovery(p.issuer)
        try:
            header = jwt.get_unverified_header(id_token)
            if header.get("alg") not in ALLOWED_ALGS:
                raise Unauthorized("ID token uses an unsupported algorithm")
            key = self._key(doc["jwks_uri"], header.get("kid"))
            claims = jwt.decode(id_token, key=key, algorithms=ALLOWED_ALGS, audience=p.client_id,
                                issuer=doc["issuer"], leeway=60,
                                options={"require": ["exp", "iat", "iss", "aud", "sub"]})
        except jwt.PyJWTError as e:
            raise Unauthorized(f"ID token validation failed: {e}") from e
        if claims.get("nonce") != nonce:
            raise Unauthorized("ID token nonce mismatch")
        return claims


def identity_from_claims(p: Provider, claims: dict,
                         hosted_domain: str | None = None) -> tuple[str, str, str]:
    """Return (subject, email, display name), refusing unverified emails."""
    if p.id == "microsoft":
        # oid is stable per tenant; tid is fixed by the single-tenant issuer. preferred_username is
        # the tenant-controlled UPN; a guest's UPN looks like name_example.com#EXT#@tenant, so a
        # guest falls back to the email claim (their home address).
        subject = claims.get("oid") or claims["sub"]
        upn = claims.get("preferred_username") or ""
        email = upn if upn and "#" not in upn else (claims.get("email") or "")
    else:
        subject = claims["sub"]
        email = claims.get("email") or ""
        if claims.get("email_verified") is not True:
            raise Unauthorized("Your identity provider has not verified this email address")
        hosted_domain = p.extra_params.get("hd") or hosted_domain
        if p.id == "google" and hosted_domain and claims.get("hd") != hosted_domain:
            raise Unauthorized("This Google account is not in the allowed domain")
    if "@" not in email:
        raise Unauthorized("The identity provider did not return an email address")
    return subject, email.lower(), claims.get("name") or email.split("@")[0]


def redirect_uri(s: Settings) -> str:
    return s.public_url.rstrip("/") + CALLBACK_PATH


def check_provider(s: Settings, client: "OidcClient", provider_id: str,
                   overrides: dict[str, dict] | None = None) -> list[dict]:
    """Test a provider's configuration without anyone signing in.

    Returns ordered lines of {id, status: ok|warn|fail, message}. Credentials are probed the way
    the identity provider tells them apart: Entra accepts a client-credentials request only with
    a valid tenant, client and secret; Google and most providers answer ``invalid_client`` for a
    wrong client or secret and ``invalid_grant`` for a made-up code once both are right.
    """
    p = providers(s, overrides).get(provider_id)
    if p is None:
        raise AppError(f"Unknown sign-in provider '{provider_id}'")
    if not p.configured:
        return [{"id": "config", "status": "fail",
                 "message": "Not connected yet. Add the provider's details to connect it."}]
    lines = [{"id": "saved", "status": "ok",
              "message": "Details saved in Settings" if p.source == "settings"
              else "Details set in the server environment"}]
    if not s.public_url.startswith("https://") and "localhost" not in s.public_url:
        lines.append({"id": "public-url", "status": "warn",
                      "message": "FlagMesh is not served over HTTPS; providers reject plain HTTP "
                                 "redirect URIs outside localhost"})
    try:
        doc = client.discovery(p.issuer)
    except UpstreamError as e:
        lines.append({"id": "discovery", "status": "fail", "message": str(e)})
        return lines
    lines.append({"id": "discovery", "status": "ok",
                  "message": f"Issuer {doc['issuer']} reachable"})
    lines.append(client.probe_credentials(p, doc, redirect_uri(s)))
    return lines
