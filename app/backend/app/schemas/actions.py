"""API schemas for action requests, approvals and audit."""

from datetime import datetime
from typing import Any

from pydantic import BaseModel, ConfigDict, Field

from app.domain.enums import Decision, ItemResult, RequestKind, RequestStatus


class MitigationIn(BaseModel):
    fallback_action_ids: list[str] = Field(min_length=1)
    reason: str = Field(min_length=5, max_length=2000)
    dry_run: bool = False


class RecoveryIn(BaseModel):
    reason: str = Field(min_length=5, max_length=2000)


class DecisionIn(BaseModel):
    decision: Decision
    comment: str = Field(default="", max_length=2000)


class ActionItemOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    position: int
    feature_id: str
    fallback_action_id: str | None
    environment_key: str
    flagsmith_feature_name: str
    prior_state: dict[str, Any] | None
    target_state: dict[str, Any]
    expected_behavior: str
    result: ItemResult
    observed_state: dict[str, Any] | None
    error: str | None


class ApprovalOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    user_id: str
    decision: Decision
    comment: str
    created_at: datetime


class ActionRequestOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    incident_id: str
    kind: RequestKind
    status: RequestStatus
    reason: str
    requested_by: str
    required_approvals: int
    dry_run: bool
    reverses_request_id: str | None
    created_at: datetime
    completed_at: datetime | None
    failure_reason: str | None
    items: list[ActionItemOut] = []
    approvals: list[ApprovalOut] = []


class AuditEventOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    seq: int
    at: datetime
    actor_type: str
    actor_id: str | None
    action: str
    target_type: str
    target_id: str | None
    incident_id: str | None
    outcome: str
    details: dict[str, Any]
    correlation_id: str | None
    hash: str


class AuditVerifyOut(BaseModel):
    ok: bool
    first_bad_seq: int | None
