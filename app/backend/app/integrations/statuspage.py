"""Live public status of the vendors teams most often depend on (Atlassian Statuspage API).

Every vendor here publishes ``/api/v2/summary.json`` (current state) and
``/api/v2/incidents.json`` (last 50 incidents) without authentication. Results are cached in
memory (summary 60 s, incidents 15 min) so a busy page does not hammer anyone. A vendor that
does not answer is ``unknown``, never "operational".

Same vendor list as ``datasets/fetch_vendor_incidents.py``.
"""

import threading
import time
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from statistics import median
from typing import Any

import httpx

VENDORS: dict[str, tuple[str, str, str]] = {
    "openai": ("status.openai.com", "OpenAI", "LLM API"),
    "anthropic": ("status.anthropic.com", "Anthropic", "LLM API"),
    "cohere": ("status.cohere.com", "Cohere", "LLM and embeddings API"),
    "pinecone": ("status.pinecone.io", "Pinecone", "Vector database"),
    "plaid": ("status.plaid.com", "Plaid", "Bank and payments data"),
    "twilio": ("status.twilio.com", "Twilio", "SMS and voice"),
    "mailgun": ("status.mailgun.com", "Mailgun", "Transactional email"),
    "cloudflare": ("www.cloudflarestatus.com", "Cloudflare", "CDN, DNS and edge"),
    "vercel": ("www.vercel-status.com", "Vercel", "Hosting and edge functions"),
    "digitalocean": ("status.digitalocean.com", "DigitalOcean", "Cloud infrastructure"),
    "supabase": ("status.supabase.com", "Supabase", "Hosted Postgres and auth"),
    "mongodb": ("status.mongodb.com", "MongoDB Atlas", "Hosted MongoDB"),
    "elastic": ("status.elastic.co", "Elastic Cloud", "Hosted search"),
    "github": ("www.githubstatus.com", "GitHub", "Code hosting and CI"),
    "npm": ("status.npmjs.org", "npm", "Package registry"),
    "sentry": ("status.sentry.io", "Sentry", "Error monitoring"),
    "discord": ("discordstatus.com", "Discord", "Chat and community API"),
    "flagsmith": ("status.flagsmith.com", "Flagsmith Cloud", "Feature flags"),
}
_TTL = {"summary": 60.0, "incidents": 900.0}
_cache: dict[tuple[str, str], tuple[float, Any]] = {}
_lock = threading.Lock()
Fetch = Callable[[str], Any]


def _http_get(url: str) -> Any:
    with httpx.Client(timeout=6.0, follow_redirects=True,
                      headers={"User-Agent": "FlagMesh status check"}) as c:
        r = c.get(url)
        r.raise_for_status()
        return r.json()


def _cached(kind: str, vendor: str, fetch: Fetch) -> tuple[Any, float | None]:
    key = (kind, vendor)
    now = time.time()
    with _lock:
        hit = _cache.get(key)
        if hit and now - hit[0] < _TTL[kind]:
            return hit[1], hit[0]
    data = fetch(f"https://{VENDORS[vendor][0]}/api/v2/{kind}.json")
    with _lock:
        _cache[key] = (now, data)
    return data, now


def _ts(v: str | None) -> datetime | None:
    try:
        return datetime.fromisoformat(v.replace("Z", "+00:00")) if v else None
    except ValueError:
        return None


def _summary(vendor: str, fetch: Fetch) -> dict[str, Any]:
    host, name, use = VENDORS[vendor]
    base = {"id": vendor, "name": name, "use": use, "page": f"https://{host}"}
    try:
        data, at = _cached("summary", vendor, fetch)
    except (httpx.HTTPError, ValueError) as exc:
        return {**base, "indicator": "unknown", "description": "Status page did not answer",
                "error": exc.__class__.__name__, "degraded": [], "incidents": [],
                "fetched_at": None}
    status = data.get("status") or {}
    degraded = [{"name": c.get("name"), "status": c.get("status")}
                for c in data.get("components") or []
                if c.get("status") not in (None, "operational") and not c.get("group")]
    incidents = [{"name": i.get("name"), "impact": i.get("impact"), "status": i.get("status"),
                  "started_at": i.get("started_at") or i.get("created_at"),
                  "url": i.get("shortlink")} for i in data.get("incidents") or []]
    return {**base, "indicator": status.get("indicator") or "unknown",
            "description": status.get("description") or "", "degraded": degraded[:8],
            "incidents": incidents[:5], "error": None,
            "fetched_at": datetime.fromtimestamp(at).astimezone().isoformat() if at else None}


def summaries(fetch: Fetch | None = None) -> list[dict[str, Any]]:
    fetch = fetch or _http_get
    with ThreadPoolExecutor(max_workers=8) as pool:
        return list(pool.map(lambda v: _summary(v, fetch), VENDORS))


def _resolution(vendor: str, fetch: Fetch) -> dict[str, Any]:
    host, name, _ = VENDORS[vendor]
    try:
        data, _at = _cached("incidents", vendor, fetch)
    except (httpx.HTTPError, ValueError):
        return {"id": vendor, "name": name, "n": 0, "median_minutes": None,
                "within_hour": None, "error": "Status page did not answer"}
    minutes = []
    for inc in data.get("incidents") or []:
        start = _ts(inc.get("started_at") or inc.get("created_at"))
        end = _ts(inc.get("resolved_at"))
        if start and end and end > start:
            minutes.append((end - start).total_seconds() / 60)
    if not minutes:
        return {"id": vendor, "name": name, "n": 0, "median_minutes": None,
                "within_hour": None, "error": None}
    return {"id": vendor, "name": name, "n": len(minutes),
            "median_minutes": round(median(minutes), 1),
            "within_hour": round(sum(m <= 60 for m in minutes) / len(minutes), 3),
            "error": None, "minutes": minutes}


def resolution_benchmark(fetch: Fetch | None = None) -> dict[str, Any]:
    """Median time to resolve each vendor's last (up to) 50 public incidents, fetched live."""
    fetch = fetch or _http_get
    with ThreadPoolExecutor(max_workers=8) as pool:
        rows = list(pool.map(lambda v: _resolution(v, fetch), VENDORS))
    pooled = [m for r in rows for m in r.pop("minutes", [])]
    return {"vendors": sorted(rows, key=lambda r: (r["median_minutes"] is None,
                                                   r["median_minutes"] or 0)),
            "pooled_n": len(pooled),
            "pooled_median_minutes": round(median(pooled), 1) if pooled else None,
            "pooled_within_hour": (round(sum(m <= 60 for m in pooled) / len(pooled), 3)
                                   if pooled else None)}
