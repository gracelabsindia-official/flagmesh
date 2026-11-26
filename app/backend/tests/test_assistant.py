"""Assistant settings: admin-only, key encrypted and never returned; questions proxied."""

import httpx
import pytest

from app.core.config import Settings, get_settings
from app.database.base import session_factory
from app.database.models import AssistantConfig
from app.services import assistant

KEY = "sk-test-0123456789abcdef"


@pytest.fixture
def secret(ctx):
    settings = Settings(secret_key="x" * 40)
    ctx.client.app.dependency_overrides[get_settings] = lambda: settings
    return settings


def _put(ctx, headers, **body):
    payload = {"provider": "openai_compatible", "model": "small-model",
               "base_url": "https://llm.example.test/v1", "api_key": KEY} | body
    return ctx.client.put(ctx.url("/assistant"), headers=headers, json=payload)


def test_requires_secret_key_to_store(ctx):
    ctx.client.app.dependency_overrides[get_settings] = lambda: Settings(secret_key=None)
    r = _put(ctx, ctx.owner)
    assert r.status_code == 503 and r.json()["error"]["code"] == "secret_key_missing"


def test_admin_only_and_key_never_returned(ctx, secret):
    assert _put(ctx, ctx.observer).status_code == 403
    r = _put(ctx, ctx.owner)
    assert r.status_code == 200, r.text
    assert KEY not in r.text and r.json()["key_hint"] == "…cdef"
    member_view = ctx.client.get(ctx.url("/assistant"), headers=ctx.observer).json()
    assert member_view["configured"] is True and "key_hint" not in member_view
    with session_factory()() as s:
        stored = s.query(AssistantConfig).one().api_key_encrypted
    assert KEY not in stored
    audit = ctx.client.get(ctx.url("/audit"), headers=ctx.owner).text
    assert "assistant.configured" in audit and KEY not in audit


def test_rejects_plain_http_base_url(ctx, secret):
    r = _put(ctx, ctx.owner, base_url="http://llm.example.test/v1")
    assert r.status_code == 400


def test_ask_proxies_with_page_context(ctx, secret, monkeypatch):
    seen = {}

    def fake_post(url, timeout, headers, json):
        seen.update(url=url, auth=headers["Authorization"], body=json)
        return httpx.Response(200, json={"choices": [{"message": {"content": "It ranks impact."}}]})

    monkeypatch.setattr(assistant.httpx, "post", fake_post)
    body = {"page": "blast-radius", "page_context": "Shows affected features.",
            "question": "What is this page for?",
            "history": [{"role": "assistant", "content": "Hi"}]}
    unconfigured = ctx.client.post(ctx.url("/assistant/ask"), headers=ctx.observer, json=body)
    assert unconfigured.status_code == 409
    _put(ctx, ctx.owner)
    r = ctx.client.post(ctx.url("/assistant/ask"), headers=ctx.observer, json=body)
    assert r.status_code == 200 and r.json()["answer"] == "It ranks impact."
    assert seen["url"] == "https://llm.example.test/v1/chat/completions"
    assert seen["auth"] == f"Bearer {KEY}"
    roles = [m["role"] for m in seen["body"]["messages"]]
    assert roles == ["system", "user"]  # leading assistant turn dropped
    assert "Shows affected features." in seen["body"]["messages"][0]["content"]


def test_remove_config(ctx, secret):
    _put(ctx, ctx.owner)
    assert ctx.client.delete(ctx.url("/assistant"), headers=ctx.owner).status_code == 204
    assert ctx.client.get(ctx.url("/assistant"), headers=ctx.owner).json()["configured"] is False
