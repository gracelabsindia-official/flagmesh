"""Failure handling: drift, verification mismatch, transient errors, unsupported environments."""

from datetime import timedelta

from app.core.clock import utcnow
from app.database.base import session_factory
from app.database.models import Job
from tests.seed import seed_scenario_a, send_signal


def _approved(ctx, fallback_ids):
    incident_id = send_signal(ctx).json()["incidents"][0]
    ctx.client.post(ctx.url(f"/incidents/{incident_id}/transition"),
                    json={"state": "confirmed"}, headers=ctx.ic)
    req = ctx.client.post(ctx.url(f"/incidents/{incident_id}/mitigations"),
                          json={"fallback_action_ids": fallback_ids, "reason": "test run"},
                          headers=ctx.ic).json()
    ctx.client.post(ctx.url(f"/action-requests/{req['id']}/decisions"),
                    json={"decision": "approve"}, headers=ctx.owner)
    return req["id"]


def _get(ctx, request_id):
    return ctx.client.get(ctx.url(f"/action-requests/{request_id}"), headers=ctx.ic).json()


def test_drift_since_proposal_stops_without_writing(ctx):
    fb = seed_scenario_a(ctx)
    rid = _approved(ctx, [fb["switch"], fb["disable"]])
    ctx.fs.envs["prod-env"]["features"]["ai_summary_provider"]["value"] = "someone-else"
    ctx.run_jobs()
    req = _get(ctx, rid)
    assert req["status"] == "failed"
    assert req["items"][0]["result"] == "failed"
    assert "drift" in req["items"][0]["error"]
    assert req["items"][1]["result"] == "pending"  # stop on first failure
    assert ctx.fs.writes == []


def test_unverified_write_fails_request(ctx):
    fb = seed_scenario_a(ctx)
    rid = _approved(ctx, [fb["disable"]])
    ctx.fs.ignore_writes = True  # Flagsmith accepts the write but state does not change
    ctx.run_jobs()
    req = _get(ctx, rid)
    assert req["status"] == "failed"
    assert "verification" in req["items"][0]["error"]


def test_transient_upstream_error_retries_then_succeeds(ctx):
    fb = seed_scenario_a(ctx)
    rid = _approved(ctx, [fb["disable"]])
    ctx.fs.fail_next_writes = 1
    ctx.run_jobs()  # first attempt fails and is rescheduled with backoff
    assert _get(ctx, rid)["status"] == "executing"
    with session_factory()() as s:
        job = s.query(Job).one()
        assert job.status == "queued" and job.attempts == 1
        job.run_after = utcnow() - timedelta(seconds=1)
        s.commit()
    ctx.run_jobs()
    assert _get(ctx, rid)["status"] == "succeeded"


def test_retries_exhausted_marks_request_failed(ctx):
    fb = seed_scenario_a(ctx)
    rid = _approved(ctx, [fb["disable"]])
    ctx.fs.fail_next_writes = 100
    for _ in range(5):
        ctx.run_jobs()
        with session_factory()() as s:
            job = s.query(Job).one()
            job.run_after = utcnow() - timedelta(seconds=1)
            s.commit()
    with session_factory()() as s:
        assert s.query(Job).one().status == "dead"
    req = _get(ctx, rid)
    assert req["status"] == "failed"
    assert "retries exhausted" in req["failure_reason"]


def test_v2_versioned_environment_is_refused(ctx):
    seed_scenario_a(ctx)
    ctx.fs.add("v2-env", "doc_enrichment", enabled=True, v2=True)
    fb = ctx.client.post(ctx.url("/fallbacks"), json={
        "feature_key": "doc_enrich", "name": "Disable (v2 env)", "environment_key": "v2-env",
        "action_type": "disable", "expected_behavior": "Enrichment panel hidden",
    }, headers=ctx.owner).json()
    incident_id = send_signal(ctx).json()["incidents"][0]
    ctx.client.post(ctx.url(f"/incidents/{incident_id}/transition"),
                    json={"state": "confirmed"}, headers=ctx.ic)
    r = ctx.client.post(ctx.url(f"/incidents/{incident_id}/mitigations"),
                        json={"fallback_action_ids": [fb["id"]], "reason": "test run"},
                        headers=ctx.ic)
    assert r.status_code == 422
    assert r.json()["error"]["code"] == "flagsmith_unsupported_environment"


def test_flagsmith_unavailable_at_proposal_returns_upstream_error(ctx):
    fb = seed_scenario_a(ctx)
    incident_id = send_signal(ctx).json()["incidents"][0]
    ctx.client.post(ctx.url(f"/incidents/{incident_id}/transition"),
                    json={"state": "confirmed"}, headers=ctx.ic)
    ctx.fs.down = True
    r = ctx.client.post(ctx.url(f"/incidents/{incident_id}/mitigations"),
                        json={"fallback_action_ids": [fb["disable"]], "reason": "test run"},
                        headers=ctx.ic)
    assert r.status_code == 502
    assert r.json()["error"]["correlation_id"]
    # No partial request is left behind.
    assert ctx.client.get(ctx.url("/action-requests"), headers=ctx.ic).json() == []
