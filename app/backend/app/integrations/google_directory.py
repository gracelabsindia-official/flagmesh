"""Google Workspace Admin SDK (Directory API), read-only, for directory sync.

Google Workspace has no SCIM for custom apps, so FlagMesh pulls instead: a service account with
domain-wide delegation impersonates a Workspace admin and reads the members of chosen groups.
Scopes are read-only. Docs: developers.google.com/admin-sdk/directory/v1/guides/delegation
"""

import time
from typing import Any

import httpx
import jwt

TOKEN_URL = "https://oauth2.googleapis.com/token"  # noqa: S105 (a URL, not a secret)
API = "https://admin.googleapis.com/admin/directory/v1"
SCOPES = ("https://www.googleapis.com/auth/admin.directory.group.readonly "
          "https://www.googleapis.com/auth/admin.directory.user.readonly")
MAX_PEOPLE = 2000


class GoogleError(Exception):
    pass


def check_key(key: Any) -> dict:
    if not isinstance(key, dict) or key.get("type") != "service_account":
        raise GoogleError("That is not a service account key. In Google Cloud, open IAM, "
                          "Service accounts, Keys, Add key, JSON, and paste the whole file.")
    for field in ("client_email", "private_key", "client_id"):
        if not key.get(field):
            raise GoogleError(f"The key file has no {field}.")
    return key


def _explain(r: httpx.Response) -> str:
    try:
        err = r.json().get("error")
        detail = r.json().get("error_description") or err
        msg = err.get("message") if isinstance(err, dict) else detail
    except ValueError:
        msg = r.text[:200]
    hint = ""
    if r.status_code in (401, 403) or msg in ("unauthorized_client", "access_denied"):
        hint = (" Check domain-wide delegation in the Google Admin console for this client ID "
                "with the two read-only scopes, and that the admin email is a Workspace admin.")
    return f"Google said: {msg or r.status_code}.{hint}"


class GoogleDirectory:
    def __init__(self, key: dict, admin_email: str, transport: httpx.BaseTransport | None = None,
                 timeout: float = 10.0) -> None:
        self.key, self.admin = check_key(key), admin_email
        self.http = httpx.Client(transport=transport, timeout=timeout)
        self._token: str | None = None

    def _auth(self) -> dict:
        if self._token is None:
            now = int(time.time())
            assertion = jwt.encode(
                {"iss": self.key["client_email"], "sub": self.admin, "scope": SCOPES,
                 "aud": self.key.get("token_uri", TOKEN_URL), "iat": now, "exp": now + 3600},
                self.key["private_key"], algorithm="RS256")
            grant = "urn:ietf:params:oauth:grant-type:jwt-bearer"
            r = self.http.post(self.key.get("token_uri", TOKEN_URL),
                               data={"grant_type": grant, "assertion": assertion})
            if r.status_code != 200:
                raise GoogleError(_explain(r))
            self._token = r.json()["access_token"]
        return {"Authorization": f"Bearer {self._token}"}

    def _get(self, path: str, params: dict | None = None) -> dict:
        r = self.http.get(f"{API}{path}", params=params, headers=self._auth())
        if r.status_code == 404:
            raise GoogleError(f"Not found in Google Workspace: {path.split('/')[2]}")
        if r.status_code != 200:
            raise GoogleError(_explain(r))
        return r.json()

    def group(self, email: str) -> dict:
        return self._get(f"/groups/{email}")

    def members(self, email: str) -> list[dict]:
        """People in the group, including through nested groups."""
        out, token = [], None
        while True:
            page = self._get(f"/groups/{email}/members", {
                "includeDerivedMembership": "true", "maxResults": 200,
                **({"pageToken": token} if token else {})})
            out += [m for m in page.get("members", []) if m.get("type") == "USER"]
            token = page.get("nextPageToken")
            if not token or len(out) >= MAX_PEOPLE:
                return out[:MAX_PEOPLE]

    def user(self, user_key: str) -> dict:
        return self._get(f"/users/{user_key}", {"projection": "basic"})

    def close(self) -> None:
        self.http.close()
