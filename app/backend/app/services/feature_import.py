"""Bring an org's features and services in from where it already keeps them.

How organisations keep this today (and what FlagMesh reads):
- Service catalogs (Backstage, Port, OpsLevel, Cortex): a ``catalog-info.yaml`` per repo with
  ``Component`` entities (user-facing software; ``spec.type`` website, service...), ``Resource``
  and ``API`` entities (what components use), an owner group, a lifecycle and ``dependsOn``.
  Components become features; Resources and APIs become services; ``dependsOn`` becomes the
  dependency map. A tier label (``tier: 1`` or ``tier: critical``) sets criticality, and a
  ``flagsmith.com/flag`` annotation links the feature to its flag.
- Feature flag platforms: each Flagsmith flag usually *is* a feature. The UI lists flags not
  yet linked and sends them here as rows.
- Spreadsheets and CMDB exports: CSV or JSON rows.

Every row is created through the registry service, so each one is audited. Unknown dependencies
are reported back, never invented.
"""

import re

import yaml
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.database.models import Feature, Resource
from app.domain.enums import Confidence, Criticality, ResourceKind, SourceKind
from app.schemas.registry import EdgeIn, FeatureIn, ResourceIn
from app.services import registry
from app.services.audit import Actor

KEY = re.compile(r"^[a-z0-9][a-z0-9._-]{0,99}$")
CRITS = {c.value for c in Criticality}
TIERS = {"0": "critical", "1": "critical", "2": "high", "3": "medium", "4": "low",
         "tier-0": "critical", "tier-1": "critical", "tier-2": "high", "tier-3": "medium",
         "tier1": "critical", "tier2": "high", "tier3": "medium"}
RESOURCE_TYPES = {"database": "database", "s3-bucket": "cloud_service", "bucket": "cloud_service",
                  "queue": "infrastructure", "cache": "database", "cluster": "infrastructure"}
MAX_ROWS = 200
MAX_YAML = 200_000


def _key(v: object) -> str:
    return re.sub(r"[^a-z0-9._-]+", "-", str(v or "").strip().lower()).strip("-._")[:100]


def _crit(v: object, default: str = "medium") -> str:
    s = str(v or "").strip().lower()
    return s if s in CRITS else TIERS.get(s, default)


def _list(v: object) -> list[str]:
    if isinstance(v, list):
        return [str(x).strip() for x in v if str(x).strip()]
    return [x.strip() for x in re.split(r"[;|]", str(v or "")) if x.strip()]


def _ref(ref: str) -> str:
    """Backstage entity ref ``resource:default/orders-db`` -> ``orders-db``."""
    return _key(ref.split(":", 1)[-1].split("/")[-1])


def parse_backstage(text: str) -> dict:
    """Read Backstage catalog YAML (one or many documents) into feature and service rows."""
    if len(text) > MAX_YAML:
        raise AppError("That catalog is too large; split it into smaller files.")
    try:
        docs = [d for d in yaml.safe_load_all(text) if isinstance(d, dict)]
    except yaml.YAMLError as exc:
        raise AppError(f"That is not valid YAML: {str(exc).splitlines()[0]}") from exc
    features, services, ignored = [], [], 0
    for d in docs[:MAX_ROWS * 2]:
        kind = str(d.get("kind") or "")
        meta = d.get("metadata") or {}
        spec = d.get("spec") or {}
        if not isinstance(meta, dict) or not isinstance(spec, dict) or not meta.get("name"):
            ignored += 1
            continue
        labels = meta.get("labels") or {}
        notes = meta.get("annotations") or {}
        tier = labels.get("tier") or notes.get("flagmesh.dev/criticality") or spec.get("tier")
        base = {"key": _key(meta["name"]), "name": str(meta.get("title") or meta["name"])[:200],
                "owner_team": _ref(str(spec["owner"])) if spec.get("owner") else None,
                "criticality": _crit(tier, "high" if spec.get("lifecycle") == "production"
                                     else "medium")}
        if kind == "Component":
            deps = [_ref(r) for r in _list(spec.get("dependsOn")) + _list(spec.get("consumesApis"))]
            features.append({**base, "flag": notes.get("flagsmith.com/flag"),
                             "lifecycle": spec.get("lifecycle"), "depends_on": deps})
        elif kind in ("Resource", "API"):
            rtype = str(spec.get("type") or "")
            services.append({**base, "kind": RESOURCE_TYPES.get(rtype, "service")})
        else:
            ignored += 1
    return {"features": features, "services": services, "ignored": ignored}


def import_features(session: Session, ws: str, actor: Actor, rows: list[dict]) -> dict:
    """Create features (and their declared dependencies on existing services)."""
    have = set(session.scalars(select(Feature.key).where(Feature.workspace_id == ws)))
    services = set(session.scalars(select(Resource.key).where(Resource.workspace_id == ws)))
    made, skipped, unmapped = [], [], []
    for r in rows[:MAX_ROWS]:
        key = _key(r.get("key") or r.get("flag") or r.get("name"))
        if not KEY.match(key):
            skipped.append({"key": key, "why": "needs a key: lowercase letters, digits, . _ -"})
            continue
        if key in have:
            skipped.append({"key": key, "why": "already exists"})
            continue
        name = str(r.get("name") or key.replace("_", " ").replace("-", " ").capitalize())[:200]
        project = r.get("project_id")
        cost = r.get("hour_cost")
        feature = registry.create_feature(session, ws, FeatureIn(
            key=key, name=name, criticality=Criticality(_crit(r.get("criticality"))),
            owner_team=(str(r.get("owner_team") or "").strip() or None),
            flagsmith_feature_name=(str(r.get("flag") or "").strip() or None),
            flagsmith_project_id=int(project) if str(project or "").isdigit() else None,
            hour_cost=int(cost) if str(cost or "").isdigit() else None), actor)
        have.add(key)
        made.append(feature.key)
        for dep in dict.fromkeys(_key(x) for x in _list(r.get("depends_on"))):
            if dep not in services:
                unmapped.append({"feature": key, "service": dep})
                continue
            registry.create_edge(session, ws, EdgeIn(
                source_kind=SourceKind.FEATURE, source_key=key, target_key=dep,
                confidence=Confidence.DECLARED, failure_mode="imported"), actor)
    if not made and not skipped:
        raise AppError("Nothing to import.")
    return {"created": made, "skipped": skipped, "unmapped": unmapped}


def import_services(session: Session, ws: str, actor: Actor, rows: list[dict]) -> list[str]:
    """Services from a catalog file; existing keys are left alone."""
    have = set(session.scalars(select(Resource.key).where(Resource.workspace_id == ws)))
    kinds = {k.value for k in ResourceKind}
    made = []
    for r in rows[:MAX_ROWS]:
        key = _key(r.get("key"))
        if not KEY.match(key) or key in have:
            continue
        kind = r.get("kind") if r.get("kind") in kinds else "service"
        registry.create_resource(session, ws, ResourceIn(
            key=key, name=str(r.get("name") or key)[:200], kind=ResourceKind(kind),
            criticality=Criticality(_crit(r.get("criticality"))),
            owner_team=r.get("owner_team") or None), actor)
        have.add(key)
        made.append(key)
    return made
