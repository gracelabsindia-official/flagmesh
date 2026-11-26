"""Minimal Slack Web API client and request-signature check.

Only the calls approvals need: auth.test, conversations.info, chat.postMessage, chat.update,
chat.postEphemeral and users.info (for the member's email, scope users:read.email).
"""

import hashlib
import hmac
import time
from collections.abc import Callable

import httpx

API = "https://slack.com/api"
MAX_SKEW = 300


class SlackError(Exception):
    """Slack answered ok=false or could not be reached. The message never contains the token."""


def verify_signature(signing_secret: str, timestamp: str | None, body: bytes,
                     signature: str | None, now: float | None = None) -> bool:
    if not timestamp or not signature or not timestamp.isdigit():
        return False
    if abs((now or time.time()) - int(timestamp)) > MAX_SKEW:
        return False
    base = b"v0:" + timestamp.encode() + b":" + body
    expected = "v0=" + hmac.new(signing_secret.encode(), base, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, signature)


class SlackClient:
    def __init__(self, token: str, transport: httpx.BaseTransport | None = None,
                 timeout: float = 5.0):
        self._http = httpx.Client(base_url=API, timeout=timeout, transport=transport,
                                  headers={"Authorization": f"Bearer {token}"})

    def _call(self, method: str, **payload) -> dict:
        try:
            if method in ("users.info", "users.lookupByEmail", "conversations.info", "auth.test"):
                r = self._http.get(f"/{method}", params=payload)
            else:
                r = self._http.post(f"/{method}", json=payload)
            data = r.json()
        except (httpx.HTTPError, ValueError) as exc:
            raise SlackError(f"Could not reach Slack ({type(exc).__name__})") from exc
        if not data.get("ok"):
            raise SlackError(f"Slack said: {data.get('error', 'unknown_error')}")
        return data

    def auth_test(self) -> dict:
        return self._call("auth.test")

    def channel_name(self, channel: str) -> str:
        return self._call("conversations.info", channel=channel)["channel"].get("name", channel)

    def post_message(self, channel: str, text: str, blocks: list[dict]) -> str:
        return self._call("chat.postMessage", channel=channel, text=text, blocks=blocks)["ts"]

    def update_message(self, channel: str, ts: str, text: str, blocks: list[dict]) -> None:
        self._call("chat.update", channel=channel, ts=ts, text=text, blocks=blocks)

    def ephemeral(self, channel: str, user: str, text: str) -> None:
        self._call("chat.postEphemeral", channel=channel, user=user, text=text)

    def user_by_email(self, email: str) -> str:
        """Slack user ID for a direct message (scope users:read.email)."""
        return self._call("users.lookupByEmail", email=email)["user"]["id"]

    def user_email(self, user: str) -> str | None:
        return self._call("users.info", user=user)["user"].get("profile", {}).get("email")


SlackFactory = Callable[[str], SlackClient]


def get_slack_factory() -> SlackFactory:
    """FastAPI dependency; tests override it with a factory using a mock transport."""
    return SlackClient
