"""Slack approvals: decisions from Slack follow exactly the same rules as the UI."""

import hashlib
import hmac
import json
import time
from urllib.parse import urlencode

import httpx

from app.core.config import Settings, get_settings
from app.integrations.slack import SlackClient, get_slack_factory
from app.services.slack_approvals import manifest, request_url
from tests.seed import seed_scenario_a, send_signal

SECRET = "test-signing-secret"
TOKEN = "xoxb-test-token-1234"
EMAILS = {"U_OWNER": "owner@example.com", "U_IC": "ic@example.com", "U_X": "stranger@x.test"}


class FakeSlack:
    def __init__(self):
        self.calls: list[tuple[str, dict]] = []

    def handler(self, request: httpx.Request) -> httpx.Response:
        method = request.url.path.rsplit("/", 1)[-1]
        body = json.loads(request.content) if request.content else dict(request.url.params)
        self.calls.append((method, body))
        out = {"ok": True}
        if method == "auth.test":
            out["team"] = "Acme"
        elif method == "conversations.info":
            out["channel"] = {"name": "incidents"}
        elif method == "chat.postMessage":
            out["ts"] = "1700000000.0001"
        elif method == "users.info":
            out["user"] = {"profile": {"email": EMAILS.get(body["user"])}}
        return httpx.Response(200, json=out)

    def named(self, method: str) -> list[dict]:
        return [b for m, b in self.calls if m == method]


def _setup(ctx) -> tuple[FakeSlack, dict]:
    fake = FakeSlack()
    transport = httpx.MockTransport(fake.handler)
    ctx.client.app.dependency_overrides[get_settings] = lambda: Settings(secret_key="s" * 40)
    ctx.client.app.dependency_overrides[get_slack_factory] = (
        lambda: lambda token: SlackClient(token, transport=transport))
    r = ctx.client.put(ctx.url("/slack"), headers=ctx.owner, json={
        "channel_id": "C0123456789", "bot_token": TOKEN, "signing_secret": SECRET})
    assert r.status_code == 200, r.text
    fb = seed_scenario_a(ctx)
    incident_id = send_signal(ctx).json()["incidents"][0]
    ctx.client.post(ctx.url(f"/incidents/{incident_id}/transition"),
                    json={"state": "confirmed"}, headers=ctx.ic)
    req = ctx.client.post(ctx.url(f"/incidents/{incident_id}/mitigations"),
                          json={"fallback_action_ids": [fb["switch"]], "reason": "AI down"},
                          headers=ctx.ic).json()
    return fake, req


def _click(ctx, user: str, request_id: str, action: str = "fm_approve", secret: str = SECRET):
    payload = {"type": "block_actions", "user": {"id": user},
               "container": {"channel_id": "C0123456789"},
               "actions": [{"action_id": action, "value": request_id}]}
    body = urlencode({"payload": json.dumps(payload)}).encode()
    ts = str(int(time.time()))
    sig = "v0=" + hmac.new(secret.encode(), b"v0:" + ts.encode() + b":" + body,
                           hashlib.sha256).hexdigest()
    return ctx.client.post(f"/api/v1/integrations/slack/{ctx.ws}/interactions", content=body,
                           headers={"X-Slack-Request-Timestamp": ts, "X-Slack-Signature": sig,
                                    "Content-Type": "application/x-www-form-urlencoded"})


def _status(ctx, request_id: str) -> str:
    return ctx.client.get(ctx.url(f"/action-requests/{request_id}"), headers=ctx.ic).json()[
        "status"]


def test_settings_never_return_secrets(ctx):
    _setup(ctx)
    text = ctx.client.get(ctx.url("/slack"), headers=ctx.owner).text
    assert TOKEN not in text and SECRET not in text
    assert json.loads(text)["connected"] is True
    assert ctx.client.get(ctx.url("/slack"), headers=ctx.ic).status_code == 403


def test_request_is_posted_and_approved_from_slack(ctx):
    fake, req = _setup(ctx)
    posted = fake.named("chat.postMessage")
    assert len(posted) == 1 and "fm_approve" in json.dumps(posted[0]["blocks"])
    assert _click(ctx, "U_OWNER", req["id"]).status_code == 200
    assert _status(ctx, req["id"]) == "queued"
    assert fake.named("chat.update"), "message should show the decision"
    events = ctx.client.get(ctx.url("/audit"), headers=ctx.owner).json()
    assert any(e["action"] == "mitigation.approved" for e in events)


def test_messages_name_people_without_emails(ctx):
    fake, req = _setup(ctx)
    _click(ctx, "U_OWNER", req["id"])
    sent = json.dumps(fake.named("chat.postMessage") + fake.named("chat.update"))
    assert "*Asked by:* ic" in sent and "by owner" in sent
    assert "@example.com" not in sent
    assert "in Production" in sent and "prod-env" not in sent


def test_slack_request_url_can_differ_from_public_url():
    s = Settings(public_url="http://localhost:3000", slack_public_url="https://t.example.test/")
    assert request_url(s, "demo") == "https://t.example.test/api/integrations/slack/demo"
    assert manifest(s, "demo")["settings"]["interactivity"]["request_url"].startswith(
        "https://t.example.test/")
    plain = Settings(public_url="http://localhost:3000", slack_public_url=None)
    assert request_url(plain, "demo").startswith("http://localhost:3000/")


def test_slack_cannot_bypass_the_rules(ctx):
    fake, req = _setup(ctx)
    assert _click(ctx, "U_IC", req["id"]).status_code == 200  # the requester
    assert _click(ctx, "U_X", req["id"]).status_code == 200  # not a member
    assert _status(ctx, req["id"]) == "proposed"
    notes = [b["text"] for b in fake.named("chat.postEphemeral")]
    assert any("own request" in n for n in notes) and any("doesn't match" in n for n in notes)
    assert _click(ctx, "U_OWNER", req["id"], secret="wrong").status_code == 401
    assert _status(ctx, req["id"]) == "proposed"
