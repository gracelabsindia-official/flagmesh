"""Blast-radius computation over declared dependency edges.

Reverse breadth-first traversal from the affected resources: "who depends on X?". Results are
limited to declared relationships, and every response lists the coverage gaps explicitly.
"""

from collections import deque
from dataclasses import dataclass
from datetime import timedelta

from sqlalchemy.orm import Session

from app.core.clock import as_utc, utcnow
from app.core.config import get_settings
from app.database.models import DependencyEdge, Feature, Resource
from app.domain.enums import CONFIDENCE_RANK, Confidence, Health, SourceKind
from app.repositories import registry as repo
from app.schemas.incidents import (
    AffectedFeature,
    AffectedResource,
    BlastRadiusOut,
    CoverageGaps,
    FallbackOption,
    PathStep,
)

COVERAGE_NOTE = (
    "Impact is computed from declared and integration-sourced dependencies only. "
    "Relationships that were never declared cannot appear here; review the coverage gaps."
)
TESTED_RECENTLY_DAYS = 30


@dataclass
class _Visit:
    depth: int
    path: list[tuple[str, str]]  # (kind, id) from affected node back to origin
    confidence: Confidence = Confidence.VERIFIED
    direct: bool = False


def _weaker(a: Confidence, b: Confidence) -> Confidence:
    return a if CONFIDENCE_RANK[a] <= CONFIDENCE_RANK[b] else b


def compute(session: Session, ws: str, origin_keys: list[str]) -> BlastRadiusOut:
    settings = get_settings()
    origins = repo.resources_by_keys(session, ws, origin_keys)
    features = {f.id: f for f in repo.all_features(session, ws)}
    resources = {r.id: r for r in repo.all_resources(session, ws)}
    edges = repo.all_edges(session, ws)

    dependents: dict[str, list[DependencyEdge]] = {}
    for edge in edges:
        dependents.setdefault(edge.target_resource_id, []).append(edge)

    visited_res: dict[str, _Visit] = {
        r.id: _Visit(depth=0, path=[("resource", r.id)], direct=True) for r in origins
    }
    visited_feat: dict[str, _Visit] = {}
    queue = deque(r.id for r in origins)
    truncated = False

    while queue:
        rid = queue.popleft()
        here = visited_res[rid]
        for edge in dependents.get(rid, []):
            conf = _weaker(here.confidence, Confidence(edge.confidence))
            visit = _Visit(depth=here.depth + 1, path=[(edge.source_kind, edge.source_id),
                           *here.path], confidence=conf)
            if edge.source_kind == SourceKind.FEATURE:
                if edge.source_id not in visited_feat:
                    visited_feat[edge.source_id] = visit
                continue
            if edge.source_id in visited_res:
                continue
            if visit.depth > settings.max_traversal_depth:
                truncated = True
                continue
            visited_res[edge.source_id] = visit
            queue.append(edge.source_id)

    affected_resource_ids = set(visited_res)
    affected_features = _build_features(
        session, ws, visited_feat, features, resources, affected_resource_ids
    )
    affected_resources = [
        AffectedResource(
            id=rid, key=resources[rid].key, name=resources[rid].name, kind=resources[rid].kind,
            owner_team=resources[rid].owner_team, health=Health(resources[rid].health),
            depth=v.depth, direct=v.direct,
        )
        for rid, v in sorted(visited_res.items(), key=lambda kv: kv[1].depth)
    ]
    gaps = _gaps(edges, features, resources, affected_resource_ids, affected_features,
                 settings.stale_edge_days)
    return BlastRadiusOut(
        origin_resources=[r.key for r in origins],
        resources=affected_resources,
        features=affected_features,
        gaps=gaps,
        coverage_note=COVERAGE_NOTE,
        max_depth=settings.max_traversal_depth,
        truncated=truncated,
    )


def _build_features(
    session: Session,
    ws: str,
    visited: dict[str, _Visit],
    features: dict[str, Feature],
    resources: dict[str, Resource],
    affected_resource_ids: set[str],
) -> list[AffectedFeature]:
    fallbacks = repo.fallbacks_for_features(session, ws, list(visited))
    by_feature: dict[str, list] = {}
    recent = utcnow() - timedelta(days=TESTED_RECENTLY_DAYS)
    for fb in fallbacks:
        # Only fallbacks that are generic or target an affected resource are relevant.
        target = fb.mitigates_resource_id
        if target is not None and target not in affected_resource_ids:
            continue
        tested = as_utc(fb.last_tested_at)
        by_feature.setdefault(fb.feature_id, []).append(FallbackOption(
            id=fb.id, name=fb.name, environment_key=fb.environment_key,
            environment_name=fb.environment_name, action_type=fb.action_type,
            expected_behavior=fb.expected_behavior,
            mitigates_affected_resource=fb.mitigates_resource_id is not None,
            last_tested_at=tested, tested_recently=bool(tested and tested >= recent),
        ))

    def step(kind: str, node_id: str) -> PathStep:
        node = features[node_id] if kind == SourceKind.FEATURE else resources[node_id]
        return PathStep(kind=kind if kind == SourceKind.FEATURE else node.kind,
                        key=node.key, name=node.name)

    result = []
    for fid, visit in visited.items():
        f = features[fid]
        result.append(AffectedFeature(
            id=f.id, key=f.key, name=f.name, owner_team=f.owner_team, criticality=f.criticality,
            flagsmith_feature_name=f.flagsmith_feature_name, depth=visit.depth,
            path=[step(k, i) for k, i in visit.path], path_confidence=visit.confidence,
            fallbacks=by_feature.get(fid, []),
        ))
    crit_order = {"critical": 0, "high": 1, "medium": 2, "low": 3}
    return sorted(result, key=lambda a: (crit_order.get(a.criticality, 9), a.depth, a.key))


def _gaps(
    edges: list[DependencyEdge],
    features: dict[str, Feature],
    resources: dict[str, Resource],
    affected_resource_ids: set[str],
    affected: list[AffectedFeature],
    stale_days: int,
) -> CoverageGaps:
    mapped = {e.source_id for e in edges if e.source_kind == SourceKind.FEATURE}
    stale_before = utcnow() - timedelta(days=stale_days)
    def label(e: DependencyEdge) -> str:
        src = features if e.source_kind == SourceKind.FEATURE else resources
        source = src[e.source_id].key if e.source_id in src else e.source_id
        return f"{source} -> {resources[e.target_resource_id].key}"

    # Human-readable "source -> target" keys, like the other gap lists.
    stale = sorted(
        label(e) for e in edges
        if e.target_resource_id in affected_resource_ids
        and (e.verified_at is None or as_utc(e.verified_at) < stale_before)
    )
    return CoverageGaps(
        unmapped_features=sorted(f.key for fid, f in features.items() if fid not in mapped),
        unowned_resources=sorted(
            resources[r].key for r in affected_resource_ids if not resources[r].owner_team
        ),
        stale_edges=stale,
        features_without_fallback=[a.key for a in affected if not a.fallbacks],
        features_without_flagsmith_link=[a.key for a in affected if not a.flagsmith_feature_name],
    )
