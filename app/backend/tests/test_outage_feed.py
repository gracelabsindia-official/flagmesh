"""Outage radar: real sources parsed, failures reported, old resolved items dropped."""

import time

import httpx

from app.integrations import outage_feed as feed

NOW = time.time()
ISO = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(NOW - 600))
OLD = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(NOW - 5 * 86400))

PAYLOADS = {
    "openai": {"incidents": [
        {"id": "a1", "name": "Elevated errors", "impact": "major", "status": "investigating",
         "created_at": ISO, "updated_at": ISO, "shortlink": "https://stspg.io/a1",
         "incident_updates": [{"body": "We are investigating."}]},
        {"id": "a0", "name": "Old and fixed", "impact": "minor", "status": "resolved",
         "created_at": OLD, "updated_at": OLD}]},
    "gcp": [{"id": "g1", "external_desc": "GCS latency", "severity": "medium", "begin": ISO,
             "end": None, "uri": "incidents/g1", "affected_products": [{"title": "Cloud Storage"}],
             "most_recent_update": {"text": "Mitigating", "status": "SERVICE_DISRUPTION"}}],
    "aws": [{"arn": "arn:1", "date": str(int(NOW - 900)), "region_name": "N. Virginia",
             "service_name": "EC2", "summary": "Increased error rates", "status": "3",
             "event_log": [{"message": "Investigating", "timestamp": int(NOW - 900)}]}],
    "azure": "<rss><channel><item><title>Storage &amp; VMs degraded</title><link>https://a/1"
             f"</link><pubDate>{time.strftime('%a, %d %b %Y %H:%M:%S GMT', time.gmtime(NOW))}"
             "</pubDate><description><![CDATA[<p>Mitigation underway</p>]]></description>"
             "</item></channel></rss>",
    "hn": {"hits": [{"objectID": "1", "title": "Big cloud outage today", "points": 50,
                     "num_comments": 9, "created_at": ISO, "url": "https://news.example/1"},
                    {"objectID": "2", "title": "Welcome to my blog", "points": 80,
                     "created_at": ISO}]},
}


def fake(src: feed.Source):
    if src.id == "ioda":
        raise httpx.ConnectTimeout("slow")
    return PAYLOADS.get(src.id, {"incidents": []} if src.kind == "vendor" else {})


def test_feed_merges_sources_and_reports_failures():
    feed.reset()
    snap = feed.snapshot(fetch=fake, wait_s=5)
    by_id = {i["id"]: i for i in snap["items"]}
    assert by_id["openai:a1"]["ongoing"] and by_id["openai:a1"]["impact"] == "major"
    assert "openai:a0" not in by_id  # resolved five days ago: out of the window
    assert by_id["gcp:g1"]["ongoing"] and "Cloud Storage" in by_id["gcp:g1"]["detail"]
    assert by_id["aws:arn:1"]["title"].endswith("EC2 in N. Virginia")
    azure = next(i for i in snap["items"] if i["source"] == "azure")
    assert azure["title"] == "Storage & VMs degraded" and azure["detail"] == "Mitigation underway"
    news = [i for i in snap["items"] if i["source"] == "hn"]
    assert [n["title"] for n in news] == ["Big cloud outage today"]  # off-topic story dropped
    ioda = next(s for s in snap["sources"] if s["id"] == "ioda")
    assert ioda["ok"] is False and "ConnectTimeout" in ioda["error"]
    assert not [i for i in snap["items"] if i["source"] == "ioda"]  # nothing invented
    assert snap["items"] == sorted(snap["items"], key=lambda i: i["updated_at"], reverse=True)


def test_feed_endpoint_marks_your_vendors(ctx, monkeypatch):
    feed.reset()
    monkeypatch.setattr(feed, "http_fetch", fake)
    ctx.client.post(ctx.url("/resources"), headers=ctx.owner,
                    json={"key": "openai-api", "name": "OpenAI API", "kind": "ai_provider",
                          "criticality": "high"})
    body = ctx.client.get(ctx.url("/insights/outage-feed"), headers=ctx.observer).json()
    openai = next(i for i in body["items"] if i["id"] == "openai:a1")
    assert openai["mine"] == "openai-api"
    assert next(i for i in body["items"] if i["id"] == "gcp:g1")["mine"] is None
