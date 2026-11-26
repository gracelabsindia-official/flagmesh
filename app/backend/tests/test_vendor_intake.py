"""Native webhook formats: Datadog, PagerDuty, Opsgenie, incident.io, Grafana, Airflow, DataHub."""

import pytest

from tests.seed import seed_scenario_a

PAYLOADS = {
    "datadog": {"alert_id": "123", "title": "[Triggered] Fireworks errors",
                "transition": "Triggered", "priority": "P1",
                "tags": "env:prod,flagmesh_resource:fireworks-ai",
                "link": "https://app.datadoghq.com/monitors/123"},
    "pagerduty": {"event": {"event_type": "incident.triggered", "data": {
        "id": "Q1", "title": "Fireworks down [fireworks-ai]", "urgency": "high",
        "html_url": "https://acme.pagerduty.com/incidents/Q1", "service": {"summary": "AI"}}}},
    "opsgenie": {"action": "Create", "alert": {"alertId": "og-1", "message": "Fireworks 5xx",
                                               "priority": "P2",
                                               "tags": ["flagmesh_resource:fireworks-ai"]}},
    "incident_io": {"event_type": "public_incident.incident_created_v2",
                    "public_incident.incident_created_v2": {"incident": {
                        "id": "i1", "name": "AI vendor outage", "severity": {"name": "Major"},
                        "incident_status": {"category": "active"},
                        "custom_field_entries": [{"custom_field": {"name": "flagmesh_resource"},
                                                  "values": [{"value_text": "fireworks-ai"}]}]}}},
    "airflow": {"dag_id": "nightly_embeddings", "task_id": "call_model", "state": "failed",
                "flagmesh_resource": "fireworks-ai", "exception": "HTTP 503 from provider",
                "log_url": "https://airflow.example.com/log"},
    "datahub": {"entityUrn": "urn:li:incident:7f1c", "entityType": "incident",
                "category": "INCIDENT", "operation": "ACTIVE",
                "parameters": {"entities": "[urn:li:dataset:(urn:li:dataPlatform:snowflake,"
                                           "fireworks.ai,PROD)]"}},
    "grafana": {"status": "firing", "alerts": [{"status": "firing", "fingerprint": "g1",
                                                "labels": {"alertname": "AIDown",
                                                           "flagmesh_resource": "fireworks-ai"}}]},
}


@pytest.mark.parametrize("vendor", sorted(PAYLOADS))
def test_vendor_webhook_opens_incident(ctx, vendor):
    seed_scenario_a(ctx)
    url = f"/api/v1/intake/{vendor}/{ctx.ws}"
    assert ctx.client.post(url, json=PAYLOADS[vendor]).status_code == 401
    r = ctx.client.post(f"{url}?token={ctx.intake_secret}", json=PAYLOADS[vendor])
    assert r.status_code == 200, r.text
    out = r.json()
    assert out["accepted"] == 1 and len(out["incidents"]) == 1, out


def test_vendor_webhook_reports_unmapped_alerts(ctx):
    seed_scenario_a(ctx)
    payload = {"alert_id": "9", "title": "No tag", "tags": "env:prod"}
    r = ctx.client.post(f"/api/v1/intake/datadog/{ctx.ws}", json=payload,
                        headers={"Authorization": f"Bearer {ctx.intake_secret}"})
    assert r.json()["accepted"] == 0
    assert r.json()["ignored"][0]["reason"] == "no FlagMesh resource on the alert"


def test_pagerduty_resolve_and_unknown_vendor(ctx):
    seed_scenario_a(ctx)
    auth = {"Authorization": f"Bearer {ctx.intake_secret}"}
    resolved = {"event": {"event_type": "incident.resolved",
                          "data": {"id": "Q1", "title": "x [fireworks-ai]"}}}
    assert ctx.client.post(f"/api/v1/intake/pagerduty/{ctx.ws}", json=resolved,
                           headers=auth).json()["accepted"] == 1
    assert ctx.client.post(f"/api/v1/intake/nagios/{ctx.ws}", json={},
                           headers=auth).status_code in (404, 422)
    # The signed webhook route still resolves to its own handler.
    assert ctx.client.post(f"/api/v1/intake/webhook/{ctx.ws}", json={}).status_code == 401
