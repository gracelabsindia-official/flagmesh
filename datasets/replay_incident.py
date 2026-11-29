"""Replay a real vendor outage into a running FlagMesh, update by update.

    python datasets/replay_incident.py --list openai
    python datasets/replay_incident.py openai --resource fireworks-ai          # latest major one
    python datasets/replay_incident.py anthropic --id <incident id> --gap 5

Each status-page update becomes a signed webhook signal (POST /api/v1/intake/webhook/{ws}):
investigating / identified / monitoring -> firing, resolved -> resolved. The vendor's impact sets
severity and health. Times are compressed to `--gap` seconds between updates; the original
timestamps are kept in the signal summary. The intake secret comes from --secret,
FLAGMESH_INTAKE_SECRET or .flagmesh/credentials.txt (quickstart). Standard library only.
"""

import argparse
import hashlib
import hmac
import json
import os
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = Path(__file__).parent / "vendor-incidents" / "incidents.jsonl"
SEVERITY = {"critical": "critical", "major": "high", "minor": "medium", "none": "low"}
HEALTH = {"critical": "unavailable", "major": "unavailable", "minor": "degraded", "none": "degraded"}


def load(vendor: str) -> list[dict]:
    rows = [json.loads(line) for line in DATA.read_text(encoding="utf-8").splitlines()]
    return [r for r in rows if r["vendor"] == vendor]


def secret_from_quickstart() -> str | None:
    creds = ROOT / ".flagmesh" / "credentials.txt"
    if creds.exists():
        for line in creds.read_text(encoding="utf-8").splitlines():
            if line.strip().startswith("intake_secret:"):
                return line.split(":", 1)[1].strip()
    return None


def send(api: str, ws: str, secret: str, body: dict) -> dict:
    raw = json.dumps(body).encode()
    ts = str(int(time.time()))
    mac = hmac.new(secret.encode(), f"{ts}.".encode() + raw, hashlib.sha256).hexdigest()
    req = urllib.request.Request(
        f"{api.rstrip('/')}/api/v1/intake/webhook/{ws}", data=raw, method="POST",
        headers={"Content-Type": "application/json", "X-FlagMesh-Timestamp": ts,
                 "X-FlagMesh-Signature": f"sha256={mac}"})
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            return json.load(resp)
    except urllib.error.HTTPError as exc:
        sys.exit(f"FlagMesh rejected the signal: HTTP {exc.code} {exc.read().decode()[:300]}")


def vendor_names() -> dict[str, str]:
    """Display names ("OpenAI", not "openai") for incident titles."""
    try:
        from fetch_vendor_incidents import NAMES  # same folder
    except ImportError:
        return {}
    return dict(NAMES)


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("vendor")
    p.add_argument("--list", action="store_true", help="list this vendor's incidents and exit")
    p.add_argument("--id", help="incident id (default: the latest major or critical one)")
    p.add_argument("--resource", help="FlagMesh resource key to report on (default: the vendor id)")
    p.add_argument("--api", default=os.environ.get("FLAGMESH_API", "http://localhost:8080"))
    p.add_argument("--workspace", default=os.environ.get("FLAGMESH_WORKSPACE", "demo"))
    p.add_argument("--secret", default=os.environ.get("FLAGMESH_INTAKE_SECRET"))
    p.add_argument("--gap", type=float, default=3.0, help="seconds between updates")
    p.add_argument("--dry-run", action="store_true", help="print the signals, send nothing")
    p.add_argument("--step", type=int, action="append",
                   help="send only this update (1-based); repeat for several, e.g. --step 1")
    a = p.parse_args()

    rows = load(a.vendor)
    if not rows:
        sys.exit(f"No incidents for {a.vendor!r}. Run fetch_vendor_incidents.py first.")
    if a.list:
        for r in sorted(rows, key=lambda r: r["started_at"] or "", reverse=True):
            print(f"{r['id']}  {(r['started_at'] or '')[:16]}  {r['impact']:8}  "
                  f"{r['duration_minutes'] or '-':>8} min  {r['name'][:70]}")
        return
    if a.id:
        inc = next((r for r in rows if r["id"] == a.id), None) or sys.exit(f"No incident {a.id}")
    else:
        major = [r for r in rows if r["impact"] in ("major", "critical") and r["updates"]]
        inc = max(major or rows, key=lambda r: r["started_at"] or "")
    resource = a.resource or a.vendor
    secret = a.secret or secret_from_quickstart()
    if not secret and not a.dry_run:
        sys.exit("No intake secret: pass --secret or set FLAGMESH_INTAKE_SECRET.")

    print(f"Replaying {a.vendor}: {inc['name']} ({inc['impact']}, "
          f"{inc['duration_minutes']} min real time) as resource '{resource}'\n{inc['url']}")
    names = vendor_names()
    steps = [i for i in range(len(inc["updates"])) if not a.step or i + 1 in a.step]
    for i, u in enumerate(inc["updates"]):
        if i not in steps:
            continue
        resolved = u["status"] in ("resolved", "postmortem")
        body = {
            "fingerprint": f"statuspage:{a.vendor}:{inc['id']}",
            "resource_key": resource,
            "status": "resolved" if resolved else "firing",
            "severity": SEVERITY.get(inc["impact"], "medium"),
            "health": "healthy" if resolved else HEALTH.get(inc["impact"], "degraded"),
            # First line becomes the incident title in FlagMesh; details follow.
            "summary": f"{names.get(a.vendor, a.vendor)}: {inc['name']}\n{u['status']} at {u['at'][:16]}Z on the "
                       f"vendor status page: {u['body']}"[:2000],
        }
        if inc["url"].startswith("http"):
            body["evidence_url"] = inc["url"]
        print(f"  {i + 1}/{len(inc['updates'])} {u['status']:13} -> {body['status']}")
        if not a.dry_run:
            result = send(a.api, a.workspace, secret, body)
            print(f"      incidents: {', '.join(result.get('incidents', [])) or '-'}")
            if i != steps[-1]:
                time.sleep(a.gap)


if __name__ == "__main__":
    main()
