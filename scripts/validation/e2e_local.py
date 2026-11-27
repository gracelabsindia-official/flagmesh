#!/usr/bin/env python3
"""End-to-end check against the local stack started by scripts/quickstart.py.

Signs in with passwords, declares an incident on the demo vendor, proposes the fallbacks,
approves as a second person, waits for the worker, then reads the flags and their Feature Health
back from Flagsmith directly. Then recovers through FlagMesh the same way (healthy vendor,
propose, second person approves) and checks the original values and Healthy. Prints results,
never credentials.
"""

import json
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
API = "http://127.0.0.1:8080/api/v1"
FS = "http://127.0.0.1:8000/api/v1"
WS = "demo"


def kv(path: Path, sep: str) -> dict[str, str]:
    return dict(line.split(sep, 1) for line in path.read_text(encoding="utf-8").splitlines()
                if sep in line and not line.startswith("#"))


def call(method: str, url: str, body=None, token=None, fs_key=None):
    headers = {"Content-Type": "application/json"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    if fs_key:
        headers["Authorization"] = f"Api-Key {fs_key}"
    req = urllib.request.Request(url, method=method, headers=headers,
                                 data=json.dumps(body).encode() if body is not None else None)
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            raw = r.read()
            return r.status, json.loads(raw) if raw else None
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b"null")


def check(name: str, ok: bool, detail: str = "") -> None:
    print(f"{'PASS' if ok else 'FAIL'}  {name}{f'  ({detail})' if detail else ''}")
    if not ok:
        sys.exit(1)


def flag(fs_key: str, env_key: str, name: str) -> dict:
    _, data = call("GET", f"{FS}/environments/{env_key}/featurestates/?feature_name={name}",
                   fs_key=fs_key)
    rows = [r for r in data["results"] if r["identity"] is None and r["feature_segment"] is None]
    return {"enabled": rows[0]["enabled"], "value": rows[0]["feature_state_value"]}


def main() -> None:
    creds = kv(ROOT / ".flagmesh/credentials.txt", ": ")
    env = kv(ROOT / ".env", "=")
    fs_key, env_key = env["FLAGMESH_FLAGSMITH_API_KEY"], env["FLAGMESH_DEMO_ENV_KEY"]

    s, owner = call("POST", f"{API}/auth/login",
                    {"email": "admin@example.com", "password": creds["owner_password"]})
    check("owner password sign-in", s == 200, f"HTTP {s}")
    s, approver = call("POST", f"{API}/auth/login",
                       {"email": "approver@example.com", "password": creds["approver_password"]})
    check("approver password sign-in", s == 200, f"HTTP {s}")
    owner_t, ic_t = owner["token"], approver["token"]

    before = {n: flag(fs_key, env_key, n) for n in ("ai_summary_provider", "doc_enrichment")}
    check("demo flags readable in Flagsmith", before["ai_summary_provider"]["value"] == "fireworks",
          json.dumps(before))

    s, inc = call("POST", f"{API}/workspaces/{WS}/incidents", {
        "title": "Inference vendor outage (e2e check)", "summary": "Automated local e2e check",
        "resource_keys": ["fireworks-ai"], "severity": "high", "category": "availability",
        "state": "confirmed", "resource_health": "unavailable"}, token=ic_t)
    check("declare incident as incident commander", s in (200, 201), f"HTTP {s}")
    s, br = call("GET", f"{API}/workspaces/{WS}/incidents/{inc['id']}/blast-radius", token=ic_t)
    keys = [f["key"] for f in br["features"]]
    # Only the seeded demo features are checked and switched; features added later are left alone.
    demo = {"ai_summary", "doc_enrich"}
    check("blast radius finds the AI features", demo <= set(keys), str(keys))

    fallback_ids = [fb["id"] for f in br["features"] if f["key"] in demo for fb in f["fallbacks"]]
    s, req = call("POST", f"{API}/workspaces/{WS}/incidents/{inc['id']}/mitigations",
                  {"fallback_action_ids": fallback_ids, "reason": "e2e check", "dry_run": False},
                  token=ic_t)
    check("propose mitigation (prior state read from Flagsmith)", s in (200, 201),
          f"HTTP {s}, {len(req.get('items', []))} changes")
    decide = f"{API}/workspaces/{WS}/action-requests/{req['id']}/decisions"
    s, _ = call("POST", decide, {"decision": "approve"}, token=ic_t)
    check("self-approval refused", s == 403, f"HTTP {s}")
    s, r = call("POST", decide, {"decision": "approve", "comment": "e2e"}, token=owner_t)
    check("second person approves", s == 200 and r["status"] == "queued", f"HTTP {s}")

    check("worker executed and verified the change", wait(req["id"], owner_t) == "succeeded")

    after = {n: flag(fs_key, env_key, n) for n in ("ai_summary_provider", "doc_enrichment")}
    check("Flagsmith shows the fallback values",
          after["ai_summary_provider"]["value"] == "anthropic"
          and after["doc_enrichment"]["enabled"] is False, json.dumps(after))
    health = latest_health(fs_key, env_key)
    if health is None:
        print("SKIP  Feature Health (no Webhook provider in the Flagsmith project)")
    else:
        check("Flagsmith Feature Health marks both flags unhealthy",
              all(health.get(n) == "UNHEALTHY" for n in before), json.dumps(health))

    # Recovery through FlagMesh: the vendor is healthy again, a responder proposes putting
    # every flag back, a second person approves, the worker restores and verifies.
    s, _ = call("PUT", f"{API}/workspaces/{WS}/resources/fireworks-ai/health",
                {"health": "healthy", "source": "e2e check"}, token=ic_t)
    check("vendor reported healthy again", s == 200, f"HTTP {s}")
    s, rec = call("POST", f"{API}/workspaces/{WS}/action-requests/{req['id']}/recovery",
                  {"reason": "e2e check: vendor restored"}, token=ic_t)
    check("propose recovery", s in (200, 201), f"HTTP {s} {rec if s >= 300 else ''}")
    s, r = call("POST", f"{API}/workspaces/{WS}/action-requests/{rec['id']}/decisions",
                {"decision": "approve"}, token=owner_t)
    check("second person approves recovery", s == 200 and r["status"] == "queued", f"HTTP {s}")
    check("worker restored and verified the flags", wait(rec["id"], owner_t) == "succeeded")
    restored = {n: flag(fs_key, env_key, n) for n in before}
    check("Flagsmith shows the original values", restored == before, json.dumps(restored))
    if health is not None:
        health = latest_health(fs_key, env_key)
        check("Flagsmith Feature Health marks both flags healthy",
              all(health.get(n) == "HEALTHY" for n in before), json.dumps(health))

    s, v = call("GET", f"{API}/workspaces/{WS}/audit/verify", token=owner_t)
    check("audit chain intact", s == 200 and v["ok"] is True)
    call("POST", f"{API}/workspaces/{WS}/incidents/{inc['id']}/transition",
         {"state": "resolved", "note": "e2e check finished"}, token=ic_t)
    print("Done. Demo flags are back to their original values in Flagsmith.")


def wait(request_id: str, token: str) -> str:
    status = "queued"
    for _ in range(40):
        _, r = call("GET", f"{API}/workspaces/{WS}/action-requests/{request_id}", token=token)
        status = r["status"]
        if status in ("succeeded", "failed", "partially_failed"):
            if status != "succeeded":
                print(json.dumps([(i.get("result"), i.get("error")) for i in r["items"]]))
            return status
        time.sleep(1.5)
    return status


def latest_health(fs_key: str, env_key: str) -> dict[str, str] | None:
    """Newest Feature Health event per demo flag in this environment, read from Flagsmith."""
    _, env = call("GET", f"{FS}/environments/{env_key}/", fs_key=fs_key)
    pid = env["project"]
    _, providers = call("GET", f"{FS}/projects/{pid}/feature-health/providers/", fs_key=fs_key)
    if not any(p.get("name") == "Webhook" for p in providers or []):
        return None
    time.sleep(1)  # Flagsmith stores webhook events in a background task
    _, events = call("GET", f"{FS}/projects/{pid}/feature-health/events/", fs_key=fs_key)
    _, feats = call("GET", f"{FS}/projects/{pid}/features/?page_size=100", fs_key=fs_key)
    names = {f["id"]: f["name"] for f in feats["results"]}
    out: dict[str, str] = {}
    for e in sorted(events, key=lambda e: e["created_at"]):
        if e["environment"] in (None, env["id"]):
            out[names.get(e["feature"], str(e["feature"]))] = e["type"]
    return out


if __name__ == "__main__":
    main()
