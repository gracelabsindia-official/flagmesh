"""Vendor catalog: the services FlagMesh already watches, added to a workspace in one click.

Every entry is a vendor whose public status page or health feed the outage radar reads. Adding
one creates a service whose key is the vendor id, so the status watch opens an incident the
moment that vendor posts one: no webhook, no setup. Health starts unknown, as always.
Bulk import (pasted CSV or JSON) creates any other services the same way, each audited.
"""

import re

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.database.models import Resource
from app.domain.enums import Criticality, ResourceKind
from app.integrations import outage_feed, statuspage
from app.schemas.registry import ResourceIn
from app.services import registry
from app.services.audit import Actor

AI = {"openai", "anthropic", "cohere", "groq", "mistral", "perplexity", "fireworks-ai",
      "anyscale", "elevenlabs", "deepgram", "assemblyai"}
CLOUD = {"aws", "gcp", "azure", "heroku", "digitalocean", "vercel", "netlify", "render", "flyio",
         "cloudflare"}
DATA = {"supabase", "mongodb", "pinecone", "elastic", "planetscale", "upstash", "confluent"}
IDENTITY = {"clerk", "okta", "auth0"}
INFRA = {"github", "npm", "docker", "circleci", "hashicorp", "atlassian", "sentry", "postman",
         "launchdarkly", "statsig", "flagsmith"}
EXTRA = {"aws": ("AWS", "Cloud platform"), "gcp": ("Google Cloud", "Cloud platform"),
         "azure": ("Microsoft Azure", "Cloud platform"), "slack": ("Slack", "Team chat"),
         "heroku": ("Heroku", "App hosting")}
KEY = re.compile(r"^[a-z0-9][a-z0-9._-]{0,99}$")


def _kind(vid: str) -> ResourceKind:
    if vid in AI:
        return ResourceKind.AI_PROVIDER
    if vid in CLOUD:
        return ResourceKind.CLOUD_SERVICE
    if vid in DATA:
        return ResourceKind.DATABASE
    if vid in IDENTITY:
        return ResourceKind.IDENTITY_PROVIDER
    if vid in INFRA:
        return ResourceKind.INFRASTRUCTURE
    return ResourceKind.VENDOR_API


def _all() -> dict[str, tuple[str, str]]:
    out = {vid: (name, use) for vid, (_, name, use) in statuspage.VENDORS.items()}
    for vid, (_, name) in outage_feed.STATUSPAGES.items():
        out.setdefault(vid, (name, ""))
    out.update({k: v for k, v in EXTRA.items() if k not in out})
    return out


def listing(session: Session, ws_id: str) -> list[dict]:
    have = set(session.scalars(select(Resource.key).where(Resource.workspace_id == ws_id)))
    rows = []
    for vid, (name, use) in sorted(_all().items(), key=lambda kv: kv[1][0].lower()):
        added = any(vid == k or vid in k for k in have)
        rows.append({"id": vid, "name": name, "use": use, "kind": _kind(vid).value,
                     "added": added})
    return rows


def add(session: Session, ws_id: str, actor: Actor, vendor_ids: list[str],
        criticality: str) -> list[str]:
    cat = _all()
    have = set(session.scalars(select(Resource.key).where(Resource.workspace_id == ws_id)))
    made = []
    for vid in dict.fromkeys(vendor_ids):
        if vid not in cat or vid in have:
            continue
        name, _ = cat[vid]
        registry.create_resource(session, ws_id, ResourceIn(
            key=vid, name=name, kind=_kind(vid), criticality=Criticality(criticality),
            external_ref=f"status:{vid}"), actor)
        made.append(vid)
    return made


def bulk(session: Session, ws_id: str, actor: Actor, rows: list[dict]) -> dict:
    """Create services from pasted rows: key, name, kind (optional), criticality (optional)."""
    have = set(session.scalars(select(Resource.key).where(Resource.workspace_id == ws_id)))
    made, skipped = [], []
    kinds = {k.value for k in ResourceKind}
    crits = {c.value for c in Criticality}
    for r in rows[:200]:
        key = str(r.get("key") or "").strip().lower()
        name = str(r.get("name") or key).strip()[:200]
        if not KEY.match(key):
            skipped.append({"key": key, "why": "key must be lowercase letters, digits, . _ -"})
            continue
        if key in have:
            skipped.append({"key": key, "why": "already exists"})
            continue
        kind = str(r.get("kind") or "service").strip()
        crit = str(r.get("criticality") or "medium").strip()
        if kind not in kinds or crit not in crits:
            skipped.append({"key": key, "why": f"unknown kind or criticality ({kind}, {crit})"})
            continue
        registry.create_resource(session, ws_id, ResourceIn(
            key=key, name=name, kind=ResourceKind(kind), criticality=Criticality(crit),
            owner_team=(str(r.get("owner_team") or "").strip() or None)), actor)
        have.add(key)
        made.append(key)
    if not made and not skipped:
        raise AppError("Nothing to import.")
    return {"created": made, "skipped": skipped}
