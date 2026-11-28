"""Budget decisions: leadership adds or cuts a service's monthly budget; nobody else may."""

from tests.seed import seed_scenario_a


def _cost(ctx, key="fireworks-ai"):
    rs = ctx.client.get(ctx.url("/resources"), headers=ctx.observer).json()
    return next(r["monthly_cost"] for r in rs if r["key"] == key)


def test_leadership_adds_and_cuts_and_the_log_keeps_each_decision(ctx):
    seed_scenario_a(ctx)
    ctx.client.put(ctx.url("/resources/fireworks-ai/cost"), headers=ctx.developer,
                   json={"amount": 4000})
    r = ctx.client.post(ctx.url("/budget/fireworks-ai"), headers=ctx.observer,
                        json={"change": "add", "amount": 1500, "reason": "Second AI provider"})
    assert r.status_code == 201, r.text
    assert r.json()["before"] == 4000 and r.json()["after"] == 5500
    assert _cost(ctx) == 5500
    cut = ctx.client.post(ctx.url("/budget/fireworks-ai"), headers=ctx.observer,
                          json={"change": "cut", "amount": 500, "reason": "Unused seats"})
    assert cut.json()["after"] == 5000
    too_much = ctx.client.post(ctx.url("/budget/fireworks-ai"), headers=ctx.observer,
                               json={"change": "cut", "amount": 99999, "reason": "Too much"})
    assert too_much.status_code == 400
    log = ctx.client.get(ctx.url("/budget"), headers=ctx.developer).json()
    assert [d["change"] for d in log] == ["cut", "add"]
    assert log[0]["reason"] == "Unused seats"


def test_a_budget_decision_answers_the_engineers_request(ctx):
    seed_scenario_a(ctx)
    req = ctx.client.post(ctx.url("/requests"), headers=ctx.developer, json={
        "kind": "resource", "title": "Budget for a second AI provider", "subject_type": "service",
        "subject_key": "fireworks-ai"}).json()
    r = ctx.client.post(ctx.url("/budget/fireworks-ai"), headers=ctx.observer, json={
        "change": "add", "amount": 800, "reason": "Approved for Q1", "request_id": req["id"]})
    assert r.status_code == 201, r.text
    rows = ctx.client.get(ctx.url("/requests?state=closed"), headers=ctx.developer).json()
    done = next(x for x in rows if x["id"] == req["id"])
    assert done["status"] == "done" and "+$800/month" in done["resolution"]
    again = ctx.client.post(ctx.url("/budget/fireworks-ai"), headers=ctx.observer, json={
        "change": "add", "amount": 1, "reason": "again", "request_id": req["id"]})
    assert again.status_code == 409


def test_only_leadership_and_admins_decide_budgets(ctx):
    seed_scenario_a(ctx)
    body = {"change": "add", "amount": 100, "reason": "Nope"}
    def post(who):
        return ctx.client.post(ctx.url("/budget/fireworks-ai"), headers=who, json=body).status_code
    assert post(ctx.developer) == 403
    assert post(ctx.ic) == 403
    assert post(ctx.owner) == 201
    assert ctx.client.post(ctx.url("/budget/nope"), headers=ctx.owner, json=body).status_code == 404
