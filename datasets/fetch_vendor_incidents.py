"""Fetch real incident histories from vendors' public status pages (Atlassian Statuspage API).

    python datasets/fetch_vendor_incidents.py          # refresh every vendor
    python datasets/fetch_vendor_incidents.py openai   # one vendor

Each page's public `/api/v2/incidents.json` returns its most recent incidents (usually 50). Rows
are merged by incident id into `vendor-incidents/incidents.jsonl`, so re-running keeps older
incidents and adds new ones: the dataset grows over time. Standard library only.
"""

import csv
import json
import sys
import urllib.request
from datetime import UTC, datetime
from pathlib import Path
from statistics import median

HERE = Path(__file__).parent / "vendor-incidents"
SITE = Path(__file__).resolve().parent.parent / "website" / "src" / "data" / "outages.json"

# vendor id -> (status page host, FlagMesh resource kind, what apps use it for)
VENDORS: dict[str, tuple[str, str, str]] = {
    "openai": ("status.openai.com", "ai_provider", "LLM API"),
    "anthropic": ("status.anthropic.com", "ai_provider", "LLM API"),
    "cohere": ("status.cohere.com", "ai_provider", "LLM and embeddings API"),
    "pinecone": ("status.pinecone.io", "database", "Vector database"),
    "plaid": ("status.plaid.com", "vendor_api", "Bank and payments data"),
    "twilio": ("status.twilio.com", "vendor_api", "SMS and voice"),
    "mailgun": ("status.mailgun.com", "vendor_api", "Transactional email"),
    "cloudflare": ("www.cloudflarestatus.com", "cloud_service", "CDN, DNS and edge"),
    "vercel": ("www.vercel-status.com", "cloud_service", "Hosting and edge functions"),
    "digitalocean": ("status.digitalocean.com", "cloud_service", "Cloud infrastructure"),
    "supabase": ("status.supabase.com", "database", "Hosted Postgres and auth"),
    "mongodb": ("status.mongodb.com", "database", "Hosted MongoDB (Atlas)"),
    "elastic": ("status.elastic.co", "cloud_service", "Hosted search"),
    "github": ("www.githubstatus.com", "service", "Code hosting and CI"),
    "npm": ("status.npmjs.org", "service", "Package registry"),
    "sentry": ("status.sentry.io", "service", "Error monitoring"),
    "discord": ("discordstatus.com", "vendor_api", "Chat and community API"),
    "flagsmith": ("status.flagsmith.com", "service", "Feature flags (Flagsmith Cloud)"),
}


def _ts(value: str | None) -> datetime | None:
    return datetime.fromisoformat(value.replace("Z", "+00:00")) if value else None


def normalise(vendor: str, inc: dict) -> dict:
    created, resolved = _ts(inc.get("created_at")), _ts(inc.get("resolved_at"))
    started = _ts(inc.get("started_at")) or created
    updates = sorted(inc.get("incident_updates") or [], key=lambda u: u["created_at"])
    return {
        "vendor": vendor,
        "id": inc["id"],
        "name": inc.get("name", ""),
        "impact": inc.get("impact", "none"),  # none | minor | major | critical (vendor-assigned)
        "status": inc.get("status", ""),
        "started_at": started.isoformat() if started else None,
        "created_at": created.isoformat() if created else None,
        "resolved_at": resolved.isoformat() if resolved else None,
        "duration_minutes": round((resolved - started).total_seconds() / 60, 1)
        if resolved and started else None,
        "components": sorted({c["name"] for c in inc.get("components") or []}),
        "url": inc.get("shortlink") or "",
        "updates": [{"status": u.get("status"), "at": u.get("created_at"),
                     "body": (u.get("body") or "")[:1000]} for u in updates],
    }


def fetch(vendor: str) -> list[dict]:
    host = VENDORS[vendor][0]
    req = urllib.request.Request(f"https://{host}/api/v2/incidents.json",
                                 headers={"User-Agent": "flagmesh-datasets/0.1"})
    with urllib.request.urlopen(req, timeout=30) as resp:
        data = json.load(resp)
    return [normalise(vendor, i) for i in data.get("incidents", [])]


def main(selected: list[str]) -> None:
    HERE.mkdir(parents=True, exist_ok=True)
    path = HERE / "incidents.jsonl"
    rows: dict[str, dict] = {}
    if path.exists():
        for line in path.read_text(encoding="utf-8").splitlines():
            row = json.loads(line)
            rows[f"{row['vendor']}:{row['id']}"] = row
    sources = json.loads((HERE / "sources.json").read_text()) if (HERE / "sources.json").exists() else {}
    for vendor in selected or list(VENDORS):
        try:
            got = fetch(vendor)
        except Exception as exc:  # one vendor failing must not stop the rest
            print(f"{vendor:13} failed: {exc}")
            continue
        for row in got:
            rows[f"{vendor}:{row['id']}"] = row
        host, kind, use = VENDORS[vendor]
        sources[vendor] = {"url": f"https://{host}/api/v2/incidents.json", "kind": kind, "use": use,
                           "fetched_at": datetime.now(UTC).isoformat(timespec="seconds")}
        print(f"{vendor:13} {len(got):3} incidents")
    ordered = sorted(rows.values(), key=lambda r: (r["vendor"], r["started_at"] or ""))
    path.write_text("".join(json.dumps(r, ensure_ascii=False) + "\n" for r in ordered),
                    encoding="utf-8")
    (HERE / "sources.json").write_text(json.dumps(sources, indent=2, sort_keys=True) + "\n")
    write_summary(ordered)
    write_site_data(ordered, sources)
    print(f"{len(ordered)} incidents in {path}")


def write_summary(rows: list[dict]) -> None:
    with open(HERE / "summary.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["vendor", "kind", "incidents", "major_or_critical", "first", "last",
                    "median_minutes", "p90_minutes", "longest_minutes"])
        for vendor in sorted({r["vendor"] for r in rows}):
            mine = [r for r in rows if r["vendor"] == vendor]
            mins = sorted(r["duration_minutes"] for r in mine if r["duration_minutes"] is not None)
            p90 = mins[min(len(mins) - 1, int(len(mins) * 0.9))] if mins else ""
            w.writerow([vendor, VENDORS.get(vendor, ("", "", ""))[1], len(mine),
                        sum(r["impact"] in ("major", "critical") for r in mine),
                        min(r["started_at"] for r in mine)[:10], max(r["started_at"] for r in mine)[:10],
                        round(median(mins), 1) if mins else "", p90, mins[-1] if mins else ""])


NAMES = {"openai": "OpenAI", "anthropic": "Anthropic", "cohere": "Cohere", "pinecone": "Pinecone",
         "plaid": "Plaid", "twilio": "Twilio", "mailgun": "Mailgun", "cloudflare": "Cloudflare",
         "vercel": "Vercel", "digitalocean": "DigitalOcean", "supabase": "Supabase",
         "mongodb": "MongoDB Atlas", "elastic": "Elastic Cloud", "github": "GitHub", "npm": "npm",
         "sentry": "Sentry", "discord": "Discord", "flagsmith": "Flagsmith Cloud"}


def write_site_data(rows: list[dict], sources: dict) -> None:
    """Small summary the website renders at build time, so its numbers match this snapshot."""
    mins = sorted(r["duration_minutes"] for r in rows if r["duration_minutes"] is not None)
    vendors = []
    for vendor in sorted({r["vendor"] for r in rows}):
        mine = [r for r in rows if r["vendor"] == vendor]
        d = sorted(r["duration_minutes"] for r in mine if r["duration_minutes"] is not None)
        vendors.append({"id": vendor, "name": NAMES.get(vendor, vendor), "use": VENDORS.get(vendor, ("", "", ""))[2],
                        "incidents": len(mine), "major": sum(r["impact"] in ("major", "critical") for r in mine),
                        "median_minutes": round(median(d)) if d else None})
    major = sorted((r for r in rows if r["impact"] in ("major", "critical") and r["duration_minutes"]),
                   key=lambda r: r["started_at"], reverse=True)[:6]
    fetched = max((v.get("fetched_at", "") for v in sources.values()), default="")
    data = {
        "fetched_at": fetched[:10], "incidents": len(rows), "vendors": len(vendors),
        "updates": sum(len(r["updates"]) for r in rows),
        "major": sum(r["impact"] in ("major", "critical") for r in rows),
        "median_minutes": round(median(mins)) if mins else None,
        "over_hour_pct": round(100 * sum(m > 60 for m in mins) / len(mins)) if mins else None,
        "vendor_stats": vendors,
        "recent_major": [{"vendor": NAMES.get(r["vendor"], r["vendor"]), "name": r["name"],
                          "date": r["started_at"][:10], "minutes": round(r["duration_minutes"]),
                          "impact": r["impact"], "url": r["url"]} for r in major],
    }
    SITE.parent.mkdir(parents=True, exist_ok=True)
    SITE.write_text(json.dumps(data, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")


if __name__ == "__main__":
    unknown = [v for v in sys.argv[1:] if v not in VENDORS]
    if unknown:
        sys.exit(f"Unknown vendor(s): {', '.join(unknown)}. Known: {', '.join(VENDORS)}")
    main(sys.argv[1:])
