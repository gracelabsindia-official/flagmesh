"""API schemas for intake, incidents and blast radius."""

from datetime import datetime
from typing import Any

from pydantic import BaseModel, ConfigDict, Field, HttpUrl

from app.domain.enums import (
    Confidence,
    Criticality,
    FallbackType,
    Health,
    IncidentCategory,
    IncidentState,
    Severity,
    SignalStatus,
)


class WebhookSignalIn(BaseModel):
    """Generic signed webhook body."""

    fingerprint: str = Field(min_length=1, max_length=200)
    resource_key: str = Field(min_length=1, max_length=100)
    status: SignalStatus
    severity: Severity = Severity.MEDIUM
    summary: str = Field(default="", max_length=2000)
    evidence_url: HttpUrl | None = None
    starts_at: datetime | None = None
    health: Health | None = Field(
        default=None, description="Observed health of the resource; defaults by status"
    )


class ManualIncidentIn(BaseModel):
    title: str = Field(min_length=3, max_length=300)
    summary: str = ""
    resource_keys: list[str] = Field(min_length=1)
    severity: Severity = Severity.HIGH
    category: IncidentCategory = IncidentCategory.UNKNOWN
    state: IncidentState = IncidentState.SUSPECTED
    resource_health: Health | None = None


class TransitionIn(BaseModel):
    state: IncidentState
    category: IncidentCategory | None = None
    note: str = Field(default="", max_length=2000)


class IntakeResult(BaseModel):
    accepted: int
    incidents: list[str]
    ignored: list[dict[str, Any]]


class SignalOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    source: str
    fingerprint: str
    resource_key: str | None
    status: SignalStatus
    severity: Severity
    summary: str
    evidence_url: str | None
    starts_at: datetime
    last_received_at: datetime
    receive_count: int


class IncidentOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    title: str
    summary: str
    state: IncidentState
    category: IncidentCategory
    severity: Severity
    source: str
    started_at: datetime
    detected_at: datetime
    resolved_at: datetime | None
    resource_keys: list[str] = []


class IncidentDetail(IncidentOut):
    signals: list[SignalOut]


class PathStep(BaseModel):
    kind: str
    key: str
    name: str


class FallbackOption(BaseModel):
    id: str
    name: str
    environment_key: str
    environment_name: str
    action_type: FallbackType
    expected_behavior: str
    mitigates_affected_resource: bool
    last_tested_at: datetime | None
    tested_recently: bool


class AffectedFeature(BaseModel):
    id: str
    key: str
    name: str
    owner_team: str | None
    criticality: Criticality
    flagsmith_feature_name: str | None
    depth: int
    path: list[PathStep]
    path_confidence: Confidence
    fallbacks: list[FallbackOption]


class AffectedResource(BaseModel):
    id: str
    key: str
    name: str
    kind: str
    owner_team: str | None
    health: Health
    depth: int
    direct: bool


class CoverageGaps(BaseModel):
    unmapped_features: list[str]
    unowned_resources: list[str]
    stale_edges: list[str]
    features_without_fallback: list[str]
    features_without_flagsmith_link: list[str]


class BlastRadiusOut(BaseModel):
    origin_resources: list[str]
    resources: list[AffectedResource]
    features: list[AffectedFeature]
    gaps: CoverageGaps
    coverage_note: str
    max_depth: int
    truncated: bool
