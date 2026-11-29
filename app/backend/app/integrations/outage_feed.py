"""Live outage radar: real incidents from public sources, merged into one feed.

Every source below was checked on 2026-11-20 to answer without an account:

- Atlassian Statuspage ``/api/v2/incidents.json`` for the vendors in ``STATUSPAGES`` and
  ``statuspage.VENDORS``
- Google Cloud ``status.cloud.google.com/incidents.json``
- AWS Health ``health.aws.amazon.com/public/currentevents`` (JSON in UTF-16)
- Azure status RSS, Slack status API v2, Heroku status API v4
- IODA (Georgia Tech) internet outage events, detected from BGP and active probing
- Hacker News stories about outages, through the Algolia search API
- GDELT DOC 2.0 news articles about outages (rate-limited, so refreshed every 30 minutes)
- Cloudflare Radar outage annotations, only with FLAGMESH_CLOUDFLARE_RADAR_TOKEN (free)

Each source is fetched from the server with a timeout and cached for its own interval; stale
sources refresh in background threads, so a request waits a few seconds at most. A source that
fails is reported as failed with its error. Its items are never invented or shown as "OK".
"""

import html
import re
import threading
import time
from collections.abc import Callable
from concurrent.futures import Future, ThreadPoolExecutor, wait
from dataclasses import dataclass
from datetime import UTC, datetime
from email.utils import parsedate_to_datetime
from typing import Any

import httpx

from app.integrations.statuspage import VENDORS

# More Statuspage hosts: id -> (host, name). Each answered /api/v2/summary.json on 2026-11-20.
STATUSPAGES: dict[str, tuple[str, str]] = {
    "atlassian": ("status.atlassian.com", "Atlassian"),
    "circleci": ("status.circleci.com", "CircleCI"),
    "docker": ("www.dockerstatus.com", "Docker"),
    "hashicorp": ("status.hashicorp.com", "HashiCorp"),
    "netlify": ("www.netlifystatus.com", "Netlify"),
    "render": ("status.render.com", "Render"),
    "flyio": ("status.flyio.net", "Fly.io"),
    "planetscale": ("www.planetscalestatus.com", "PlanetScale"),
    "confluent": ("status.confluent.cloud", "Confluent Cloud"),
    "upstash": ("status.upstash.com", "Upstash"),
    "segment": ("status.segment.com", "Segment"),
    "mixpanel": ("www.mixpanelstatus.com", "Mixpanel"),
    "hubspot": ("status.hubspot.com", "HubSpot"),
    "mapbox": ("status.mapbox.com", "Mapbox"),
    "contentful": ("www.contentfulstatus.com", "Contentful"),
    "cloudinary": ("status.cloudinary.com", "Cloudinary"),
    "clerk": ("status.clerk.com", "Clerk"),
    "launchdarkly": ("status.launchdarkly.com", "LaunchDarkly"),
    "statsig": ("status.statsig.com", "Statsig"),
    "zapier": ("status.zapier.com", "Zapier"),
    "postman": ("status.postman.com", "Postman"),
    "figma": ("status.figma.com", "Figma"),
    "notion": ("www.notion-status.com", "Notion"),
    "asana": ("status.asana.com", "Asana"),
    "miro": ("status.miro.com", "Miro"),
    "canva": ("www.canvastatus.com", "Canva"),
    "dropbox": ("status.dropbox.com", "Dropbox"),
    "zoom": ("www.zoomstatus.com", "Zoom"),
    "shopify": ("www.shopifystatus.com", "Shopify"),
    "square": ("www.issquareup.com", "Square"),
    "reddit": ("www.redditstatus.com", "Reddit"),
    "twitch": ("status.twitch.com", "Twitch"),
    "vimeo": ("www.vimeostatus.com", "Vimeo"),
    "groq": ("groqstatus.com", "Groq"),
    "mistral": ("status.mistral.ai", "Mistral AI"),
    "perplexity": ("status.perplexity.com", "Perplexity"),
    "fireworks-ai": ("status.fireworks.ai", "Fireworks AI"),
    "anyscale": ("status.anyscale.com", "Anyscale"),
    "elevenlabs": ("status.elevenlabs.io", "ElevenLabs"),
    "deepgram": ("status.deepgram.com", "Deepgram"),
    "assemblyai": ("status.assemblyai.com", "AssemblyAI"),
}
WINDOW_S = 72 * 3600  # resolved items older than this drop off; ongoing ones always stay
MAX_ITEMS = 150
UA = {"User-Agent": "FlagMesh outage radar"}
DONE = ("resolved", "postmortem", "completed")

Item = dict[str, Any]


@dataclass(frozen=True)
class Source:
    id: str
    name: str
    kind: str  # vendor | cloud | internet | news
    url: str | Callable[[], str]
    parse: Callable[["Source", Any], list[Item]]
    ttl: float = 180.0
    fmt: str = "json"  # json | json16 | text
    home: str = ""
    needs_setting: str | None = None  # skipped, saying why, while this setting is empty

    def target(self) -> str:
        return self.url() if callable(self.url) else self.url


Fetch = Callable[[Source], Any]


def _iso(v: Any) -> str | None:
    """Any timestamp (ISO, epoch seconds, RFC 822, GDELT's 20261120T081500Z) as ISO UTC."""
    if v in (None, ""):
        return None
    try:
        if isinstance(v, (int, float)) or (isinstance(v, str) and v.isdigit()):
            return datetime.fromtimestamp(float(v), UTC).isoformat()
        if isinstance(v, str) and len(v) == 16 and v[8] == "T" and v.endswith("Z"):
            return datetime.strptime(v, "%Y%m%dT%H%M%SZ").replace(tzinfo=UTC).isoformat()
        if isinstance(v, str) and "," in v[:5]:
            return parsedate_to_datetime(v).astimezone(UTC).isoformat()
        return datetime.fromisoformat(str(v).replace("Z", "+00:00")).astimezone(UTC).isoformat()
    except (ValueError, TypeError, OverflowError):
        return None


def _item(src: Source, key: str, **f: Any) -> Item:
    out = {"id": f"{src.id}:{key}", "source": src.id, "source_name": src.name,
           "kind": src.kind, "vendor": src.name, "vendor_id": src.id, "impact": None,
           "status": None, "ongoing": False, "started_at": None, "updated_at": None,
           "url": src.home, "detail": ""}
    out.update(f)
    out["updated_at"] = out["updated_at"] or out["started_at"]
    out["detail"] = (out["detail"] or "")[:500]
    return out


def _statuspage(src: Source, d: Any) -> list[Item]:
    out = []
    for i in (d or {}).get("incidents", []):
        latest = (i.get("incident_updates") or [{}])[0]
        out.append(_item(
            src, str(i.get("id")), title=i.get("name") or "Incident", impact=i.get("impact"),
            status=i.get("status"), ongoing=i.get("status") not in DONE,
            started_at=_iso(i.get("started_at") or i.get("created_at")),
            updated_at=_iso(i.get("updated_at")), detail=latest.get("body") or "",
            url=i.get("shortlink") or f"{src.home}/incidents/{i.get('id')}",
            components=[c.get("name") for c in i.get("components") or [] if c.get("name")][:12]))
    return out


_GCP_SEV = {"high": "critical", "medium": "major", "low": "minor"}


def _gcp(src: Source, d: Any) -> list[Item]:
    out = []
    for i in (d or [])[:30]:
        recent = i.get("most_recent_update") or {}
        products = ", ".join(p.get("title", "") for p in i.get("affected_products") or [])
        out.append(_item(
            src, str(i.get("id")), title=(i.get("external_desc") or "Incident")[:200],
            impact=_GCP_SEV.get(i.get("severity") or ""),
            status=recent.get("status") or ("resolved" if i.get("end") else "ongoing"),
            ongoing=not i.get("end"), started_at=_iso(i.get("begin")),
            updated_at=_iso(i.get("modified") or recent.get("when")),
            detail=(f"{products[:120]}. " if products else "") + (recent.get("text") or ""),
            url=f"https://status.cloud.google.com/{i.get('uri', '')}"))
    return out


def _aws(src: Source, d: Any) -> list[Item]:
    out = []
    for e in d or []:
        log = e.get("event_log") or []
        last = max(log, key=lambda x: int(x.get("timestamp") or 0)) if log else {}
        what = f"{e.get('service_name')} in {e.get('region_name')}"
        out.append(_item(
            src, str(e.get("arn") or e.get("date")), title=f"{e.get('summary') or 'Event'}: {what}",
            impact={"3": "major", "2": "minor"}.get(str(e.get("status"))), status="ongoing",
            ongoing=True, started_at=_iso(e.get("date")), updated_at=_iso(last.get("timestamp")),
            detail=last.get("message") or ""))
    return out


def _tag(block: str, name: str) -> str:
    m = re.search(rf"<{name}[^>]*>(.*?)</{name}>", block, re.S)
    raw = (m.group(1) if m else "").replace("<![CDATA[", "").replace("]]>", "")
    return html.unescape(re.sub(r"<[^>]+>", " ", raw)).strip()


def _rss(src: Source, text: Any) -> list[Item]:
    """RSS items read with a small pattern reader: no XML parser touches remote input."""
    out = []
    for block in re.findall(r"<item>(.*?)</item>", str(text or ""), re.S)[:20]:
        title = _tag(block, "title") or "Incident"
        out.append(_item(src, _tag(block, "guid") or title, title=title, status="ongoing",
                         ongoing=True, started_at=_iso(_tag(block, "pubDate")),
                         url=_tag(block, "link") or src.home, detail=_tag(block, "description")))
    return out


def _slack(src: Source, d: Any) -> list[Item]:
    return [_item(src, str(i.get("id")), title=i.get("title") or "Incident",
                  status=i.get("status"), ongoing=i.get("status") != "resolved",
                  impact={"outage": "major", "incident": "minor"}.get(i.get("type") or ""),
                  started_at=_iso(i.get("date_created")), updated_at=_iso(i.get("date_updated")),
                  url=i.get("url") or src.home, detail=", ".join(i.get("services") or []))
            for i in (d or {}).get("active_incidents", [])]


def _heroku(src: Source, d: Any) -> list[Item]:
    return [_item(src, str(i.get("id")), title=i.get("title") or "Incident", status="ongoing",
                  ongoing=True, started_at=_iso(i.get("created_at")),
                  updated_at=_iso(i.get("updated_at")), url=i.get("full_url") or src.home)
            for i in (d or {}).get("incidents", [])]


def _ioda_url() -> str:
    now = int(time.time())
    return ("https://api.ioda.inetintel.cc.gatech.edu/v2/outages/events"
            f"?from={now - 2 * 86400}&until={now}&limit=60")


_IODA_PAGE = {"country": "country", "region": "region", "asn": "asn", "geoasn": "asn"}


def _ioda(src: Source, d: Any) -> list[Item]:
    events = sorted((d or {}).get("data") or [], key=lambda e: -(e.get("score") or 0))
    out: list[Item] = []
    seen: set[str] = set()
    for e in events:
        name = str(e.get("location_name") or e.get("location")).replace(" -- ", ", ")
        if name in seen:
            continue
        seen.add(name)
        kind, _, code = str(e.get("location", "")).partition("/")
        start, dur = int(e.get("start") or 0), int(e.get("duration") or 0)
        page = f"{_IODA_PAGE.get(kind, 'country')}/{code.split('-')[0]}"
        score = round(e.get("score") or 0)
        out.append(_item(
            src, f"{e.get('location')}:{start}", vendor="Internet", vendor_id="internet",
            title=f"Internet outage: {name}", status="detected",
            ongoing=start + dur >= time.time() - 600, started_at=_iso(start),
            detail=f"Detected from {e.get('datasource')} data, outage score {score:,}.",
            url=f"https://ioda.inetintel.cc.gatech.edu/{page}"))
        if len(out) >= 12:
            break
    return out


_NEWSWORTHY = re.compile(r"\b(outages?|down|downtime|disruptions?|incidents?|post-?mortems?|"
                         r"degraded|offline|blackout|went dark)\b", re.I)


def _hn(src: Source, d: Any) -> list[Item]:
    out = []
    for h in (d or {}).get("hits", []):
        if (h.get("points") or 0) < 2 or not _NEWSWORTHY.search(h.get("title") or ""):
            continue
        hn = f"https://news.ycombinator.com/item?id={h.get('objectID')}"
        pts, com = int(h.get("points") or 0), int(h.get("num_comments") or 0)
        talk = (f"Discussed on Hacker News: {pts} point{'s' * (pts != 1)}, "
                f"{com} comment{'s' * (com != 1)}.")
        out.append(_item(src, str(h.get("objectID")), vendor="Hacker News", title=h["title"],
                         started_at=_iso(h.get("created_at")), url=h.get("url") or hn,
                         detail=talk))
    return out[:15]


def _gdelt(src: Source, d: Any) -> list[Item]:
    return [_item(src, a.get("url", ""), vendor=a.get("domain") or "News",
                  title=a.get("title") or "Article", started_at=_iso(a.get("seendate")),
                  url=a.get("url") or src.home,
                  detail=f"{a.get('domain')}, {a.get('sourcecountry') or 'unknown country'}")
            for a in (d or {}).get("articles", [])[:15]]


def _radar(src: Source, d: Any) -> list[Item]:
    out = []
    for a in ((d or {}).get("result") or {}).get("annotations", []):
        o = a.get("outage") or {}
        where = ", ".join(x.get("name", "") for x in a.get("locationsDetails") or []) \
            or ", ".join(a.get("locations") or [])
        title = f"{o.get('outageType') or 'Internet'} outage" + (f" in {where}" if where else "")
        out.append(_item(src, str(a.get("id")), vendor="Internet", title=title,
                         status="resolved" if a.get("endDate") else "ongoing",
                         ongoing=not a.get("endDate"), started_at=_iso(a.get("startDate")),
                         updated_at=_iso(a.get("endDate")),
                         detail=a.get("description") or o.get("outageCause") or "",
                         url=a.get("linkedUrl") or src.home))
    return out


def _sp(vid: str, host: str, name: str) -> Source:
    return Source(vid, name, "vendor", f"https://{host}/api/v2/incidents.json", _statuspage,
                  home=f"https://{host}")


_GDELT = ("https://api.gdeltproject.org/api/v2/doc/doc?query=%22outage%22%20(cloud%20OR%20"
          "internet%20OR%20app%20OR%20website%20OR%20service)%20sourcelang:english"
          "&mode=artlist&format=json&maxrecords=25&sort=datedesc&timespan=1d")

SOURCES: list[Source] = [
    *[_sp(vid, host, name) for vid, (host, name, _use) in VENDORS.items()],
    *[_sp(vid, host, name) for vid, (host, name) in STATUSPAGES.items()],
    Source("gcp", "Google Cloud", "cloud", "https://status.cloud.google.com/incidents.json", _gcp,
           home="https://status.cloud.google.com"),
    Source("aws", "AWS", "cloud", "https://health.aws.amazon.com/public/currentevents", _aws,
           fmt="json16", home="https://health.aws.amazon.com/health/status"),
    Source("azure", "Microsoft Azure", "cloud",
           "https://rssfeed.azure.status.microsoft/en-us/status/feed/", _rss, fmt="text",
           home="https://azure.status.microsoft/en-us/status"),
    Source("slack", "Slack", "vendor", "https://slack-status.com/api/v2.0.0/current", _slack,
           home="https://slack-status.com"),
    Source("heroku", "Heroku", "cloud", "https://status.heroku.com/api/v4/current-status",
           _heroku, home="https://status.heroku.com"),
    Source("ioda", "IODA internet outages", "internet", _ioda_url, _ioda, ttl=600.0,
           home="https://ioda.inetintel.cc.gatech.edu"),
    Source("cloudflare-radar", "Cloudflare Radar", "internet",
           "https://api.cloudflare.com/client/v4/radar/annotations/outages?limit=20&dateRange=7d",
           _radar, ttl=600.0, home="https://radar.cloudflare.com/outage-center",
           needs_setting="cloudflare_radar_token"),
    Source("hn", "Hacker News", "news",
           "https://hn.algolia.com/api/v1/search_by_date?query=outage&tags=story&hitsPerPage=40",
           _hn, ttl=300.0, home="https://news.ycombinator.com"),
    Source("gdelt", "GDELT news", "news", _GDELT, _gdelt, ttl=1800.0,
           home="https://www.gdeltproject.org"),
]

_state: dict[str, dict[str, Any]] = {}
_lock = threading.Lock()
_pool = ThreadPoolExecutor(max_workers=16, thread_name_prefix="outage-radar")


def _setting(src: Source) -> str | None:
    if not src.needs_setting:
        return None
    from app.core.config import get_settings
    v = getattr(get_settings(), src.needs_setting, None)
    return v.get_secret_value() if v else None


def http_fetch(src: Source) -> Any:
    headers = dict(UA)
    if key := _setting(src):
        headers["Authorization"] = f"Bearer {key}"
    timeout = 20.0 if src.kind in ("internet", "news") else 8.0
    with httpx.Client(timeout=timeout, follow_redirects=True, headers=headers) as c:
        r = c.get(src.target())
        r.raise_for_status()
        if src.fmt == "text":
            return r.text
        if src.fmt == "json16":
            return httpx.Response(200, content=r.content.decode("utf-16").encode()).json()
        return r.json()


def _refresh(src: Source, fetch: Fetch) -> None:
    try:
        result = {"ok": True, "error": None, "items": src.parse(src, fetch(src))}
    except Exception as exc:  # noqa: BLE001 - every failure is reported, never hidden
        why = (f"HTTP {exc.response.status_code}" if isinstance(exc, httpx.HTTPStatusError)
               else exc.__class__.__name__)
        result = {"ok": False, "error": f"Did not answer ({why})", "items": []}
    with _lock:
        _state[src.id] = {**result, "checked_at": time.time(), "busy": False}


def _blank() -> dict[str, Any]:
    return {"ok": None, "error": None, "items": [], "checked_at": None, "busy": False}


def snapshot(fetch: Fetch | None = None, wait_s: float = 6.0, now: float | None = None) -> dict:
    """The merged feed. Starts refreshes for stale sources and waits up to ``wait_s``."""
    live = fetch is None
    fetch = fetch or http_fetch
    now = now or time.time()
    started: list[Future] = []
    with _lock:
        for src in SOURCES:
            st = _state.setdefault(src.id, _blank())
            if live and src.needs_setting and not _setting(src):
                need = f"FLAGMESH_{src.needs_setting.upper()}"
                st.update(ok=None, error=f"Needs a free API token ({need})")
                continue
            stale = st["checked_at"] is None or now - st["checked_at"] >= src.ttl
            if stale and not st["busy"]:
                st["busy"] = True
                started.append(_pool.submit(_refresh, src, fetch))
    if started:
        wait(started, timeout=wait_s)
    with _lock:
        state = {k: dict(v) for k, v in _state.items()}
    items: list[Item] = []
    sources = []
    for src in SOURCES:
        st = state.get(src.id) or _blank()
        checked = st.get("checked_at")
        sources.append({"id": src.id, "name": src.name, "kind": src.kind, "home": src.home,
                        "ok": st["ok"], "error": st["error"], "items": len(st["items"]),
                        "checked_at": _iso(checked) if checked else None,
                        "every_s": int(src.ttl)})
        for it in st["items"]:
            when = it.get("updated_at") or it.get("started_at")
            ts = datetime.fromisoformat(when).timestamp() if when else 0
            if it["ongoing"] or now - ts <= WINDOW_S:
                items.append(it)
    items.sort(key=lambda i: i.get("updated_at") or i.get("started_at") or "", reverse=True)
    return {"generated_at": _iso(now), "items": items[:MAX_ITEMS], "sources": sources}


def reset() -> None:
    """For tests: forget every cached source."""
    with _lock:
        _state.clear()
