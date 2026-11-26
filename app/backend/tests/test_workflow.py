"""End-to-end: signal → incident → blast radius → mitigation → approval → Flagsmith → recovery."""

from tests.seed import seed_scenario_a, send_signal


def test_full_incident_to_recovery_workflow(ctx):
    fb = seed_scenario_a(ctx)

    # 1. A signed signal opens an incident in ALERT state; it is never auto-confirmed.
    r = send_signal(ctx)
    assert r.status_code == 200, r.text
    incident_id = r.json()["incidents"][0]
    inc = ctx.client.get(ctx.url(f"/incidents/{incident_id}"), headers=ctx.observer).json()
    assert inc["state"] == "alert"
    assert inc["resource_keys"] == ["fireworks-ai"]

    # 2. Blast radius: transitive features, fallbacks, explicit gaps.
    br = ctx.client.get(ctx.url(f"/incidents/{incident_id}/blast-radius"),
                        headers=ctx.observer).json()
    keys = [f["key"] for f in br["features"]]
    assert keys == ["ai_summary", "doc_enrich"]  # high before medium; search unaffected
    ai = br["features"][0]
    assert [s["key"] for s in ai["path"]] == ["ai_summary", "summarizer-svc", "fireworks-ai"]
    assert ai["path_confidence"] == "verified"
    assert br["features"][1]["path_confidence"] == "declared"
    assert ai["fallbacks"][0]["mitigates_affected_resource"] is True
    assert "billing" in br["gaps"]["unmapped_features"]
    assert br["coverage_note"]

    # 3. Mitigation cannot be proposed on an untriaged alert.
    body = {"fallback_action_ids": [fb["switch"], fb["disable"]], "reason": "Vendor compromise"}
    r = ctx.client.post(ctx.url(f"/incidents/{incident_id}/mitigations"), json=body,
                        headers=ctx.ic)
    assert r.status_code == 409

    r = ctx.client.post(ctx.url(f"/incidents/{incident_id}/transition"),
                        json={"state": "confirmed", "category": "security"}, headers=ctx.ic)
    assert r.json()["state"] == "confirmed"

    # 4. Propose: prior state captured from live Flagsmith, nothing written yet.
    req = ctx.client.post(ctx.url(f"/incidents/{incident_id}/mitigations"), json=body,
                          headers=ctx.ic).json()
    assert req["status"] == "proposed"
    assert req["items"][0]["prior_state"] == {"enabled": True, "value": "fireworks"}
    assert req["items"][0]["target_state"]["value"] == "anthropic"
    assert ctx.fs.writes == []

    # 5. Requester cannot self-approve; observers cannot approve.
    decide = ctx.url(f"/action-requests/{req['id']}/decisions")
    assert ctx.client.post(decide, json={"decision": "approve"}, headers=ctx.ic).status_code == 403
    assert ctx.client.post(decide, json={"decision": "approve"},
                           headers=ctx.observer).status_code == 403
    r = ctx.client.post(decide, json={"decision": "approve", "comment": "ok"}, headers=ctx.owner)
    assert r.json()["status"] == "queued"
    assert ctx.fs.writes == []  # execution happens in the worker

    # 6. Worker executes and verifies.
    assert ctx.run_jobs() == 1
    done = ctx.client.get(ctx.url(f"/action-requests/{req['id']}"), headers=ctx.ic).json()
    assert done["status"] == "succeeded"
    assert all(i["result"] == "verified" for i in done["items"])
    assert ctx.fs.state("prod-env", "ai_summary_provider") == {"enabled": True,
                                                               "value": "anthropic"}
    assert ctx.fs.state("prod-env", "doc_enrichment")["enabled"] is False

    # 7. Recovery requires fresh healthy evidence observed after mitigation.
    rec_url = ctx.url(f"/action-requests/{req['id']}/recovery")
    r = ctx.client.post(rec_url, json={"reason": "Provider restored"}, headers=ctx.ic)
    assert r.status_code == 409
    assert "fireworks-ai" in r.json()["error"]["details"]["resources_not_healthy_since_mitigation"]

    send_signal(ctx, status="resolved")  # marks the resource healthy, does not resolve incident
    inc = ctx.client.get(ctx.url(f"/incidents/{incident_id}"), headers=ctx.ic).json()
    assert inc["state"] == "confirmed"

    rec = ctx.client.post(rec_url, json={"reason": "Provider restored"}, headers=ctx.ic).json()
    assert [i["flagsmith_feature_name"] for i in rec["items"]] == [
        "doc_enrichment", "ai_summary_provider"]  # reverse order
    r = ctx.client.post(ctx.url(f"/action-requests/{rec['id']}/decisions"),
                        json={"decision": "approve"}, headers=ctx.owner)
    assert r.json()["status"] == "queued"
    ctx.run_jobs()
    assert ctx.fs.state("prod-env", "ai_summary_provider") == {"enabled": True,
                                                               "value": "fireworks"}
    assert ctx.fs.state("prod-env", "doc_enrichment")["enabled"] is True

    # 8. A second recovery for the same mitigation is refused.
    assert ctx.client.post(rec_url, json={"reason": "again"}, headers=ctx.ic).status_code == 409

    # 9. Audit trail is complete and the hash chain verifies.
    events = ctx.client.get(ctx.url(f"/audit?incident_id={incident_id}"),
                            headers=ctx.observer).json()
    actions = {e["action"] for e in events}
    for expected in ("incident.opened", "incident.transitioned", "mitigation.proposed",
                     "mitigation.approved", "flagsmith.feature_state_changed",
                     "mitigation.succeeded", "recovery.proposed", "recovery.succeeded"):
        assert expected in actions, expected
    assert ctx.client.get(ctx.url("/audit/verify"), headers=ctx.observer).json()["ok"] is True


def test_dry_run_validates_without_writing(ctx):
    fb = seed_scenario_a(ctx)
    incident_id = send_signal(ctx).json()["incidents"][0]
    ctx.client.post(ctx.url(f"/incidents/{incident_id}/transition"),
                    json={"state": "suspected"}, headers=ctx.ic)
    r = ctx.client.post(ctx.url(f"/incidents/{incident_id}/mitigations"),
                        json={"fallback_action_ids": [fb["switch"]], "reason": "rehearsal",
                              "dry_run": True}, headers=ctx.ic)
    assert r.json()["status"] == "dry_run_complete"
    approve = ctx.client.post(ctx.url(f"/action-requests/{r.json()['id']}/decisions"),
                              json={"decision": "approve"}, headers=ctx.owner)
    assert approve.status_code == 409
    assert ctx.run_jobs() == 0
    assert ctx.fs.writes == []


def test_rejection_stops_execution(ctx):
    fb = seed_scenario_a(ctx)
    incident_id = send_signal(ctx).json()["incidents"][0]
    ctx.client.post(ctx.url(f"/incidents/{incident_id}/transition"),
                    json={"state": "confirmed"}, headers=ctx.ic)
    req = ctx.client.post(ctx.url(f"/incidents/{incident_id}/mitigations"),
                          json={"fallback_action_ids": [fb["disable"]], "reason": "test run"},
                          headers=ctx.ic).json()
    r = ctx.client.post(ctx.url(f"/action-requests/{req['id']}/decisions"),
                        json={"decision": "reject", "comment": "fallback untested"},
                        headers=ctx.owner)
    assert r.json()["status"] == "rejected"
    assert ctx.run_jobs() == 0
    assert ctx.fs.writes == []


def test_feature_health_marks_flags_in_flagsmith(ctx):
    """Applying a backup marks each flag unhealthy in Flagsmith; recovery marks it healthy."""
    ctx.fs.health_provider = True
    fb = seed_scenario_a(ctx)
    incident_id = send_signal(ctx).json()["incidents"][0]
    ctx.client.post(ctx.url(f"/incidents/{incident_id}/transition"),
                    json={"state": "confirmed", "category": "security"}, headers=ctx.ic)
    req = ctx.client.post(ctx.url(f"/incidents/{incident_id}/mitigations"),
                          json={"fallback_action_ids": [fb["switch"]], "reason": "Vendor down"},
                          headers=ctx.ic).json()
    ctx.client.post(ctx.url(f"/action-requests/{req['id']}/decisions"),
                    json={"decision": "approve"}, headers=ctx.owner)
    ctx.run_jobs()

    [event] = ctx.fs.health_events
    assert event["host"] == "flagsmith.test"  # re-based from Flagsmith's localhost URL
    assert event["auth"] is None              # the webhook URL is the credential
    assert (event["feature"], event["status"], event["environment"]) == (
        "ai_summary_provider", "unhealthy", "prod-env")
    assert "Vendor down" in event["reason"]["text_blocks"][0]["text"]
    assert event["reason"]["url_blocks"][0]["url"].endswith(f"/w/acme/incidents/{incident_id}")

    send_signal(ctx, status="resolved")
    rec = ctx.client.post(ctx.url(f"/action-requests/{req['id']}/recovery"),
                          json={"reason": "Provider restored"}, headers=ctx.ic).json()
    ctx.client.post(ctx.url(f"/action-requests/{rec['id']}/decisions"),
                    json={"decision": "approve"}, headers=ctx.owner)
    ctx.run_jobs()
    assert [e["status"] for e in ctx.fs.health_events] == ["unhealthy", "healthy"]
    audit = ctx.client.get(ctx.url(f"/audit?incident_id={incident_id}"), headers=ctx.ic).json()
    posted = [e for e in audit if e["action"] == "flagsmith.feature_health_posted"]
    assert len(posted) == 2 and all(e["outcome"] == "success" for e in posted)


def test_proposers_can_mark_an_alert_suspected_but_not_confirm(ctx):
    """Engineer proposes, responder approves: the engineer can start triage, nothing more."""
    seed_scenario_a(ctx)
    incident_id = send_signal(ctx).json()["incidents"][0]
    move = ctx.url(f"/incidents/{incident_id}/transition")
    assert ctx.client.post(move, json={"state": "suspected"},
                           headers=ctx.observer).status_code == 403
    assert ctx.client.post(move, json={"state": "confirmed"},
                           headers=ctx.developer).status_code == 403
    r = ctx.client.post(move, json={"state": "suspected"}, headers=ctx.developer)
    assert r.status_code == 200 and r.json()["state"] == "suspected"
    assert ctx.client.post(move, json={"state": "confirmed"},
                           headers=ctx.developer).status_code == 403
    assert ctx.client.post(move, json={"state": "confirmed"}, headers=ctx.ic).status_code == 200


def test_engineer_raises_an_incident_and_leadership_cannot(ctx):
    seed_scenario_a(ctx)
    body = {"title": "Checkout errors seen by users", "severity": "high", "state": "suspected",
            "resource_keys": ["fireworks-ai"]}
    r = ctx.client.post(ctx.url("/incidents"), json=body, headers=ctx.developer)
    assert r.status_code == 201
    r = ctx.client.post(ctx.url("/incidents"), json=body, headers=ctx.observer)
    assert r.status_code == 403
