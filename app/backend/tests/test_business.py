"""Leadership business view: measured minutes, money only when an hour cost is set."""

from tests.seed import seed_scenario_a, send_signal


def _report(ctx, who):
    r = ctx.client.get(ctx.url("/insights/business"), headers=who)
    assert r.status_code == 200, r.text
    return r.json()


def test_business_view_is_measured_and_money_needs_an_hour_cost(ctx):
    seed_scenario_a(ctx)
    send_signal(ctx)
    out = _report(ctx, ctx.observer)
    assert out["totals"]["incidents"] == 1 and out["totals"]["open"] == 1
    assert out["hour_cost"] is None and out["totals"]["cost_affected"] is None
    assert out["readiness"]["features"] >= 1 and out["readiness"]["with_backup"] >= 1
    assert any(c["key"] == "fireworks-ai" and c["features"] >= 1 for c in out["concentration"])
    assert sum(w["incidents"] for w in out["weekly"]) == 1


def test_only_admins_set_the_hour_cost_and_it_is_audited(ctx):
    seed_scenario_a(ctx)
    send_signal(ctx)
    body = {"hour_cost": 60000}
    assert (
        ctx.client.put(ctx.url("/insights/hour-cost"), json=body, headers=ctx.observer).status_code
        == 403
    )
    assert (
        ctx.client.put(ctx.url("/insights/hour-cost"), json=body, headers=ctx.owner).status_code
        == 200
    )
    out = _report(ctx, ctx.observer)
    assert out["hour_cost"] == 60000 and out["totals"]["cost_affected"] is not None
    log = ctx.client.get(ctx.url("/audit"), headers=ctx.owner).json()
    assert any(e["action"] == "workspace.hour_cost" for e in log)


def test_business_view_has_trend_speed_and_availability(ctx):
    seed_scenario_a(ctx)
    send_signal(ctx)
    out = _report(ctx, ctx.observer)
    assert 0 <= out["totals"]["availability"] <= 1
    assert out["previous"]["incidents"] == 0
    assert set(out["response"]) >= {"detect", "approve", "backup", "resolve"}
    crit = {r["criticality"]: r for r in out["readiness"]["by_criticality"]}
    assert sum(r["features"] for r in crit.values()) == out["readiness"]["features"]


def test_uptime_history_never_shows_unknown_as_healthy(ctx):
    seed_scenario_a(ctx)
    send_signal(ctx)
    r = ctx.client.get(ctx.url("/insights/uptime"), headers=ctx.observer)
    assert r.status_code == 200, r.text
    svc = {s["key"]: s for s in r.json()["services"]}
    fw = svc["fireworks-ai"]
    assert len(fw["slots"]) == 48 and fw["slots"][-1] != "healthy"
    never = [s for s in svc.values() if s["changes"] == 0 and s["health"] == "unknown"]
    assert all(set(s["slots"]) == {"unknown"} and s["healthy_share"] is None for s in never)
