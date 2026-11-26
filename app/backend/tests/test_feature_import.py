"""Features from Flagsmith flags, Backstage catalogs and spreadsheets; costs set by the team."""

from tests.seed import seed_scenario_a

CATALOG = """
apiVersion: backstage.io/v1alpha1
kind: Component
metadata:
  name: checkout-web
  title: Checkout
  labels: {tier: "1"}
  annotations: {flagsmith.com/flag: checkout_enabled}
spec:
  type: website
  lifecycle: production
  owner: group:default/payments
  dependsOn: [resource:default/stripe-api, resource:default/not-declared]
---
apiVersion: backstage.io/v1alpha1
kind: Resource
metadata: {name: stripe-api, title: Stripe API}
spec: {type: api, owner: payments}
---
kind: Group
metadata: {name: payments}
"""


def test_backstage_preview_maps_components_resources_and_tiers(ctx):
    r = ctx.client.post(ctx.url("/import/backstage/preview"), json={"yaml": CATALOG},
                        headers=ctx.developer)
    assert r.status_code == 200, r.text
    out = r.json()
    f = out["features"][0]
    assert f["key"] == "checkout-web" and f["criticality"] == "critical"
    assert f["flag"] == "checkout_enabled" and f["owner_team"] == "payments"
    assert f["depends_on"] == ["stripe-api", "not-declared"]
    assert out["services"][0]["key"] == "stripe-api" and out["ignored"] == 1


def test_backstage_import_creates_services_then_features_and_reports_unknowns(ctx):
    r = ctx.client.post(ctx.url("/import/backstage"), json={"yaml": CATALOG}, headers=ctx.developer)
    assert r.status_code == 201, r.text
    out = r.json()
    assert out["services"] == ["stripe-api"] and out["created"] == ["checkout-web"]
    assert out["unmapped"] == [{"feature": "checkout-web", "service": "not-declared"}]
    graph = ctx.client.get(ctx.url("/graph"), headers=ctx.observer).json()
    assert len(graph["edges"]) == 1
    log = ctx.client.get(ctx.url("/audit"), headers=ctx.owner).json()
    assert any(e["action"] == "feature.created" for e in log)


def test_bad_yaml_is_a_clear_error(ctx):
    r = ctx.client.post(ctx.url("/import/backstage/preview"), json={"yaml": "a: [b"},
                        headers=ctx.developer)
    assert r.status_code in (400, 422) and "YAML" in r.text


def test_rows_from_flags_link_the_flag_and_skip_duplicates(ctx):
    seed_scenario_a(ctx)
    rows = [{"flag": "dark_mode", "project_id": "7", "criticality": "low"},
            {"key": "dark_mode"}, {"key": "!!"}]
    r = ctx.client.post(ctx.url("/features/import"), json={"rows": rows}, headers=ctx.developer)
    assert r.status_code == 201, r.text
    out = r.json()
    assert out["created"] == ["dark_mode"] and len(out["skipped"]) == 2
    f = ctx.client.get(ctx.url("/features/dark_mode"), headers=ctx.observer).json()
    assert f["flagsmith_feature_name"] == "dark_mode" and f["flagsmith_project_id"] == 7


def test_only_registry_writers_import(ctx):
    for who in (ctx.observer, ctx.ic):
        assert ctx.client.post(ctx.url("/features/import"), json={"rows": [{"key": "x"}]},
                               headers=who).status_code == 403
        assert ctx.client.post(ctx.url("/import/backstage"), json={"yaml": CATALOG},
                               headers=who).status_code == 403


def test_costs_are_set_by_engineers_and_leadership_not_commanders(ctx):
    seed_scenario_a(ctx)
    key = ctx.client.get(ctx.url("/resources"), headers=ctx.observer).json()[0]["key"]
    feat = ctx.client.get(ctx.url("/features"), headers=ctx.observer).json()[0]["key"]
    assert ctx.client.put(ctx.url(f"/resources/{key}/cost"), json={"amount": 1200},
                          headers=ctx.ic).status_code == 403
    r = ctx.client.put(ctx.url(f"/resources/{key}/cost"), json={"amount": 1200},
                       headers=ctx.observer)
    assert r.status_code == 200 and r.json()["monthly_cost"] == 1200
    r = ctx.client.put(ctx.url(f"/features/{feat}/cost"), json={"amount": 5000},
                       headers=ctx.developer)
    assert r.status_code == 200 and r.json()["hour_cost"] == 5000
    assert ctx.client.put(ctx.url(f"/features/{feat}/cost"), json={"amount": -1},
                          headers=ctx.developer).status_code == 422
    log = ctx.client.get(ctx.url("/audit"), headers=ctx.owner).json()
    assert {"resource.cost", "feature.cost"} <= {e["action"] for e in log}


def test_engineers_request_resources_and_leadership_decides(ctx):
    body = {"kind": "resource", "title": "Second AI provider account for the backup"}
    r = ctx.client.post(ctx.url("/requests"), json=body, headers=ctx.developer)
    assert r.status_code == 201, r.text
    rid = r.json()["id"]
    assert r.json()["owner_role"] == "leadership"
    assert ctx.client.patch(ctx.url(f"/requests/{rid}"), json={"status": "done"},
                            headers=ctx.ic).status_code == 403
    assert ctx.client.patch(ctx.url(f"/requests/{rid}"), json={"status": "done"},
                            headers=ctx.observer).status_code == 200
