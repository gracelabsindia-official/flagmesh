"""Team requests: anyone asks, the owning role picks it up, access stays private, all audited."""


def _ask(ctx, who, **body):
    body = {"kind": "backup", "title": "Backup for checkout", **body}
    return ctx.client.post(ctx.url("/requests"), json=body, headers=who)


def test_a_viewer_asks_and_an_engineer_picks_it_up_and_closes_it(ctx):
    r = _ask(ctx, ctx.observer, priority="high", detail="Checkout has no backup yet")
    assert r.status_code == 201, r.text
    req = r.json()
    assert req["owner_role"] == "engineer" and req["mine"] and req["can_withdraw"]
    assert not req["can_work"]
    # A responder can read it but it is not theirs to do.
    rid = req["id"]
    no = ctx.client.patch(ctx.url(f"/requests/{rid}"), json={"status": "in_progress"},
                          headers=ctx.ic)
    assert no.status_code == 403 and "engineers or admins" in no.text
    ok = ctx.client.patch(ctx.url(f"/requests/{rid}"), json={"status": "in_progress"},
                          headers=ctx.developer)
    assert ok.status_code == 200 and ok.json()["assignee_id"]
    done = ctx.client.patch(ctx.url(f"/requests/{rid}"),
                            json={"status": "done", "resolution": "Mapped to the fallback"},
                            headers=ctx.developer).json()
    assert done["status"] == "done" and done["closed_at"]
    again = ctx.client.patch(ctx.url(f"/requests/{rid}"), json={"status": "withdrawn"},
                             headers=ctx.observer)
    assert again.status_code == 409
    actions = [e["action"] for e in ctx.client.get(ctx.url("/audit"), headers=ctx.owner).json()]
    assert {"request.created", "request.in_progress", "request.done"} <= set(actions)


def test_access_requests_are_private_and_never_self_granted(ctx):
    rid = _ask(ctx, ctx.developer, kind="access", title="Make me a responder").json()["id"]
    assert [r["id"] for r in ctx.client.get(ctx.url("/requests"), headers=ctx.ic).json()] == []
    assert rid in [r["id"] for r in ctx.client.get(ctx.url("/requests"), headers=ctx.owner).json()]
    hidden = ctx.client.patch(ctx.url(f"/requests/{rid}"), json={"status": "done"}, headers=ctx.ic)
    assert hidden.status_code == 404
    own = _ask(ctx, ctx.owner, kind="access", title="Admin for me too").json()
    assert own["can_work"] and not own["can_close"]
    self_grant = ctx.client.patch(ctx.url(f"/requests/{own['id']}"), json={"status": "done"},
                                  headers=ctx.owner)
    assert self_grant.status_code == 403


def test_declining_needs_a_reason_and_open_filter_works(ctx):
    rid = _ask(ctx, ctx.observer, kind="review", title="Review the OpenAI outage").json()["id"]
    no_reason = ctx.client.patch(ctx.url(f"/requests/{rid}"), json={"status": "declined"},
                                 headers=ctx.ic)
    assert no_reason.status_code in (400, 422)
    ctx.client.patch(ctx.url(f"/requests/{rid}"),
                     json={"status": "declined", "resolution": "Covered in the weekly review"},
                     headers=ctx.ic)
    assert ctx.client.get(ctx.url("/requests?state=open"), headers=ctx.observer).json() == []
    closed = ctx.client.get(ctx.url("/requests?state=closed"), headers=ctx.observer).json()
    assert closed[0]["resolution"] == "Covered in the weekly review"
    bad = _ask(ctx, ctx.observer, kind="nope")
    assert bad.status_code == 422
