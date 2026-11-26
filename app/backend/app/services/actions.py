"""Mitigation and recovery requests: proposal, validation against Flagsmith, approval.

Execution is performed asynchronously by the worker (services/execution.py).
"""

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.clock import as_utc
from app.core.config import get_settings
from app.core.errors import Conflict, Forbidden, NotFound
from app.database.models import ActionItem, ActionRequest, Approval, Feature, Workspace
from app.domain.enums import (
    Decision,
    Health,
    IncidentState,
    ItemResult,
    RequestKind,
    RequestStatus,
)
from app.integrations.flagsmith.client import FlagsmithClient
from app.repositories import registry as repo
from app.schemas.actions import MitigationIn, RecoveryIn
from app.services import audit, jobs, states
from app.services.audit import Actor
from app.services.incidents import get_incident, incident_resources

EXECUTE_JOB = "action_request.execute"
ACTIVE = (RequestStatus.PROPOSED, RequestStatus.APPROVED, RequestStatus.QUEUED,
          RequestStatus.EXECUTING)


def get_request(session: Session, ws: str, request_id: str) -> ActionRequest:
    req = session.get(ActionRequest, request_id)
    if req is None or req.workspace_id != ws:
        raise NotFound("Action request not found")
    return req


def items_for(session: Session, request_id: str) -> list[ActionItem]:
    stmt = select(ActionItem).where(ActionItem.request_id == request_id)
    return list(session.scalars(stmt.order_by(ActionItem.position)))


def approvals_for(session: Session, request_id: str) -> list[Approval]:
    stmt = select(Approval).where(Approval.request_id == request_id)
    return list(session.scalars(stmt.order_by(Approval.created_at)))


def list_requests(session: Session, ws: str, incident_id: str | None,
                  status: RequestStatus | None) -> list[ActionRequest]:
    stmt = select(ActionRequest).where(ActionRequest.workspace_id == ws)
    if incident_id:
        stmt = stmt.where(ActionRequest.incident_id == incident_id)
    if status:
        stmt = stmt.where(ActionRequest.status == status)
    return list(session.scalars(stmt.order_by(ActionRequest.created_at.desc()).limit(200)))


def propose_mitigation(
    session: Session, ws: str, incident_id: str, data: MitigationIn, actor: Actor,
    flagsmith: FlagsmithClient,
) -> ActionRequest:
    incident = get_incident(session, ws, incident_id)
    # A raw alert must be triaged by a human before any production change is proposed.
    if incident.state not in (IncidentState.SUSPECTED, IncidentState.CONFIRMED):
        raise Conflict("Mitigations require the incident to be suspected or confirmed")
    if len(set(data.fallback_action_ids)) != len(data.fallback_action_ids):
        raise Conflict("Duplicate fallback actions in request")
    limit = get_settings().max_items_per_request
    if len(data.fallback_action_ids) > limit:
        raise Conflict(f"At most {limit} actions per request (blast-radius limit)")

    workspace = session.get(Workspace, ws)
    req = ActionRequest(
        workspace_id=ws, incident_id=incident.id, kind=RequestKind.MITIGATION,
        reason=data.reason, requested_by=actor.id, dry_run=data.dry_run,
        required_approvals=workspace.required_approvals,
    )
    session.add(req)
    session.flush()

    seen_targets: set[tuple[str, str]] = set()
    for position, fb_id in enumerate(data.fallback_action_ids):
        fallback = repo.fallback_by_id(session, ws, fb_id)
        feature = session.get(Feature, fallback.feature_id)
        if not feature.flagsmith_feature_name:
            raise Conflict(f"Feature '{feature.key}' is not linked to a Flagsmith feature")
        target_key = (fallback.environment_key, feature.flagsmith_feature_name)
        if target_key in seen_targets:
            raise Conflict(f"Two actions target '{feature.key}' in the same environment")
        seen_targets.add(target_key)
        # Validate against the live Flagsmith definition and capture the prior state.
        flagsmith.ensure_supported_environment(fallback.environment_key)
        current = flagsmith.get_feature_state(
            fallback.environment_key, feature.flagsmith_feature_name
        )
        prior = current.as_state()
        session.add(ActionItem(
            request_id=req.id, position=position, feature_id=feature.id,
            fallback_action_id=fallback.id, environment_key=fallback.environment_key,
            flagsmith_feature_name=feature.flagsmith_feature_name,
            flagsmith_feature_state_id=current.id, prior_state=prior,
            target_state=states.target_for(fallback.action_type, fallback.target_value, prior),
            expected_behavior=fallback.expected_behavior,
        ))

    if data.dry_run:
        req.status = RequestStatus.DRY_RUN_COMPLETE
    audit.record(session, workspace_id=ws, actor=actor, action="mitigation.proposed",
                 target_type="action_request", target_id=req.id, incident_id=incident.id,
                 details={"fallbacks": data.fallback_action_ids, "dry_run": data.dry_run,
                          "reason": data.reason})
    session.commit()
    return req


def propose_recovery(
    session: Session, ws: str, mitigation_id: str, data: RecoveryIn, actor: Actor,
    flagsmith: FlagsmithClient,
) -> ActionRequest:
    mitigation = get_request(session, ws, mitigation_id)
    if mitigation.kind != RequestKind.MITIGATION or mitigation.status != RequestStatus.SUCCEEDED:
        raise Conflict("Recovery requires a successfully executed mitigation")
    existing = session.scalar(select(ActionRequest).where(
        ActionRequest.reverses_request_id == mitigation.id,
        ActionRequest.status.in_((*ACTIVE, RequestStatus.SUCCEEDED)),
    ))
    if existing:
        raise Conflict("A recovery for this mitigation already exists", details=existing.id)

    # A healthy signal alone is not enough: require health observed *after* the mitigation.
    completed = as_utc(mitigation.completed_at)
    not_ready = [
        r.key for r in incident_resources(session, mitigation.incident_id)
        if r.health != Health.HEALTHY
        or r.health_observed_at is None
        or as_utc(r.health_observed_at) <= completed
    ]
    if not_ready:
        raise Conflict("Fresh healthy evidence is required for every affected resource",
                       details={"resources_not_healthy_since_mitigation": not_ready})

    original = [i for i in items_for(session, mitigation.id) if i.result == ItemResult.VERIFIED]
    drift = []
    for item in original:
        current = flagsmith.get_feature_state(item.environment_key, item.flagsmith_feature_name)
        if not states.matches(current.as_state(), item.target_state):
            drift.append({"feature": item.flagsmith_feature_name, "observed": current.as_state()})
    if drift:
        raise Conflict("Flagsmith state changed since mitigation; resolve manually", details=drift)

    workspace = session.get(Workspace, ws)
    req = ActionRequest(
        workspace_id=ws, incident_id=mitigation.incident_id, kind=RequestKind.RECOVERY,
        reason=data.reason, requested_by=actor.id, reverses_request_id=mitigation.id,
        required_approvals=workspace.required_approvals,
    )
    session.add(req)
    session.flush()
    # Restore in reverse order of mitigation.
    for position, item in enumerate(reversed(original)):
        session.add(ActionItem(
            request_id=req.id, position=position, feature_id=item.feature_id,
            fallback_action_id=item.fallback_action_id, environment_key=item.environment_key,
            flagsmith_feature_name=item.flagsmith_feature_name,
            flagsmith_feature_state_id=item.flagsmith_feature_state_id,
            prior_state={k: item.target_state.get(k) for k in ("enabled", "value")},
            target_state=states.restore_target(item.prior_state, item.target_state),
            expected_behavior="Restore the feature state captured before mitigation",
        ))
    audit.record(session, workspace_id=ws, actor=actor, action="recovery.proposed",
                 target_type="action_request", target_id=req.id,
                 incident_id=mitigation.incident_id,
                 details={"reverses": mitigation.id, "reason": data.reason})
    session.commit()
    return req


def decide(
    session: Session, ws: str, request_id: str, decision: Decision, comment: str, actor: Actor
) -> ActionRequest:
    req = get_request(session, ws, request_id)
    if req.status != RequestStatus.PROPOSED:
        raise Conflict(f"Request is {req.status}; only proposed requests can be decided")
    if req.requested_by == actor.id:
        raise Forbidden("Requesters cannot approve or reject their own request")
    if any(a.user_id == actor.id for a in approvals_for(session, req.id)):
        raise Conflict("You have already recorded a decision on this request")

    session.add(Approval(request_id=req.id, user_id=actor.id, decision=decision, comment=comment))
    session.flush()
    if decision == Decision.REJECT:
        req.status = RequestStatus.REJECTED
    else:
        approvals = [a for a in approvals_for(session, req.id) if a.decision == Decision.APPROVE]
        if len(approvals) >= req.required_approvals:
            req.status = RequestStatus.QUEUED
            jobs.enqueue(session, EXECUTE_JOB, {"request_id": req.id},
                         idempotency_key=f"execute:{req.id}")
    audit.record(session, workspace_id=ws, actor=actor, action=f"{req.kind}.{decision}d",
                 target_type="action_request", target_id=req.id, incident_id=req.incident_id,
                 details={"comment": comment, "status": req.status})
    session.commit()
    return req


def cancel(session: Session, ws: str, request_id: str, actor: Actor) -> ActionRequest:
    req = get_request(session, ws, request_id)
    if req.status not in (RequestStatus.PROPOSED, RequestStatus.APPROVED):
        raise Conflict(f"Request is {req.status}; it can no longer be cancelled")
    req.status = RequestStatus.CANCELLED
    audit.record(session, workspace_id=ws, actor=actor, action=f"{req.kind}.cancelled",
                 target_type="action_request", target_id=req.id, incident_id=req.incident_id)
    session.commit()
    return req
