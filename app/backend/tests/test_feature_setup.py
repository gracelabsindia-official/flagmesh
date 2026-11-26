"""Creating features from the UI: Flagsmith flag catalogue, flag creation and atomic setup."""

from tests.seed import post, seed_scenario_a

BACKUP = {"name": "Switch to backup provider", "environment_key": "prod-env",
          "environment_name": "Production", "action_type": "set_value", "target_value": "openai",
          "expected_behavior": "Summaries come from the backup provider",
          "mitigates_resource_key": "fireworks-ai"}


def test_catalog_lists_projects_environments_and_flags(ctx):
    seed_scenario_a(ctx)
    body = ctx.client.get(ctx.url("/flagsmith/catalog"), headers=ctx.observer).json()
    assert body["configured"] and body["error"] is None
    project = body["projects"][0]
    assert project["name"] == "Demo app"
    assert {e["key"] for e in project["environments"]} == {"prod-env"}
    assert {f["name"] for f in project["flags"]} >= {"ai_summary_provider", "doc_enrichment"}
    states = {s["flag"]: s for s in project["environments"][0]["states"]}
    assert states["ai_summary_provider"]["enabled"] is True
    assert states["ai_summary_provider"]["value"] == "fireworks"
    assert states["ai_summary_provider"]["updated_at"].startswith("2026-11-20")


def test_catalog_reports_flagsmith_errors_instead_of_failing(ctx):
    ctx.fs.down = True
    body = ctx.client.get(ctx.url("/flagsmith/catalog"), headers=ctx.observer).json()
    assert body["configured"] and body["projects"] == [] and "Flagsmith" in body["error"]


def test_create_flag_needs_registry_write_and_is_audited(ctx):
    seed_scenario_a(ctx)
    flag = {"project_id": 1, "name": "smart_reply", "default_enabled": True}
    assert ctx.client.post(ctx.url("/flagsmith/flags"), json=flag,
                           headers=ctx.observer).status_code == 403
    r = ctx.client.post(ctx.url("/flagsmith/flags"), json=flag, headers=ctx.developer)
    assert r.status_code == 201 and r.json()["name"] == "smart_reply"
    assert ctx.fs.state("prod-env", "smart_reply") == {"enabled": True, "value": None}
    events = ctx.client.get(ctx.url("/audit"), headers=ctx.owner).json()
    assert any(e["action"] == "flagsmith.flag_created" for e in events)
    # Flagsmith rejects duplicates; the error is passed on, not swallowed.
    assert ctx.client.post(ctx.url("/flagsmith/flags"), json=flag,
                           headers=ctx.developer).status_code == 502


def test_setup_saves_feature_dependencies_and_backups_together(ctx):
    seed_scenario_a(ctx)
    body = {"feature": {"key": "smart_reply", "name": "Smart reply",
                        "flagsmith_feature_name": "ai_summary_provider", "criticality": "high"},
            "depends_on": ["fireworks-ai", "fireworks-ai", "summarizer-svc"],
            "backups": [BACKUP]}
    r = ctx.client.post(ctx.url("/features/setup"), json=body, headers=ctx.developer)
    assert r.status_code == 201, r.text
    assert r.json()["dependencies"] == 2 and r.json()["backups"] == 1
    fallbacks = ctx.client.get(ctx.url("/features/smart_reply/fallbacks"),
                               headers=ctx.observer).json()
    assert [f["name"] for f in fallbacks] == ["Switch to backup provider"]
    radius = ctx.client.get(ctx.url("/blast-radius?resource=fireworks-ai"),
                            headers=ctx.observer).json()
    assert "smart_reply" in str(radius)


def test_setup_is_all_or_nothing(ctx):
    seed_scenario_a(ctx)
    body = {"feature": {"key": "half_done", "name": "Half done"},
            "depends_on": ["fireworks-ai", "no-such-service"], "backups": [BACKUP]}
    assert ctx.client.post(ctx.url("/features/setup"), json=body,
                           headers=ctx.developer).status_code == 404
    assert ctx.client.get(ctx.url("/features/half_done"),
                          headers=ctx.observer).status_code == 404
    dup = {"feature": {"key": "ai_summary", "name": "Duplicate"}}
    assert ctx.client.post(ctx.url("/features/setup"), json=dup,
                           headers=ctx.developer).status_code == 409
    bad = {"feature": {"key": "x1", "name": "X"},
           "backups": [{**BACKUP, "action_type": "disable"}]}  # value given for disable
    assert ctx.client.post(ctx.url("/features/setup"), json=bad,
                           headers=ctx.developer).status_code == 422
    assert post(ctx, "/features", {"key": "x1", "name": "X"})["key"] == "x1"  # nothing left over
