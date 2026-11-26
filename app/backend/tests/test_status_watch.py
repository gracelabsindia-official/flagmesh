"""Status watch: a vendor's public incident about a registered service opens an incident."""

from app.database.base import session_factory
from app.services import status_watch
from tests.seed import seed_scenario_a


def _item(ongoing=True, impact="major", vendor_id="fireworks", kind="vendor", key="inc-1"):
    return {"id": f"{vendor_id}:{key}", "source": vendor_id, "source_name": "Fireworks AI",
            "kind": kind, "vendor": "Fireworks AI", "vendor_id": vendor_id, "impact": impact,
            "status": "investigating" if ongoing else "resolved", "ongoing": ongoing,
            "title": "Elevated errors on inference", "detail": "We are investigating.",
            "url": "https://status.fireworks.ai/incidents/inc-1"}


def _run(items, min_impact="minor"):
    with session_factory()() as s:
        return status_watch.run(s, items, min_impact)


def _health(ctx, key="fireworks-ai"):
    rs = ctx.client.get(ctx.url("/resources"), headers=ctx.ic).json()
    return next(r["health"] for r in rs if r["key"] == key)


def _incidents(ctx):
    return ctx.client.get(ctx.url("/incidents"), headers=ctx.ic).json()


def test_ongoing_vendor_incident_opens_one_incident_and_resolves(ctx):
    seed_scenario_a(ctx)
    done = _run([_item()])
    assert len(done) == 1 and done[0]["resource"] == "fireworks-ai" and done[0]["incident"]
    assert _run([_item()]) == []  # same vendor incident, nothing new: no duplicate
    assert _health(ctx) == "unavailable"
    resolved = _run([_item(ongoing=False)])
    assert resolved[0]["status"] == "resolved"
    assert _health(ctx) == "healthy"


def test_history_unrelated_and_minor_items_open_nothing(ctx):
    seed_scenario_a(ctx)
    before = _incidents(ctx)
    assert _run([_item(ongoing=False)]) == []                      # already over when first seen
    assert _run([_item(vendor_id="twilio")]) == []                 # not a registered service
    assert _run([_item(kind="news")]) == []                        # news never opens incidents
    assert _run([_item(impact="minor")], min_impact="major") == []  # below the threshold
    assert _incidents(ctx) == before


def test_match_resource_needs_a_real_name():
    class R:
        def __init__(self, key, name):
            self.key, self.name = key, name
    rs = [R("fireworks-ai", "Fireworks AI"), R("openai-api", "OpenAI")]
    assert status_watch.match_resource("fireworks", rs).key == "fireworks-ai"
    assert status_watch.match_resource("open-ai", rs).key == "openai-api"
    assert status_watch.match_resource("ai", rs) is None
