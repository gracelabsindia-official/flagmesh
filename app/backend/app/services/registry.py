"""Registry writes and graph export. Every write is audited."""

from datetime import timedelta

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.clock import as_utc, utcnow
from app.core.config import get_settings
from app.core.errors import Conflict
from app.database.models import DependencyEdge, FallbackAction, Feature, Resource
from app.domain.enums import Confidence, Health, Provenance, SourceKind
from app.repositories import registry as repo
from app.schemas.registry import (
    BackupIn,
    EdgeIn,
    FallbackIn,
    FeatureIn,
    FeatureSetupIn,
    GraphEdge,
    GraphNode,
    GraphOut,
    HealthUpdate,
    ResourceIn,
)
from app.services import audit
from app.services.audit import Actor


def _add_unique(session: Session, obj: object, what: str) -> None:
    session.add(obj)
    try:
        session.flush()
    except IntegrityError as exc:
        session.rollback()
        raise Conflict(f"{what} already exists") from exc


def create_feature(session: Session, ws: str, data: FeatureIn, actor: Actor) -> Feature:
    feature = Feature(workspace_id=ws, **data.model_dump())
    _add_unique(session, feature, f"Feature '{data.key}'")
    audit.record(session, workspace_id=ws, actor=actor, action="feature.created",
                 target_type="feature", target_id=feature.id, details={"key": data.key})
    session.commit()
    return feature


def create_resource(session: Session, ws: str, data: ResourceIn, actor: Actor) -> Resource:
    resource = Resource(workspace_id=ws, **data.model_dump())
    _add_unique(session, resource, f"Resource '{data.key}'")
    audit.record(session, workspace_id=ws, actor=actor, action="resource.created",
                 target_type="resource", target_id=resource.id, details={"key": data.key})
    session.commit()
    return resource


def set_resource_health(
    session: Session, ws: str, key: str, update: HealthUpdate, actor: Actor
) -> Resource:
    resource = repo.resource_by_key(session, ws, key)
    previous = resource.health
    resource.health = update.health
    resource.health_source = update.source
    resource.health_observed_at = utcnow()
    audit.record(session, workspace_id=ws, actor=actor, action="resource.health_changed",
                 target_type="resource", target_id=resource.id,
                 details={"from": previous, "to": update.health, "source": update.source})
    session.commit()
    return resource


def create_edge(session: Session, ws: str, data: EdgeIn, actor: Actor) -> DependencyEdge:
    if data.source_kind == SourceKind.FEATURE:
        source_id = repo.feature_by_key(session, ws, data.source_key).id
    else:
        source_id = repo.resource_by_key(session, ws, data.source_key).id
    target = repo.resource_by_key(session, ws, data.target_key)
    if source_id == target.id:
        raise Conflict("A resource cannot depend on itself")
    edge = DependencyEdge(
        workspace_id=ws,
        source_kind=data.source_kind,
        source_id=source_id,
        target_resource_id=target.id,
        provenance=Provenance.DECLARED,
        confidence=data.confidence,
        failure_mode=data.failure_mode,
        evidence_url=str(data.evidence_url) if data.evidence_url else None,
        verified_at=utcnow() if data.verified else None,
    )
    _add_unique(session, edge, "Dependency edge")
    audit.record(session, workspace_id=ws, actor=actor, action="dependency.created",
                 target_type="dependency_edge", target_id=edge.id,
                 details={"source": data.source_key, "target": data.target_key})
    session.commit()
    return edge


def _new_fallback(session: Session, ws: str, feature: Feature, data: BackupIn,
                  actor: Actor) -> FallbackAction:
    mitigates = (
        repo.resource_by_key(session, ws, data.mitigates_resource_key).id
        if data.mitigates_resource_key
        else None
    )
    fallback = FallbackAction(
        workspace_id=ws,
        feature_id=feature.id,
        name=data.name,
        environment_key=data.environment_key,
        environment_name=data.environment_name,
        action_type=data.action_type,
        target_value=data.target_value,
        expected_behavior=data.expected_behavior,
        mitigates_resource_id=mitigates,
        last_tested_at=data.last_tested_at,
        test_evidence_url=str(data.test_evidence_url) if data.test_evidence_url else None,
    )
    session.add(fallback)
    session.flush()
    audit.record(session, workspace_id=ws, actor=actor, action="fallback.created",
                 target_type="fallback_action", target_id=fallback.id,
                 details={"feature": feature.key, "action_type": data.action_type})
    return fallback


def create_fallback(session: Session, ws: str, data: FallbackIn, actor: Actor) -> FallbackAction:
    feature = repo.feature_by_key(session, ws, data.feature_key)
    fallback = _new_fallback(session, ws, feature, data, actor)
    session.commit()
    return fallback


def setup_feature(session: Session, ws: str, data: FeatureSetupIn,
                  actor: Actor) -> tuple[Feature, int, int]:
    """Feature + its dependency edges + its backups, all or nothing (one commit)."""
    feature = Feature(workspace_id=ws, **data.feature.model_dump())
    _add_unique(session, feature, f"Feature '{data.feature.key}'")
    audit.record(session, workspace_id=ws, actor=actor, action="feature.created",
                 target_type="feature", target_id=feature.id, details={"key": feature.key})
    keys = list(dict.fromkeys(data.depends_on))
    for key in keys:
        target = repo.resource_by_key(session, ws, key)
        edge = DependencyEdge(
            workspace_id=ws, source_kind=SourceKind.FEATURE, source_id=feature.id,
            target_resource_id=target.id, provenance=Provenance.DECLARED,
            confidence=Confidence.DECLARED, failure_mode="",
        )
        session.add(edge)
        session.flush()
        audit.record(session, workspace_id=ws, actor=actor, action="dependency.created",
                     target_type="dependency_edge", target_id=edge.id,
                     details={"source": feature.key, "target": key})
    for backup in data.backups:
        _new_fallback(session, ws, feature, backup, actor)
    session.commit()
    return feature, len(keys), len(data.backups)


def export_graph(session: Session, ws: str) -> GraphOut:
    stale_before = utcnow() - timedelta(days=get_settings().stale_edge_days)
    nodes = [
        GraphNode(id=f.id, kind="feature", key=f.key, name=f.name, owner_team=f.owner_team,
                  criticality=f.criticality)
        for f in repo.all_features(session, ws)
    ] + [
        GraphNode(id=r.id, kind=r.kind, key=r.key, name=r.name, owner_team=r.owner_team,
                  criticality=r.criticality, health=Health(r.health))
        for r in repo.all_resources(session, ws)
    ]
    edges = [
        GraphEdge(
            id=e.id, source=e.source_id, target=e.target_resource_id, confidence=e.confidence,
            provenance=e.provenance, evidence_url=e.evidence_url,
            stale=e.verified_at is None or as_utc(e.verified_at) < stale_before,
        )
        for e in repo.all_edges(session, ws)
    ]
    return GraphOut(nodes=nodes, edges=edges)
