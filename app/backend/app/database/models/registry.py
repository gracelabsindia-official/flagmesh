"""Feature and dependency registry: features, resources, edges and fallback actions."""

from datetime import datetime
from typing import Any

from sqlalchemy import JSON, DateTime, ForeignKey, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.database.base import Base, IdMixin, TimestampMixin
from app.domain.enums import Confidence, Criticality, Health, Provenance


class Feature(IdMixin, TimestampMixin, Base):
    __tablename__ = "features"
    __table_args__ = (UniqueConstraint("workspace_id", "key"),)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"))
    key: Mapped[str] = mapped_column(String(100))
    name: Mapped[str] = mapped_column(String(200))
    description: Mapped[str] = mapped_column(Text, default="")
    flagsmith_project_id: Mapped[int | None] = mapped_column(nullable=True)
    flagsmith_feature_name: Mapped[str | None] = mapped_column(String(200), nullable=True)
    owner_team: Mapped[str | None] = mapped_column(String(100), nullable=True)
    criticality: Mapped[str] = mapped_column(String(16), default=Criticality.MEDIUM)
    hour_cost: Mapped[int | None] = mapped_column(nullable=True)  # an hour down, set by the team


class Resource(IdMixin, TimestampMixin, Base):
    """Anything a feature can depend on: service, vendor API, AI provider, dataset, IdP…"""

    __tablename__ = "resources"
    __table_args__ = (UniqueConstraint("workspace_id", "key"),)
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"))
    key: Mapped[str] = mapped_column(String(100))
    name: Mapped[str] = mapped_column(String(200))
    kind: Mapped[str] = mapped_column(String(32))
    owner_team: Mapped[str | None] = mapped_column(String(100), nullable=True)
    criticality: Mapped[str] = mapped_column(String(16), default=Criticality.MEDIUM)
    external_ref: Mapped[str | None] = mapped_column(String(500), nullable=True)
    monthly_cost: Mapped[int | None] = mapped_column(nullable=True)  # run cost, set by the team
    health: Mapped[str] = mapped_column(String(16), default=Health.UNKNOWN)
    health_source: Mapped[str | None] = mapped_column(String(100), nullable=True)
    health_observed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )


class DependencyEdge(IdMixin, TimestampMixin, Base):
    """source (feature or resource) depends on target resource."""

    __tablename__ = "dependency_edges"
    __table_args__ = (
        UniqueConstraint("workspace_id", "source_kind", "source_id", "target_resource_id"),
    )
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"))
    source_kind: Mapped[str] = mapped_column(String(16))
    source_id: Mapped[str] = mapped_column(String(32), index=True)
    target_resource_id: Mapped[str] = mapped_column(
        ForeignKey("resources.id", ondelete="CASCADE"), index=True
    )
    provenance: Mapped[str] = mapped_column(String(16), default=Provenance.DECLARED)
    confidence: Mapped[str] = mapped_column(String(16), default=Confidence.DECLARED)
    failure_mode: Mapped[str] = mapped_column(Text, default="")
    evidence_url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class FallbackAction(IdMixin, TimestampMixin, Base):
    """A pre-implemented application behaviour reachable by setting a Flagsmith feature state.

    FlagMesh cannot create fallbacks; this records one the application already implements,
    with the evidence of when it was last exercised.
    """

    __tablename__ = "fallback_actions"
    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"))
    feature_id: Mapped[str] = mapped_column(ForeignKey("features.id", ondelete="CASCADE"))
    name: Mapped[str] = mapped_column(String(200))
    environment_key: Mapped[str] = mapped_column(String(100))
    environment_name: Mapped[str] = mapped_column(String(100), default="")
    action_type: Mapped[str] = mapped_column(String(16))
    target_value: Mapped[Any] = mapped_column(JSON, nullable=True)
    expected_behavior: Mapped[str] = mapped_column(Text)
    mitigates_resource_id: Mapped[str | None] = mapped_column(
        ForeignKey("resources.id", ondelete="SET NULL"), nullable=True
    )
    last_tested_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    test_evidence_url: Mapped[str | None] = mapped_column(String(500), nullable=True)
