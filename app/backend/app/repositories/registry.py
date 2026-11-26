"""Workspace-scoped queries for registry entities. Every lookup takes workspace_id."""

from collections.abc import Sequence

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import NotFound
from app.database.models import DependencyEdge, FallbackAction, Feature, Resource


def feature_by_key(session: Session, workspace_id: str, key: str) -> Feature:
    feature = session.scalar(
        select(Feature).where(Feature.workspace_id == workspace_id, Feature.key == key)
    )
    if feature is None:
        raise NotFound(f"Feature '{key}' not found")
    return feature


def resource_by_key(session: Session, workspace_id: str, key: str) -> Resource:
    resource = session.scalar(
        select(Resource).where(Resource.workspace_id == workspace_id, Resource.key == key)
    )
    if resource is None:
        raise NotFound(f"Resource '{key}' not found")
    return resource


def resources_by_keys(session: Session, workspace_id: str, keys: Sequence[str]) -> list[Resource]:
    found = list(
        session.scalars(
            select(Resource).where(Resource.workspace_id == workspace_id, Resource.key.in_(keys))
        )
    )
    missing = set(keys) - {r.key for r in found}
    if missing:
        raise NotFound("Unknown resources", details=sorted(missing))
    return found


def list_features(session: Session, workspace_id: str, limit: int, offset: int) -> list[Feature]:
    stmt = (
        select(Feature)
        .where(Feature.workspace_id == workspace_id)
        .order_by(Feature.key)
        .limit(limit)
        .offset(offset)
    )
    return list(session.scalars(stmt))


def list_resources(session: Session, workspace_id: str, limit: int, offset: int) -> list[Resource]:
    stmt = (
        select(Resource)
        .where(Resource.workspace_id == workspace_id)
        .order_by(Resource.key)
        .limit(limit)
        .offset(offset)
    )
    return list(session.scalars(stmt))


def all_features(session: Session, workspace_id: str) -> list[Feature]:
    return list(session.scalars(select(Feature).where(Feature.workspace_id == workspace_id)))


def all_resources(session: Session, workspace_id: str) -> list[Resource]:
    return list(session.scalars(select(Resource).where(Resource.workspace_id == workspace_id)))


def all_edges(session: Session, workspace_id: str) -> list[DependencyEdge]:
    return list(
        session.scalars(select(DependencyEdge).where(DependencyEdge.workspace_id == workspace_id))
    )


def fallbacks_for_features(
    session: Session, workspace_id: str, feature_ids: Sequence[str]
) -> list[FallbackAction]:
    if not feature_ids:
        return []
    stmt = select(FallbackAction).where(
        FallbackAction.workspace_id == workspace_id,
        FallbackAction.feature_id.in_(feature_ids),
    )
    return list(session.scalars(stmt))


def fallback_by_id(session: Session, workspace_id: str, fallback_id: str) -> FallbackAction:
    fallback = session.get(FallbackAction, fallback_id)
    if fallback is None or fallback.workspace_id != workspace_id:
        raise NotFound(f"Fallback action '{fallback_id}' not found")
    return fallback
