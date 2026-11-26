"""API schemas for the feature and dependency registry."""

from datetime import datetime
from typing import Any

from pydantic import BaseModel, ConfigDict, Field, HttpUrl, model_validator

from app.domain.enums import (
    Confidence,
    Criticality,
    FallbackType,
    Health,
    ResourceKind,
    SourceKind,
)

KEY_PATTERN = r"^[a-z0-9][a-z0-9_.-]{0,99}$"


class ORM(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class FeatureIn(BaseModel):
    key: str = Field(pattern=KEY_PATTERN)
    name: str = Field(min_length=1, max_length=200)
    description: str = ""
    flagsmith_project_id: int | None = None
    flagsmith_feature_name: str | None = Field(default=None, max_length=200)
    owner_team: str | None = None
    criticality: Criticality = Criticality.MEDIUM
    hour_cost: int | None = Field(default=None, ge=0, le=100_000_000)


class FeatureOut(ORM, FeatureIn):
    id: str
    created_at: datetime


class ResourceIn(BaseModel):
    key: str = Field(pattern=KEY_PATTERN)
    name: str = Field(min_length=1, max_length=200)
    kind: ResourceKind
    owner_team: str | None = None
    criticality: Criticality = Criticality.MEDIUM
    external_ref: str | None = Field(
        default=None, description="Identifier in the source system, e.g. a DataHub URN"
    )
    monthly_cost: int | None = Field(default=None, ge=0, le=100_000_000)


class ResourceOut(ORM, ResourceIn):
    id: str
    health: Health
    health_source: str | None
    health_observed_at: datetime | None


class HealthUpdate(BaseModel):
    health: Health
    source: str = Field(default="manual", max_length=100)


class EdgeIn(BaseModel):
    source_kind: SourceKind
    source_key: str
    target_key: str
    confidence: Confidence = Confidence.DECLARED
    failure_mode: str = ""
    evidence_url: HttpUrl | None = None
    verified: bool = Field(default=False, description="Mark verified now (sets verified_at)")


class EdgeOut(ORM):
    id: str
    source_kind: SourceKind
    source_id: str
    target_resource_id: str
    provenance: str
    confidence: Confidence
    failure_mode: str
    evidence_url: str | None
    verified_at: datetime | None


class BackupIn(BaseModel):
    """A fallback flag state for a feature, minus the feature key (used in a feature setup)."""

    name: str = Field(min_length=1, max_length=200)
    environment_key: str = Field(min_length=1, max_length=100)
    environment_name: str = Field(default="", max_length=100)
    action_type: FallbackType
    target_value: Any = None
    expected_behavior: str = Field(
        min_length=10, description="What the application does once this state is applied"
    )
    mitigates_resource_key: str | None = None
    last_tested_at: datetime | None = None
    test_evidence_url: HttpUrl | None = None

    @model_validator(mode="after")
    def _value_only_for_set_value(self) -> "BackupIn":
        if self.action_type == FallbackType.SET_VALUE and self.target_value is None:
            raise ValueError("target_value is required for set_value actions")
        if self.action_type != FallbackType.SET_VALUE and self.target_value is not None:
            raise ValueError("target_value is only valid for set_value actions")
        return self


class FallbackIn(BackupIn):
    feature_key: str


class FeatureSetupIn(BaseModel):
    """A feature, the services it depends on and its backups, saved in one transaction."""

    feature: FeatureIn
    depends_on: list[str] = Field(default_factory=list, max_length=50)
    backups: list[BackupIn] = Field(default_factory=list, max_length=20)


class FeatureSetupOut(BaseModel):
    feature: FeatureOut
    dependencies: int
    backups: int


class FallbackOut(ORM):
    id: str
    feature_id: str
    name: str
    environment_key: str
    environment_name: str
    action_type: FallbackType
    target_value: Any
    expected_behavior: str
    mitigates_resource_id: str | None
    last_tested_at: datetime | None
    test_evidence_url: str | None


class GraphNode(BaseModel):
    id: str
    kind: str  # "feature" or a ResourceKind
    key: str
    name: str
    owner_team: str | None
    criticality: str
    health: Health | None = None


class GraphEdge(BaseModel):
    id: str
    source: str
    target: str
    confidence: Confidence
    provenance: str
    stale: bool
    evidence_url: str | None


class GraphOut(BaseModel):
    nodes: list[GraphNode]
    edges: list[GraphEdge]


class FlagsmithState(BaseModel):
    """A flag's environment-default state as Flagsmith reports it right now."""

    flag: str
    enabled: bool
    value: Any = None
    updated_at: datetime | None = None


class FlagsmithEnvironment(BaseModel):
    key: str
    name: str
    states: list[FlagsmithState] = []


class FlagsmithFlag(BaseModel):
    id: int
    name: str
    description: str | None = None
    default_enabled: bool = False


class FlagsmithProject(BaseModel):
    id: int
    name: str
    environments: list[FlagsmithEnvironment]
    flags: list[FlagsmithFlag]


class FlagsmithCatalog(BaseModel):
    configured: bool
    projects: list[FlagsmithProject] = []
    error: str | None = None


class FlagCreateIn(BaseModel):
    project_id: int
    name: str = Field(pattern=r"^[A-Za-z0-9][A-Za-z0-9_.-]{0,149}$")
    description: str = Field(default="", max_length=500)
    default_enabled: bool = False


class CostIn(BaseModel):
    """Money entered by the team, in the workspace currency. null clears it."""

    amount: int | None = Field(default=None, ge=0, le=100_000_000)
